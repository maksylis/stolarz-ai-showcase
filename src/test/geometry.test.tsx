import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FurniturePlan } from "@/components/furniture/FurniturePlan";
import {
  cabinetBounds,
  FRONT_TYPES,
  getCabinetSolids,
  getWorldSolids,
  solidOutline,
  toScenePanel,
  unitOutline,
  visibleIn3d,
  visibleInElevation,
  type Solid,
  type WorldSolid,
} from "@/lib/cabinet-geometry";
import { buildReport } from "@/lib/report";
import type { FurnitureSlope } from "@/lib/slope";
import { getSlopeCuts } from "@/lib/slope-cuts";
import { BACK_MM, COUNTERTOP_MM, FRONT_MM, PLINTH_SETBACK_MM } from "@/lib/construction";
import {
  getCabinetUnits,
  getDrawerGroups,
  getInteriorLayout,
  type CabinetUnit,
} from "@/lib/furniture";
import { furnitureSpec } from "@/lib/furniture-type";
import { getIsometricShapes } from "@/lib/isometric";
import { buildPdf } from "@/lib/pdf";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type InteriorColumn,
  type MeasurementItem,
} from "@/lib/measurements";
import { getMarkingGroups } from "@/lib/workshop";

const column: InteriorColumn = { widthMm: null, shelves: 0, rods: 0, drawers: 0 };

function furniture(
  label: string,
  [heightMm, widthMm, depthMm]: [number, number, number],
  columns: Partial<InteriorColumn>[] = [],
  plinthMm: number | null = null,
): MeasurementItem {
  return {
    id: label,
    label,
    valueMm: heightMm,
    dimensions: { heightMm, widthMm, depthMm },
    interior: { plinthMm, columns: columns.map((part) => ({ ...column, ...part })) },
  };
}

function unitsOf(...items: MeasurementItem[]): CabinetUnit[] {
  const project = createMeasurementProject("Meble", "Test", "t", "furniture");
  project.measurements = items;
  return getCabinetUnits(project);
}

const kitchen = () =>
  unitsOf(
    furniture("Szafka dolna", [820, 800, 560], [{ drawers: 3 }], 100),
    furniture("Szafka cargo", [820, 200, 560], [{ shelves: 2 }], 100),
    furniture("Szafka wisząca", [720, 1000, 320], [{ shelves: 1 }, { shelves: 2 }]),
  );
const wardrobe = () =>
  unitsOf(
    furniture(
      "Szafa",
      [2400, 1800, 600],
      [
        { widthMm: 800, shelves: 2, rods: 1 },
        { drawers: 2, shelves: 3 },
      ],
      100,
    ),
    furniture("Komoda", [900, 1200, 450], [{ drawers: 4 }], 80),
  );

function slopeItem(
  slope: Partial<FurnitureSlope> = {},
  columns: Partial<InteriorColumn>[] = [
    { widthMm: 900, shelves: 1, rods: 1 },
    { shelves: 3, drawers: 2 },
  ],
): MeasurementItem {
  const item = furniture("Szafa ze skosem", [2400, 2000, 600], columns, 100);
  item.dimensions!.slope = {
    lowHeightMm: 1100,
    side: "right",
    flatWidthMm: 0,
    input: "heights",
    ...slope,
  };
  return item;
}
const sloped = () => unitsOf(slopeItem());
const slopedLeft = () => unitsOf(slopeItem({ side: "left", flatWidthMm: 400 }));

const mm = (solid: WorldSolid) => `${solid.x[0]} ${solid.y[0]} ${solid.x[1]} ${solid.y[1]}`;

