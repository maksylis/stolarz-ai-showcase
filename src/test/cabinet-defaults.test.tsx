import { describe, expect, it } from "vitest";
import { toMeasurementItems } from "@/lib/ai-measurements";
import { cleanFurnitureLabel } from "@/lib/cabinet-defaults";
import { missingDimensions } from "@/lib/layout-checklist";
import { analyzeRedFlags } from "@/lib/measurements";
import { dropUnspoken } from "@/lib/spoken-guard";

const parse = (items: unknown[]) => toMeasurementItems({ items }, "furniture");

describe("single cabinet without full dimensions", () => {
  it("fills in the standard size of a base and a wall cabinet", () => {
    // Tak odpowiada model: sama szerokość.
    const [base] = parse([
      {
        label: "Szafka dolna z szufladami",
        heightMm: null,
        widthMm: 600,
        depthMm: null,
        interior: null,
      },
    ]);
    expect(base!.dimensions).toEqual({ heightMm: 820, widthMm: 600, depthMm: 560 });
    expect(base).toMatchObject({ assumedDepth: true, assumedSize: true });
    expect(analyzeRedFlags([base!]).map((flag) => flag.title)).not.toContain(
      "Mebel bez pełnych wymiarów — brak na rysunku",
    );
    expect(missingDimensions({ measurements: [base!] }).map((entry) => entry.text)).toEqual([
      "Wysokość przyjęta domyślnie (820) — potwierdź",
      "Głębokość (przyjęta domyślna)",
    ]);

    const [upper] = parse([
      { label: "Szafka wisząca", heightMm: null, widthMm: 800, depthMm: null },
    ]);
    expect(upper!.dimensions).toEqual({ heightMm: 720, widthMm: 800, depthMm: 320 });
  });

  it("joins single measurements and cleans the name", () => {
    const [item, ...rest] = parse([
      { label: "Szafka dolna z szufladami szerokości", valueMm: 600 },
      { label: "Szafka dolna z szufladami — głębokość", valueMm: 500 },
    ]);
    expect(rest).toEqual([]);
    expect(item!.label).toBe("Szafka dolna z szufladami");
    expect(item!.dimensions).toEqual({ heightMm: 820, widthMm: 600, depthMm: 500 });
    expect(item!.assumedDepth).toBeUndefined();

    expect(cleanFurnitureLabel("Szafka dolna z szufladami szerokości 600 mm")).toBe(
      "Szafka dolna z szufladami",
    );
    expect(cleanFurnitureLabel("Szafka wisząca o wysokości")).toBe("Szafka wisząca");
    // Nazwy wymiarów pomieszczenia zostają bez zmian.
    expect(cleanFurnitureLabel("Okno — szerokość")).toBe("Okno — szerokość");
  });

  it("leaves other furniture and full cabinets alone", () => {
    expect(parse([{ label: "Regał — szerokość", valueMm: 900 }])[0]!.dimensions).toBeUndefined();
    // 2026-12-17 (zapiski stolarza): komoda z samą szerokością dostaje typową wysokość i głębokość.
    expect(parse([{ label: "Komoda — szerokość", valueMm: 900 }])[0]!.dimensions).toEqual({
      heightMm: 850,
      widthMm: 900,
      depthMm: 450,
    });
    const [full] = parse([{ label: "Szafka dolna", heightMm: 900, widthMm: 600, depthMm: null }]);
    expect(full!.dimensions).toEqual({ heightMm: 900, widthMm: 600, depthMm: 560 });
    expect(full!.assumedSize).toBeUndefined();
  });

  it("does not treat a single section as wide as the cabinet as a custom width", () => {
    const parsed = parse([
      {
        label: "Szafa",
        heightMm: 2000,
        widthMm: 1000,
        depthMm: 600,
        interior: { plinthMm: 100, columns: [{ widthMm: 1000, shelves: 2, rods: 0, drawers: 0 }] },
      },
    ]);
    const [item] = dropUnspoken([], parsed, "szafa 2000 na 1000, cokół 100, dwie półki");
    expect(item!.interior!.columns[0]!.widthMm).toBeNull();
  });
});
