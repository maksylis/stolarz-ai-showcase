import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CabinetPartRows } from "@/components/furniture/CabinetPartRows";
import { mergeMeasurements } from "@/lib/ai-measurements";
import { addCabinetPart, getCabinetParts, removeCabinetPart } from "@/lib/cabinet-parts";
import { describeChanges } from "@/lib/changes";
import { getCabinetUnits } from "@/lib/furniture";
import {
  analyzeRedFlags,
  createMeasurementProject,
  formatMeasurementWithUnit,
  normalizeMeasurements,
  type CabinetInterior,
  type MeasurementItem,
} from "@/lib/measurements";

const wardrobe: MeasurementItem = {
  id: "szafa",
  label: "Szafa",
  valueMm: 2400,
  dimensions: { heightMm: 2400, widthMm: 1800, depthMm: 600 },
};

function unitOf(item: MeasurementItem) {
  const project = createMeasurementProject("Meble", "Test", "t", "furniture");
  project.measurements = [item];
  return getCabinetUnits(project)[0]!;
}

function add(
  interior: CabinetInterior | undefined,
  ...[type, input]: [Parameters<typeof addCabinetPart>[1], Parameters<typeof addCabinetPart>[2]]
) {
  const result = addCabinetPart(
    unitOf({ ...wardrobe, ...(interior ? { interior } : {}) }),
    type,
    input,
  );
  if (!("interior" in result)) throw new Error(result.error);
  return result.interior;
}

describe("manual equipment and free parameters", () => {
  afterEach(cleanup);

  it("adds every part type without a microphone and keeps it after reload", () => {
    let interior = add(undefined, "plinth", { value: "100" });
    interior = add(interior, "shelves", { value: "2", size: "873 × 560", column: 0 });
    interior = add(interior, "rods", { value: "", size: "Ø 25", column: 1 });
    interior = add(interior, "detail", { value: "", name: "Front", size: "596 × 713" });
    const item = { ...wardrobe, interior };

    expect(normalizeMeasurements([item])[0]?.interior).toEqual(interior);
    expect(getCabinetParts(unitOf(item)).map((part) => [part.label, part.value])).toEqual([
      ["Cokół", "100"],
      ["Półki (2×), sekcja 1 (lewa)", "2 szt. · 873 × 560"],
      ["Drążki (1×), sekcja 2 (prawa)", "1 szt. · Ø 25"],
      ["Front", "596 × 713"],
    ]);

    const removed = removeCabinetPart(interior, { kind: "shelves", column: 0 });
    expect(removed.columns[0]).not.toHaveProperty("shelvesSizes");
    const restored = add(removed, "shelves", { value: "1", column: 0 });
    expect(restored.columns[0]?.shelves).toBe(1);
  });

  it("keeps parameters the voice update does not mention", () => {
    let interior = add(undefined, "shelves", { value: "1", size: "873 × 560", column: 0 });
    interior = add(interior, "detail", { value: "", name: "Blenda", size: "50" });
    const current = [{ ...wardrobe, interior }];
    const column = {
      widthMm: null,
      shelves: 1,
      rods: 1,
      drawers: 0,
      drawerHeightMm: null,
      shelvesSizes: null,
      rodsSizes: ["Ø 25"],
      drawersSizes: null,
    };
    const merged = mergeMeasurements(
      current,
      {
        changes: [
          {
            id: "szafa",
            label: "Szafa",
            valueMm: null,
            heightMm: null,
            widthMm: null,
            depthMm: null,
            size: null,
            room: null,
            interior: { plinthMm: null, plinthSize: null, details: null, columns: [column] },
          },
        ],
        removeIds: [],
      },
      "furniture",
    );
    expect(merged[0]?.interior?.columns[0]?.shelvesSizes).toEqual(["873 × 560"]);
    expect(merged[0]?.interior?.details).toEqual(interior.details);
    expect(describeChanges(current, merged).map((line) => `${line.sign} ${line.text}`)).toEqual([
      "+ 1 drążek (teraz 1)",
      "+ Wymiar drążków: Ø 25",
    ]);
  });

  it("allows a row with only a text parameter without false red flags", () => {
    const socket = { id: "g", label: "Gniazdko", valueMm: 0, size: "podwójne" };
    expect(formatMeasurementWithUnit(socket)).toBe("podwójne");
    expect(analyzeRedFlags([socket])).toEqual([]);
  });

  it("explains the drawer width in a popover", () => {
    const interior = add(undefined, "drawers", { value: "2", column: 0 });
    render(
      <CabinetPartRows
        unit={unitOf({ ...wardrobe, interior })}
        onChange={() => true}
        onRestore={() => {}}
      />,
    );
    expect(screen.queryByText(/nie wymiaru frontu ani skrzynki/)).toBeNull();
    fireEvent.click(screen.getByLabelText(/^Informacja o wymiarze/));
    expect(screen.getByText(/nie wymiaru frontu ani skrzynki/)).toBeTruthy();
  });

  it("adds a removed part back through the form", () => {
    const onChange = vi.fn((_interior: CabinetInterior) => true);
    render(<CabinetPartRows unit={unitOf(wardrobe)} onChange={onChange} onRestore={() => {}} />);
    fireEvent.click(screen.getByText("Dodaj wyposażenie"));
    fireEvent.change(screen.getByLabelText("Rodzaj elementu"), { target: { value: "rods" } });
    fireEvent.change(screen.getByLabelText("średnica (mm)"), { target: { value: "25" } });
    fireEvent.change(screen.getByLabelText("długość (mm)"), { target: { value: "873" } });
    fireEvent.click(screen.getByText("Dodaj"));
    expect(onChange.mock.calls[0]![0].columns).toEqual([
      { widthMm: null, shelves: 0, rods: 1, drawers: 0, rodsSizes: ["Ø 25, dł. 873"] },
    ]);
  });
});