describe("one geometry for 2D, 3D and the isometric view", () => {
  afterEach(cleanup);

  it.each([
    ["kuchnia", kitchen],
    ["szafa i komoda", wardrobe],
    ["szafa ze skosem w prawo", sloped],
    ["szafa ze skosem w lewo, z odcinkiem prostym", slopedLeft],
  ])("draws the same solids in every view: %s", (_name, make) => {
    const units = make();
    const solids = getWorldSolids(units);

    // 2D: każdy element widoku z przodu to prostokąt bryły, i nic poza nimi.
    const { container } = render(<FurniturePlan units={units} />);
    const drawn = [...container.querySelectorAll("[data-mm]")].map((el) =>
      el.getAttribute("data-mm"),
    );
    expect(drawn.sort()).toEqual(solids.filter(visibleInElevation).map(mm).sort());
    const profiles = [...container.querySelectorAll("[data-profile]")].map((el) =>
      Number(el.getAttribute("data-profile")),
    );
    expect(profiles.sort()).toEqual(
      solids
        .filter((solid) => visibleInElevation(solid) && solid.profile)
        .map((solid) => solid.profile!.length)
        .sort(),
    );

    // 3D: panele sceny to te same prostopadłościany po przeskalowaniu.
    const scale = 0.001;
    const depth = cabinetBounds(units).depthMm;
    for (const solid of solids) {
      const { size, position, shape } = toScenePanel(solid, scale, depth);
      // Wielokąt w 3D: te same wierzchołki co w 2D, przesunięte o środek panelu.
      shape?.forEach(([sx, sy], i) => {
        expect((sx + position[0]) / scale).toBeCloseTo(solid.profile![i]![0], 6);
        expect((sy + position[1]) / scale).toBeCloseTo(solid.profile![i]![1], 6);
      });
      expect(Boolean(shape)).toBe(Boolean(solid.profile));
      const restored = [
        position[0] - size[0] / 2,
        position[1] - size[1] / 2,
        (depth * scale) / 2 - position[2] - size[2] / 2,
      ].map((value) => value / scale);
      [solid.x[0], solid.y[0], solid.z[0]].forEach((value, axis) =>
        expect(restored[axis]).toBeCloseTo(value, 6),
      );
    }
    expect(
      solids.filter((solid) => visibleIn3d(solid, false)).some((s) => s.type === "drawer"),
    ).toBe(false);
    expect(solids.filter((solid) => visibleIn3d(solid, true)).some((s) => s.type === "door")).toBe(
      false,
    );

    // Izometria: przednia ściana i widoczne boczne każdej bryły bez frontów (prostopadłościan:
    // trzy), drążki jako linie.
    const shapes = getIsometricShapes(units);
    const inIso = solids.filter((solid) => !FRONT_TYPES.includes(solid.type));
    const polygons = shapes.filter((shape) => shape.type === "polygon");
    const faces = (solid: WorldSolid) => {
      const outline = solidOutline(solid);
      // Ściana boczna widoczna, gdy normalna zewnętrzna (dy, −dx) patrzy w górę lub w prawo.
      return (
        1 +
        outline.filter(([x0, y0], i) => {
          const [x1, y1] = outline[(i + 1) % outline.length]!;
          return y1 - y0 - (x1 - x0) > 1e-9;
        }).length
      );
    };
    const boards = inIso.filter((solid) => solid.type !== "rod");
    expect(polygons).toHaveLength(boards.reduce((sum, solid) => sum + faces(solid), 0));
    expect(boards.filter((solid) => !solid.profile).every((solid) => faces(solid) === 3)).toBe(
      true,
    );
    const types = (list: Array<{ solid?: string; type?: string }>) => [...new Set(list)].sort();
    expect(types(polygons.map((shape) => shape.solid!) as never)).toEqual(
      types(inIso.filter((solid) => solid.type !== "rod").map((solid) => solid.type) as never),
    );

    // Obrys: wysokość z izometrii = najwyższy element 2D = obrys zabudowy.
    const bounds = cabinetBounds(units);
    const top = Math.max(...drawn.map((value) => Number(value!.split(" ")[3])));
    expect(top).toBe(bounds.heightMm);
    // Wymiar W to wysokość mebla jak na liście (pierwszej stojącej szafki), nie całej zabudowy.
    const standing = units.filter((unit) => unit.yMm < 300).sort((a, b) => a.xMm - b.xMm);
    const first = (standing.length ? standing : units)[0]!;
    expect(
      shapes.some(
        (shape) => shape.type === "text" && shape.text === `W ${first.dimensions.heightMm} mm`,
      ),
    ).toBe(true);
  });
});

