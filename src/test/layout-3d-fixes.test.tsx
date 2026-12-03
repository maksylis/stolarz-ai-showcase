import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { IslandElevation } from "@/components/layout/IslandViews";
import { layoutData } from "@/components/layout/LayoutViews";
import { createLayout, ISLAND_DEFAULTS, type RoomLayout } from "@/lib/layout";
import { islandFillers, placeIsland } from "@/lib/layout-island";
import type { SurfaceDeviation } from "@/lib/layout-items";
import { placeFurniture } from "@/lib/layout-placement";
import { buildLayoutScene } from "@/lib/layout-scene";
import { WALL_DRAW_MM } from "@/lib/layout-geometry";
import { surfaceNotes } from "@/lib/layout-audit-surface";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type MeasurementItem,
} from "@/lib/measurements";

const hob: MeasurementItem = {
  id: "plyta",
  label: "Szafka pod płytę",
  valueMm: 820,
  dimensions: { heightMm: 820, widthMm: 800, depthMm: 560 },
  placement: { wallId: "island", alongMm: null, side: "kitchen" },
};

const withIsland = (twoSided = false): RoomLayout => ({
  ...createLayout("L", [3600, 2400]),
  island: { ...ISLAND_DEFAULTS, wallId: "A", alongMm: 600, lengthMm: 2200, twoSided },
});

const wallDeviation: SurfaceDeviation = {
  id: "d",
  surface: "wall",
  wallId: "A",
  alongMm: 400,
  heightMm: 2200,
  floorFromWallMm: null,
  valueMm: -8,
};

/** Czy odcinki pokrywają całą długość [0, length]. */
function covers(ranges: Array<[number, number]>, length: number) {
  let end = 0;
  for (const [a, b] of [...ranges].sort((p, q) => p[0] - q[0])) {
    if (a > end + 1) return false;
    end = Math.max(end, b);
  }
  return end >= length - 1;
}

describe("island base next to a single cabinet", () => {
  afterEach(cleanup);

  it("fills the whole length, with a visible division", () => {
    for (const alongMm of [null, 700]) {
      const item = { ...hob, placement: { ...hob.placement!, alongMm } };
      const island = placeIsland({ measurements: [item] }, withIsland())!;
      const carcass = islandFillers(island)
        .filter((filler) => filler.part === "carcass" && filler.side === "kitchen")
        .map((filler): [number, number] => [filler.l0, filler.l1]);
      const unit = island.units[0]!;
      expect(covers([...carcass, [unit.alongMm, unit.alongMm + unit.widthMm]], 2200)).toBe(true);
      const fronts = islandFillers(island).filter((filler) => filler.part === "front");
      expect(fronts.length).toBeGreaterThan(0);
      for (const front of fronts) {
        // Front dopełnienia nie wchodzi na szafkę.
        expect(front.l1 <= unit.alongMm || front.l0 >= unit.alongMm + unit.widthMm).toBe(true);
      }
    }
  });

  it("covers both sides of a two-sided island and puts the base into 3D and 2D", () => {
    const layout = withIsland(true);
    const island = placeIsland({ measurements: [hob] }, layout)!;
    const salon = islandFillers(island).filter(
      (filler) => filler.side === "salon" && filler.part === "front",
    );
    expect(salon).toHaveLength(1);
    expect(salon[0]!.l1 - salon[0]!.l0).toBeCloseTo(2200 - 4);

    const scene = buildLayoutScene(layout, placeFurniture({ measurements: [hob] }, layout));
    expect(scene.prisms.some((prism) => prism.group === "island-base")).toBe(true);

    const { container } = render(
      <IslandElevation placement={island} side="kitchen" numbers={new Map()} />,
    );
    expect(container.querySelectorAll("[data-island-filler]")).toHaveLength(1);
  });
});

describe("window sill in 3D", () => {
  it("does not share a plane with the wall below the window", () => {
    const layout: RoomLayout = {
      ...createLayout("L", [3600, 2400]),
      openings: [
        {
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
          sill: { topMm: 900, thicknessMm: 20, projectionMm: 40, sideOverhangMm: 0 },
          revealMm: null,
          counterInNiche: false,
        },
      ],
    };
    const scene = buildLayoutScene(layout, placeFurniture({ measurements: [] }, layout));
    const sill = scene.prisms.find((prism) => prism.material === "counter" && prism.z[1] === 40)!;
    const heights = sill.profile.map(([, y]) => y);
    const along = sill.profile.map(([x]) => x);
    expect(Math.max(...heights)).toBe(902);
    expect([Math.min(...along), Math.max(...along)]).toEqual([599, 1501]);
  });

  it("covers the whole bottom of the window niche, so no wall shows behind it", () => {
    const sillOf = (revealMm: number | null) => {
      const layout: RoomLayout = {
        ...createLayout("L", [3600, 2400]),
        openings: [
          {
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
            sill: { topMm: 900, thicknessMm: 20, projectionMm: 40, sideOverhangMm: 25 },
            revealMm,
            counterInNiche: false,
          },
        ],
      };
      const scene = buildLayoutScene(layout, placeFurniture({ measurements: [] }, layout));
      return scene.prisms.find((prism) => prism.material === "counter")!;
    };
    // Mur rysowany 120 mm: parapet od płaszczyzny okna (cała grubość) do 40 mm przed lico.
    expect(sillOf(null).z).toEqual([-(WALL_DRAW_MM - 1), 40]);
    // Podana głębokość wnęki: od niej.
    expect(sillOf(80).z).toEqual([-79, 40]);
    // Wypust 25 mm na boki otworu.
    const along = sillOf(null).profile.map(([x]) => x);
    expect([Math.min(...along), Math.max(...along)]).toEqual([574, 1526]);
  });
});

