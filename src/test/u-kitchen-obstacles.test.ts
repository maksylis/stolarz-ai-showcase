import { describe, expect, it } from "vitest";
import { applyRun, detectRun, freeSegments } from "@/lib/cabinet-run";
import { createLayout } from "@/lib/layout";
import { missingDimensions } from "@/lib/layout-checklist";
import type { Installation, Opening } from "@/lib/layout-items";
import { placeFurniture, wallRect } from "@/lib/layout-placement";
import { applyLayoutPatch, guardLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import { createMeasurementProject, type MeasurementProject } from "@/lib/measurements";
import { collides } from "@/lib/wall-fit";

const door = (alongMm: number, widthMm: number): Opening => ({
  id: "drzwi",
  kind: "door",
  wallId: "A",
  alongMm,
  widthMm,
  heightMm: 2050,
  bottomMm: 0,
  hinge: "left",
  opensInward: true,
  frameMm: 0,
  sill: null,
  revealMm: null,
  counterInNiche: false,
});

const installation = (kind: Installation["kind"], alongMm: number, extra = {}): Installation => ({
  id: kind,
  kind,
  wallId: "A",
  alongMm,
  heightMm: 0,
  floorFromWallMm: null,
  protrudeMm: null,
  widthMm: null,
  sizeHeightMm: null,
  diameterMm: null,
  toAlongMm: null,
  toHeightMm: null,
  ...extra,
});

function kitchen(openings: Opening[], installations: Installation[] = []): MeasurementProject {
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  project.layout = { ...createLayout("U", [3600, 2400, 3600]), openings, installations };
  return project;
}

const run = (project: MeasurementProject, text: string) => applyRun(project, detectRun(text)!);
const xs = (project: MeasurementProject, label: string) =>
  project.measurements
    .filter((entry) => entry.label === label)
    .map((entry) => [entry.placement!.alongMm, entry.dimensions!.widthMm]);

describe("window dictated without its heights", () => {
  it("'okno 1200 na środku' stands on a 900 mm sill, 1400 high, centred", () => {
    const text = "Na ścianie B okno 1200 na środku.";
    const guarded = guardLayoutPatch(
      toLayoutPatch({ openings: [{ kind: "window", wallId: "B", widthMm: 1200 }] }),
      text,
    );
    const { layout } = applyLayoutPatch(createLayout("U", [3600, 2400, 3600]), guarded, []);
    const window = layout!.openings[0]!;
    expect(window).toMatchObject({ bottomMm: 900, heightMm: 1400, alongMm: 600 });
    expect(window.estimated).toBeUndefined();
    // Przyjęte — monter dalej ma je zmierzyć.
    expect(missingDimensions({ measurements: [], layout: layout! }).map((m) => m.text)).toContain(
      "Dół i wysokość okna (przyjęto 900 / 1400)",
    );
  });

  it("fits under a low ceiling and stays on the floor for a balcony window", () => {
    const low = applyLayoutPatch(
      { ...createLayout("line", [3000]), heightMm: 2400 },
      toLayoutPatch({ openings: [{ kind: "window", wallId: "A", widthMm: 900, alongMm: 500 }] }),
      [],
    );
    expect(low.layout!.openings[0]).toMatchObject({ bottomMm: 900, heightMm: 1250 });

    const text = "Okno balkonowe 900 na ścianie A od 500.";
    const balcony = applyLayoutPatch(
      createLayout("line", [3000]),
      guardLayoutPatch(
        toLayoutPatch({
          openings: [{ kind: "window", wallId: "A", widthMm: 900, alongMm: 500 }],
        }),
        text,
      ),
      [],
    );
    expect(balcony.layout!.openings[0]!.bottomMm).toBe(0);
  });
});

describe("radiator under the window", () => {
  it("is centred on the window, on the floor, below the sill", () => {
    const text = "Na ścianie B okno 1200 od 1200, pod oknem grzejnik 800.";
    const guarded = guardLayoutPatch(
      toLayoutPatch({
        openings: [{ kind: "window", wallId: "B", widthMm: 1200, alongMm: 1200 }],
        installations: [{ kind: "radiator", wallId: null, alongMm: null, widthMm: 800 }],
      }),
      text,
    );
    const { layout } = applyLayoutPatch(createLayout("U", [3600, 3600, 3600]), guarded, []);
    const radiator = layout!.installations[0]!;
    // 1200 + (1200 − 800) / 2 = 1400; okno od 900, grzejnik 700 wysoki.
    expect(radiator).toMatchObject({
      wallId: "B",
      alongMm: 1400,
      widthMm: 800,
      heightMm: 0,
      sizeHeightMm: 700,
    });
    expect(radiator.estimated).toBeUndefined();
  });
});

describe("cabinet run around obstacles", () => {
  it("starts after a door at 0–900 and does not hit it", () => {
    const project = kitchen([door(0, 900)]);
    const result = run(
      project,
      "na ścianie A do końca ściany ciąg szafek dolnych i wiszących po 900",
    );
    const lower = xs(result.project, "Szafka dolna");
    expect(lower[0]![0]).toBe(900);
    expect(lower).toEqual([
      [900, 900],
      [1800, 900],
      [2700, 900],
    ]);
    expect(xs(result.project, "Szafka wisząca").map(([x]) => x)).toEqual([900, 1800, 2700]);
    // Żadna szafka nie zachodzi na otwór drzwi.
    const placement = placeFurniture(result.project, result.project.layout!);
    const doorRect = { x0: 0, x1: 900, z0: 0, z1: 2050 };
    for (const unit of placement.placed.filter((u) => u.wallId === "A")) {
      expect(collides(wallRect(unit, true), doorRect)).toBe(false);
    }
  });

  it("splits around a riser and keeps only upper cabinets over a radiator", () => {
    const segments = freeSegments(0, 3600, [[1745, 1855]]);
    expect(segments).toEqual([
      [0, 1745],
      [1855, 3600],
    ]);
    const riser = run(
      kitchen([], [installation("riser", 1800, { diameterMm: 110 })]),
      "na ścianie A do końca ściany ciąg szafek dolnych",
    );
    const widths = xs(riser.project, "Szafka dolna");
    expect(widths.every(([x, w]) => x! + w! <= 1745 || x! >= 1855)).toBe(true);

    const project = kitchen([], [installation("radiator", 1200, { widthMm: 800 })]);
    const lower = run(project, "na ścianie A do końca ściany ciąg szafek dolnych po 600");
    expect(xs(lower.project, "Szafka dolna").every(([x, w]) => x! + w! <= 1200 || x! >= 2000)).toBe(
      true,
    );
    const upper = run(project, "na ścianie A do końca ściany ciąg szafek wiszących po 600");
    expect(xs(upper.project, "Szafka wisząca").map(([x]) => x)).toEqual([
      0, 600, 1200, 1800, 2400, 3000,
    ]);
  });
});