describe("unit number on the front view", () => {
  afterEach(cleanup);

  it("sits above the cabinet and its countertop, away from interior labels", () => {
    const { container } = render(<FurniturePlan units={kitchen()} />);
    const numbers = [...container.querySelectorAll('[data-label="unit-number"]')];
    expect(numbers.map((el) => el.textContent)).toEqual(["01", "02", "03"]);
    const topOfDrawing = [...container.querySelectorAll("[data-mm]")];
    // Numer pierwszej szafki leży nad najwyższym elementem tej szafki (blatem).
    const counter = topOfDrawing.find((el) => el.getAttribute("data-part") === "countertop")!;
    expect(Number(numbers[0]!.getAttribute("y"))).toBeLessThan(Number(counter.getAttribute("y")));
  });
});

describe("workshop construction conventions", () => {
  it("stands the carcass on the plinth: sides start above it, marking agrees", () => {
    const [unit] = unitsOf(furniture("Szafa", [2400, 1000, 600], [{ shelves: 1 }], 100));
    const solids = getCabinetSolids(unit!);
    const sides = solids.filter((solid) => solid.type === "side");
    expect(sides.map((side) => side.y)).toEqual([
      [100, 2400],
      [100, 2400],
    ]);
    const plinth = solids.find((solid) => solid.type === "plinth")!;
    expect(plinth.y).toEqual([0, 100]);
    expect(plinth.z[0]).toBe(PLINTH_SETBACK_MM);

    const shelf = getInteriorLayout(unit!).find((part) => part.shelf)!;
    const line = getMarkingGroups(unit!)[0]!.lines[0]!;
    expect(line).toContain(`${Math.round(shelf.yMm - sides[0]!.y[0])} mm od dołu boku`);
  });

  it("uses a 3 mm HDF back inside the depth and fronts in front of the carcass", () => {
    const [unit] = unitsOf(furniture("Szafa", [2400, 1000, 600], [], 100));
    const solids = getCabinetSolids(unit!);
    expect(solids.find((solid) => solid.type === "back")!.z).toEqual([600 - BACK_MM, 600]);
    expect(solids.find((solid) => solid.type === "side")!.z).toEqual([0, 600 - BACK_MM]);
    for (const front of solids.filter((solid) => FRONT_TYPES.includes(solid.type))) {
      expect(front.z).toEqual([-FRONT_MM, 0]);
    }
  });

  it("pushes shallower cabinets against the wall in every view", () => {
    const units = unitsOf(
      furniture("Szafa", [2400, 1000, 600], []),
      furniture("Komoda", [900, 1000, 450], []),
    );
    const backs = getWorldSolids(units).filter((solid) => solid.type === "back");
    expect(backs.map((back) => back.z[1])).toEqual([600, 600]);
  });

  it("puts a 38 mm countertop only on kitchen base cabinets", () => {
    const labels = ["Szafka dolna", "Komoda", "Witryna", "Regał", "Szafka RTV", "Szafa"];
    // W zabudowie kuchennej (nazwa zlecenia) blat dostaje tylko dolna szafka kuchenna.
    const inKitchen = (label: string) => {
      const project = createMeasurementProject("Kuchnia", "Test", "t", "furniture");
      project.measurements = [furniture(label, [900, 600, 450])];
      return getCabinetUnits(project)[0]!;
    };
    const units = labels.map(inKitchen);
    expect(units.map((unit) => unit.countertop)).toEqual([true, false, false, false, false, false]);
    // Ta sama szafka dolna sama, poza kuchnią, jest bez blatu.
    expect(unitsOf(furniture("Szafka dolna", [900, 600, 450]))[0]!.countertop).toBe(false);
    expect(cabinetBounds([units[0]!]).heightMm).toBe(900 + COUNTERTOP_MM);
    expect(cabinetBounds([units[1]!]).heightMm).toBe(900);
    expect(getCabinetSolids(units[1]!).some((solid) => solid.type === "countertop")).toBe(false);
  });

  it("hangs wall cabinets above the countertop, or at 1400 mm without kitchen cabinets", () => {
    const upper = (units: CabinetUnit[]) => units.find((unit) => unit.kind === "upper")!.yMm;
    // Standardowo 1400 mm: ok. 540 mm nad blatem o górze 858 mm.
    expect(upper(kitchen())).toBe(1400);
    expect(
      upper(
        unitsOf(
          furniture("Szafa", [2400, 1000, 600], []),
          furniture("Szafka wisząca", [720, 800, 320], []),
        ),
      ),
    ).toBe(1400);
  });

  it("recognises furniture types in one place", () => {
    expect(
      ["Szafka dolna zlewowa", "Szafka wisząca", "Słupek", "Komoda", "Szafa", "Zabudowa wnęki"].map(
        (label) => furnitureSpec(label).type,
      ),
    ).toEqual(["kitchen-base", "upper", "kitchen-tall", "dresser", "wardrobe", "built-in"]);
  });
});

