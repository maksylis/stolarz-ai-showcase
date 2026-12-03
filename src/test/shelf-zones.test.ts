import { describe, expect, it } from "vitest";
import { toMeasurementItems } from "@/lib/ai-measurements";
import { getCabinetParts } from "@/lib/cabinet-parts";
import {
  getInteriorLayout,
  getShelfClearances,
  getShelfIssues,
  toCabinetUnit,
  type CabinetUnit,
} from "@/lib/furniture";
import { normalizeMeasurements, type InteriorColumn } from "@/lib/measurements";
import { dropUnspoken } from "@/lib/spoken-guard";

const column = (extra: Partial<InteriorColumn>): InteriorColumn => ({
  widthMm: null,
  shelves: 0,
  rods: 0,
  drawers: 0,
  ...extra,
});

const wardrobe = (interior: InteriorColumn): CabinetUnit =>
  toCabinetUnit({
    id: "s",
    label: "Szafa",
    dimensions: { heightMm: 2000, widthMm: 1000, depthMm: 600 },
    interior: { plinthMm: 100, columns: [interior] },
  });

const shelves = (unit: CabinetUnit) =>
  getInteriorLayout(unit)
    .filter((part) => part.type === "shelf")
    .map((part) => Math.round(part.yMm))
    .sort((a, b) => a - b);
const rods = (unit: CabinetUnit) =>
  getInteriorLayout(unit)
    .filter((part) => part.type === "rod")
    .map((part) => Math.round(part.yMm + part.heightMm / 2));
const issues = (unit: CabinetUnit) => getShelfIssues(unit).map((issue) => issue.type);

describe("shelves in a height zone", () => {
  const above = column({ shelves: 2, rods: 1, rodsHeights: [1000], shelvesZone: "above_rod" });

  it("rod at 1000 mm with two shelves evenly above it: three equal gaps", () => {
    const unit = wardrobe(above);
    const [lower, upper] = getInteriorLayout(unit)
      .filter((part) => part.type === "shelf")
      .sort((a, b) => a.yMm - b.yMm);
    expect(rods(unit)).toEqual([1000]);
    // Wszystko od podłogi: oś drążka 1000, spód wieńca górnego 2000 − 18 = 1982.
    const gaps = [lower!.yMm - 1000, upper!.yMm - (lower!.yMm + 18), 1982 - (upper!.yMm + 18)];
    for (const gap of gaps) expect(Math.abs(gap - (982 - 36) / 3)).toBeLessThanOrEqual(1);
    // Te same liczby na liście prześwitów (od drążka, nie od dna).
    expect(getShelfClearances(unit, true).map((gap) => gap.clearMm)).toEqual([315, 315, 315]);
    expect(issues(unit)).not.toContain("rod_shelf");
  });

  it("splits any number of shelves above and below the rod equally", () => {
    for (const count of [1, 3, 4]) {
      for (const zone of ["above_rod", "below_rod"] as const) {
        const axis = zone === "above_rod" ? 900 : 1500;
        const unit = wardrobe(
          column({ shelves: count, rods: 1, rodsHeights: [axis], shelvesZone: zone }),
        );
        const clear = getShelfClearances(unit, true).map((gap) => gap.clearMm);
        expect(clear).toHaveLength(count + 1);
        expect(Math.max(...clear) - Math.min(...clear)).toBeLessThanOrEqual(1);
        const space = zone === "above_rod" ? 1982 - axis : axis - 118;
        expect(Math.abs(clear[0]! - (space - count * 18) / (count + 1))).toBeLessThanOrEqual(1);
      }
    }
  });

  it("keeps default shelves clear of a rod with a given height", () => {
    for (const interior of [
      column({ shelves: 2, rods: 1, rodsHeights: [1400] }),
      column({ shelves: 3, rods: 1, rodsHeights: [1000], shelvesLayout: "from_top" }),
    ]) {
      const unit = wardrobe(interior);
      const axis = rods(unit)[0]!;
      expect(shelves(unit).every((y) => y >= axis + 60)).toBe(true);
      expect(issues(unit)).not.toContain("rod_shelf");
    }
  });

  it("divides only the space below the rod or above the drawers", () => {
    const below = wardrobe(
      column({ shelves: 2, rods: 1, rodsHeights: [1500], shelvesZone: "below_rod" }),
    );
    // Od dna (118) do osi drążka (1500): trzy prześwity po 449 mm.
    expect(getShelfClearances(below, true).map((gap) => gap.clearMm)).toEqual([449, 449, 449]);

    const drawers = wardrobe(
      column({
        shelves: 3,
        drawers: 2,
        drawerHeightMm: 200,
        shelvesZone: "above_drawers",
        shelvesLayout: "from_top",
        shelvesSpacingMm: 300,
      }),
    );
    expect(shelves(drawers).every((y) => y > 518)).toBe(true);
    expect(shelves(drawers).map((y) => y + 9)).toEqual([1082, 1382, 1682]);
  });

  it("sets the zone from the spoken words even when the model misses it", () => {
    const parsed = toMeasurementItems(
      {
        items: [
          {
            label: "Szafa",
            heightMm: 2000,
            widthMm: 1000,
            depthMm: 600,
            interior: {
              plinthMm: 100,
              // Tak potrafi odpowiedzieć model: liczba drążka trafia do półek, bez strefy.
              columns: [{ shelves: 2, rods: 1, drawers: 0, shelvesHeights: [291, 1000] }],
            },
          },
        ],
      },
      "furniture",
    );
    const text = "Szafa 2000 na 1000, cokół 100, drążek na 1000 mm i nad nim równo dwie półki";
    const [item] = dropUnspoken([], parsed, text);
    expect(item!.interior!.columns[0]).toMatchObject({
      shelves: 2,
      rods: 1,
      rodsHeights: [1000],
      shelvesZone: "above_rod",
    });
    expect(item!.interior!.columns[0]!.shelvesHeights).toBeUndefined();
    const unit = toCabinetUnit({ ...item!, dimensions: item!.dimensions! });
    expect(shelves(unit)).toEqual([1315, 1649]);
    expect(issues(unit)).toEqual([]);
    // Strefa przetrwa zapis i jest opisana na liście wyposażenia.
    expect(normalizeMeasurements([item])[0]!.interior!.columns[0]!.shelvesZone).toBe("above_rod");
    expect(JSON.stringify(getCabinetParts(unit))).toContain("nad drążkiem");

    // Model nie dopisze strefy, o której nikt nie mówił.
    const invented = dropUnspoken(
      [],
      [{ ...item!, interior: { plinthMm: 100, columns: [above] } }],
      "Szafa 2000 na 1000, dwie półki i drążek",
    );
    expect(invented[0]!.interior!.columns[0]!.shelvesZone).toBeUndefined();
  });
});
