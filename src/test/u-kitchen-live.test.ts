import { describe, expect, it } from "vitest";
import { completeCabinet } from "@/lib/cabinet-defaults";
import { spokenInstallations } from "@/lib/installation-speech";
import { createLayout } from "@/lib/layout";
import { missingDimensions } from "@/lib/layout-checklist";
import { describeInstallation, type Installation } from "@/lib/layout-items";
import { placeFurniture } from "@/lib/layout-placement";
import { buildLayoutScene } from "@/lib/layout-scene";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { guardLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";

const TEXT =
  "Kuchnia w kształcie U, ściana A 3000, ściana B 3600, ściana C 3000, wysokość pomieszczenia 2550. " +
  "Na ścianie A drzwi 800 od 0, włącznik zaraz za drzwiami na 1050. " +
  "Na ścianie B okno 1200 na środku, pod oknem grzejnik 800, gniazdko 230 V na 1100. " +
  "Na ścianie C w rogu pion 250 na 250, dalej słupek 600, zawór gazu na 1600, kratka wentylacyjna na 2300 przy suficie.";

/** Tak odpowiadał model w teście na żywo: X zamiast Z, brak okna i słupka, gaz jako rura. */
const MODEL = toLayoutPatch({
  shape: "U",
  walls: [
    { id: "A", lengthMm: 3000 },
    { id: "B", lengthMm: 3600 },
    { id: "C", lengthMm: 3000 },
  ],
  heightMm: 2550,
  openings: [{ kind: "door", wallId: "A", widthMm: 800, alongMm: 0 }],
  installations: [
    { kind: "switch", wallId: "A", alongMm: 1050, heightMm: null },
    { kind: "radiator", wallId: "B", alongMm: null, widthMm: 800, heightMm: null },
    { kind: "socket", wallId: "B", alongMm: 1100, heightMm: 0 },
    {
      kind: "riser",
      wallId: "C",
      alongMm: 250,
      heightMm: 250,
      sizeHeightMm: 250,
      diameterMm: 110,
    },
    { kind: "pipe", wallId: "C", alongMm: null, heightMm: 1600 },
    { kind: "vent", wallId: "C", alongMm: 2300, heightMm: null },
  ],
  placements: [],
});

function dictate(): MeasurementProject {
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  return mergeVoiceResult(project, null, guardLayoutPatch(MODEL, TEXT), TEXT);
}
const find = (project: MeasurementProject, kind: Installation["kind"]) =>
  project.layout!.installations.find((item) => item.kind === kind)!;

describe("spoken position: 'od' is X, 'na' is Z", () => {
  it("reads heights, sizes, corners and doors from the words", () => {
    const said = spokenInstallations(TEXT);
    expect(said.map((s) => [s.kind, s.wallId, s.alongMm, s.heightMm])).toEqual([
      ["switch", "A", null, 1050],
      ["radiator", "B", null, null],
      ["socket", "B", null, 1100],
      ["riser", "C", null, null],
      ["gas", "C", null, 1600],
      ["vent", "C", null, 2300],
    ]);
    expect(said[0]!.afterDoor).toBe(true);
    expect(said[3]).toMatchObject({ corner: true, sizeMm: [250, 250] });
    expect(said[5]!.nearCeiling).toBe(true);
    expect(spokenInstallations("gniazdko od 400 na wysokości 300")[0]).toMatchObject({
      alongMm: 400,
      heightMm: 300,
    });
  });

  it("gives standard heights when none was said and marks them as assumed", () => {
    const project = mergeVoiceResult(
      createMeasurementProject("Kuchnia", "Test", "k", "furniture"),
      null,
      guardLayoutPatch(
        toLayoutPatch({
          walls: [{ id: "A", lengthMm: 3000 }],
          heightMm: 2550,
          installations: ["switch", "socket", "water", "waste", "gas", "vent", "hood"].map(
            (kind) => ({ kind, wallId: "A", alongMm: null, heightMm: null }),
          ),
        }),
        "ściana A 3000, wysokość 2550",
      ),
    );
    const heights = project.layout!.installations.map((item) => [item.kind, item.heightMm]);
    expect(heights).toEqual([
      ["switch", 1050],
      ["socket", 1100],
      ["water", 550],
      ["waste", 450],
      ["gas", 1400],
      ["vent", 2300],
      ["hood", 2300],
    ]);
    expect(project.layout!.installations.every((item) => item.assumedHeight)).toBe(true);
    const checklist = missingDimensions(project).map((m) => m.text);
    expect(checklist).toContain("Wysokość od podłogi (przyjęto 1050)");
    expect(checklist).toContain("Położenie od lewej (przyjęto 1500)");
  });
});

describe("full U kitchen dictated in one go", () => {
  it("puts every element where it was said", () => {
    const project = dictate();
    const layout = project.layout!;
    // Okno na środku ściany B, na parapecie 900, i grzejnik pod nim.
    expect(layout.openings.find((o) => o.kind === "window")).toMatchObject({
      wallId: "B",
      alongMm: 1200,
      widthMm: 1200,
      bottomMm: 900,
      heightMm: 1400,
    });
    expect(find(project, "radiator")).toMatchObject({
      wallId: "B",
      alongMm: 1400,
      widthMm: 800,
      heightMm: 0,
      sizeHeightMm: 700,
    });
    // Włącznik 150 mm za drzwiami (0–800) na 1050; gniazdko na 1100; kratka pod sufitem.
    expect(find(project, "switch")).toMatchObject({ wallId: "A", alongMm: 950, heightMm: 1050 });
    expect(find(project, "switch").estimated).toBeUndefined();
    expect(find(project, "socket")).toMatchObject({ wallId: "B", heightMm: 1100, estimated: true });
    expect(find(project, "vent")).toMatchObject({ wallId: "C", heightMm: 2300 });
    expect(find(project, "vent").alongMm).not.toBe(2300);
    // Zawór gazu, nie rura.
    expect(find(project, "gas")).toMatchObject({ wallId: "C", heightMm: 1600 });
    expect(layout.installations.some((item) => item.kind === "pipe")).toBe(false);
    expect(missingDimensions(project).map((m) => m.text)).toContain(
      "Położenie od lewej (przyjęto 1800)",
    );
  });

  it("makes the corner riser a full-height 250 × 250 box", () => {
    const riser = find(dictate(), "riser");
    expect(riser).toMatchObject({
      wallId: "C",
      alongMm: 0,
      widthMm: 250,
      protrudeMm: 250,
      heightMm: null,
      diameterMm: null,
    });
    expect(describeInstallation(riser)).toBe("Pion 250 × 250 · ściana C, od 0 · podłoga–sufit");
  });

  it("keeps the column dictated after the riser and stands it right behind it", () => {
    const project = dictate();
    const column = project.measurements.find((item) => item.label === "Słupek")!;
    expect(column.dimensions).toMatchObject({ widthMm: 600, heightMm: 2100 });
    expect(column.placement).toMatchObject({ wallId: "C", alongMm: null });
    const placement = placeFurniture(project, project.layout!);
    expect(placement.placed.find((unit) => unit.unit.id === column.id)).toMatchObject({
      wallId: "C",
      alongMm: 250,
      widthMm: 600,
    });
    expect(
      analyzeRedFlags(project.measurements, project.layout).map((flag) => flag.title),
    ).not.toContain("Pion koliduje z korpusem");
    // Model od mebli z samą szerokością słupka: standardowy słupek, nie zgubiony wiersz.
    expect(completeCabinet("Słupek", { widthMm: 600 })?.dimensions).toEqual({
      heightMm: 2100,
      widthMm: 600,
      depthMm: 560,
    });
  });

  it("draws installations at their height in 3D", () => {
    const project = dictate();
    const scene = buildLayoutScene(project.layout!, placeFurniture(project, project.layout!));
    const at = (kind: Installation["kind"]) =>
      scene.installationPoints.find((p) => p.id === find(project, kind).id)!.at[1];
    expect(at("switch")).toBeCloseTo(1.05);
    expect(at("gas")).toBeCloseTo(1.6);
    // Obudowa pionu od podłogi do sufitu.
    expect(
      scene.prisms.some(
        (prism) => prism.z[0] === 0 && prism.z[1] === 250 && prism.material === "carcass",
      ),
    ).toBe(true);
  });
});

describe("radiator at a corner", () => {
  const cabinet = (id: string, wallId: string, alongMm: number): MeasurementItem => ({
    id,
    label: "Szafka dolna",
    valueMm: 820,
    dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
    placement: { wallId, alongMm },
  });
  const radiator = (wallId: string, alongMm: number): Installation => ({
    id: "grz",
    kind: "radiator",
    wallId,
    alongMm,
    heightMm: 100,
    floorFromWallMm: null,
    protrudeMm: 100,
    widthMm: 600,
    sizeHeightMm: 600,
    diameterMm: null,
    toAlongMm: null,
    toHeightMm: null,
  });
  const flags = (item: MeasurementItem, heater: Installation) => {
    const layout = { ...createLayout("U", [3000, 3600, 3000]), installations: [heater] };
    return analyzeRedFlags([item], layout).map((flag) => flag.title);
  };
  const TITLE = "Kolizja grzejnika z zabudową narożną";

  it("warns when it sits in the depth of the neighbouring wall's cabinets", () => {
    // Szafka na końcu ściany A, grzejnik od 0 na ścianie B.
    expect(flags(cabinet("a", "A", 2400), radiator("B", 0))).toContain(TITLE);
    // Odwrotnie: grzejnik na końcu ściany A, szafka od 0 na ścianie B.
    expect(flags(cabinet("b", "B", 0), radiator("A", 2400))).toContain(TITLE);
  });

  it("is quiet when the radiator is clear of the corner", () => {
    expect(flags(cabinet("a", "A", 2400), radiator("B", 800))).not.toContain(TITLE);
    expect(flags(cabinet("a", "A", 1000), radiator("B", 0))).not.toContain(TITLE);
  });
});
