import { describe, expect, it } from "vitest";
import { getHandles } from "@/lib/cabinet-geometry";
import { buildBom } from "@/lib/bom";
import { getCabinetUnits } from "@/lib/furniture";
import {
  createMeasurementProject,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";

/** Nowy wygląd 3D (16.12): uchwyty tylko na rysunku — zestawienie materiałów bez zmian. */
const item = (label: string, extra: Partial<MeasurementItem> = {}): MeasurementItem => ({
  id: label,
  label,
  valueMm: 820,
  dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
  ...extra,
});
const unit = (it: MeasurementItem) =>
  getCabinetUnits({ measurements: [it], floorPlanType: "kitchen" } as MeasurementProject)[0]!;

describe("uchwyty frontów (tylko 3D)", () => {
  it("szafka dolna z drzwiami: uchwyty przy krawędzi bez zawiasów, u góry", () => {
    const handles = getHandles(unit(item("Szafka dolna")));
    expect(handles.length).toBeGreaterThan(0);
    expect(handles.every((h) => h.y[1] > 600)).toBe(true);
  });

  it("szafka z szufladami: poziome uchwyty, po jednym na szufladę", () => {
    const handles = getHandles(unit(item("Szafka z szufladami")));
    expect(handles).toHaveLength(3);
    expect(handles.every((h) => h.x[1] - h.x[0] > h.y[1] - h.y[0])).toBe(true);
  });

  it.each([
    ["Okap", {}],
    ["Szafa", { slidingDoors: true }],
    ["Regał", { open: true }],
  ])("%s: bez uchwytów", (label, extra) => {
    expect(getHandles(unit(item(label, extra)))).toEqual([]);
  });

  it("zestawienie materiałów takie samo z uchwytami i bez (to nie płyta)", () => {
    const bom = buildBom({
      ...createMeasurementProject("K", "T", "k", "furniture"),
      measurements: [item("Szafka dolna"), item("Szafka z szufladami")],
    });
    expect(JSON.stringify(bom)).not.toMatch(/handle/u);
  });
});
