import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LayoutItemsEditor } from "@/components/layout/LayoutItemsEditor";
import { layoutData, WallView } from "@/components/layout/LayoutViews";
import { WallElevation } from "@/components/layout/WallElevation";
import { detectRuns, splitRun } from "@/lib/cabinet-run";
import { spokenInstallations } from "@/lib/installation-speech";
import { createLayout } from "@/lib/layout";
import type { Installation, InstallationKind } from "@/lib/layout-items";
import { placeFurniture } from "@/lib/layout-placement";
import { buildLayoutScene } from "@/lib/layout-scene";
import { guardLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import { planVoiceResult } from "@/lib/layout-voice-apply";
import {
  analyzeRedFlags,
  createMeasurementProject,
  flagSeverityFor,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";

export const L_KITCHEN =
  "Kuchnia w kształcie L, wysokość pomieszczenia 2600. Ściana A ma 3200, ściana B ma 2400. " +
  "Na ścianie A od lewej: słupek 600 wysoki na 2100, potem szafka dolna 600, potem szafka dolna 800, " +
  "potem szafka dolna 600, a dalej w narożniku szafka dolna 600. " +
  "Nad szafkami dolnymi od 600 do 2600 ciąg szafek wiszących. " +
  "Instalacje na ścianie A: gniazdko 400 V na 900 od lewej i na wysokości 400, kratka wentylacyjna na 900 " +
  "od lewej i na wysokości 2200, dwa gniazdka 230 V na 1500 i 2100 od lewej na wysokości 1100. " +
  "Na ścianie B: okno na 900 od lewej o szerokości 1200 i wysokości 1400, parapet na 900. " +
  "Pod oknem od 600 do końca ściany ciąg szafek dolnych w równych szerokościach. " +
  "Instalacje na ścianie B: woda i kanalizacja na 1500 od lewej na wysokości 550, gniazdko 230 V pod " +
  "zmywarkę na 900 od lewej na wysokości 400.";

const cabinet = (id: string, label: string, [h, w, d]: number[]): MeasurementItem => ({
  id,
  label,
  valueMm: h!,
  dimensions: { heightMm: h!, widthMm: w!, depthMm: d! },
});

/** Model od mebli: lista z nagrania plus szafka zrobiona ze zdania o ciągu pod oknem. */
const ITEMS = [
  cabinet("m-s", "Słupek", [2100, 600, 560]),
  cabinet("m-1", "Szafka dolna", [820, 600, 560]),
  cabinet("m-2", "Szafka dolna", [820, 800, 560]),
  cabinet("m-3", "Szafka dolna", [820, 600, 560]),
  cabinet("m-4", "Szafka dolna", [820, 600, 560]),
  cabinet("m-5", "Szafka dolna", [820, 600, 560]),
];

/** Model od układu: jedno gniazdko z dwóch, szafki ciągów jako zwykłe ustawienia. */
const PATCH = toLayoutPatch({
  shape: "L",
  walls: [
    { id: "A", lengthMm: 3200 },
    { id: "B", lengthMm: 2400 },
  ],
  heightMm: 2600,
  openings: [
    {
      kind: "window",
      wallId: "B",
      alongMm: 900,
      widthMm: 1200,
      heightMm: 1400,
      bottomMm: null,
      sillTopMm: 900,
    },
  ],
  installations: [
    { kind: "socket400", wallId: "A", alongMm: 900, heightMm: 400 },
    { kind: "vent", wallId: "A", alongMm: 900, heightMm: 2200 },
    { kind: "socket", wallId: "A", alongMm: 1500, heightMm: 1100 },
    { kind: "water", wallId: "B", alongMm: 1500, heightMm: 550 },
    { kind: "waste", wallId: "B", alongMm: 1500, heightMm: 550 },
    { kind: "socket", wallId: "B", alongMm: 900, heightMm: 400 },
  ],
  placements: [
    { label: "Słupek", wallId: "A", alongMm: 0, side: null },
    { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
    { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
    { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
    { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
    { label: "Szafka dolna", wallId: "B", alongMm: 600, side: null },
    { label: "Szafki wiszące", wallId: "A", alongMm: 600, side: null },
  ],
});

export function dictateLKitchen(): { project: MeasurementProject; run: string | null } {
  const project = createMeasurementProject("Kuchnia L", "Test", "k", "furniture");
  return planVoiceResult(project, ITEMS, guardLayoutPatch(PATCH, L_KITCHEN), L_KITCHEN);
}

const rows = (project: MeasurementProject, wallId: string, level: "floor" | "upper") =>
  placeFurniture(project, project.layout!)
    .placed.filter((unit) => unit.wallId === wallId && unit.level === level)
    .sort((a, b) => a.alongMm - b.alongMm)
    .map((unit) => [unit.unit.label, unit.alongMm, unit.widthMm, unit.topMm - unit.bottomMm]);

describe("L kitchen dictated in one go", () => {
  it("builds wall A: column, four base cabinets and 4 × 500 upper cabinets from 600 to 2600", () => {
    const { project, run } = dictateLKitchen();
    expect(rows(project, "A", "floor")).toEqual([
      ["Słupek", 0, 600, 2100],
      ["Szafka dolna", 600, 600, 820],
      ["Szafka dolna", 1200, 800, 820],
      ["Szafka dolna", 2000, 600, 820],
      ["Szafka dolna", 2600, 600, 820],
    ]);
    expect(rows(project, "A", "upper")).toEqual([
      ["Szafka wisząca", 600, 500, 720],
      ["Szafka wisząca", 1100, 500, 720],
      ["Szafka wisząca", 1600, 500, 720],
      ["Szafka wisząca", 2100, 500, 720],
    ]);
    expect(run).toContain("Ciąg na ścianie A (wiszące): 600–2600 mm: 4 × 500 mm");
  });

  it("builds wall B: window with a sill at 900 and equal base cabinets from 600 to the end", () => {
    const { project, run } = dictateLKitchen();
    expect(project.layout!.openings[0]).toMatchObject({
      wallId: "B",
      alongMm: 900,
      widthMm: 1200,
      heightMm: 1400,
      bottomMm: 900,
      sill: { topMm: 900 },
    });
    expect(rows(project, "B", "floor")).toEqual([
      ["Szafka dolna", 600, 900, 820],
      ["Szafka dolna", 1500, 900, 820],
    ]);
    expect(run).toContain("Ciąg na ścianie B (dolne): 600–2400 mm: 2 × 900 mm");
    // Szafka, którą model zrobił ze zdania o ciągu, nie zostaje obok ciągu.
    expect(project.measurements.filter((item) => item.label === "Szafka dolna")).toHaveLength(6);
  });

  it("puts every installation at its X and Z, both sockets included", () => {
    const { project } = dictateLKitchen();
    const points = project.layout!.installations.map((item) => [
      item.wallId,
      item.kind,
      item.alongMm,
      item.heightMm,
    ]);
    expect(points).toEqual(
      expect.arrayContaining([
        ["A", "socket400", 900, 400],
        ["A", "vent", 900, 2200],
        ["A", "socket", 1500, 1100],
        ["A", "socket", 2100, 1100],
        ["B", "water", 1500, 550],
        ["B", "waste", 1500, 550],
        ["B", "socket", 900, 400],
      ]),
    );
    expect(points).toHaveLength(7);
  });

  it("draws the upper run in 3D", () => {
    const { project } = dictateLKitchen();
    const scene = buildLayoutScene(project.layout!, placeFurniture(project, project.layout!));
    const uppers = project.measurements.filter((item) => item.label === "Szafka wisząca");
    expect(uppers.every((item) => scene.prisms.some((prism) => prism.group === item.id))).toBe(
      true,
    );
  });

  it("reports that the corner cabinet at the end of wall A will not open", () => {
    const { project } = dictateLKitchen();
    const flag = analyzeRedFlags(project.measurements, project.layout).find(
      (item) => item.title === "Front szafki w narożniku się nie otworzy",
    )!;
    expect(flag.severity).toBe("critical");
    // Dotyczy ostatniej szafki ściany A (2600–3200), nie szafki z B.
    const corner = placeFurniture(project, project.layout!).placed.find(
      (unit) => unit.wallId === "A" && unit.alongMm === 2600,
    )!;
    expect(flag.elementId).toBe(corner.unit.id);
    expect(flag.description).toContain("zostaje 22 mm");
    expect(flag.description).toContain("szafkę jednodrzwiową");
  });

  it("flags low sockets as a yellow warning with appliance advice", () => {
    const { project } = dictateLKitchen();
    const warnings = analyzeRedFlags(project.measurements, project.layout);
    const low = warnings.filter((flag) => flag.title === "Gniazdko poniżej 450 mm");
    expect(low).toHaveLength(2);
    expect(low.every((flag) => flag.severity === "warning")).toBe(true);
    const power = low.find((flag) => flag.description.startsWith("Gniazdko 400 V"))!;
    expect(power.description).toContain("wycięcie w plecach korpusu");
    const plain = low.find((flag) => flag.description.startsWith("Gniazdko 230 V"))!;
    expect(plain.description).toContain("sąsiedniej szafki zlewozmywakowej");
    expect(plain.description).toContain("poniżej 100 mm");
    const ids = project.layout!.installations.filter((item) => item.heightMm === 400);
    expect(ids.map((item) => flagSeverityFor(item.id, warnings))).toEqual(["warning", "warning"]);
  });

  it("keeps water and waste labels on wall B apart (one above, one below the dot)", () => {
    const { project } = dictateLKitchen();
    render(<WallElevation layout={project.layout!} wallId="B" />);
    const label = (kind: string) =>
      Number(document.querySelector(`[data-installation="${kind}"] text`)!.getAttribute("y"));
    // Tekst 7 px: odstęp linii bazowych co najmniej 12 px — etykiety się nie stykają.
    expect(Math.abs(label("water") - label("waste"))).toBeGreaterThanOrEqual(12);
    cleanup();
  });

  it("draws the window and radiator on wall B behind the cabinets, with the hidden part dashed", () => {
    const { project } = dictateLKitchen();
    const data = layoutData(project)!;
    render(<WallView data={data} wallId="B" />);
    const furniture = document.querySelector("[data-wall-furniture]")!;
    for (const body of document.querySelectorAll(
      '[data-opening-body="window"], [data-installation-body="radiator"]',
    )) {
      // Kształt przed meblami w dokumencie = mebel jest narysowany na nim.
      expect(
        body.compareDocumentPosition(furniture) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    const hidden = document.querySelector("[data-hidden-outline]")!;
    expect(
      furniture.compareDocumentPosition(hidden) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(hidden.querySelectorAll("g rect").length).toBeGreaterThanOrEqual(2);
    // Opisy zostają na wierzchu.
    expect(document.querySelector('[data-opening="window"]')!.textContent).toContain("Okno");
    cleanup();
  });

  it("has no point collision for water + waste under the sink", () => {
    const { project } = dictateLKitchen();
    const titles = analyzeRedFlags(project.measurements, project.layout).map((flag) => flag.title);
    expect(titles).not.toContain("Kolizja punktów instalacyjnych");
    expect(titles).not.toContain("Szafki nachodzą na siebie");
  });
});

describe("speech details", () => {
  it("reads several X positions of one kind in a single phrase", () => {
    const said = spokenInstallations(
      "dwa gniazdka 230 V na 1500 i 2100 od lewej na wysokości 1100",
    );
    expect(said.map((s) => [s.kind, s.alongMm, s.heightMm])).toEqual([
      ["socket", 1500, 1100],
      ["socket", 2100, 1100],
    ]);
  });

  it("shares one position between 'woda i kanalizacja'", () => {
    const said = spokenInstallations("woda i kanalizacja na 1500 od lewej na wysokości 550");
    expect(said.map((s) => [s.kind, s.alongMm, s.heightMm])).toEqual([
      ["water", 1500, 550],
      ["waste", 1500, 550],
    ]);
  });

  it("finds both runs with their walls and ranges", () => {
    const runs = detectRuns(L_KITCHEN);
    expect(
      runs.map((r) => [r.wallId, r.lower, r.upper, r.fromMm, r.toMm, r.equal, r.widthMm]),
    ).toEqual([
      ["A", false, true, 600, 2600, false, null],
      ["B", true, false, 600, null, true, null],
    ]);
  });

  it("splits upper runs into ~500–600 mm modules", () => {
    const upper = { min: 400, max: 600, ideal: 600 };
    expect(splitRun(2000, null, true, upper)).toEqual([500, 500, 500, 500]);
    expect(splitRun(1800, null, true, upper)).toEqual([600, 600, 600]);
  });
});

describe("audit dots on the 'Okna, drzwi i instalacje' list", () => {
  afterEach(cleanup);

  const point = (id: string, kind: InstallationKind, alongMm: number, heightMm: number) =>
    ({
      id,
      kind,
      wallId: "A",
      alongMm,
      heightMm,
      floorFromWallMm: null,
      protrudeMm: null,
      widthMm: null,
      sizeHeightMm: null,
      diameterMm: null,
      toAlongMm: null,
      toHeightMm: null,
    }) satisfies Installation;

  it("marks the items a warning is about, and only them", () => {
    const layout = {
      ...createLayout("L", [3200, 2400]),
      heightMm: 2600,
      installations: [
        point("woda", "water", 1500, 550),
        point("kan", "waste", 1500, 550),
        point("gn", "socket", 1520, 560),
        point("gaz", "gas", 2500, 1400),
      ],
    };
    const warnings = analyzeRedFlags([], layout);
    // Gniazdko w miejscu wody i kanalizacji — kolizja; para woda + kanalizacja sama w sobie nie.
    expect(flagSeverityFor("gn", warnings)).toBe("warning");
    expect(flagSeverityFor("gaz", warnings)).toBeNull();
    expect(
      warnings.filter(
        (flag) =>
          flag.relatedIds?.includes("woda") &&
          flag.relatedIds.includes("kan") &&
          flag.relatedIds.length === 2,
      ),
    ).toEqual([]);

    render(
      <LayoutItemsEditor
        layout={layout}
        warnings={warnings}
        onClose={() => {}}
        onSave={() => true}
      />,
    );
    const list = screen.getByRole("list", { name: "Elementy na ścianach" });
    const flagged = [...list.querySelectorAll("li")].map((li) => li.getAttribute("data-flag"));
    expect(flagged).toEqual(["warning", "warning", "warning", null]);
    expect(screen.getAllByRole("img", { name: "Ostrzeżenie w audycie" })).toHaveLength(3);
  });

  it("uses the critical colour when any of the item's warnings is critical", () => {
    const warnings = [
      {
        id: "a",
        severity: "warning" as const,
        title: "",
        description: "",
        elementId: "x",
        elementLabel: "",
        valueMm: 0,
        relatedIds: ["p"],
      },
      {
        id: "b",
        severity: "critical" as const,
        title: "",
        description: "",
        elementId: "x",
        elementLabel: "",
        valueMm: 0,
        relatedIds: ["p"],
      },
    ];
    expect(flagSeverityFor("p", warnings)).toBe("critical");
  });
});
