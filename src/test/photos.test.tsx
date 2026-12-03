import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhotoSection } from "@/components/PhotoSection";
import { VoiceUpdateDialog } from "@/components/VoiceUpdateDialog";
import { createLayout } from "@/lib/layout";
import {
  createMeasurementProject,
  loadProjects,
  saveProjects,
  type MeasurementProject,
} from "@/lib/measurements";
import {
  addPhotos,
  dataUrlBytes,
  encodeWithinTarget,
  fitSize,
  photoCaption,
  photoTags,
  removePhoto,
  updatePhoto,
  validateImageFile,
} from "@/lib/photos";
import { toLayoutPatch } from "@/lib/layout-voice";
import { isSketchDataUrl, toSketchReading } from "@/lib/sketch";
import { readSketch } from "@/lib/voice.functions";

vi.mock("@/lib/voice.functions", () => ({
  parseTranscript: vi.fn(),
  parseLayoutTranscript: vi.fn(),
  transcribeAudio: vi.fn(),
  readSketch: vi.fn(),
}));
vi.mock("@/lib/photos", async (load) => ({
  ...(await load<typeof import("@/lib/photos")>()),
  // Kanwa jest tylko w przeglądarce — w teście "kompresja" zwraca gotowy JPEG.
  compressImage: vi.fn(async (file: File) => `data:image/jpeg;base64,${btoa(file.name)}`),
}));

/** Adres data: o zadanej liczbie bajtów. */
const jpegOf = (bytes: number) => `data:image/jpeg;base64,${"A".repeat(Math.ceil(bytes / 3) * 4)}`;

function project(): MeasurementProject {
  const result = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  result.layout = createLayout("L", [3000, 2400]);
  return result;
}

describe("photo compression", () => {
  it("scales the longer side to 1600 px and never enlarges", () => {
    expect(fitSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitSize(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("lowers the JPEG quality until the photo fits about 300 KB", () => {
    expect(dataUrlBytes(jpegOf(300))).toBe(300);
    const sizes: Record<string, number> = { "0.8": 700_000, "0.7": 420_000, "0.6": 250_000 };
    const encode = vi.fn((quality: number) => jpegOf(sizes[String(quality)] ?? 100_000));
    const result = encodeWithinTarget(encode);
    expect(result.quality).toBe(0.6);
    expect(encode.mock.calls.map(([q]) => q)).toEqual([0.8, 0.7, 0.6]);
    // Typowe zdjęcie mieści się od razu w 0,8.
    expect(encodeWithinTarget(() => jpegOf(200_000)).quality).toBe(0.8);
    // Najniżej 0,5, nawet gdy dalej za duże.
    expect(encodeWithinTarget(() => jpegOf(900_000)).quality).toBe(0.5);
  });

  it("accepts camera and gallery images only", () => {
    const file = (name: string, type: string, size = 1000) => ({ name, type, size });
    expect(validateImageFile(file("a.jpg", "image/jpeg"))).toBeNull();
    // iPhone w Chrome bywa, że podaje HEIC bez typu.
    expect(validateImageFile(file("IMG_1.HEIC", ""))).toBeNull();
    expect(validateImageFile(file("plan.pdf", "application/pdf"))).toMatch(/graficzny/);
    expect(validateImageFile(file("a.jpg", "image/jpeg", 0))).toMatch(/pusty/);
    expect(validateImageFile(file("a.jpg", "image/jpeg", 50e6))).toMatch(/zbyt duży/);
  });
});

describe("photos in the project", () => {
  it("adds, describes and removes photos, keeping them after reload", () => {
    let p = addPhotos(project(), [
      { name: "a.jpg", dataUrl: jpegOf(10) },
      { name: "b.jpg", dataUrl: jpegOf(10) },
    ]);
    const [first, second] = p.photos;
    p = updatePhoto(p, first!.id, { tag: "Ściana A", caption: "  gniazdka nad blatem  " });
    expect(photoCaption(p.photos[0]!)).toBe("Ściana A — gniazdka nad blatem");
    p = updatePhoto(p, first!.id, { caption: "" });
    expect(p.photos[0]!.caption).toBeUndefined();
    p = removePhoto(p, second!.id);
    expect(p.photos.map((photo) => photo.id)).toEqual([first!.id]);

    saveProjects([p]);
    expect(loadProjects().find((entry) => entry.id === "k")!.photos[0]).toMatchObject({
      tag: "Ściana A",
      name: "a.jpg",
    });
    expect(photoTags(["A", "B"]).slice(0, 3)).toEqual(["Ściana A", "Ściana B", "Instalacje"]);
  });
});

describe("reading a sketch", () => {
  afterEach(cleanup);

  it("accepts only compressed image data", () => {
    expect(isSketchDataUrl(jpegOf(300_000))).toBe(true);
    expect(isSketchDataUrl("data:text/html;base64,AAAA")).toBe(false);
    expect(isSketchDataUrl(jpegOf(6_000_000))).toBe(false);
  });

  it("turns the model answer into project changes without removing anything", () => {
    const current = project().measurements;
    const reading = toSketchReading(
      current,
      {
        changes: [
          {
            id: null,
            label: "Szafka dolna",
            valueMm: null,
            heightMm: 820,
            widthMm: 600,
            depthMm: 560,
            interior: null,
            room: null,
          },
        ],
        removeIds: ["cokolwiek"],
      },
      { walls: [{ id: "A", lengthMm: 3200 }], heightMm: 2600 },
      "furniture",
    );
    expect(reading.items.map((item) => [item.label, item.dimensions])).toEqual([
      ["Szafka dolna", { heightMm: 820, widthMm: 600, depthMm: 560 }],
    ]);
    expect(reading.layout).toMatchObject({ walls: [{ id: "A", lengthMm: 3200 }], heightMm: 2600 });
    // Ustawienie mebli ze zdjęcia jest pomijane (piekarnik to nie szafka).
    const placed = toSketchReading(
      current,
      { changes: [] },
      { placements: [{ label: "piekarnik", wallId: "A", alongMm: null, side: null }] },
      "furniture",
    );
    expect(placed.layout).toBeNull();
    // Pusty układ ze zdjęcia to brak zmian układu.
    expect(toSketchReading(current, { changes: [] }, {}, "furniture").layout).toBeNull();
  });

  it("does not list walls twice when they go to the layout", async () => {
    vi.mocked(readSketch).mockResolvedValue({
      ok: true,
      data: {
        items: [{ id: "w", label: "Ściana lewa", valueMm: 1816 }],
        layout: toLayoutPatch({ shape: "U", walls: [{ id: "A", lengthMm: 1816 }] }),
      },
    });
    render(
      <VoiceUpdateDialog
        project={project()}
        sketch={jpegOf(100)}
        onClose={() => {}}
        onApply={() => true}
      />,
    );
    const layout = await screen.findByLabelText("Zmiany układu");
    expect(layout.textContent).toContain("A 1816");
    expect(screen.getByLabelText("Lista zmian").textContent).not.toContain("Ściana lewa");
  });

  it("shows the reading on the same confirmation screen and keeps the photo", async () => {
    vi.mocked(readSketch).mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: "s",
            label: "Szafka dolna",
            valueMm: 820,
            dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
          },
        ],
        layout: null,
      },
    });
    const onApply = vi.fn(() => true);
    render(
      <VoiceUpdateDialog
        project={project()}
        sketch={jpegOf(100)}
        onClose={() => {}}
        onApply={onApply}
      />,
    );
    expect(screen.getByText("Wymiary ze zdjęcia szkicu")).toBeTruthy();
    expect(screen.queryByLabelText("Tekst zmian")).toBeNull();
    const list = await screen.findByLabelText("Lista zmian");
    expect(list.textContent).toContain("Szafka dolna");
    fireEvent.click(screen.getByText("Zastosuj zmiany"));
    expect(onApply).toHaveBeenCalledWith(expect.any(Array), "", null, true);
    const sent = vi.mocked(readSketch).mock.calls[0] as unknown as [{ data: { image: string } }];
    expect(sent[0].data.image).toBe(jpegOf(100));
  });
});

