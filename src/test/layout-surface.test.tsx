import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeviationsEditor } from "@/components/layout/DeviationsEditor";
import { layoutData, LayoutPlanView, WallView } from "@/components/layout/LayoutViews";
import { createLayout, ISLAND_DEFAULTS, type RoomLayout } from "@/lib/layout";
import type { SurfaceDeviation } from "@/lib/layout-items";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type ItemDeviation,
  type MeasurementItem,
} from "@/lib/measurements";
import { buildReport } from "@/lib/report";

const cabinet = (
  id: string,
  w: number,
  wallId?: string,
  deviations?: ItemDeviation[],
): MeasurementItem => ({
  id,
  label: "Szafka dolna",
  valueMm: 820,
  dimensions: { heightMm: 820, widthMm: w, depthMm: 560 },
  interior: { plinthMm: 100, columns: [] },
  ...(wallId ? { placement: { wallId, alongMm: null } } : {}),
  ...(deviations ? { deviations } : {}),
});
const floor = (
  alongMm: number,
  valueMm: number,
  floorFromWallMm = 300,
  wallId = "B",
): SurfaceDeviation => ({
  id: `f-${alongMm}-${valueMm}`,
  surface: "floor",
  wallId,
  alongMm,
  heightMm: null,
  floorFromWallMm,
  valueMm,
});
const wall = (
  wallId: string,
  alongMm: number,
  heightMm: number,
  valueMm: number,
): SurfaceDeviation => ({
  id: `w-${wallId}-${alongMm}`,
  surface: "wall",
  wallId,
  alongMm,
  heightMm,
  floorFromWallMm: null,
  valueMm,
});

function kitchen(
  patch: Partial<RoomLayout> = {},
  items = [cabinet("b1", 900, "B"), cabinet("b2", 900, "B")],
) {
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  project.layout = { ...createLayout("L", [1600, 3600]), heightMm: 2600, ...patch };
  project.measurements = items;
  return project;
}
const titles = (project: ReturnType<typeof kitchen>) =>
  analyzeRedFlags(project.measurements, project.layout).map((flag) => flag.title);

describe("floor level", () => {
  it("asks for a scribed plinth above 5 mm and longer legs above the 100 mm leg range", () => {
    expect(titles(kitchen({ deviations: [floor(500, -2), floor(1500, 3)] }))).toEqual([]);
    expect(titles(kitchen({ deviations: [floor(500, -8), floor(1500, 6)] }))).toEqual([
      "Cokół do docięcia pod nierówną podłogę",
    ]);
    expect(titles(kitchen({ deviations: [floor(500, -12), floor(1500, 15)] }))).toEqual([
      "Cokół do docięcia pod nierówną podłogę",
      "Różnica poziomu na granicy regulacji nóżek",
    ]);
    expect(titles(kitchen({ deviations: [floor(500, -12), floor(1500, 20)] }))).toEqual([
      "Cokół do docięcia pod nierówną podłogę",
      "Różnica poziomu poza zakresem nóżek",
    ]);
    // Punkt poza strefą ciągu (2 m od ściany) nie dotyczy cokołu ani nóżek — tylko sam spadek.
    expect(titles(kitchen({ deviations: [floor(500, -20, 2000)] }))).toEqual(["Spadek podłogi"]);
  });

  it("checks the floor under the island and under a single cabinet", () => {
    const island = { ...ISLAND_DEFAULTS, wallId: "B", alongMm: 1200 };
    // Wyspa: kuchenna krawędź blatu 598 + 1100 od ściany B, korpusy dalej o 20…616 mm.
    expect(titles(kitchen({ island, deviations: [floor(2000, -18, 1900)] }))).toEqual([
      "Cokół do docięcia pod nierówną podłogę",
    ]);
    const single = createMeasurementProject("Komoda", "Test", "s", "furniture");
    single.measurements = [
      cabinet("k", 1200, undefined, [
        { surface: "floor", alongMm: 100, heightMm: null, valueMm: -10 },
        { surface: "floor", alongMm: 1100, heightMm: null, valueMm: 18 },
      ]),
    ];
    expect(analyzeRedFlags(single.measurements).map((flag) => flag.title)).toEqual([
      "Cokół do docięcia pod nierówną podłogę",
      "Różnica poziomu na granicy regulacji nóżek",
    ]);
  });
});

