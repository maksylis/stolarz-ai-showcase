import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CabinetPartRows } from "@/components/furniture/CabinetPartRows";
import { mergeMeasurements } from "@/lib/ai-measurements";
import { getCabinetParts, removeCabinetPart, restoreCabinetPart } from "@/lib/cabinet-parts";
import { describeChanges } from "@/lib/changes";
import { getCabinetUnits, getInteriorLayout, getShelfClearances } from "@/lib/furniture";
import {
  analyzeRedFlags,
  createMeasurementProject,
  normalizeInterior,
  type CabinetInterior,
  type InteriorColumn,
  type MeasurementItem,
} from "@/lib/measurements";

const base: InteriorColumn = { widthMm: null, shelves: 3, rods: 0, drawers: 0 };

function itemWith(column: Partial<InteriorColumn>): MeasurementItem {
  return {
    id: "szafa",
    label: "Szafa",
    valueMm: 2400,
    dimensions: { heightMm: 2400, widthMm: 1000, depthMm: 600 },
    interior: { plinthMm: 100, columns: [{ ...base, ...column }] },
  };
}

function unitOf(item: MeasurementItem) {
  const project = createMeasurementProject("Meble", "Test", "t", "furniture");
  project.measurements = [item];
  return getCabinetUnits(project)[0]!;
}

/** Wysokości wierzchów półek od spodu korpusu (nad cokołem 100), wg numeru sztuki. */
function surfaces(column: Partial<InteriorColumn>) {
  return getInteriorLayout(unitOf(itemWith(column)))
    .filter((part) => part.type === "shelf")
    .sort((a, b) => a.shelf!.index - b.shelf!.index)
    .map((part) => Math.round(part.yMm + part.heightMm - 100));
}

