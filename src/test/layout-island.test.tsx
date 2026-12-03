import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IslandEditor } from "@/components/layout/IslandEditor";
import { IslandView, layoutData, LayoutPlanView } from "@/components/layout/LayoutViews";
import { getCabinetSolids } from "@/lib/cabinet-geometry";
import { createLayout, ISLAND_DEFAULTS, type KitchenIsland, type RoomLayout } from "@/lib/layout";
import type { Installation } from "@/lib/layout-items";
import { islandFrame, islandPoint } from "@/lib/layout-island";
import { placeFurniture } from "@/lib/layout-placement";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type FurniturePlacement,
  type MeasurementItem,
} from "@/lib/measurements";

const cabinet = (
  id: string,
  label: string,
  w: number,
  placement: FurniturePlacement,
): MeasurementItem => ({
  id,
  label,
  valueMm: 820,
  dimensions: { heightMm: 820, widthMm: w, depthMm: 560 },
  interior: { plinthMm: 100, columns: [] },
  placement,
});
const floorPoint = (
  id: string,
  kind: Installation["kind"],
  alongMm: number,
  fromWall: number,
): Installation => ({
  id,
  kind,
  wallId: "B",
  alongMm,
  heightMm: null,
  floorFromWallMm: fromWall,
  protrudeMm: 50,
  widthMm: null,
  sizeHeightMm: null,
  diameterMm: null,
  toAlongMm: null,
  toHeightMm: null,
});

const wallRun = [
  cabinet("b1", "Szafka dolna", 900, { wallId: "B", alongMm: null }),
  cabinet("b2", "Szafka dolna", 900, { wallId: "B", alongMm: null }),
];
const islandUnits = [
  cabinet("i1", "Szafka dolna zlewowa", 900, { wallId: "island", alongMm: null, side: "kitchen" }),
  cabinet("i2", "Szafka pod płytę indukcyjną", 800, {
    wallId: "island",
    alongMm: null,
    side: "kitchen",
  }),
];

function kitchen(
  island: Partial<KitchenIsland> = {},
  items: MeasurementItem[] = wallRun,
  layout: Partial<RoomLayout> = {},
) {
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  project.layout = {
    ...createLayout("L", [1600, 3600]),
    heightMm: 2600,
    // Wyspa z barkiem (nawis 300 na hokery); domyślnie wyspa ma nawis tylko 20 mm.
    island: { ...ISLAND_DEFAULTS, wallId: "B", alongMm: 1200, overhangMm: 300, ...island },
    ...layout,
  };
  project.measurements = items;
  return project;
}
const titles = (project: ReturnType<typeof kitchen>) =>
  analyzeRedFlags(project.measurements, project.layout).map((flag) => flag.title);