describe("walls", () => {
  it("asks for a wall filler when the wall is out of plumb or the corner is not square", () => {
    const plumb = analyzeRedFlags(kitchen({}).measurements, {
      ...kitchen({}).layout!,
      deviations: [wall("B", 800, 2200, -9)],
    });
    expect(plumb.map((flag) => flag.title)).toEqual([
      "Ściana nie trzyma pionu — blenda przyścienna",
    ]);
    expect(plumb[0]!.description).toContain("min. 19 mm");
    const corner = analyzeRedFlags(kitchen({}).measurements, {
      ...kitchen({}).layout!,
      cornersDeg: [88.5],
    });
    expect(corner.map((flag) => flag.title)).toEqual([
      "Kąt narożnika różny od 90° — blenda przyścienna",
    ]);
    expect(corner[0]!.description).toContain("ok. 15 mm");
  });

  it("finds a niche narrower at the top than the cabinets", () => {
    const project = kitchen(
      {
        ...createLayout("U", [600, 2400, 600]),
        heightMm: 2600,
        deviations: [wall("A", 550, 2200, 8), wall("C", 50, 2200, 5)],
      },
      [cabinet("b1", 1200, "B"), cabinet("b2", 1200, "B")],
    );
    const flags = analyzeRedFlags(project.measurements, project.layout);
    expect(flags.map((flag) => flag.title)).toContain("Wnęka węższa u góry niż zabudowa");
    expect(flags.find((flag) => flag.title.startsWith("Wnęka"))!.description).toContain("2387 mm");
  });

  it("puts the allowances on the workshop card only", () => {
    const project = kitchen({
      deviations: [floor(500, -8), floor(1500, 6), wall("B", 800, 2200, -9)],
    });
    const text = (mode: "workshop" | "client") =>
      buildReport(project, [], mode)
        .blocks.map((block) => [block.heading, ...block.lines.map((l) => l.text)].join("\n"))
        .join("\n");
    expect(text("workshop")).toContain("Nierówności i naddatki");
    expect(text("workshop")).toContain("naddatek 14 mm na cokół do strugania");
    expect(text("workshop")).toContain("blenda przyścienna min. 19 mm");
    expect(text("client")).not.toContain("Nierówności");
  });
});

describe("markers and editor", () => {
  afterEach(cleanup);

  it("marks deviations on the plan and on the wall", () => {
    const data = layoutData(kitchen({ deviations: [floor(500, -8), wall("B", 800, 2200, -9)] }))!;
    const plan = render(<LayoutPlanView data={data} />).container;
    expect(plan.querySelector('[data-deviation="floor"]')?.textContent).toBe("−8");
    expect(plan.querySelector('[data-deviation="wall"]')?.textContent).toBe("−9 ↕2200");
    cleanup();
    const elevation = render(<WallView data={data} wallId="B" />).container;
    expect(elevation.querySelectorAll("[data-deviation]")).toHaveLength(2);
    cleanup();
    expect(
      render(<LayoutPlanView data={data} client />).container.querySelector("[data-deviation]"),
    ).toBeNull();
  });

  it("adds a wall point with the height buttons and a point under a cabinet", () => {
    let layout: RoomLayout = kitchen({}).layout!;
    let items = kitchen({}).measurements;
    const onSaveLayout = vi.fn((next: RoomLayout) => ((layout = next), true));
    const onSaveItems = vi.fn((next: MeasurementItem[]) => ((items = next), true));
    render(
      <DeviationsEditor
        layout={layout}
        items={items}
        onClose={() => {}}
        onSaveLayout={onSaveLayout}
        onSaveItems={onSaveItems}
      />,
    );
    fireEvent.change(screen.getByLabelText("Ściana"), { target: { value: "B" } });
    fireEvent.change(screen.getByLabelText("Od lewego końca ściany (mm)"), {
      target: { value: "800" },
    });
    fireEvent.click(screen.getByText("Góra 2200"));
    fireEvent.change(screen.getByLabelText(/Odchyłka/), { target: { value: "9" } });
    fireEvent.click(screen.getByText("− ucieka"));
    fireEvent.click(screen.getByText("Dodaj pomiar"));
    expect(layout.deviations).toEqual([
      expect.objectContaining({
        surface: "wall",
        wallId: "B",
        alongMm: 800,
        heightMm: 2200,
        valueMm: -9,
      }),
    ]);

    fireEvent.click(screen.getByText("Mebel"));
    fireEvent.change(screen.getByLabelText("Od lewego boku mebla (mm)"), {
      target: { value: "300" },
    });
    fireEvent.change(screen.getByLabelText(/Odchyłka/), { target: { value: "12" } });
    fireEvent.click(screen.getByText("Dodaj pomiar"));
    expect(items[0]!.deviations).toEqual([
      { surface: "floor", alongMm: 300, heightMm: null, valueMm: 12 },
    ]);
  });
});