describe("nothing changes silently", () => {
  const titles = (item: MeasurementItem) => analyzeRedFlags([item]).map((flag) => flag.title);

  it("keeps section widths exact in the clear and flags ones that do not fit", () => {
    const [unit] = unitsOf(furniture("Szafa", [2400, 1000, 600], [{ widthMm: 600 }, {}]));
    const divider = getInteriorLayout(unit!).find((part) => part.type === "divider")!;
    expect(divider.xMm).toBe(18 + 600);
    expect(titles(furniture("Szafa", [2400, 1000, 600], [{ widthMm: 600 }, {}]))).toEqual([]);

    const wrong = furniture("Szafa", [2400, 1000, 600], [{ widthMm: 600 }, { widthMm: 600 }]);
    const flag = analyzeRedFlags([wrong])[0]!;
    expect(flag.title).toBe("Szerokości sekcji nie pasują do mebla");
    expect(flag.description).toContain("razem 1200 mm");
    expect(flag.description).toContain("946 mm");
  });

  it("flags drawers that do not fit instead of calling them auto", () => {
    const item = furniture("Komoda", [500, 800, 450], [{ drawers: 3, drawerHeightMm: 200 }]);
    const [group] = getDrawerGroups(unitsOf(item)[0]!);
    expect(group!.note).toBe("nie mieszczą się");
    expect(titles(item)).toEqual(["Szuflady nie mieszczą się w sekcji"]);

    const fits = furniture("Komoda", [900, 800, 450], [{ drawers: 3, drawerHeightMm: 200 }]);
    expect(getDrawerGroups(unitsOf(fits)[0]!)[0]!.note).toBe("");
    expect(titles(fits)).toEqual([]);
  });

  it("flags a plinth above half the height, narrow sections and furniture without a solid", () => {
    const high = furniture("Szafa", [1000, 800, 600], [], 600);
    expect(titles(high)).toEqual(["Cokół wyższy niż połowa mebla"]);
    expect(getCabinetSolids(unitsOf(high)[0]!).find((s) => s.type === "plinth")!.y).toEqual([
      0, 500,
    ]);

    const narrow = furniture("Regał", [1000, 300, 300], [{}, {}, {}]);
    expect(titles(narrow)).toEqual([
      "Bardzo wąska sekcja",
      "Bardzo wąska sekcja",
      "Bardzo wąska sekcja",
    ]);

    expect(titles({ id: "szafa", label: "Szafa", valueMm: 2400 })).toEqual([
      "Mebel bez pełnych wymiarów — brak na rysunku",
    ]);
    expect(titles({ id: "w", label: "Szerokość wnęki", valueMm: 2400 })).toEqual([]);
  });
});

