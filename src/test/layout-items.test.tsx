import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LayoutItemsEditor } from "@/components/layout/LayoutItemsEditor";
import { LayoutPlanSvg } from "@/components/layout/LayoutPlanSvg";
import { WallElevation } from "@/components/layout/WallElevation";
import { convertLegacy, createLayout, type RoomLayout } from "@/lib/layout";
import { ceilingAlongWall } from "@/lib/layout-geometry";
import type { Installation, Opening } from "@/lib/layout-items";
import {
  analyzeRedFlags,
  createMeasurementProject,
  withUpdatedLayout,
  type MeasurementItem,
  type RoomMeta,
} from "@/lib/measurements";

const room = (id: string, label: string, valueMm: number, meta: RoomMeta): MeasurementItem => ({
  id,
  label,
  valueMm,
  room: meta,
});
const legacy: MeasurementItem[] = [
  room("l", "Ściana lewa", 3000, {
    kind: "sciana",
    role: "szerokosc",
    wall: "lewa",
    element: "sciana-lewa",
  }),
  room("t", "Ściana tylna", 2400, {
    kind: "sciana",
    role: "szerokosc",
    wall: "tylna",
    element: "sciana-tylna",
  }),
  room("o1", "Okno szerokość", 900, {
    kind: "okno",
    role: "szerokosc",
    wall: "tylna",
    element: "okno-1",
  }),
  room("o2", "Okno od narożnika", 600, {
    kind: "okno",
    role: "odleglosc",
    wall: "tylna",
    element: "okno-1",
  }),
  room("o3", "Parapet", 860, { kind: "okno", role: "wysokosc", wall: "tylna", element: "okno-1" }),
  room("g", "Gniazdko lewa", 420, {
    kind: "gniazdko",
    role: "wysokosc",
    wall: "lewa",
    element: "gniazdko-1",
  }),
  { id: "x", label: "Okno", valueMm: 820 },
];

const opening = (patch: Partial<Opening>): Opening => ({
  id: "o",
  kind: "window",
  wallId: "B",
  alongMm: 600,
  widthMm: 900,
  heightMm: 1200,
  bottomMm: 900,
  hinge: "left",
  opensInward: true,
  frameMm: 0,
  sill: null,
  revealMm: null,
  counterInNiche: false,
  ...patch,
});
const point = (patch: Partial<Installation>): Installation => ({
  id: "i",
  kind: "socket",
  wallId: "A",
  alongMm: 500,
  heightMm: 1100,
  floorFromWallMm: null,
  protrudeMm: null,
  widthMm: null,
  sizeHeightMm: null,
  diameterMm: null,
  toAlongMm: null,
  toHeightMm: null,
  ...patch,
});
const layoutWith = (patch: Partial<RoomLayout>): RoomLayout => ({
  ...createLayout("U", [3000, 2400, 3000]),
  heightMm: 2600,
  ...patch,
});

describe("openings and installations from older measurements", () => {
  it("moves windows and sockets onto the walls and keeps what cannot be placed", () => {
    const { layout, usedIds, unplaced } = convertLegacy(legacy)!;
    expect(layout.openings).toEqual([
      expect.objectContaining({
        kind: "window",
        wallId: "B",
        alongMm: 600,
        widthMm: 900,
        bottomMm: 860,
        sill: { topMm: 860, thicknessMm: 20, projectionMm: 0, sideOverhangMm: 0 },
      }),
    ]);
    // Bez odległości od narożnika: na środku ściany, położenie przyjęte.
    expect(layout.installations).toEqual([
      expect.objectContaining({
        kind: "socket",
        wallId: "A",
        alongMm: 1500,
        heightMm: 420,
        estimated: true,
      }),
    ]);
    expect(usedIds.sort()).toEqual(["g", "l", "o1", "o2", "o3", "t"]);
    expect(unplaced).toEqual(["Okno 820 mm"]);

    const project = createMeasurementProject("Kuchnia", "Test", "k", "room");
    project.measurements = legacy;
    const saved = withUpdatedLayout(project, layout);
    expect(saved.measurements.map((item) => item.id)).toEqual(["x"]);
    // Zapisany układ: stare reguły gniazdek i parapetów liczą elementy układu.
    expect(saved.redFlags.map((flag) => flag.title)).toEqual(
      expect.arrayContaining(["Gniazdko poniżej 450 mm", "Niski parapet względem blatu roboczego"]),
    );
  });

  it("flags openings outside the wall, overlapping or higher than the room", () => {
    const titles = (layout: RoomLayout) => analyzeRedFlags([], layout).map((flag) => flag.title);
    expect(titles(layoutWith({ openings: [opening({ alongMm: 2000 })] }))).toEqual([
      "Okno poza ścianą",
    ]);
    expect(
      titles(
        layoutWith({
          openings: [
            opening({ id: "a" }),
            opening({ id: "b", kind: "door", alongMm: 1200, bottomMm: 0 }),
          ],
        }),
      ),
    ).toEqual(["Otwory nachodzą na siebie"]);
    expect(titles(layoutWith({ openings: [opening({ bottomMm: 1500 })] }))).toEqual([
      "Okno wyższe niż pomieszczenie",
    ]);
    expect(titles(layoutWith({ installations: [point({ alongMm: 3500 })] }))).toEqual([
      "Gniazdko 230 V poza ścianą",
    ]);
  });
});

