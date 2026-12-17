import { describe, expect, it } from "vitest";
import { getCabinetUnits, getInteriorLayout } from "@/lib/furniture";
import type { MeasurementItem, MeasurementProject } from "@/lib/measurements";

/**
 * Test 12 (sypialnia, 16.12): szafa do sufitu 2600, w lewej sekcji sam drążek — aplikacja wieszała
 * go 80 mm pod wieńcem (oś ~2500, poza zasięgiem ręki, linia na numerze szafy). Drążek wstawiony
 * automatycznie: oś najwyżej 1900. Wysokość podana ręcznie lub w zdaniu („drążek na 2200”): bez limitu.
 */
const wardrobe = (heightMm: number, rodsHeights?: number[]): MeasurementItem => ({
  id: "szafa",
  label: "Szafa",
  valueMm: heightMm,
  dimensions: { heightMm, widthMm: 1000, depthMm: 600 },
  interior: {
    plinthMm: null,
    columns: [
      { widthMm: null, shelves: 0, rods: 1, drawers: 0, ...(rodsHeights ? { rodsHeights } : {}) },
    ],
  },
});
const rodAxis = (item: MeasurementItem) => {
  const unit = getCabinetUnits({
    measurements: [item],
    floorPlanType: "wardrobe",
  } as MeasurementProject)[0]!;
  const rod = getInteriorLayout(unit).find((part) => part.type === "rod")!;
  return Math.round(rod.yMm + rod.heightMm / 2);
};

describe("drążek w zasięgu ręki (test 12)", () => {
  it("szafa do sufitu 2600: drążek automatyczny ma oś 1900, nie ~2500", () => {
    expect(rodAxis(wardrobe(2600))).toBe(1900);
  });

  it("niska szafa 1900: drążek jak dotąd, pod wieńcem", () => {
    expect(rodAxis(wardrobe(1900))).toBeLessThan(1900);
  });

  it("wysokość podana (2200) zostaje — kto chce wyżej, może", () => {
    expect(rodAxis(wardrobe(2600, [2200]))).toBe(2200);
  });
});
