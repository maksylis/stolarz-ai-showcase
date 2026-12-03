import { describe, expect, it, vi } from "vitest";
import { createLayout } from "@/lib/layout";
import {
  applyLayoutPatch,
  describeLayoutPatch,
  guardLayoutPatch,
  hasLayoutCue,
  LAYOUT_JSON_SCHEMA,
  parseLayoutFallback,
  spokenSign,
  toLayoutPatch,
  type LayoutPatch,
} from "@/lib/layout-voice";
import { furnitureSpec } from "@/lib/furniture-type";
import { missingDimensions } from "@/lib/layout-checklist";
import { describeOpening } from "@/lib/layout-items";
import { placeFurniture } from "@/lib/layout-placement";
import { buildLayoutScene } from "@/lib/layout-scene";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { requestLayoutPatch } from "@/lib/layout-voice-request";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";
import { parseLayoutTranscript } from "@/lib/voice.functions";

vi.mock("@/lib/voice.functions", () => ({
  parseTranscript: vi.fn(),
  parseLayoutTranscript: vi.fn(),
  transcribeAudio: vi.fn(),
}));

const patch = (value: Partial<LayoutPatch>) => toLayoutPatch(value);
const cabinet = (id: string, label: string): MeasurementItem => ({
  id,
  label,
  valueMm: 820,
  dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
});

