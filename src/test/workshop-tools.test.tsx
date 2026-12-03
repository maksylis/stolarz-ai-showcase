import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModuleList } from "@/components/ModuleList";
import { ProjectDrawing } from "@/components/furniture/ProjectDrawing";
import { layoutData, WallView } from "@/components/layout/LayoutViews";
import { pickAudioFormat } from "@/hooks/use-audio-recorder";
import { bomToCsv, bomToText, buildBom, hingesFor } from "@/lib/bom";
import { applyDimensionEdit, describeTarget } from "@/lib/dimension-edit";
import { createLayout } from "@/lib/layout";
import { missingDimensions } from "@/lib/layout-checklist";
import {
  createMeasurementProject,
  normalizeMeasurements,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";
import { mergeModule, moduleProject } from "@/lib/module-project";
import { buildReport } from "@/lib/report";
import { shareOrDownload } from "@/lib/report-file";

const item = (
  id: string,
  label: string,
  widthMm: number,
  heightMm = 820,
  depthMm = 560,
): MeasurementItem => ({
  id,
  label,
  valueMm: heightMm,
  dimensions: { heightMm, widthMm, depthMm },
  placement: { wallId: "A", alongMm: null },
});

function kitchen(): MeasurementProject {
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  project.floorPlanType = "kitchen";
  project.layout = {
    ...createLayout("L", [3600, 2400]),
    deviations: [
      {
        id: "spadek",
        surface: "floor",
        wallId: "A",
        alongMm: 400,
        heightMm: null,
        floorFromWallMm: 300,
        valueMm: -7,
      },
    ],
  };
  project.measurements = [
    {
      ...item("s", "Szafka z szufladami", 600),
      interior: { plinthMm: 100, columns: [{ widthMm: null, shelves: 0, rods: 0, drawers: 3 }] },
    },
    item("z", "Zmywarka", 600),
    {
      ...item("c", "Szafka pod zlewozmywak", 800),
      interior: { plinthMm: 100, columns: [{ widthMm: null, shelves: 1, rods: 0, drawers: 0 }] },
      assumedDepth: true,
      assumedSize: true,
    },
  ];
  return project;
}

const edit = (
  project: MeasurementProject,
  ...args: Parameters<typeof applyDimensionEdit> extends [unknown, ...infer Rest] ? Rest : never
) => {
  const next = applyDimensionEdit(project, ...args);
  if (typeof next === "string") throw new Error(next);
  return next;
};
const toMeasure = (project: MeasurementProject) =>
  missingDimensions(project).map((entry) => `${entry.text} — ${entry.where}`);

describe("tap to edit a dimension", () => {
  afterEach(cleanup);

  it("confirms a cabinet dimension and removes it from the list to measure", () => {
    let project = kitchen();
    project = edit(project, { kind: "cabinet", id: "c", axis: "depthMm" }, 510);
    expect(project.measurements[2]!.dimensions!.depthMm).toBe(510);
    expect(project.measurements[2]!.assumedDepth).toBeUndefined();
    // Po samej szerokości zostaje jeszcze wysokość.
    project = edit(project, { kind: "cabinet", id: "c", axis: "widthMm" }, 900);
    expect(toMeasure(project)).toContain(
      "Wysokość przyjęta domyślnie (820) — potwierdź — Szafka pod zlewozmywak",
    );
    expect(normalizeMeasurements(project.measurements)[2]!.confirmedSize).toEqual(["widthMm"]);
    project = edit(project, { kind: "cabinet", id: "c", axis: "heightMm" }, 850);
    expect(project.measurements[2]!.valueMm).toBe(850);
    expect(toMeasure(project).join()).not.toContain("Szafka pod zlewozmywak");
  });

  it("edits walls, room height and floor deviations", () => {
    let project = kitchen();
    expect(toMeasure(project)).toContain("Wysokość pomieszczenia — Układ");
    project = edit(project, { kind: "room-height" }, 2650);
    expect(project.layout!.heightMm).toBe(2650);
    expect(toMeasure(project)).not.toContain("Wysokość pomieszczenia — Układ");
    project = edit(project, { kind: "wall", wallId: "A" }, 3200);
    expect(project.layout!.walls[0]!.lengthMm).toBe(3200);
    project = edit(project, { kind: "deviation", id: "spadek" }, 12);
    expect(project.layout!.deviations[0]!.valueMm).toBe(12);
    expect(project.redFlags.some((flag) => /Cokół do docięcia/.test(flag.title))).toBe(true);

    expect(applyDimensionEdit(project, { kind: "wall", wallId: "A" }, 5)).toMatch(/od 300/);
    expect(applyDimensionEdit(project, { kind: "deviation", id: "brak" }, 5)).toMatch(/nie ma/);
    expect(describeTarget(project, { kind: "deviation", id: "spadek" })!.signed).toBe(true);
  });

  it("opens an input from a label on the wall drawing and saves it", () => {
    const onApply = vi.fn(() => null);
    render(<ProjectDrawing project={kitchen()} initialView="front" onApplyEdit={onApply} />);
    const tag = document.querySelector('[data-edit=\'{"kind":"wall","wallId":"A"}\']')!;
    fireEvent.click(tag.querySelector("text")!);
    const input = screen.getByLabelText("Wartość w mm") as HTMLInputElement;
    expect(input.inputMode).toBe("numeric");
    expect(input.value).toBe("3600");
    fireEvent.change(input, { target: { value: "3550" } });
    fireEvent.click(screen.getByText("Zapisz"));
    expect(onApply).toHaveBeenCalledWith({ kind: "wall", wallId: "A" }, 3550);
  });

  it("keeps the sign of a deviation and leaves printed drawings without touch boxes", () => {
    const onApply = vi.fn(() => null);
    render(<ProjectDrawing project={kitchen()} initialView="front" onApplyEdit={onApply} />);
    const tag = document.querySelector('[data-edit=\'{"kind":"deviation","id":"spadek"}\']')!;
    fireEvent.click(tag.querySelector("text")!);
    fireEvent.change(screen.getByLabelText("Wartość w mm"), { target: { value: "9" } });
    fireEvent.click(screen.getByText("Zapisz"));
    expect(onApply).toHaveBeenCalledWith({ kind: "deviation", id: "spadek" }, -9);
    cleanup();

    for (const client of [false, true]) {
      const { container, unmount } = render(
        <WallView data={layoutData(kitchen())!} wallId="A" client={client} />,
      );
      expect(container.querySelector("[data-edit]")).toBeNull();
      // Wymiar blatu jest też w wersji dla klienta.
      expect(container.textContent).toMatch(/blat 2000 × \d+ · góra 858/);
      unmount();
    }
  });
});

describe("bill of materials", () => {
  it("counts boards, fronts, countertop and hardware from the drawn solids", () => {
    const bom = buildBom(kitchen());
    const sides = bom.boards.filter((panel) => panel.name === "Bok");
    // Zmywarka nie ma korpusu: boki tylko dwóch szafek.
    expect(sides.reduce((sum, panel) => sum + panel.count, 0)).toBe(4);
    expect(sides.every((panel) => panel.thicknessMm === 18 && panel.lengthMm === 720)).toBe(true);
    expect(bom.boards.some((panel) => panel.name === "Półka")).toBe(true);
    expect(bom.backs.every((panel) => panel.thicknessMm === 3)).toBe(true);
    expect(bom.fronts.drawerFronts).toBe(3);
    // 2 skrzydła zlewozmywakowej + front zmywarki.
    expect(bom.fronts.doors).toBe(3);
    expect(bom.hardware).toMatchObject({
      hinges: 4,
      drawerSlides: 3,
      legs: 8,
      plinthMm: 2000,
    });
    expect(bom.counter.lengthMm).toBe(2000);
    expect(bom.notes[0]).toContain("przyjętymi wymiarami: 1");
    expect([hingesFor(700), hingesFor(1400), hingesFor(2000), hingesFor(2300)]).toEqual([
      2, 3, 4, 5,
    ]);
  });

  it("gives a text, a CSV and a workshop-only report section", () => {
    const project = kitchen();
    const bom = buildBom(project);
    const text = bomToText(bom, project.title);
    expect(text).toContain("Prowadnice szuflad — 3 kpl.");
    // Cokół ciągu na całą długość (także pod zmywarką), z podziałem na ściany.
    expect(text).toContain("Cokół · ściana A · 100 × 2000 mm");
    const csv = bomToCsv(bom);
    expect(csv.startsWith("﻿Grupa;Element;")).toBe(true);
    expect(csv).toContain("Okucia;Zawias puszkowy;;;;4;szt.");
    const headings = (mode: "workshop" | "client") =>
      buildReport(project, [], mode).blocks.map((block) => block.heading);
    expect(headings("workshop")).toContain("Zestawienie materiałów (BOM)");
    expect(headings("client")).not.toContain("Zestawienie materiałów (BOM)");
  });
});

describe("single module of a project", () => {
  afterEach(cleanup);

  it("shows only that cabinet and writes changes back to the project", () => {
    const project = kitchen();
    const view = moduleProject(project, "c")!;
    expect(view.title).toBe("Szafka pod zlewozmywak");
    expect(view.layout).toBeUndefined();
    expect(view.measurements.map((entry) => entry.id)).toEqual(["c"]);
    expect(view.measurements[0]!.placement).toBeUndefined();

    const changed = edit(view, { kind: "cabinet", id: "c", axis: "widthMm" }, 900);
    const merged = mergeModule(project, "c", changed.measurements);
    expect(merged.measurements.map((entry) => entry.id)).toEqual(["s", "z", "c"]);
    expect(merged.measurements[2]!.dimensions!.widthMm).toBe(900);
    expect(merged.measurements[2]!.placement).toEqual({ wallId: "A", alongMm: null });
    expect(merged.layout).toBe(project.layout);

    expect(mergeModule(project, "c", []).measurements.map((entry) => entry.id)).toEqual(["s", "z"]);
  });

  it("lists modules on the project card only for several cabinets", () => {
    const onOpen = vi.fn();
    const cardClick = vi.fn();
    const project = kitchen();
    render(
      <div onClick={cardClick}>
        <ModuleList project={project} onOpen={onOpen} />
      </div>,
    );
    fireEvent.click(screen.getByText("Moduły (3)"));
    fireEvent.click(screen.getByText("Zmywarka"));
    expect(onOpen).toHaveBeenCalledWith("z");
    expect(cardClick).not.toHaveBeenCalled();
    cleanup();

    project.measurements = project.measurements.slice(0, 1);
    const { container } = render(<ModuleList project={project} onOpen={onOpen} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("Android Chrome and iOS Safari", () => {
  afterEach(() => vi.restoreAllMocks());

  it("picks the recording format the browser supports", () => {
    const android = pickAudioFormat((type) => type.startsWith("audio/webm"));
    expect(android).toEqual({ mimeType: "audio/webm;codecs=opus", extension: "webm" });
    const ios = pickAudioFormat((type) => type === "audio/mp4");
    expect(ios).toEqual({ mimeType: "audio/mp4", extension: "mp4" });
    expect(pickAudioFormat(() => false)).toBeUndefined();
  });

  it("downloads the PDF when sharing is unavailable or fails", async () => {
    const file = new File(["x"], "raport.pdf", { type: "application/pdf" });
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    expect(await shareOrDownload(file)).toBe("downloaded");

    Object.assign(navigator, {
      canShare: () => true,
      share: vi.fn().mockRejectedValue(new DOMException("no", "NotAllowedError")),
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await shareOrDownload(file)).toBe("downloaded");
    expect(click).toHaveBeenCalledTimes(2);
    Object.assign(navigator, { canShare: undefined, share: undefined });
  });
});
