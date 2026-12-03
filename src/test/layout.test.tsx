import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LayoutEditor } from "@/components/layout/LayoutEditor";
import { LayoutPlanSvg } from "@/components/layout/LayoutPlanSvg";
import { createLayout, deriveLegacyLayout, getRoomLayout, type RoomLayout } from "@/lib/layout";
import { closureError, openBoundary, wallPoint, wallSegments } from "@/lib/layout-geometry";
import {
  analyzeRedFlags,
  createMeasurementProject,
  loadProjects,
  saveProjects,
  withUpdatedLayout,
} from "@/lib/measurements";

const round = (p: [number, number]) => p.map((v) => Math.round(v * 10) / 10);
const layoutOf = (lengths: number[], patch: Partial<RoomLayout> = {}): RoomLayout => ({
  ...createLayout(
    lengths.length === 4
      ? "closed"
      : lengths.length === 3
        ? "U"
        : lengths.length === 2
          ? "L"
          : "line",
    lengths,
  ),
  ...patch,
});

describe("wall geometry", () => {
  it("draws A, B, C clockwise from the left with the interior on the right", () => {
    const walls = wallSegments(layoutOf([3000, 2400, 3000]));
    expect(walls.map((wall) => [wall.id, round(wall.start), round(wall.end)])).toEqual([
      ["A", [0, 0], [0, 3000]],
      ["B", [0, 3000], [2400, 3000]],
      ["C", [2400, 3000], [2400, 0]],
    ]);
    // Normalne do środka: A w prawo, B do przodu, C w lewo.
    expect(walls.map((wall) => round(wall.normal))).toEqual([
      [1, -0],
      [0, -1],
      [-1, -0],
    ]);
    // Odległość od lewego końca ściany patrząc ze środka.
    expect(round(wallPoint(walls[1]!, 600, 100))).toEqual([600, 2900]);
    expect(openBoundary(layoutOf([3000, 2400, 3000])).map(round)).toEqual([
      [2400, 0],
      [0, 0],
    ]);
  });

  it("uses real corner angles and measures how far a closed outline misses", () => {
    const skew = wallSegments(layoutOf([3000, 2400], { cornersDeg: [88.5] }));
    // Narożnik 88,5°: ściana B odchyla się o 1,5° do wnętrza.
    expect(Math.atan2(skew[1]!.dir[1], skew[1]!.dir[0]) * (180 / Math.PI)).toBeCloseTo(-1.5, 6);
    expect(closureError(layoutOf([3000, 2400, 3000, 2400]))!.gapMm).toBeCloseTo(0, 6);
    const off = closureError(layoutOf([3000, 2400, 2980, 2400]))!;
    expect(off.gapMm).toBeCloseTo(20, 6);
    expect(closureError(layoutOf([3000, 2400]))).toBeNull();
  });
});

