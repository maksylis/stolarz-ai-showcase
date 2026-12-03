import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AuditBadge } from "@/components/AuditBadge";
import { cabinetBounds, getWorldSolids } from "@/lib/cabinet-geometry";
import { getCabinetUnits } from "@/lib/furniture";
import { getIsometricShapes } from "@/lib/isometric";
import { createLayout } from "@/lib/layout";
import { placeFurniture, wallRect, wallRowUnits } from "@/lib/layout-placement";
import { buildLayoutScene } from "@/lib/layout-scene";
import { applyLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type MeasurementItem,
} from "@/lib/measurements";
import { buildReport } from "@/lib/report";
import { bareWalls } from "@/lib/report-walls";
import { collides } from "@/lib/wall-fit";

const item = (
  id: string,
  label: string,
  widthMm: number,
  heightMm = 820,
  alongMm: number | null = null,
): MeasurementItem => ({
  id,
  label,
  valueMm: heightMm,
  dimensions: { heightMm, widthMm, depthMm: heightMm === 720 ? 320 : 560 },
  placement: { wallId: "A", alongMm },
});
const column = item("s", "Słupek na lodówkę", 600, 2100);
const upper = (id: string, alongMm: number | null = null) =>
  item(id, "Szafka wisząca", 600, 720, alongMm);

const layout = createLayout("L", [3600, 2400]);
const place = (measurements: MeasurementItem[]) => placeFurniture({ measurements }, layout);
const at = (measurements: MeasurementItem[]) =>
  Object.fromEntries(place(measurements).placed.map((unit) => [unit.unit.id, unit.alongMm]));

function expectNoOverlap(measurements: MeasurementItem[]) {
  const placed = place(measurements).placed;
  placed.forEach((unit, i) =>
    placed.slice(i + 1).forEach((other) => {
      expect(collides(wallRect(unit), wallRect(other)), `${unit.unit.id}/${other.unit.id}`).toBe(
        false,
      );
    }),
  );
}
const overlaps = (measurements: MeasurementItem[]) =>
  analyzeRedFlags(measurements, layout).filter(
    (flag) => flag.title === "Szafki nachodzą na siebie",
  );

describe("no overlapping solids on a wall", () => {
  it("starts a wall cabinet next to the tall column, not inside it", () => {
    // Kolejność w tabeli nie ma znaczenia: słupek i tak jest przeszkodą.
    for (const items of [
      [column, upper("u")],
      [upper("u"), column],
    ]) {
      expect(at(items)).toEqual({ s: 0, u: 600 });
      expectNoOverlap(items);
    }
  });

  it("takes the first free place from the left and skips explicit cabinets", () => {
    const items = [column, upper("fixed", 1200), upper("u1"), upper("u2")];
    expect(at(items)).toEqual({ s: 0, fixed: 1200, u1: 600, u2: 1800 });
    expectNoOverlap(items);
  });

  it("puts a new base cabinet behind the column and the existing run", () => {
    const items = [column, item("a", "Zmywarka", 600), item("b", "Szafka dolna", 800)];
    expect(at(items)).toEqual({ s: 0, a: 600, b: 1200 });
    // Słupek dodany po szafkach też nie wchodzi w żadną.
    expect(at([item("a", "Zmywarka", 600), column])).toEqual({ a: 0, s: 600 });
    // Ręcznie ustawiona dalej szafka nie jest zakrywana przez dosuwane.
    expectNoOverlap([item("f", "Zlewozmywak", 800, 820, 500), item("a", "Zmywarka", 600)]);
  });

  it("keeps solids apart in the 3D scene", () => {
    const items = [column, upper("u")];
    const scene = buildLayoutScene(layout, place(items));
    expect(scene.units.get("u")![0]).not.toBeCloseTo(scene.units.get("s")![0]);
    expectNoOverlap(items);
  });

  it("also covers cabinets dictated without a position", () => {
    const { measurements } = applyLayoutPatch(
      layout,
      toLayoutPatch({
        placements: [{ label: "szafka wisząca", wallId: "A", alongMm: null, side: null }],
      }),
      [column],
    );
    expect(place(measurements).placed.find((unit) => unit.level === "upper")!.alongMm).toBe(600);
  });

  it("reports a manual position that puts a cabinet inside another as critical", () => {
    // Słupek bez podanej pozycji sam omija ręcznie ustawioną wiszącą.
    expect(at([column, upper("u", 300)])).toEqual({ s: 900, u: 300 });
    const pinned = item("s", "Słupek na lodówkę", 600, 2100, 0);
    const flags = overlaps([pinned, upper("u", 300)]);
    expect(flags).toHaveLength(1);
    expect(flags[0]!.severity).toBe("critical");
    // Wisząca nad dolną to nie kolizja.
    expect(overlaps([item("a", "Zmywarka", 600), upper("u", 0)])).toEqual([]);
    expect(overlaps([column, upper("u", 600)])).toEqual([]);
  });

  it("keeps wall cabinets out of the column also without a room layout", () => {
    const project = createMeasurementProject("Meble", "Test", "m", "furniture");
    project.measurements = [column, upper("u")].map(({ placement: _, ...rest }) => rest);
    const units = getCabinetUnits(project);
    expect(units.find((unit) => unit.id === "u")!.xMm).toBe(600);
  });
});