describe("wall and floor deviations", () => {
  const layout: RoomLayout = {
    ...createLayout("L", [3600, 2400]),
    deviations: [
      wallDeviation,
      {
        ...wallDeviation,
        id: "f",
        surface: "floor",
        heightMm: null,
        floorFromWallMm: 300,
        valueMm: 12,
      },
    ],
  };

  it("marks each measurement at its exact place in 3D", () => {
    const scene = buildLayoutScene(layout, placeFurniture({ measurements: [] }, layout));
    expect(scene.markers.map((marker) => marker.label)).toEqual(["−8 mm", "+12 mm"]);
    const [wall, floor] = scene.markers;
    expect(wall!.from[1]).toBeCloseTo(2.2);
    expect(floor!.from[1]).toBeCloseTo(0);
    expect(floor!.to[1]).toBeCloseTo(0.25);
    // Znacznik na ścianie wystaje w stronę pokoju, nie w górę.
    expect(wall!.to[1]).toBeCloseTo(wall!.from[1]);
  });

  it("marks measurements saved with a cabinet", () => {
    const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
    project.layout = createLayout("L", [3600, 2400]);
    project.measurements = [
      {
        ...hob,
        placement: { wallId: "A", alongMm: 1000 },
        deviations: [{ surface: "floor", alongMm: 200, heightMm: null, valueMm: -6 }],
      },
    ];
    const data = layoutData(project)!;
    const scene = buildLayoutScene(data.layout, data.placement, data.unitDeviations);
    expect(scene.markers.map((marker) => marker.label)).toEqual(["−6 mm"]);
  });

  it("warns about an out-of-plumb wall with no cabinets on it", () => {
    const flags = analyzeRedFlags([], layout);
    const plumb = flags.find((flag) => flag.id === "flag-surface-wall-A-plumb")!;
    expect(plumb.description).toContain("Ściana A: odchyłka −8 mm");
    // Bez zabudowy nie dopisujemy jeszcze blendy do rozkroju.
    expect(surfaceNotes(layout, placeFurniture({ measurements: [] }, layout), [])).toEqual([]);

    // Przy zabudowie stojącej dalej na tej ścianie ostrzeżenie też zostaje.
    const item = { ...hob, placement: { wallId: "A", alongMm: 2000 } };
    expect(analyzeRedFlags([item], layout).some((flag) => flag.id === plumb.id)).toBe(true);

    const small = { ...layout, deviations: [{ ...wallDeviation, valueMm: -5 }] };
    expect(analyzeRedFlags([], small).some((flag) => flag.id === plumb.id)).toBe(false);
  });

  it("warns about a floor drop where nothing stands yet", () => {
    const drop = (valueMm: number): RoomLayout => ({
      ...createLayout("L", [3600, 2400]),
      deviations: [
        { ...wallDeviation, surface: "floor", heightMm: null, floorFromWallMm: 300, valueMm },
      ],
    });
    const find = (flags: ReturnType<typeof analyzeRedFlags>) =>
      flags.find((flag) => flag.id === "flag-surface-floor-A");
    expect(find(analyzeRedFlags([], drop(-8)))?.title).toBe("Spadek podłogi");
    expect(find(analyzeRedFlags([], drop(12)))?.title).toBe("Wzniesienie podłogi");
    expect(find(analyzeRedFlags([], drop(-5)))).toBeUndefined();
    expect(surfaceNotes(drop(-8), placeFurniture({ measurements: [] }, drop(-8)), [])).toEqual([]);

    // Pod szafką pomiar liczy się jako cokół ciągu, bez drugiej uwagi.
    const under = { ...hob, placement: { wallId: "A", alongMm: 0 } };
    const flags = analyzeRedFlags([under], drop(-8));
    expect(find(flags)).toBeUndefined();
    expect(flags.some((flag) => flag.id === "flag-surface-run-A-plinth")).toBe(true);
    // Szafka na drugim końcu ściany nie zasłania pomiaru.
    const away = { ...hob, placement: { wallId: "A", alongMm: 2500 } };
    expect(find(analyzeRedFlags([away], drop(-8)))).toBeDefined();
  });
});
