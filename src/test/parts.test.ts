import { describe, expect, it } from "vitest";
import { getCabinetParts, removeCabinetPart, updateCabinetPart } from "@/lib/cabinet-parts";
import { describeChanges } from "@/lib/changes";
import { getCabinetUnits } from "@/lib/furniture";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";

const wardrobe: MeasurementItem = {
  id: "szafa",
  label: "Szafa",
  valueMm: 2400,
  dimensions: { heightMm: 2400, widthMm: 1800, depthMm: 600 },
  interior: {
    plinthMm: 100,
    columns: [
      { widthMm: null, shelves: 1, rods: 1, drawers: 0 },
      { widthMm: null, shelves: 6, rods: 0, drawers: 2 },
    ],
  },
};
const outlet: MeasurementItem = { id: "g", label: "Gniazdko", valueMm: 420 };

function unitOf(item: MeasurementItem) {
  const project = createMeasurementProject("Meble", "Test", "t", "furniture");
  project.measurements = [item];
  return getCabinetUnits(project)[0]!;
}

describe("cabinet part rows", () => {
  it("lists plinth and equipment as separate rows", () => {
    expect(getCabinetParts(unitOf(wardrobe)).map((part) => [part.label, part.value])).toEqual([
      ["Cokół", "100"],
      ["Półki (1×), sekcja 1 (lewa)", "1 szt."],
      ["Drążki (1×), sekcja 1 (lewa)", "1 szt."],
      ["Szuflady (2×), sekcja 2 (prawa)", "200 × 873 (auto, w świetle)"],
      ["Półki (6×), sekcja 2 (prawa)", "6 szt."],
    ]);
  });

  it("validates edits and removes single parts", () => {
    const unit = unitOf(wardrobe);
    const drawers = { kind: "drawers", column: 1 } as const;
    expect(updateCabinetPart(unit, { kind: "plinth" }, { value: "2000" })).toHaveProperty("error");
    expect(updateCabinetPart(unit, drawers, { value: "0" })).toHaveProperty("error");
    expect(updateCabinetPart(unit, drawers, { value: "5", drawerHeight: "600" })).toHaveProperty(
      "error",
    );

    const edited = updateCabinetPart(unit, drawers, { value: "3", drawerHeight: "150" });
    if (!("interior" in edited)) throw new Error(edited.error);
    const parts = getCabinetParts(unitOf({ ...wardrobe, interior: edited.interior }));
    expect(parts.find((part) => part.kind === "drawers")?.value).toBe("150 × 873 (w świetle)");

    const removed = removeCabinetPart(edited.interior, drawers);
    expect(removed.columns[1]).toEqual({ widthMm: null, shelves: 6, rods: 0, drawers: 0 });
    expect(removeCabinetPart(removed, { kind: "plinth" }).plinthMm).toBeNull();
  });
});

describe("voice update diff", () => {
  it("lists only the fields that changed", () => {
    const after: MeasurementItem = {
      ...wardrobe,
      interior: {
        plinthMm: 120,
        columns: [
          { widthMm: null, shelves: 3, rods: 1, drawers: 0 },
          wardrobe.interior!.columns[1]!,
        ],
      },
    };
    expect(
      describeChanges([wardrobe, outlet], [after, outlet]).map((l) => `${l.sign} ${l.text}`),
    ).toEqual(["~ Cokół: 100 mm → 120 mm", "+ Sekcja 1 (lewa): +2 półki (teraz 3)"]);
  });

  it("marks additions, removals and changed dimensions", () => {
    const wider = { ...wardrobe, dimensions: { heightMm: 2400, widthMm: 2000, depthMm: 600 } };
    const socket = { id: "g2", label: "Gniazdko", valueMm: 900 };
    expect(
      describeChanges([wardrobe, outlet], [wider, socket]).map((l) => `${l.sign} ${l.text}`),
    ).toEqual(["~ Szerokość: 1800 mm → 2000 mm", "+ Gniazdko: 900 mm", "- Gniazdko: 420 mm"]);
    expect(describeChanges([wardrobe], [wardrobe])).toEqual([]);
  });
});