describe("shelf placement", () => {
  afterEach(cleanup);

  it("measures a manual height from the floor to the underside of the shelf", () => {
    const shelf = getInteriorLayout(unitOf(itemWith({ shelves: 1, shelvesHeights: [1800] }))).find(
      (part) => part.shelf,
    )!;
    // Szafa 2400 z cokołem 100: dolna krawędź dokładnie 1800 od podłogi.
    expect(shelf.yMm).toBe(1800);
  });

  it("places shelves evenly, from the bottom or from the top", () => {
    // Dno do 118, wieniec od 2382; środek półki = wierzch - 9.
    expect(surfaces({})).toEqual([593, 1159, 1725]);
    expect(surfaces({ shelvesLayout: "from_bottom" })).toEqual([327, 627, 927]);
    expect(surfaces({ shelvesLayout: "from_top", shelvesSpacingMm: 400 })).toEqual([
      1891, 1491, 1091,
    ]);
  });

  it("anchors manual heights and lays out the rest around them", () => {
    expect(surfaces({ shelvesHeights: [null, 1800, null] })[1]).toBe(1718);
    expect(surfaces({ shelvesLayout: "from_bottom", shelvesHeights: [1800, null, null] })).toEqual([
      1718, 327, 627,
    ]);
    const clear = getShelfClearances(unitOf(itemWith({ shelves: 1, shelvesHeights: [1800] })));
    expect(clear.map((gap) => gap.clearMm)).toEqual([1682, 564]);
    expect(getShelfClearances(unitOf(itemWith({})))).toEqual([]);
  });

  it("keeps shelves at the top after the rod is removed, and undo restores", () => {
    const item = itemWith({ shelves: 2, rods: 1 });
    const unit = unitOf(item);
    const before = getInteriorLayout(unit).filter((part) => part.type === "shelf");
    const part = { kind: "rods", column: 0 } as const;
    const removed = removeCabinetPart(item.interior!, part, unit);
    expect(removed.columns[0]?.shelvesLayout).toBe("from_top");
    const after = getInteriorLayout(unitOf({ ...item, interior: removed })).filter(
      (p) => p.type === "shelf",
    );
    after.forEach((shelf, i) => expect(shelf.yMm).toBeCloseTo(before[i]!.yMm, 0));
    const restored = restoreCabinetPart(normalizeInterior(removed)!, item.interior!, part);
    expect(restored).toEqual({ interior: item.interior });

    const merged = mergeMeasurements(
      [item],
      {
        changes: [{ id: "szafa", interior: { plinthMm: 100, columns: [{ shelves: 2, rods: 0 }] } }],
      },
      "furniture",
    );
    expect(merged[0]?.interior?.columns[0]?.shelvesLayout).toBe("from_top");
  });

  it("flags manual heights outside the cabinet or inside drawers and rods", () => {
    const titles = (column: Partial<InteriorColumn>) =>
      analyzeRedFlags([itemWith({ shelves: 1, ...column })]).map((flag) => flag.title);
    expect(titles({ shelvesHeights: [1800] })).toEqual([]);
    expect(titles({ shelvesHeights: [2400] })).toEqual(["Półka poza wysokością mebla"]);
    expect(titles({ drawers: 2, shelvesHeights: [200] })).toEqual(["Półka koliduje z szufladami"]);
    // Drążek z podaną wysokością zostaje tam, gdzie go podano; auto omija półki (test niżej).
    expect(titles({ rods: 1, rodsHeights: [2300], shelvesHeights: [2295] })).toEqual([
      "Drążek koliduje z półką",
    ]);
    expect(titles({ rods: 1, shelvesHeights: [2295] })).toEqual([]);
    expect(titles({ shelves: 12, shelvesLayout: "from_top" })).toEqual([
      "Odstęp półek zmniejszony",
    ]);
  });

  it("two rods without heights hang under a top shelf with a given height (pawlacz)", () => {
    // Garderoba (nagranie 2026-12-03): "półka pawlaczowa na 2150 i dwa drążki".
    const parts = getInteriorLayout(
      unitOf({
        ...itemWith({ shelves: 1, rods: 2, shelvesLayout: "from_top", shelvesHeights: [2150] }),
        valueMm: 2650,
        dimensions: { heightMm: 2650, widthMm: 700, depthMm: 550 },
      }),
    );
    const shelf = parts.find((part) => part.type === "shelf")!;
    const rods = parts.filter((part) => part.type === "rod").map((part) => part.yMm);
    expect(shelf.yMm).toBe(2150);
    expect(rods).toHaveLength(2);
    expect(rods.every((y) => y < 2150 - 50)).toBe(true);
    // Dwa poziomy wieszania: jeden w dolnej, drugi w górnej połowie przestrzeni pod półką.
    expect(Math.min(...rods)).toBeLessThan(1150);
    expect(Math.max(...rods)).toBeGreaterThan(1700);
  });

  it("describes placement in the table and in the voice diff", () => {
    const item = itemWith({ shelvesLayout: "from_top", shelvesHeights: [1800, null, null] });
    expect(getCabinetParts(unitOf(item))[1]?.value).toBe("3 szt. (od góry co 300 mm) · H 1800");
    expect(describeChanges([itemWith({})], [item]).map((line) => line.text)).toEqual([
      "Układ półek: równo → od góry co 300 · wys. 1: 1800",
    ]);
  });

  it("edits layout, spacing and a single shelf height in the dialog", () => {
    const onChange = vi.fn((_interior: CabinetInterior) => true);
    render(
      <CabinetPartRows unit={unitOf(itemWith({}))} onChange={onChange} onRestore={() => {}} />,
    );
    fireEvent.click(screen.getByLabelText("Edytuj Półki (3×) — Szafa"));
    fireEvent.change(screen.getByLabelText("Rozmieszczenie półek"), {
      target: { value: "from_top" },
    });
    fireEvent.change(screen.getByLabelText("Odstęp między półkami (mm)"), {
      target: { value: "350" },
    });
    const height = screen.getByLabelText("Sztuka 2: wysokość od podłogi do spodu półki (mm)");
    expect(height.getAttribute("placeholder")).toBe("auto");
    fireEvent.change(height, { target: { value: "1500" } });
    fireEvent.click(screen.getByText("Zapisz"));
    expect(onChange.mock.calls[0]![0].columns[0]).toEqual({
      ...base,
      shelvesLayout: "from_top",
      shelvesSpacingMm: 350,
      shelvesHeights: [null, 1500, null],
    });
  });
});
