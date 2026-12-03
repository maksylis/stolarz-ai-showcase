import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { layoutData, LayoutPlanView } from "@/components/layout/LayoutViews";
import { createLayout } from "@/lib/layout";
import type { Installation, InstallationKind, Opening } from "@/lib/layout-items";
import { placeFurniture } from "@/lib/layout-placement";
import { applyLayoutPatch, guardLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import { mergeVoiceResult, withColumnHeights } from "@/lib/layout-voice-apply";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";
import { spokenInstallations } from "@/lib/installation-speech";

const empty = () => createMeasurementProject("Kuchnia", "Test", "k", "furniture");
const install = (
  kind: InstallationKind,
  wallId: string,
  alongMm: number,
  extra: Partial<Installation> = {},
): Installation => ({
  id: `${kind}-${wallId}-${alongMm}`,
  kind,
  wallId,
  alongMm,
  heightMm: null,
  floorFromWallMm: null,
  protrudeMm: null,
  widthMm: null,
  sizeHeightMm: null,
  diameterMm: null,
  toAlongMm: null,
  toHeightMm: null,
  ...extra,
});
const titles = (project: MeasurementProject) =>
  analyzeRedFlags(project.measurements, project.layout).map((flag) => flag.title);

const TEXT =
  "Kuchnia w kształcie U, ściana A 3000, ściana B 3600, ściana C 3000, wysokość pomieszczenia 2550. " +
  "Na ścianie C w rogu pion 250 na 250, dalej słupek 600, kanalizacja na 450, woda na 550, " +
  "zawór gazu na 1600, kratka wentylacyjna na 1500 od lewego końca i na wysokości 2300.";

/** Model od układu dopisał instalacje jako "meble", słupkowi dał wysokość szafki i te same X. */
const MODEL = toLayoutPatch({
  shape: "U",
  walls: [
    { id: "A", lengthMm: 3000 },
    { id: "B", lengthMm: 3600 },
    { id: "C", lengthMm: 3000 },
  ],
  heightMm: 2550,
  installations: [
    { kind: "riser", wallId: "C", alongMm: 0, widthMm: 250, protrudeMm: 250 },
    { kind: "waste", wallId: "C", alongMm: 1500, heightMm: 450 },
    { kind: "water", wallId: "C", alongMm: 1500, heightMm: 550 },
    { kind: "gas", wallId: "C", alongMm: 1500, heightMm: 1600 },
    // Z = 2300 trafiło do X (i wypycha kratkę poza ścianę 3000).
    { kind: "vent", wallId: "C", alongMm: 2300, heightMm: null, widthMm: 900 },
  ],
  placements: [
    { label: "Słupek", wallId: "C", alongMm: null, side: null, widthMm: 600, heightMm: 720 },
    { label: "Kanalizacja", wallId: "C", alongMm: 450, side: null },
    { label: "Woda", wallId: "C", alongMm: 550, side: null },
    { label: "Zawór gazu", wallId: "C", alongMm: 1600, side: null },
    { label: "Kratka wentylacyjna", wallId: "C", alongMm: 1500, side: null },
  ],
});
const dictate = () => mergeVoiceResult(empty(), null, guardLayoutPatch(MODEL, TEXT), TEXT);

describe("wall C with only a riser, a column and installation points", () => {
  it("creates just the column — 2100 mm high, standing right behind the riser", () => {
    const project = dictate();
    expect(project.measurements.map((item) => item.label)).toEqual(["Słupek"]);
    const column = project.measurements[0]!;
    expect(column.dimensions).toMatchObject({ widthMm: 600, heightMm: 2100 });
    expect(column.placement).toMatchObject({ wallId: "C", alongMm: null });
    const placed = placeFurniture(project, project.layout!).placed;
    expect(placed.map((unit) => [unit.wallId, unit.alongMm, unit.widthMm])).toEqual([
      ["C", 250, 600],
    ]);
  });

  it("puts the vent at 1500 from the left and 2300 high, inside the wall", () => {
    const vent = dictate().layout!.installations.find((item) => item.kind === "vent")!;
    expect(vent).toMatchObject({ wallId: "C", alongMm: 1500, heightMm: 2300 });
    expect(vent.alongMm + (vent.widthMm ?? 400)).toBeLessThanOrEqual(3000);
    const said = spokenInstallations(TEXT).find((item) => item.kind === "vent")!;
    expect(said).toMatchObject({ alongMm: 1500, heightMm: 2300 });
  });

  it("keeps a column height that was said and replaces an unspoken one", () => {
    const item = (heightMm: number): MeasurementItem => ({
      id: "s",
      label: "Słupek",
      valueMm: heightMm,
      dimensions: { heightMm, widthMm: 600, depthMm: 560 },
    });
    const none = new Set<string>();
    expect(
      withColumnHeights([item(720)], none, "dalej słupek 600", 2550)[0]!.dimensions,
    ).toMatchObject({ heightMm: 2100 });
    expect(
      withColumnHeights([item(720)], none, "słupek 600 na 720", 2550)[0]!.dimensions,
    ).toMatchObject({ heightMm: 720 });
    // Niski sufit: sufit − 450.
    expect(withColumnHeights([item(720)], none, "słupek 600", 2400)[0]!.dimensions).toMatchObject({
      heightMm: 1950,
    });
  });

  it("never lets two cabinets of one wall overlap along X", () => {
    const guarded = guardLayoutPatch(
      toLayoutPatch({
        placements: [
          { label: "Szafka dolna", wallId: "A", alongMm: 0, side: null, widthMm: 600 },
          { label: "Szafka dolna zlewowa", wallId: "A", alongMm: 300, side: null, widthMm: 800 },
        ],
      }),
      "szafka dolna 600 od 0, szafka dolna zlewowa 800 od 300",
    );
    const { layout, measurements } = applyLayoutPatch(createLayout("line", [3000]), guarded, []);
    const project: MeasurementProject = { ...empty(), layout: layout!, measurements };
    expect(measurements.map((item) => item.placement!.alongMm)).toEqual([0, null]);
    const placed = placeFurniture(project, layout!).placed;
    expect(placed.map((unit) => unit.alongMm)).toEqual([0, 600]);
    expect(titles(project)).not.toContain("Szafki nachodzą na siebie");
  });
});

describe("audit of installation points", () => {
  const withInstallations = (installations: Installation[]) => {
    const project = empty();
    project.layout = { ...createLayout("U", [3000, 3600, 3000]), installations };
    return project;
  };

  it("lets water, gas and waste stand one above another in a single line", () => {
    const project = withInstallations([
      install("water", "C", 1500, { heightMm: 550 }),
      install("gas", "C", 1500, { heightMm: 1600 }),
      install("waste", "C", 1500, { heightMm: 2000 }),
    ]);
    expect(titles(project)).not.toContain("Kolizja punktów instalacyjnych");
    expect(titles(project)).not.toContain("Szafki nachodzą na siebie");
  });

  it("flags two points in the same place on the elevation", () => {
    const project = withInstallations([
      install("water", "C", 1500, { heightMm: 550 }),
      install("gas", "C", 1530, { heightMm: 580 }),
    ]);
    expect(titles(project)).toContain("Kolizja punktów instalacyjnych");
  });

  it("names the real positions of both points", () => {
    const project = withInstallations([
      install("switch", "A", 1050, { heightMm: 1050 }),
      install("socket", "A", 1100, { heightMm: 1100 }),
    ]);
    const flag = analyzeRedFlags(project.measurements, project.layout).find(
      (item) => item.title === "Kolizja punktów instalacyjnych",
    )!;
    expect(flag.description).toContain("od 1050 i 1100 mm, wysokość 1050 i 1100 mm");
    expect(flag.description).not.toContain("1500");
  });

  it("does not take legacy cabinet rows named after installations for cabinet overlaps", () => {
    const row = (id: string, label: string, alongMm: number): MeasurementItem => ({
      id,
      label,
      valueMm: 820,
      dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
      placement: { wallId: "C", alongMm },
    });
    const project = withInstallations([]);
    project.measurements = [row("a", "Woda", 100), row("b", "Gaz", 300)];
    expect(titles(project)).not.toContain("Szafki nachodzą na siebie");
  });
});

describe("front opening next to a radiator or a deep sill in the corner", () => {
  const OPEN = "Kolizja otwierania frontu z grzejnikiem w narożniku";
  const cabinetAtEnd = (): MeasurementItem => ({
    id: "naroze",
    label: "Szafka dolna",
    valueMm: 820,
    dimensions: { heightMm: 820, widthMm: 600, depthMm: 600 },
    placement: { wallId: "A", alongMm: 2400 },
  });
  const flags = (extra: Partial<ReturnType<typeof createLayout>>) => {
    const project = empty();
    // U: ściana A (3000) kończy się narożnikiem ze ścianą B.
    project.layout = { ...createLayout("U", [3000, 3600, 3000]), ...extra };
    project.measurements = [cabinetAtEnd()];
    return analyzeRedFlags(project.measurements, project.layout);
  };
  const radiator = (alongMm: number) => [
    install("radiator", "B", alongMm, { widthMm: 600, sizeHeightMm: 600, heightMm: 100 }),
  ];

  it("warns when the radiator starts within depth + 100 mm of the corner", () => {
    // Szafka 600 mm głębokości + front 18 = 618; grzejnik 650 mm od narożnika: już nie koliduje,
    // ale front (strefa 700 mm) nie otworzy się w pełni.
    const found = flags({ installations: radiator(650) });
    const warning = found.find((flag) => flag.title === OPEN)!;
    expect(warning.description).toContain("blendę dystansową (min. 50–100 mm)");
    expect(warning.description).toContain("zmień stronę zawiasów");
    expect(found.map((flag) => flag.title)).not.toContain("Kolizja grzejnika z zabudową narożną");
  });

  it("reports a plain collision when the radiator is inside the cabinet depth", () => {
    const titles = flags({ installations: radiator(300) }).map((flag) => flag.title);
    expect(titles).toContain("Kolizja grzejnika z zabudową narożną");
    expect(titles).not.toContain(OPEN);
  });

  it("also catches a radiator 700 mm from the corner (depth 600 + 150 mm margin)", () => {
    expect(flags({ installations: radiator(700) }).map((flag) => flag.title)).toContain(OPEN);
  });

  it("is quiet when the radiator is 750 mm or more from the corner", () => {
    const titles = flags({ installations: radiator(750) }).map((flag) => flag.title);
    expect(titles).not.toContain(OPEN);
    expect(titles).not.toContain("Kolizja grzejnika z zabudową narożną");
  });

  it("also warns for a deep sill low enough to meet the cabinet", () => {
    const window: Opening = {
      id: "okno",
      kind: "window",
      wallId: "B",
      alongMm: 650,
      widthMm: 1000,
      heightMm: 1200,
      bottomMm: 800,
      hinge: "left",
      opensInward: true,
      frameMm: 0,
      sill: { topMm: 820, thicknessMm: 20, projectionMm: 150, sideOverhangMm: 0 },
      revealMm: null,
      counterInNiche: false,
    };
    const found = flags({ openings: [window] }).map((flag) => flag.title);
    expect(found).toContain("Kolizja otwierania frontu z parapetem w narożniku");
  });
});

describe("door at 0–900 and cabinets from 900", () => {
  const door = (hinge: "left" | "right"): Opening => ({
    id: "drzwi",
    kind: "door",
    wallId: "A",
    alongMm: 0,
    widthMm: 900,
    heightMm: 2000,
    bottomMm: 0,
    hinge,
    opensInward: true,
    frameMm: 0,
    sill: null,
    revealMm: null,
    counterInNiche: false,
  });
  const cabinet = (
    id: string,
    label: string,
    alongMm: number,
    mount?: number,
  ): MeasurementItem => ({
    id,
    label,
    valueMm: 720,
    dimensions: { heightMm: 720, widthMm: 600, depthMm: 560 },
    placement: { wallId: "A", alongMm },
    ...(mount === undefined ? {} : { mountHeightMm: mount }),
  });
  const flags = (hinge: "left" | "right", items: MeasurementItem[]) => {
    const project = empty();
    project.layout = { ...createLayout("L", [3600, 3000]), openings: [door(hinge)] };
    project.measurements = items;
    return titles(project);
  };
  const DOOR = ["Szafka zasłania drzwi", "Kolizja ze skrzydłem drzwi"];

  it("is not a collision when the cabinets start exactly at 900", () => {
    for (const hinge of ["left", "right"] as const) {
      const found = flags(hinge, [
        cabinet("d", "Szafka dolna", 900),
        cabinet("w", "Szafka wisząca", 900),
      ]);
      expect(found.filter((title) => DOOR.includes(title))).toEqual([]);
    }
  });

  it("is a collision when the cabinet starts inside the door", () => {
    expect(flags("left", [cabinet("d", "Szafka dolna", 700)])).toContain("Szafka zasłania drzwi");
  });

  it("ignores an upper cabinet hung above the door leaf", () => {
    const found = flags("left", [cabinet("w", "Szafka wisząca", 100, 2050)]);
    expect(found.filter((title) => DOOR.includes(title))).toEqual([]);
  });
});

describe("plan labels on vertical walls", () => {
  afterEach(cleanup);

  it("stack in a column at least 16 units apart", () => {
    const project = empty();
    const at = (wallId: string, kind: InstallationKind, alongMm: number, heightMm: number) =>
      install(kind, wallId, alongMm, { heightMm });
    project.layout = {
      ...createLayout("U", [3000, 3600, 3000]),
      installations: [
        at("A", "switch", 950, 1050),
        at("A", "socket", 1100, 1100),
        at("C", "waste", 1500, 450),
        at("C", "water", 1500, 550),
        at("C", "gas", 1500, 1600),
        { ...at("C", "vent", 1500, 2300), widthMm: 300, sizeHeightMm: 150 },
      ],
    };
    const { container } = render(<LayoutPlanView data={layoutData(project)!} />);
    const groups = [...container.querySelectorAll("[data-installation]")];
    const wallLabels = (kinds: string[]) =>
      groups
        .filter((group) => kinds.includes(group.getAttribute("data-installation")!))
        .map((group) => {
          const text = group.querySelector("text")!;
          return [Number(text.getAttribute("x")), Number(text.getAttribute("y"))] as const;
        });
    for (const labels of [
      wallLabels(["switch", "socket"]),
      wallLabels(["waste", "water", "gas", "vent"]),
    ]) {
      const sorted = [...labels].sort((a, b) => a[1] - b[1]);
      const gaps = sorted.slice(1).map((label, i) => label[1] - sorted[i]![1]);
      // Pionowa ściana: opisy w jednej kolumnie; pozioma: osobne rzędy — nigdy w jednym miejscu.
      const horizontal = new Set(labels.map((label) => Math.round(label[1]))).size > 1;
      if (horizontal) {
        expect(
          Math.min(
            ...labels.flatMap((a, i) =>
              labels.slice(i + 1).map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])),
            ),
          ),
        ).toBeGreaterThanOrEqual(10);
      } else {
        expect(Math.min(...gaps)).toBeGreaterThanOrEqual(16);
      }
    }
  });
});