describe("drawings", () => {
  afterEach(cleanup);

  it("draws windows with a sill, door swings and installations on the plan", () => {
    const layout = layoutWith({
      openings: [
        opening({ sill: { topMm: 900, thicknessMm: 30, projectionMm: 60, sideOverhangMm: 40 } }),
        opening({
          id: "d",
          kind: "door",
          wallId: "A",
          alongMm: 200,
          widthMm: 800,
          opensInward: false,
          frameMm: 60,
        }),
      ],
      installations: [
        point({}),
        point({ id: "f", kind: "water", floorFromWallMm: 1200, heightMm: null }),
        point({ id: "r", kind: "riser", alongMm: 0, diameterMm: 110 }),
        point({
          id: "g",
          kind: "radiator",
          wallId: "C",
          widthMm: 800,
          sizeHeightMm: 600,
          heightMm: 150,
          protrudeMm: 100,
        }),
      ],
    });
    const { container } = render(<LayoutPlanSvg layout={layout} />);
    expect(container.querySelector('[data-opening="window"] [data-sill]')).toBeTruthy();
    expect(container.querySelector('[data-door-swing="out"]')).toBeTruthy();
    expect(container.querySelector('[data-installation="water"][data-floor="true"]')).toBeTruthy();
    expect(container.querySelector('[data-installation="riser"]')?.textContent).toBe("Pion Ø110");
    expect(container.querySelector('[data-installation="radiator"]')).toBeTruthy();
    cleanup();

    // Rozwinięcie ściany B: okno z parapetem; gniazdko w podłodze nie trafia na ścianę.
    const wall = render(<WallElevation layout={layout} wallId="B" />).container;
    expect(wall.querySelector('[data-opening="window"]')?.textContent).toContain("Okno 900×1200");
    expect(wall.querySelector('[data-opening="window"]')?.textContent).toContain("parapet 900");
    expect(wall.querySelector('[data-installation="water"]')).toBeNull();
  });

  it("follows a sloped ceiling along the neighbouring walls", () => {
    const layout = layoutWith({ ceilingSlope: { wallId: "B", lowHeightMm: 1200, widthMm: 1000 } });
    expect(ceilingAlongWall(layout, "B")).toEqual([
      [0, 1200],
      [2400, 1200],
    ]);
    // A kończy się przy B, C się przy niej zaczyna.
    expect(ceilingAlongWall(layout, "A")).toEqual([
      [0, 2600],
      [2000, 2600],
      [3000, 1200],
    ]);
    expect(ceilingAlongWall(layout, "C")[0]).toEqual([0, 1200]);
  });
});

