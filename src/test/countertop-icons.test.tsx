import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ICONS, ProjectTile } from "@/components/icons/FurnitureIcons";
import { buildBom } from "@/lib/bom";
import { getCabinetSolids } from "@/lib/cabinet-geometry";
import { getCabinetUnits } from "@/lib/furniture";
import { createLayout } from "@/lib/layout";
import {
  createMeasurementProject,
  normalizeMeasurements,
  type MeasurementItem,
} from "@/lib/measurements";
import { mergeModule, moduleProject } from "@/lib/module-project";
import { furnitureIconKind } from "@/lib/project-icon";
import { dropUnspoken } from "@/lib/spoken-guard";

const item = (label: string, extra: Partial<MeasurementItem> = {}): MeasurementItem => ({
  id: label,
  label,
  valueMm: 820,
  dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
  ...extra,
});

function project(title: string, measurements: MeasurementItem[]) {
  const result = createMeasurementProject(title, "Test", "p", "furniture");
  result.measurements = measurements;
  return result;
}
const tops = (p: ReturnType<typeof project>) => getCabinetUnits(p).map((unit) => unit.countertop);

describe("countertop on a single cabinet", () => {
  it("is not added to a free-standing base cabinet, neither in 3D nor in the BOM", () => {
    for (const label of ["Szafka dolna", "Szafka dolna z szufladami"]) {
      const single = project(label, [item(label)]);
      expect(tops(single)).toEqual([false]);
      const solids = getCabinetSolids(getCabinetUnits(single)[0]!);
      expect(solids.some((solid) => solid.type === "countertop")).toBe(false);
      expect(buildBom(single).counter.lengthMm).toBe(0);
    }
  });

  it("is added when asked for, and to tables and islands; a desk has its own top", () => {
    expect(tops(project("Łazienka", [item("Szafka dolna z blatem")]))).toEqual([true]);
    // Biurko: blat jest częścią bryły (na dwóch bokach, pod nim pusto), nie blatem kuchennym.
    const desk = getCabinetUnits(project("Biuro", [item("Biurko")]))[0]!;
    expect(desk.countertop).toBe(false);
    const solids = getCabinetSolids(desk);
    expect(solids.map((solid) => solid.type).sort()).toEqual(["rail", "side", "side", "top"]);
    const top = solids.find((solid) => solid.type === "top")!;
    expect([top.x, top.y[1]]).toEqual([[0, desk.dimensions.widthMm], desk.dimensions.heightMm]);
    expect(buildBom(project("Biuro", [item("Biurko")])).counter.lengthMm).toBe(0);
    expect(tops(project("Jadalnia", [item("Stół")]))).toEqual([true]);
    expect(tops(project("Stolarnia", [item("Szafka stolarska")]))).toEqual([false]);

    const spoken = dropUnspoken([], [item("Szafka dolna")], "szafka dolna 600 z blatem 38 mm");
    expect(spoken[0]!.countertop).toBe(true);
    expect(normalizeMeasurements(spoken)[0]!.countertop).toBe(true);
    expect(buildBom(project("Pomiar", spoken)).counter.lengthMm).toBe(600);
    const without = dropUnspoken([], [item("Szafka dolna")], "szafka dolna bez blatu");
    expect(tops(project("Kuchnia", without))).toEqual([false]);
  });

  it("stays automatic in a kitchen, a run of cabinets and on a wall of the layout", () => {
    expect(tops(project("Kuchnia Nowak", [item("Szafka dolna")]))).toEqual([true]);
    expect(tops(project("Pomiar", [item("Szafka dolna"), item("Zmywarka")]))).toEqual([true, true]);

    const walls = project("Pomiar", [
      item("Szafka dolna", { placement: { wallId: "A", alongMm: null } }),
    ]);
    walls.layout = createLayout("line", [3000]);
    expect(tops(walls)).toEqual([true]);
    expect(buildBom(walls).counter.lengthMm).toBe(600);
  });

  it("keeps the kitchen countertop in the module view without saving it", () => {
    const main = project("Kuchnia", [item("Szafka dolna"), item("Zmywarka")]);
    const view = moduleProject(main, "Szafka dolna")!;
    expect(tops(view)).toEqual([true]);
    const merged = mergeModule(main, "Szafka dolna", view.measurements);
    expect(merged.measurements[0]!.countertop).toBeUndefined();
  });
});

describe("furniture icons", () => {
  afterEach(cleanup);

  it("matches a single piece, and uses the kitchen only for kitchens", () => {
    const kinds = (titles: string[]) => titles.map((title) => furnitureIconKind(title));
    expect(
      kinds([
        "Szafka dolna z szufladami",
        "Szafka wisząca",
        "Komoda",
        "Szafa",
        "Regał",
        "Witryna",
        "Biurko",
        "Wyspa",
        "Zabudowa wnęki",
        "Szafa pod skosem",
        "Szafa wnękowa",
        "Kuchnia Żoliborz",
      ]),
    ).toEqual([
      "cabinet",
      "cabinet",
      "cabinet",
      "wardrobe",
      "shelf",
      "shelf",
      "table",
      "table",
      "measure",
      "slope",
      "wardrobe",
      "kitchen",
    ]);
  });

  it("draws every category as a 24px line icon", () => {
    for (const [kind, Glyph] of Object.entries(ICONS)) {
      const { container } = render(<Glyph />);
      expect(container.querySelector("svg")!.getAttribute("viewBox"), kind).toBe("0 0 24 24");
      expect(container.querySelector("path, rect"), kind).toBeTruthy();
      cleanup();
    }
    expect(Object.keys(ICONS)).toHaveLength(8);
    // Styl blueprint: pomarańczowe detale i siatka tylko na większym kafelku.
    const { container } = render(<ProjectTile title="Biurko" />);
    const tile = container.querySelector("[data-icon='table']")!;
    expect(tile.querySelector("[data-accent]")).toBeTruthy();
    expect(tile.className).toContain("bg-blueprint-grid");
    cleanup();
    const small = render(<ProjectTile title="Biurko" size="sm" />);
    expect(small.container.firstElementChild!.className).not.toContain("bg-blueprint-grid");
  });
});