describe("wardrobe under a slope", () => {
  const solidsOf = (item: MeasurementItem) => getCabinetSolids(unitsOf(item)[0]!);
  const points = (solid: Solid) => solidOutline(solid);
  // Skos w prawo: y = 2400 − tan·(x − 18), tan = 1300 / 1982.
  const tan = 1300 / 1982;
  const cos = Math.cos(Math.atan(tan));
  const outer = (x: number) => 2400 - tan * (x - 18);
  const inner = (x: number) => Math.min(2400 - 18, outer(x) - 18 / cos);

  it("keeps square sides at W_max and W_min and puts a sloped top between them", () => {
    const solids = solidsOf(slopeItem());
    const sides = solids.filter((solid) => solid.type === "side");
    expect(sides.map((side) => [side.edge, side.y])).toEqual([
      ["left", [100, 2400]],
      ["right", [100, 1100]],
    ]);
    const top = solids.find((solid) => solid.type === "top")!;
    expect(top.sloped).toBe(true);
    expect(top.x).toEqual([18, 1982]);
    const upper = points(top).filter(([x, y]) => Math.abs(y - outer(x)) < 1e-6);
    expect(upper).toHaveLength(2);
    expect(points(top).some(([x, y]) => x === 18 && y === 2400)).toBe(true);

    const round = ([x, y]: [number, number]) => [
      Math.round(x * 1000) / 1000,
      Math.round(y * 1000) / 1000,
    ];
    expect(unitOutline(unitsOf(slopeItem())[0]!).map(round)).toEqual([
      [0, 0],
      [2000, 0],
      [2000, 1100],
      [18, 2400],
      [0, 2400],
    ]);
  });

  it("keeps the interior under the top and the back and fronts under the slope", () => {
    const solids = solidsOf(slopeItem());
    for (const solid of solids) {
      const limit = ["divider", "shelf", "drawer", "rod"].includes(solid.type)
        ? inner
        : solid.type === "back" || FRONT_TYPES.includes(solid.type)
          ? outer
          : null;
      if (!limit) continue;
      for (const [x, y] of points(solid)) expect(y).toBeLessThanOrEqual(limit(x) + 1e-6);
    }
    const back = solids.find((solid) => solid.type === "back")!;
    expect(points(back)).toContainEqual([2000, 1100]);
    // Przegroda docięta ukośnie pod wieńcem.
    expect(solids.find((solid) => solid.type === "divider")!.profile).toHaveLength(4);
  });

  it("shortens a shelf to the slope and skips one above the roof", () => {
    const item = slopeItem({}, [{ widthMm: 900 }, { shelves: 2, shelvesHeights: [1500, 2300] }]);
    const shelves = getInteriorLayout(unitsOf(item)[0]!).filter((part) => part.shelf);
    expect(shelves).toHaveLength(1);
    const [shelf] = shelves;
    expect(shelf!.fullWidthMm).toBeCloseTo(1046, 6);
    expect(shelf!.xMm).toBe(936);
    // Wierzch półki (1518) dotyka spodu skośnego wieńca.
    expect(inner(shelf!.xMm + shelf!.widthMm)).toBeCloseTo(1518, 6);
  });

  it("mirrors the slope to the left and adds a flat top over the flat ceiling", () => {
    const solids = solidsOf(slopeItem({ side: "left", flatWidthMm: 400 }, []));
    expect(solids.filter((solid) => solid.type === "side").map((side) => side.y)).toEqual([
      [100, 1100],
      [100, 2400],
    ]);
    const tops = solids.filter((solid) => solid.type === "top");
    expect(tops.map((top) => [Boolean(top.sloped), top.x])).toEqual([
      [true, [18, 1600]],
      [false, [1600, 1982]],
    ]);
  });

  it("lists the workshop cuts with lengths and the saw angle", () => {
    const item = slopeItem({}, [{ widthMm: 900 }, { shelves: 1, shelvesHeights: [1500] }]);
    const cuts = getSlopeCuts(unitsOf(item)[0]!)!;
    expect(cuts.summary).toBe(
      `Skos opada w prawo · W max 2400 · W min 1100 · α 33,3° · dł. skosu ${Math.round(Math.hypot(1982, 1300))} mm`,
    );
    const sloped = Math.round((1964 * Math.hypot(1982, 1300)) / 1982);
    expect(cuts.lines).toEqual(
      expect.arrayContaining([
        "Bok wysoki: 2300 × 597 mm",
        "Bok niski (ścianka kolankowa): 1000 × 597 mm",
        `Wieniec skośny: dł. ${sloped} × 597 mm, oba końce cięte pod kątem 33,3° (pochylenie piły 33,3°, końce równoległe)`,
        "Plecy HDF 3 mm: szer. 2000 mm, wys. 2300 mm (wysoka strona) / 1000 mm (niska strona), skos od 18 mm od wysokiej krawędzi",
      ]),
    );
    expect(cuts.lines.find((text) => text.startsWith("Przegroda 1"))).toMatch(
      /wys\. \d+ \/ \d+ mm \(lico lewe \/ prawe\).*pochylenie piły 33,3°/,
    );
    // Dwie sekcje (900 i 1064): każda ma swoją parę drzwi, nie 3 skrzydła w poprzek przegrody.
    expect(cuts.lines.filter((text) => text.startsWith("Drzwi"))).toHaveLength(4);
    expect(cuts.lines.find((text) => text.startsWith("Półka 1"))).toMatch(
      /^Półka 1, sekcja 2 \(prawa\): dł\. \d+ mm zamiast 1046 mm \(skrócona do styku ze skosem\)$/,
    );
    expect(getSlopeCuts(unitsOf(furniture("Szafa", [2400, 1000, 600]))[0]!)).toBeNull();
  });

  it("puts the cuts on the workshop card and only the slope itself on the client one", () => {
    const project = createMeasurementProject("Poddasze", "Test", "t", "furniture");
    project.measurements = [slopeItem()];
    const text = (mode: "workshop" | "client") =>
      buildReport(project, [], mode)
        .blocks.flatMap((block) => block.lines.map((entry) => entry.text))
        .join("\n");
    expect(text("workshop")).toContain("Rozkrój pod skosem");
    expect(text("workshop")).toContain("pochylenie piły 33,3°");
    expect(text("client")).toContain("Skos dachu: opada w prawo, niska strona 1100 mm, kąt 33,3°");
    expect(text("client")).not.toContain("pochylenie");
  });

  it("audits doors, unrealistic values and pieces above the roof line", () => {
    const titles = (...items: MeasurementItem[]) =>
      analyzeRedFlags(items).map((flag) => flag.title);
    expect(titles(slopeItem({ doorPairs: true }, []))).toEqual([
      "Drzwi uderzą w skos przy otwieraniu",
    ]);
    expect(titles(slopeItem({}, []))).toEqual([]);

    expect(titles(slopeItem({ lowHeightMm: 2500 }, []))).toEqual(["Nierealny skos"]);
    expect(titles(slopeItem({ sideAssumed: true }, []))).toEqual([
      "Przyjęto skos opadający w prawo",
    ]);
    const room = { id: "h", label: "Wysokość pomieszczenia", valueMm: 2300 };
    expect(titles(slopeItem({}, []), room)).toEqual(["Szafa wyższa niż pomieszczenie"]);

    const pieces = slopeItem({}, [
      { widthMm: 900 },
      { shelves: 2, shelvesHeights: [1500, 2300], rods: 1, rodsHeights: [2200] },
    ]);
    expect(titles(pieces)).toEqual(
      expect.arrayContaining([
        "Półka powyżej linii skosu",
        "Półka skrócona pod skosem",
        "Drążek powyżej linii skosu",
      ]),
    );
  });

  it("warns about a hanging section below 950 mm and drawers reaching into the slope", () => {
    const titles = (item: MeasurementItem) => analyzeRedFlags([item]).map((flag) => flag.title);
    const low = slopeItem({ lowHeightMm: 1000 }, [{ widthMm: 900 }, { rods: 1 }]);
    expect(titles(low)).toContain("Za niska sekcja na drążek");
    const drawers = slopeItem({}, [{ widthMm: 900 }, { drawers: 5, drawerHeightMm: 200 }]);
    expect(titles(drawers)).toContain("Szuflady wchodzą w skos");
  });

  it("hinges every door on the high side unless pairs are chosen", () => {
    const hinges = (patch: Partial<FurnitureSlope>, widthMm = 2000) => {
      const item = slopeItem(patch, []);
      item.dimensions!.widthMm = widthMm;
      return solidsOf(item)
        .filter((solid) => solid.type === "door")
        .map((solid) => solid.part!.hinge);
    };
    const doorFlags = (patch: Partial<FurnitureSlope>, widthMm = 2000) => {
      const item = slopeItem(patch, []);
      item.dimensions!.widthMm = widthMm;
      return analyzeRedFlags([item]).filter(
        (flag) => flag.title === "Drzwi uderzą w skos przy otwieraniu",
      ).length;
    };
    // 3 i 4 skrzydła, oba kierunki: wszystkie od wysokiej strony, bez kolizji.
    for (const width of [2000, 3000]) {
      expect(new Set(hinges({}, width))).toEqual(new Set(["left"]));
      expect(new Set(hinges({ side: "left" }, width))).toEqual(new Set(["right"]));
      expect(doorFlags({}, width)).toBe(0);
      expect(doorFlags({ side: "left" }, width)).toBe(0);
    }
    expect(hinges({}, 3000)).toHaveLength(4);
    // Drzwi w parach: na zewnątrz, środkowe skrzydło zostaje od wysokiej strony.
    expect(hinges({ doorPairs: true })).toEqual(["left", "left", "right"]);
    expect(hinges({ side: "left", doorPairs: true })).toEqual(["left", "right", "right"]);
    expect(doorFlags({ doorPairs: true })).toBe(1);
    expect(doorFlags({ doorPairs: true }, 3000)).toBe(2);
  });

  it("draws a shelf as a full board and only the rod dashed with a circle", () => {
    const units = unitsOf(furniture("Szafa", [2400, 1000, 600], [{ shelves: 2, rods: 1 }]));
    const { container } = render(<FurniturePlan units={units} />);
    for (const shelf of container.querySelectorAll('[data-part="shelf"]')) {
      expect(shelf.tagName).toBe("rect");
      expect(shelf.getAttribute("stroke")).toBe("currentColor");
      expect(Number(shelf.getAttribute("height"))).toBeGreaterThanOrEqual(2.6);
      expect(shelf.querySelector("circle")).toBeNull();
    }
    expect(container.querySelector('[data-part="rod"] line[stroke-dasharray]')).toBeTruthy();
    expect(container.querySelector('[data-part="rod"] circle')).toBeTruthy();
    cleanup();

    const shapes = getIsometricShapes(units);
    expect(shapes.filter((shape) => shape.type === "line" && shape.dash)).toHaveLength(1);
    expect(shapes.filter((shape) => shape.type === "circle")).toHaveLength(1);
    const page = { jpeg: new Uint8Array([255, 216, 255, 217]), width: 100, height: 100 };
    const pdf = new TextDecoder("latin1").decode(
      buildPdf([{ ...page, vectors: [{ shapes, x: 0, y: 0, scale: 1 }] }]),
    );
    expect(pdf).toMatch(/0 J \[[\d.]+ [\d.]+\] 0 d/);
  });
});