describe("photo section", () => {
  afterEach(cleanup);

  it("offers documentation or reading the sketch after taking a photo", async () => {
    const onSave = vi.fn(() => true);
    const onReadSketch = vi.fn();
    render(<PhotoSection project={project()} onSave={onSave} onReadSketch={onReadSketch} />);
    const camera = screen.getByLabelText("Zrób zdjęcie aparatem") as HTMLInputElement;
    expect(camera.getAttribute("capture")).toBe("environment");
    expect(camera.accept).toBe("image/*");
    expect((screen.getByLabelText("Wybierz z galerii") as HTMLInputElement).multiple).toBe(true);

    const file = new File(["x"], "szkic.jpg", { type: "image/jpeg" });
    fireEvent.change(camera, { target: { files: [file] } });
    expect((await screen.findByText(/rysunkach technicznych/)).textContent).toContain("podyktuj");
    fireEvent.click(await screen.findByText("Odczytaj wymiary ze szkicu (AI)"));
    expect(onReadSketch).toHaveBeenCalledWith(`data:image/jpeg;base64,${btoa("szkic.jpg")}`);

    fireEvent.change(camera, { target: { files: [file] } });
    fireEvent.click(await screen.findByText("Zapisz jako dokumentację"));
    const [saved] = onSave.mock.calls[0] as unknown as [MeasurementProject];
    expect(saved.photos).toHaveLength(1);
  });

  it("saves several gallery photos at once and edits a photo", async () => {
    let current = project();
    const onSave = vi.fn((next: MeasurementProject) => {
      current = next;
      return true;
    });
    const { rerender } = render(
      <PhotoSection project={current} onSave={onSave} onReadSketch={() => {}} />,
    );
    const files = ["a.jpg", "b.jpg"].map((name) => new File(["x"], name, { type: "image/jpeg" }));
    fireEvent.change(screen.getByLabelText("Wybierz z galerii"), { target: { files } });
    await waitFor(() => expect(current.photos).toHaveLength(2));

    rerender(<PhotoSection project={current} onSave={onSave} onReadSketch={() => {}} />);
    fireEvent.click(screen.getAllByLabelText(/^Otwórz/)[0]!);
    fireEvent.change(screen.getByLabelText("Gdzie"), { target: { value: "Ściana B" } });
    fireEvent.change(screen.getByLabelText("Podpis"), { target: { value: "pion" } });
    fireEvent.click(screen.getByText("Zapisz opis"));
    expect(photoCaption(current.photos[0]!)).toBe("Ściana B — pion");
  });
});