describe("kitchen island", () => {
  it("builds a one-sided island with a finished 18 mm back and a bar overhang", () => {
    const project = kitchen();
    const placement = placeFurniture(project, project.layout!);
    const island = placement.island!;
    // Blat 20 → fronty 18 → korpus 560 → plecy z płyty 18 → występ barowy 300.
    expect(island.layers).toEqual({
      kitchenFront: 20,
      kitchenBody: 38,
      bodyEnd: 616,
      counterEnd: 916,
    });
    expect(island.lengthMm).toBe(2200);
    // Przejście od krawędzi blatu ciągu ściany B (598 mm od ściany) — 1100 mm.
    const frame = islandFrame(project.layout!, placement, island)!;
    const kitchenEdge = islandPoint(frame, 0, 0);
    expect(kitchenEdge[1]).toBeCloseTo(1600 - 598 - 1100, 6);
    expect(titles(project)).toEqual([]);
  });

  it("places cabinets on the island and gives them a finished back", () => {
    const project = kitchen({}, [...wallRun, ...islandUnits]);
    const placement = placeFurniture(project, project.layout!);
    expect(placement.island!.units.map((unit) => [unit.unit.id, unit.side, unit.alongMm])).toEqual([
      ["i1", "kitchen", 0],
      ["i2", "kitchen", 900],
    ]);
    expect(placement.unassigned).toEqual([]);
    const back = getCabinetSolids(placement.island!.units[0]!.unit).find(
      (solid) => solid.type === "back",
    )!;
    expect(back.z).toEqual([560, 578]);
    expect(
      getCabinetSolids(placement.island!.units[0]!.unit).some((s) => s.type === "countertop"),
    ).toBe(false);

    const two = placeFurniture(
      kitchen({ twoSided: true }),
      kitchen({ twoSided: true }).layout!,
    ).island!;
    expect(two.layers).toEqual({
      kitchenFront: 20,
      kitchenBody: 38,
      bodyEnd: 916,
      counterEnd: 1216,
    });
  });

  it("checks passages: below 1000 mm critical, below 1100 mm a warning", () => {
    expect(titles(kitchen({ gapMm: 1050 }))).toEqual(["Wąskie przejście przy wyspie"]);
    expect(titles(kitchen({ gapMm: 900 }))).toEqual(["Za wąskie przejście przy wyspie"]);
    // Wyspa za blisko gołej ściany A (koniec wyspy 600 mm od ściany): droga komunikacyjna.
    expect(titles(kitchen({ alongMm: 600 }))).toEqual([
      "Za wąskie przejście między wyspą a ścianą",
    ]);
  });

  it("requires floor connections under a sink and a hob on the island", () => {
    expect(titles(kitchen({}, [...wallRun, ...islandUnits]))).toEqual([
      "Brak przyłączy pod zlewem na wyspie",
      "Brak zasilania pod płytą na wyspie",
    ]);
    const served = kitchen({}, [...wallRun, ...islandUnits], {
      installations: [
        floorPoint("w", "water", 2000, 2000),
        floorPoint("k", "waste", 2100, 2000),
        floorPoint("p", "socket400", 1600, 2000),
      ],
    });
    expect(titles(served)).toEqual([]);
  });

  it("turns the island by 90°: it starts at the run and the kitchen side faces left", () => {
    const project = kitchen({ rotationDeg: 90 });
    const placement = placeFurniture(project, project.layout!);
    const frame = islandFrame(project.layout!, placement, placement.island!)!;
    expect(frame.u.map(Math.round)).toEqual([0, -1]);
    expect(frame.n.map(Math.round)).toEqual([1, 0]);
  });
});

describe("island drawings and editor", () => {
  afterEach(cleanup);

  it("draws the island on the plan and from both sides", () => {
    const data = layoutData(kitchen({}, [...wallRun, ...islandUnits]))!;
    const plan = render(<LayoutPlanView data={data} />).container;
    expect(plan.querySelector('[data-island="true"]')).toBeTruthy();
    expect(plan.querySelector('[data-island-back="board"]')).toBeTruthy();
    expect(plan.querySelectorAll("[data-island-unit]")).toHaveLength(2);
    expect(plan.querySelector("[data-island-gap]")?.getAttribute("data-island-gap")).toBe("1100");
    cleanup();
    const kitchenSide = render(<IslandView data={data} side="kitchen" />).container;
    expect(kitchenSide.querySelectorAll("rect[data-island-unit]")).toHaveLength(2);
    cleanup();
    const salon = render(<IslandView data={data} side="salon" />).container;
    expect(salon.textContent).toContain("plecy z płyty 18 mm");
  });

  it("adds a two-sided island turned by 90°", () => {
    const onSave = vi.fn((_layout: RoomLayout) => true);
    render(
      <IslandEditor
        layout={{ ...createLayout("L", [1600, 3600]) }}
        onClose={() => {}}
        onSave={onSave}
      />,
    );
    fireEvent.change(screen.getByLabelText("Ustawienie"), { target: { value: "90" } });
    fireEvent.click(screen.getByText(/Dwustronna/));
    fireEvent.change(screen.getByLabelText("Przejście od ciągu ściany (mm)"), {
      target: { value: "1150" },
    });
    fireEvent.change(screen.getByLabelText("Głębokość korpusu od salonu"), {
      target: { value: "350" },
    });
    fireEvent.click(screen.getByText("Zapisz"));
    expect(onSave.mock.calls[0]![0].island).toMatchObject({
      wallId: "B",
      rotationDeg: 90,
      twoSided: true,
      gapMm: 1150,
      salonDepthMm: 350,
      kitchenDepthMm: 560,
      // Nowa wyspa bez barku: blat wystaje tylko 20 mm (nie wisi w powietrzu).
      overhangMm: 20,
      lengthMm: 2200,
    });
  });
});