describe("isometric countertop", () => {
  it("covers the same cabinets as the wall view", () => {
    const items = [
      column,
      item("a", "Szafka z szufladami", 600),
      item("b", "Zmywarka", 600),
      item("c", "Szafka pod zlewozmywak", 800),
    ];
    const placement = place(items);
    expect([placement.counters[0]!.fromMm, placement.counters[0]!.toMm]).toEqual([600, 2600]);
    const row = wallRowUnits(placement, "A");
    expect(row.filter((unit) => unit.countertop).map((unit) => unit.id)).toEqual(["a", "b", "c"]);
    const slabs = getWorldSolids(row).filter((solid) => solid.type === "countertop");
    expect([slabs[0]!.x[0], slabs.at(-1)!.x[1]]).toEqual([600, 2600]);
    expect(
      getIsometricShapes(row).some(
        (shape) => shape.type === "polygon" && shape.solid === "countertop",
      ),
    ).toBe(true);
    expect(cabinetBounds(row).widthMm).toBe(2600);
  });
});

describe("empty walls and the audit badge", () => {
  afterEach(cleanup);

  it("replaces the drawing of an empty wall with a line in the report", () => {
    const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
    project.layout = layout;
    project.measurements = [item("a", "Zmywarka", 600)];
    expect(bareWalls(layout, place(project.measurements)).map((wall) => wall.id)).toEqual(["B"]);
    const lines = buildReport(project, [], "workshop").blocks.flatMap((block) =>
      block.lines.map((line) => line.text),
    );
    expect(lines).toContain("Ściana B (2400 mm): bez zabudowy, okien i instalacji.");
  });

  it("says what is left to measure instead of claiming the project is clean", () => {
    render(<AuditBadge warnings={[]} hasMeasurements toMeasure={3} />);
    expect(screen.getByText("Do uzupełnienia: 3")).toBeTruthy();
    expect(screen.queryByText("Czysto")).toBeNull();
    cleanup();

    const warning = {
      id: "w",
      severity: "warning" as const,
      title: "Spadek podłogi",
      description: "",
      elementId: "x",
      elementLabel: "x",
      valueMm: 8,
    };
    render(<AuditBadge warnings={[warning]} hasMeasurements toMeasure={2} />);
    expect(screen.getByText("1 uwaga")).toBeTruthy();
    expect(screen.getByText("Do uzupełnienia: 2")).toBeTruthy();
    cleanup();

    render(
      <AuditBadge
        warnings={[{ ...warning, severity: "critical" }]}
        hasMeasurements
        toMeasure={2}
      />,
    );
    expect(screen.queryByText(/Do uzupełnienia/)).toBeNull();
  });
});