describe("items editor", () => {
  afterEach(cleanup);

  it("adds a window with a sill, then edits and removes it", () => {
    let layout = layoutWith({});
    const onSave = vi.fn((next: RoomLayout) => {
      layout = next;
      return true;
    });
    const { rerender } = render(
      <LayoutItemsEditor layout={layout} onClose={() => {}} onSave={onSave} />,
    );
    fireEvent.change(screen.getByLabelText("Rodzaj elementu"), { target: { value: "window" } });
    fireEvent.click(screen.getByText("Dodaj"));
    fireEvent.change(screen.getByLabelText("Ściana"), { target: { value: "B" } });
    fireEvent.change(screen.getByLabelText("Od lewego końca ściany (mm)"), {
      target: { value: "600" },
    });
    fireEvent.change(screen.getByLabelText("Szerokość okna (mm)"), { target: { value: "900" } });
    fireEvent.change(screen.getByLabelText("Wysokość dolnej krawędzi od podłogi (mm)"), {
      target: { value: "880" },
    });
    // Szczegóły parapetu są schowane, dopóki stolarz ich nie rozwinie.
    expect(screen.queryByLabelText("Parapet: wystaje ze ściany (mm)")).toBeNull();
    fireEvent.click(screen.getByText("+ Szczegóły parapetu i skrzydła"));
    fireEvent.change(screen.getByLabelText("Parapet: góra od podłogi (mm)"), {
      target: { value: "900" },
    });
    fireEvent.change(screen.getByLabelText("Parapet: wystaje ze ściany (mm)"), {
      target: { value: "60" },
    });
    fireEvent.click(screen.getByText("Zapisz"));
    expect(layout.openings).toEqual([
      expect.objectContaining({
        kind: "window",
        wallId: "B",
        alongMm: 600,
        widthMm: 900,
        bottomMm: 880,
        sill: { topMm: 900, thicknessMm: 20, projectionMm: 60, sideOverhangMm: 25 },
      }),
    ]);

    rerender(<LayoutItemsEditor layout={layout} onClose={() => {}} onSave={onSave} />);
    const list = screen.getByLabelText("Elementy na ścianach");
    fireEvent.click(within(list).getByLabelText(/^Edytuj Okno/));
    fireEvent.change(screen.getByLabelText("Szerokość okna (mm)"), { target: { value: "1000" } });
    fireEvent.click(screen.getByText("Zapisz"));
    expect(layout.openings[0]?.widthMm).toBe(1000);

    rerender(<LayoutItemsEditor layout={layout} onClose={() => {}} onSave={onSave} />);
    fireEvent.click(
      within(screen.getByLabelText("Elementy na ścianach")).getByLabelText(/^Usuń Okno/),
    );
    expect(layout.openings).toEqual([]);
  });

  it("switches a water point between the wall and the floor", () => {
    let layout = layoutWith({});
    const onSave = vi.fn((next: RoomLayout) => {
      layout = next;
      return true;
    });
    render(<LayoutItemsEditor layout={layout} onClose={() => {}} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText("Rodzaj elementu"), { target: { value: "water" } });
    fireEvent.click(screen.getByText("Dodaj"));
    fireEvent.change(screen.getByLabelText("Od lewego końca ściany (mm)"), {
      target: { value: "800" },
    });
    fireEvent.change(screen.getByLabelText("Wysokość od podłogi (mm)"), {
      target: { value: "500" },
    });
    expect(screen.queryByLabelText("Odległość od ściany (mm)")).toBeNull();
    fireEvent.click(screen.getByText("W podłodze (pod wyspę)"));
    expect(screen.queryByLabelText("Wysokość od podłogi (mm)")).toBeNull();
    fireEvent.change(screen.getByLabelText("Odległość od ściany (mm)"), {
      target: { value: "1500" },
    });
    fireEvent.click(screen.getByText("Zapisz"));
    expect(layout.installations[0]).toMatchObject({
      kind: "water",
      alongMm: 800,
      floorFromWallMm: 1500,
      heightMm: null,
    });
  });

  it("puts the sill on the window bottom when only its details are given", () => {
    let layout = layoutWith({});
    const onSave = vi.fn((next: RoomLayout) => {
      layout = next;
      return true;
    });
    render(<LayoutItemsEditor layout={layout} onClose={() => {}} onSave={onSave} />);
    fireEvent.click(screen.getByText("Dodaj"));
    fireEvent.change(screen.getByLabelText("Od lewego końca ściany (mm)"), {
      target: { value: "300" },
    });
    fireEvent.change(screen.getByLabelText("Szerokość okna (mm)"), { target: { value: "900" } });
    fireEvent.change(screen.getByLabelText("Wysokość dolnej krawędzi od podłogi (mm)"), {
      target: { value: "850" },
    });
    fireEvent.click(screen.getByText("+ Szczegóły parapetu i skrzydła"));
    fireEvent.change(screen.getByLabelText("Parapet: grubość (mm)"), { target: { value: "30" } });
    fireEvent.click(screen.getByText("Zapisz"));
    expect(layout.openings[0]?.sill).toMatchObject({ topMm: 850, thicknessMm: 30 });
  });
});
