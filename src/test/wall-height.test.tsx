import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { layoutData, WallView } from "@/components/layout/LayoutViews";
import { createLayout } from "@/lib/layout";
import { placeFurniture, wallRect } from "@/lib/layout-placement";
import { buildLayoutScene } from "@/lib/layout-scene";
import {
  analyzeRedFlags,
  createMeasurementProject,
  normalizeMeasurements,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";
import { dropUnspoken } from "@/lib/spoken-guard";
import { collides } from "@/lib/wall-fit";

const item = (
  id: string,
  label: string,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  alongMm: number | null,
  extra: Partial<MeasurementItem> = {},
): MeasurementItem => ({
  id,
  label,
  valueMm: heightMm,
  dimensions: { heightMm, widthMm, depthMm },
  placement: { wallId: "A", alongMm },
  ...extra,
});

const lower = (alongMm: number | null = 1000) => item("d", "Szafka dolna", 800, 820, 560, alongMm);
const upper = (alongMm: number | null = 1000, extra: Partial<MeasurementItem> = {}) =>
  item("g", "Szafka wisząca", 800, 720, 320, alongMm, extra);

function kitchen(measurements: MeasurementItem[]): MeasurementProject {
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  project.layout = createLayout("line", [4000]);
  project.measurements = measurements;
  // Uwagi liczone tak jak po zapisie projektu.
  project.redFlags = analyzeRedFlags(measurements, project.layout);
  return project;
}
const placed = (project: MeasurementProject) =>
  Object.fromEntries(
    placeFurniture(project, project.layout!).placed.map((unit) => [unit.unit.id, unit]),
  );
const overlaps = (project: MeasurementProject) =>
  project.redFlags.filter((flag) => flag.title === "Szafki nachodzą na siebie");

describe("wall cabinet above a base cabinet", () => {
  afterEach(cleanup);

  it("hangs at 1400 mm over the same X and is not a collision", () => {
    const project = kitchen([lower(), upper()]);
    const { d, g } = placed(project);
    expect([d!.alongMm, g!.alongMm]).toEqual([1000, 1000]);
    // Dolna do blatu (820 + 38 = 858), wisząca 1400–2120.
    expect([d!.bottomMm, d!.topMm]).toEqual([0, 820]);
    expect([g!.bottomMm, g!.topMm]).toEqual([1400, 2120]);
    expect(collides(wallRect(d!, true), wallRect(g!, true))).toBe(false);
    expect(wallRect(d!, true).z1).toBe(858);
    expect(overlaps(project)).toEqual([]);
    expect(project.redFlags.filter((flag) => flag.severity === "critical")).toEqual([]);
  });

  it("is drawn at that height in the wall view and in the 3D scene", () => {
    const project = kitchen([lower(), upper()]);
    const data = layoutData(project)!;
    const { container } = render(<WallView data={data} wallId="A" />);
    const rect = (id: string) => container.querySelector(`[data-placed="${id}"]`)!;
    const y = (id: string) => Number(rect(id).getAttribute("y"));
    const height = (id: string) => Number(rect(id).getAttribute("height"));
    // Wisząca zaczyna się nad dolną i jest od niej niższa (720 < 820).
    expect(y("g") + height("g")).toBeLessThan(y("d"));
    expect(height("g") / height("d")).toBeCloseTo(720 / 820, 2);

    const scene = buildLayoutScene(data.layout, data.placement);
    // Środek wiszącej: 1400 + 720 / 2 = 1760 mm; dolnej: 820 / 2 = 410 mm.
    expect(scene.units.get("g")![1]).toBeCloseTo(1.76);
    expect(scene.units.get("d")![1]).toBeCloseTo(0.41);
  });

  it("still reports real overlaps in both axes", () => {
    const flags = (measurements: MeasurementItem[]) => overlaps(kitchen(measurements));
    // Dwie dolne na siebie.
    expect(flags([lower(1000), { ...lower(1400), id: "d2" }])).toHaveLength(1);
    // Dwie wiszące na siebie.
    expect(flags([upper(1000), { ...upper(1400), id: "g2" }])).toHaveLength(1);
    // Słupek 2100 mm w wiszącej.
    expect(flags([item("s", "Słupek", 600, 2100, 560, 1200), upper(1000)])).toHaveLength(1);
    // Obok siebie, bez nakładania, nic nie zgłasza.
    expect(flags([lower(1000), { ...lower(1800), id: "d2" }, upper(1000)])).toEqual([]);
    // Blat jest częścią dolnej: wisząca zawieszona na 850 mm wchodzi w blat.
    expect(flags([lower(1000), upper(1000, { mountHeightMm: 850 })])).toHaveLength(1);
    expect(flags([lower(1000), upper(1000, { mountHeightMm: 860 })])).toEqual([]);
  });

  it("takes another hanging height when it is dictated", () => {
    const [spoken] = dropUnspoken(
      [],
      [upper(null)],
      "szafka wisząca 800 na 720 na 320 zawieszona na wysokości 1500",
    );
    expect(spoken!.mountHeightMm).toBe(1500);
    expect(normalizeMeasurements([spoken])[0]!.mountHeightMm).toBe(1500);
    const project = kitchen([lower(), { ...spoken!, placement: { wallId: "A", alongMm: 1000 } }]);
    expect(placed(project)["g"]!.bottomMm).toBe(1500);
    // "Wisząca 720" to wymiar, nie wysokość zawieszenia.
    const [plain] = dropUnspoken([], [upper(null)], "szafka wisząca 720 na 800 na 320");
    expect(plain!.mountHeightMm).toBeUndefined();
  });
});