describe("legacy room measurements", () => {
  beforeEach(() => window.localStorage.clear());

  it("turns walls and a niche into a layout and flags an outline that does not close", () => {
    const walls = deriveLegacyLayout([
      { id: "l", label: "Ściana lewa", valueMm: 2645 },
      { id: "t", label: "Ściana tylna", valueMm: 3200 },
    ])!;
    expect(walls.walls).toEqual([
      { id: "A", lengthMm: 2645 },
      { id: "B", lengthMm: 3200 },
    ]);
    expect(walls.firstWall).toBe("lewa");

    const niche = deriveLegacyLayout([
      { id: "s", label: "Szerokość wnęki", valueMm: 2400 },
      { id: "g", label: "Głębokość wnęki", valueMm: 620 },
    ])!;
    expect(niche.walls.map((wall) => wall.lengthMm)).toEqual([620, 2400, 620]);
    // Ściany niesąsiadujące (lewa i prawa bez tylnej) nie dają łańcucha.
    expect(
      deriveLegacyLayout([
        { id: "l", label: "Ściana lewa", valueMm: 2000 },
        { id: "p", label: "Ściana prawa", valueMm: 2000 },
      ]),
    ).toBeNull();

    const titles = analyzeRedFlags([], layoutOf([3000, 2400, 2980, 2400])).map((f) => f.title);
    expect(titles).toEqual(["Obrys pomieszczenia się nie domyka"]);
  });

  it("moves the walls out of the table when the layout is saved and keeps it across reloads", () => {
    const project = createMeasurementProject("Kuchnia", "Test", "k", "room");
    project.measurements = [
      { id: "l", label: "Ściana lewa", valueMm: 2645 },
      { id: "o", label: "Okno", valueMm: 820 },
    ];
    expect(getRoomLayout(project)?.walls).toEqual([{ id: "A", lengthMm: 2645 }]);
    const saved = withUpdatedLayout(project, layoutOf([2645, 3200], { heightMm: 2600 }));
    expect(saved.measurements.map((item) => item.label)).toEqual(["Okno"]);
    window.localStorage.setItem("stolarz_pomiary_kitchen_restored_v1", "done");
    saveProjects([saved]);
    expect(loadProjects()[0]?.layout).toEqual(saved.layout);
  });
});

describe("plan and editor", () => {
  afterEach(cleanup);

  it("labels walls, non-square corners, the open side and the ceiling slope", () => {
    const layout = layoutOf([3000, 2400, 3000], {
      cornersDeg: [88.5, 90],
      heightMm: 2600,
      ceilingSlope: { wallId: "B", lowHeightMm: 1200, widthMm: 900 },
    });
    const { container } = render(<LayoutPlanSvg layout={layout} />);
    expect([...container.querySelectorAll("[data-wall]")].map((g) => g.textContent)).toEqual([
      "A · 3000 mm",
      "B · 2400 mm",
      "C · 3000 mm",
    ]);
    expect(container.querySelector('[data-corner="A/B"]')?.textContent).toBe("88,5°");
    expect(container.querySelector('[data-corner="B/C"]')).toBeNull();
    expect(container.querySelector('[data-open="true"]')).toBeTruthy();
    expect(container.querySelector('[data-ceiling-slope="true"]')?.textContent).toContain("1200");
    expect(container.textContent).toContain("Wysokość pomieszczenia 2600 mm");
  });

  it("saves an L layout with an angle and height", () => {
    const onSave = vi.fn((_layout: RoomLayout) => true);
    render(<LayoutEditor layout={null} onClose={() => {}} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText("Ściana A (mm)"), { target: { value: "3600" } });
    fireEvent.change(screen.getByLabelText("Ściana B (mm)"), { target: { value: "2400" } });
    fireEvent.change(screen.getByLabelText(/Narożnik A\/B/), { target: { value: "91.5" } });
    fireEvent.change(screen.getByLabelText(/Wysokość pomieszczenia/), {
      target: { value: "2650" },
    });
    fireEvent.click(screen.getByText("Zapisz układ"));
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      walls: [
        { id: "A", lengthMm: 3600 },
        { id: "B", lengthMm: 2400 },
      ],
      cornersDeg: [91.5],
      closed: false,
      heightMm: 2650,
    });
  });

  it("switches to a closed room with four walls and four corners", () => {
    const onSave = vi.fn((_layout: RoomLayout) => true);
    render(<LayoutEditor layout={layoutOf([3000, 2400])} onClose={() => {}} onSave={onSave} />);
    fireEvent.click(screen.getByText("Zamknięte"));
    fireEvent.change(screen.getByLabelText("Ściana C (mm)"), { target: { value: "3000" } });
    fireEvent.change(screen.getByLabelText("Ściana D (mm)"), { target: { value: "2400" } });
    fireEvent.click(screen.getByText("Zapisz układ"));
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      closed: true,
      cornersDeg: [90, 90, 90, 90],
    });
  });
});