describe("layout dictation", () => {
  it("has a strict schema where every property is required", () => {
    const check = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      const obj = node as Record<string, unknown>;
      if (obj["type"] === "object" && obj["properties"]) {
        expect(obj["additionalProperties"]).toBe(false);
        expect(obj["required"]).toEqual(Object.keys(obj["properties"] as object));
      }
      Object.values(obj).forEach(check);
    };
    check(LAYOUT_JSON_SCHEMA);
  });

  it("asks the model only when layout words are spoken", () => {
    expect(hasLayoutCue("Kuchnia w kształcie L, ściana A 3600")).toBe(true);
    expect(hasLayoutCue("okno 900 na ścianie B")).toBe(true);
    expect(hasLayoutCue("szafka dolna 820 na 600 na 560")).toBe(false);
    expect(hasLayoutCue("cokół 120")).toBe(false);
  });

  it("builds an L layout with an island from the fallback parser", () => {
    const text =
      "Kuchnia otwarta w kształcie L, ściana A 3600 mm, ściana B 2400 mm, wyspa 2200 na 900 w odstępie 1150, wysokość pomieszczenia 2650";
    const parsed = parseLayoutFallback(text)!;
    expect(parsed.shape).toBe("L");
    expect(parsed.walls).toEqual([
      { id: "A", lengthMm: 3600 },
      { id: "B", lengthMm: 2400 },
    ]);
    expect(parsed.heightMm).toBe(2650);
    expect(parsed.island).toMatchObject({ lengthMm: 2200, depthMm: 900, gapMm: 1150 });

    const { layout } = applyLayoutPatch(null, parsed, []);
    expect(layout!.walls.map((w) => [w.id, w.lengthMm])).toEqual([
      ["A", 3600],
      ["B", 2400],
    ]);
    expect(layout!.heightMm).toBe(2650);
    // Wyspa przy ścianie głównej B, wyśrodkowana; 900 to cały blat. Bez "barku" — pełna zabudowa:
    // korpus pod całym blatem, nawis 20 mm.
    expect(layout!.island).toMatchObject({
      wallId: "B",
      lengthMm: 2200,
      gapMm: 1150,
      alongMm: 100,
      overhangMm: 20,
      kitchenDepthMm: 900 - (20 + 18 + 18 + 20),
    });
    // Z barkiem: korpus jak w ciągu, reszta blatu to nawis barowy na hokery.
    const bar = parseLayoutFallback(`${text}, z barkiem na hokery`)!;
    const withBar = applyLayoutPatch(null, bar, []).layout!.island!;
    expect(withBar.kitchenDepthMm).toBe(560);
    expect(withBar.overhangMm).toBe(900 - (20 + 18 + 560 + 18));
  });

  it("drops numbers the model invented", () => {
    const guarded = guardLayoutPatch(
      patch({
        walls: [
          { id: "A", lengthMm: 3600 },
          { id: "B", lengthMm: 2750 },
        ],
        openings: [{ kind: "window", wallId: "B", widthMm: 900, alongMm: 1234, bottomMm: 850 }],
        deviations: [{ surface: "wall", wallId: "A", valueMm: -8, heightMm: 1200, alongMm: 400 }],
      }),
      "ściana A 3,6 m, okno 90 cm, dół 85 cm, ściana A ucieka 8 mm na wysokości 1200 przy 40 cm",
    );
    expect(guarded.walls).toEqual([{ id: "A", lengthMm: 3600 }]);
    expect(guarded.openings[0]).toMatchObject({ widthMm: 900, alongMm: null, bottomMm: 850 });
    expect(guarded.deviations[0]).toMatchObject({ valueMm: -8, heightMm: 1200, alongMm: 400 });
  });

  it("merges openings, installations, deviations and furniture placement", () => {
    const current = createLayout("L", [3000, 3600]);
    const items = [cabinet("z", "Zlewozmywak"), cabinet("p", "Szafka pod płytę")];
    const first = applyLayoutPatch(
      current,
      patch({
        openings: [
          {
            kind: "window",
            wallId: "B",
            alongMm: 1200,
            widthMm: 900,
            bottomMm: 900,
            sillTopMm: 900,
          },
        ],
        installations: [{ kind: "water", wallId: "B", alongMm: 1500, heightMm: 500 }],
        deviations: [
          { surface: "floor", wallId: "B", alongMm: 2000, floorFromWallMm: 300, valueMm: -6 },
        ],
        placements: [
          { label: "zlewozmywak", wallId: "B", alongMm: 1200, side: null },
          { label: "Szafka pod płytę", wallId: "island", alongMm: null, side: null },
        ],
      }),
      items,
    );
    const layout = first.layout!;
    expect(layout.openings).toHaveLength(1);
    expect(layout.openings[0]).toMatchObject({ kind: "window", wallId: "B", alongMm: 1200 });
    expect(layout.openings[0]!.sill?.topMm).toBe(900);
    expect(layout.installations[0]).toMatchObject({ kind: "water", heightMm: 500 });
    expect(layout.deviations[0]).toMatchObject({ surface: "floor", valueMm: -6 });
    expect(first.measurements[0]!.placement).toEqual({ wallId: "B", alongMm: 1200 });
    expect(first.measurements[1]!.placement).toEqual({
      wallId: "island",
      alongMm: null,
      side: "kitchen",
    });

    // To samo okno podyktowane ponownie (±50 mm) poprawia wpis zamiast dodawać drugi.
    const again = applyLayoutPatch(
      layout,
      patch({ openings: [{ kind: "window", wallId: "B", alongMm: 1220, widthMm: 1000 }] }),
      first.measurements,
    );
    expect(again.layout!.openings).toHaveLength(1);
    expect(again.layout!.openings[0]).toMatchObject({ widthMm: 1000, id: layout.openings[0]!.id });
  });

  it("puts a sill without its height on the window bottom", () => {
    const text =
      "Na ścianie B okno 1200 od lewego narożnika, szerokość 900, dół okna 900, parapet 20 mm wysunięty 40 mm.";
    // Tak odpowiedział model w teście na żywo: grubość i wysunięcie, bez górnej krawędzi.
    const guarded = guardLayoutPatch(
      patch({
        openings: [
          {
            kind: "window",
            wallId: "B",
            alongMm: 1200,
            widthMm: 900,
            heightMm: null,
            bottomMm: 900,
            sillTopMm: null,
            sillThicknessMm: 20,
            sillProjectionMm: 40,
            sillSideOverhangMm: null,
          },
        ],
      }),
      text,
    );
    const { layout } = applyLayoutPatch(createLayout("L", [3600, 2400]), guarded, []);
    const window = layout!.openings[0]!;
    expect(window.sill).toEqual({
      topMm: 900,
      thicknessMm: 20,
      projectionMm: 40,
      sideOverhangMm: 25,
    });
    expect(describeOpening(window)).toContain("parapet 900");
    // Parapet jest też bryłą w widoku 3D.
    const scene = buildLayoutScene(layout!, placeFurniture({ measurements: [] }, layout!));
    const sills = scene.prisms.filter(
      (prism) => prism.material === "counter" && prism.z[0] === -119,
    );
    expect(sills).toHaveLength(1);
    expect(sills[0]!.z[1]).toBe(40);
  });

  it("adds cabinets dictated with the layout but without sizes", () => {
    const text =
      "Zlewozmywak na ścianie B od 1200, szafka pod płytę na wyspie, zmywarka na ścianie B.";
    const guarded = guardLayoutPatch(
      patch({
        // Model w teście na żywo dopisał wyspę z odległością zlewozmywaka — bez jej wymiarów.
        island: {
          wallId: "B",
          alongMm: 1200,
          gapMm: null,
          rotationDeg: null,
          lengthMm: null,
          depthMm: null,
          twoSided: null,
          overhangMm: null,
        },
        placements: [
          { label: "zlewozmywak", wallId: "B", alongMm: 1200, side: null },
          { label: "szafka pod płytę", wallId: "island", alongMm: null, side: null },
          {
            label: "Zmywarka",
            wallId: "B",
            alongMm: null,
            side: null,
            widthMm: 450,
            heightMm: null,
            depthMm: null,
          },
        ],
      }),
      text,
    );
    const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
    project.layout = createLayout("L", [3600, 2400]);
    const result = mergeVoiceResult(project, null, guarded);
    const rows = result.measurements.map((item) => [item.label, item.dimensions, item.placement]);
    expect(rows).toEqual([
      [
        "Zlewozmywak",
        { heightMm: 820, widthMm: 800, depthMm: 560 },
        { wallId: "B", alongMm: 1200 },
      ],
      [
        "Szafka pod płytę",
        { heightMm: 820, widthMm: 800, depthMm: 560 },
        { wallId: "island", alongMm: null, side: "kitchen" },
      ],
      // 450 nie padło w nagraniu — strażnik je odrzucił, zostaje szerokość domyślna.
      ["Zmywarka", { heightMm: 820, widthMm: 600, depthMm: 560 }, { wallId: "B", alongMm: null }],
    ]);
    // Wyspa powstała dla szafki, wyśrodkowana — nie "od 1200" zlewozmywaka.
    expect(result.layout!.island!.alongMm).toBe(
      Math.round((2400 - result.layout!.island!.lengthMm) / 2),
    );
    expect(furnitureSpec("Szafka pod płytę").type).toBe("kitchen-base");
    const checklist = missingDimensions(result).map((item) => `${item.text} — ${item.where}`);
    expect(checklist).toContain("Wymiary przyjęte domyślnie (800 × 820) — potwierdź — Zlewozmywak");
    expect(checklist).toContain("Głębokość (przyjęta domyślna) — Szafka pod płytę");
  });

  it("matches a dictated cabinet that already has sizes instead of adding it twice", () => {
    const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
    project.layout = createLayout("L", [3600, 2400]);
    project.measurements = [cabinet("z", "Zlewozmywak")];
    const result = mergeVoiceResult(
      project,
      null,
      patch({ placements: [{ label: "zlewozmywak", wallId: "B", alongMm: null, side: null }] }),
    );
    expect(result.measurements).toHaveLength(1);
    expect(result.measurements[0]!.placement).toEqual({ wallId: "B", alongMm: null });
    expect(result.measurements[0]!.assumedSize).toBeUndefined();
  });

  it("takes the deviation sign from the spoken words", () => {
    const run = (text: string, valueMm: number, surface: "wall" | "floor" = "wall") =>
      guardLayoutPatch(
        patch({
          deviations: [
            { surface, wallId: "A", alongMm: 400, heightMm: 2200, floorFromWallMm: null, valueMm },
          ],
        }),
        text,
      ).deviations[0]!.valueMm;
    // Model w teście na żywo zwrócił +8 dla "ucieka".
    expect(run("Ściana A ucieka 8 mm na wysokości 2200, 400 od lewej.", 8)).toBe(-8);
    expect(run("Ściana A cofnięta o 8 mm na wysokości 2200, 400 od lewej", 8)).toBe(-8);
    expect(run("ściana A wklęsła 8 mm, wysokość 2200, 400 od lewej", 8)).toBe(-8);
    expect(run("Ściana A wystaje 8 mm na wysokości 2200, 400 od lewej", -8)).toBe(8);
    expect(run("wybrzuszenie 8 mm na ścianie A, 2200 wysokości, 400 od lewej", -8)).toBe(8);
    expect(run("podłoga przy ścianie A spadek 6 mm, 400 od lewej", 6, "floor")).toBe(-6);
    // Bez słów kierunku zostaje znak od modelu.
    expect(run("ściana A 8 mm na wysokości 2200, 400 od lewej", -8)).toBe(-8);
    expect(spokenSign("ucieka 1 cm", 10)).toBe(-1);
  });

  it("keeps the saved shape unless a shape was spoken", () => {
    const shapeOf = (shape: LayoutPatch["shape"], text: string) =>
      guardLayoutPatch(patch({ shape }), text).shape;
    for (const text of [
      "Na ścianie B okno 1200 od lewego narożnika, szerokość 900",
      "Zlewozmywak na ścianie B, szafka pod płytę na wyspie",
      "Kuchnia otwarta, drzwi zamknięte, szafka zamknięta",
      "dodaj gniazdko w ścianie A na wysokości 1100",
    ]) {
      for (const shape of ["line", "L", "U", "closed"] as const) {
        expect(shapeOf(shape, text), `${shape}: ${text}`).toBeNull();
      }
    }
    expect(shapeOf("L", "Kuchnia otwarta w kształcie L, ściana A 3600")).toBe("L");
    expect(shapeOf("L", "układ litery L")).toBe("L");
    expect(shapeOf("U", "kuchnia w kształcie U")).toBe("U");
    expect(shapeOf("closed", "kuchnia zamknięta, ściana A 3000")).toBe("closed");
    expect(shapeOf("closed", "zamknięte pomieszczenie")).toBe("closed");
    expect(shapeOf("line", "aneks na jednej ścianie 2400")).toBe("line");

    // Zapisany układ L zostaje, gdy model dopisze "zamknięty".
    const current = createLayout("L", [3600, 2400]);
    const guarded = guardLayoutPatch(
      patch({
        shape: "closed",
        openings: [{ kind: "window", wallId: "B", alongMm: 600, widthMm: 900 }],
      }),
      "okno na ścianie B od 600, szerokość 900",
    );
    expect(describeLayoutPatch(guarded).join()).not.toContain("Układ");
    expect(applyLayoutPatch(current, guarded, []).layout!.walls.map((w) => w.id)).toEqual([
      "A",
      "B",
    ]);
  });

  it("describes changes for the confirmation list", () => {
    const lines = describeLayoutPatch(
      patch({
        shape: "L",
        walls: [{ id: "A", lengthMm: 3600 }],
        island: {
          wallId: null,
          alongMm: null,
          gapMm: 1100,
          rotationDeg: 90,
          lengthMm: 2200,
          depthMm: 900,
          twoSided: null,
          overhangMm: null,
        },
      }),
    );
    expect(lines).toEqual([
      "Układ: L",
      "Ściany: A 3600 mm",
      "Wyspa 2200 × 900, przejście 1100, prostopadle",
    ]);
  });

  it("saves the layout into the project and keeps furniture rows", async () => {
    const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
    project.measurements = [cabinet("z", "Zlewozmywak")];
    const wallRow: MeasurementItem = { id: "sciana-a", label: "Ściana A", valueMm: 3600 };
    const result = mergeVoiceResult(
      project,
      [...project.measurements, wallRow],
      parseLayoutFallback("kształt L, ściana A 3600, ściana B 2400"),
    );
    expect(result.layout!.walls.map((w) => w.lengthMm)).toEqual([3600, 2400]);
    expect(result.measurements.map((item) => item.id)).toEqual(["z"]);

    // Usługa niedostępna: zostaje prosty parser.
    vi.mocked(parseLayoutTranscript).mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fallback = await requestLayoutPatch("ściana A 3000, ściana B 2000", project);
    expect(fallback!.walls).toHaveLength(2);
    expect(await requestLayoutPatch("szafka 600 na 820", project)).toBeNull();
  });
});
