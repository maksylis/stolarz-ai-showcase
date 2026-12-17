import { describe, expect, it } from "vitest";
import { getCabinetUnits, getFronts } from "@/lib/furniture";
import type { MeasurementItem, MeasurementProject } from "@/lib/measurements";

/**
 * Test 13 (kuchnia L, 16.12): „Szafka z szufladami” bez podanej liczby szuflad miała dwoje drzwi
 * i pustą skrzynię. Nazwa mówi, że to szuflady: domyślnie 3, podana liczba wygrywa.
 */
const unit = (label: string, extra: Partial<MeasurementItem> = {}) =>
  getCabinetUnits({
    measurements: [
      {
        id: "x",
        label,
        valueMm: 820,
        dimensions: { heightMm: 820, widthMm: 800, depthMm: 560 },
        ...extra,
      },
    ],
    floorPlanType: "kitchen",
  } as MeasurementProject)[0]!;
const fronts = (label: string, extra: Partial<MeasurementItem> = {}) =>
  getFronts(unit(label, extra)).map((front) => front.type);

describe("szafka nazwana od szuflad (test 13)", () => {
  it.each(["Szafka z szufladami", "Szafka szufladowa", "Komoda z szufladami"])(
    "%s bez wnętrza: 3 szuflady, bez drzwi",
    (label) => {
      expect(fronts(label)).toEqual(["drawer", "drawer", "drawer"]);
    },
  );

  it("podana liczba szuflad wygrywa (2)", () => {
    expect(
      fronts("Szafka z szufladami", {
        interior: { plinthMm: null, columns: [{ widthMm: null, shelves: 0, rods: 0, drawers: 2 }] },
      }),
    ).toEqual(["drawer", "drawer"]);
  });

  it("zwykła szafka dolna dalej ma drzwi", () => {
    expect(fronts("Szafka dolna")).not.toContain("drawer");
  });

  it("szafa z szufladami bez wnętrza: bez domyślnych szuflad", () => {
    expect(unit("Szafa z szufladami").interior.columns.some((c) => c.drawers > 0)).toBe(false);
  });
});
