import { MIRROR_BOTTOM_MM } from "./furniture-type";
import { COUNTERTOP_MM, COUNTERTOP_OVERHANG_MM, FRONT_MM, PLINTH_SETBACK_MM } from "./construction";
import {
  getCabinetUnits,
  hoodStyle,
  plinthHeight,
  sideBlendaMm,
  TALL_MM,
  type CabinetUnit,
} from "./furniture";
import type { RoomLayout } from "./layout";
import { placeIsland, type IslandPlacement } from "./layout-island";
import { riserBox } from "./layout-items";
import type { MeasurementProject } from "./measurements";
import { freeX, type WallRect } from "./wall-fit";

/** Blenda narożna w układzie L/U między ciągami sąsiednich ścian. */
export const CORNER_BLENDA_MM = 50;

export interface PlacedUnit {
  unit: CabinetUnit;
  wallId: string;
  /** Od lewego końca ściany do lewego boku. */
  alongMm: number;
  widthMm: number;
  /** Głębokość korpusu (bez frontu). */
  depthMm: number;
  level: "floor" | "upper";
  /** Spód i góra korpusu od podłogi. */
  bottomMm: number;
  topMm: number;
  /** Położenie podane ręcznie (nie dosunięte automatycznie). */
  fixed: boolean;
  /** Szafka narożna: "L" (np. 900 × 900, ramię na sąsiedniej ścianie) albo ślepa. */
  corner?: "L" | "blind";
  /** Ramię szafki narożnej L na sąsiedniej ścianie: id tej szafki. */
  armOf?: string;
}

/** Głębokość ramion szafki narożnej L (jak szafki dolnej). */
export const CORNER_L_DEPTH_MM = 560;

/**
 * Rodzaj szafki narożnej z nazwy i wymiarów: "ślepa" albo L — "narożna 900 na 900" to dwa ramiona
 * po 900 mm wzdłuż obu ścian, a nie skrzynia głęboka na 900 mm.
 */
export function cornerKind(unit: CabinetUnit): PlacedUnit["corner"] {
  if (unit.kind === "upper" || !/naro[żz]n/iu.test(unit.label)) return undefined;
  if (/[śs]lep/iu.test(unit.label)) return "blind";
  const { widthMm, depthMm } = unit.dimensions;
  // "Szafka narożna 600" bez "ślepa" i bez wymiarów L: w praktyce szafka ślepa (test 2026-12-17) —
  // audyt liczy, ile frontu zostaje za ciągiem sąsiedniej ściany.
  return widthMm >= 700 && depthMm >= 700 ? "L" : "blind";
}

/**
 * Część szafki narożnej ślepej, do której da się podejść: od jej lewego boku do frontu ciągu
 * sąsiedniej ściany (głębokość + front), który zasłania resztę.
 */
export const blindOpeningMm = (previousLength: number, depthHere: number, alongMm: number) =>
  Math.round(previousLength - depthHere - FRONT_MM - alongMm);

/** Blenda szafki ślepej z nagrania ("z blendą 50"): szczegół wnętrza "blenda" z wymiarem. */
export function blindBlendaMm(unit: CabinetUnit): number {
  const detail = unit.interior.details?.find((item) => /blend/iu.test(item.name));
  const value = Number(String(detail?.size ?? "").match(/\d+/)?.[0]);
  return Number.isFinite(value) && value > 0 && value <= 200 ? value : 0;
}

/** Bryła mebla na płaszczyźnie ściany. */
export const wallRect = (unit: PlacedUnit, withCountertop = false): WallRect => ({
  x0: unit.alongMm,
  x1: unit.alongMm + unit.widthMm,
  z0: unit.bottomMm,
  // Szafka dolna sięga do góry blatu.
  z1: unit.topMm + (withCountertop && unit.unit.countertop ? COUNTERTOP_MM : 0),
});

/**
 * Meble jednej ściany do izometrii: blat dostają dokładnie te szafki, które w widoku ścian
 * i w 3D leżą pod wspólnym blatem ciągu.
 */
export function wallRowUnits(placement: LayoutPlacement, wallId: string): CabinetUnit[] {
  const pieces = placement.counters.filter((piece) => piece.wallId === wallId);
  return placement.placed
    .filter((unit) => unit.wallId === wallId)
    .map((unit) => ({
      ...unit.unit,
      countertop:
        unit.level === "floor" &&
        unit.topMm < TALL_MM &&
        pieces.some(
          (piece) =>
            unit.alongMm >= piece.fromMm - 0.5 && unit.alongMm + unit.widthMm <= piece.toMm + 0.5,
        ),
    }));
}

/** Wspólny blat ciągu szafek dolnych. */
export interface CounterPiece {
  wallId: string;
  fromMm: number;
  toMm: number;
  /** Od lica ściany do przedniej krawędzi blatu. */
  depthMm: number;
  /** Spód blatu (góra korpusów) od podłogi. */
  bottomMm: number;
  /** Blat wchodzący we wnęki okienne (za lico ściany). */
  niches: Array<{ fromMm: number; toMm: number; depthMm: number }>;
}

export interface CornerBlenda {
  wallId: string;
  alongMm: number;
  widthMm: number;
  /** Odległość lica blendy od ściany (= głębokość ciągu). */
  distMm: number;
  bottomMm: number;
  topMm: number;
  level: "floor" | "upper";
  /** Blenda narożna dołożona przez aplikację (nie podyktowana). */
  auto?: boolean;
}

export interface LayoutPlacement {
  placed: PlacedUnit[];
  /** Narożniki zajęte przez ciąg poprzedniej ściany: [ściana, poziom] → głębokość tamtego ciągu. */
  corners: Array<{ wallId: string; level: PlacedUnit["level"]; depthMm: number }>;
  counters: CounterPiece[];
  blendas: CornerBlenda[];
  /** Meble bez przypisania do ściany — także te, które nie mieszczą się na swojej ścianie. */
  unassigned: CabinetUnit[];
  /**
   * Meble, które na swojej ścianie wyszłyby poza jej koniec (pełna ściana, za długi ciąg): nie
   * stoją na rysunkach poza obrysem pomieszczenia — są w `unassigned`, a audyt podaje, gdzie by
   * się kończyły.
   */
  overflow: PlacedUnit[];
  /** Wyspa kuchenna z szafkami; null, gdy układ jej nie ma. */
  island: IslandPlacement | null;
}

const wallIndex = (layout: RoomLayout, id: string) =>
  layout.walls.findIndex((wall) => wall.id === id);

/** Sąsiednia ściana przy lewym (start) albo prawym (end) końcu ściany. */
export function neighbourWall(layout: RoomLayout, id: string, end: "start" | "end"): string | null {
  const index = wallIndex(layout, id);
  const count = layout.walls.length;
  const other = end === "start" ? index - 1 : index + 1;
  if (other >= 0 && other < count) return layout.walls[other]!.id;
  return layout.closed && count > 2 ? layout.walls[(other + count) % count]!.id : null;
}

/**
 * Meble na ścianach: kolejność jak w tabeli, każdy dosunięty do poprzedniego (albo w podanej
 * odległości). Ciąg zaczyna się za głębokością ciągu sąsiedniej ściany i blendą narożną 50 mm,
 * dolne szafki obok siebie dostają wspólny blat.
 */
/** Do takiej odległości od frontu narożnika mebel jeszcze dostaje blendę narożną. */
const CORNER_GAP_MM = 150;

/** Mebel z frontem (drzwi, szuflady): nie zabudowa otwarta i nie okap kominowy. */
const hasFront = (unit: CabinetUnit) => !unit.open && hoodStyle(unit) !== "chimney";

export function placeFurniture(
  project: Pick<MeasurementProject, "measurements"> & {
    floorPlanType?: MeasurementProject["floorPlanType"];
  },
  layout: RoomLayout,
): LayoutPlacement {
  const units = getCabinetUnits({
    ...project,
    floorPlanType: project.floorPlanType ?? "kitchen",
  } as MeasurementProject);
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const items = project.measurements.filter(
    (item) => item.placement && wallIndex(layout, item.placement.wallId) >= 0 && byId.has(item.id),
  );
  const island = placeIsland(project, layout);
  const onIsland = new Set(island?.units.map((unit) => unit.unit.id));
  const unassigned = units.filter(
    (unit) => !items.some((item) => item.id === unit.id) && !onIsland.has(unit.id),
  );

  const levelOf = (unit: CabinetUnit): PlacedUnit["level"] =>
    unit.kind === "upper" ? "upper" : "floor";
  const onWall = (id: string, level: PlacedUnit["level"]) =>
    items.filter((item) => item.placement!.wallId === id && levelOf(byId.get(item.id)!) === level);
  // Szafka narożna L stoi ramionami głębokości szafki dolnej, nie na swoje 900 mm.
  const effectiveDepth = (unit: CabinetUnit) =>
    cornerKind(unit) === "L" ? CORNER_L_DEPTH_MM : unit.dimensions.depthMm;
  const depth = (id: string, level: PlacedUnit["level"]) =>
    Math.max(0, ...onWall(id, level).map((item) => effectiveDepth(byId.get(item.id)!)));
  // Front doliczany w ciągu: zabudowa otwarta (bez drzwi) go nie ma, więc narożnik jest ciaśniejszy.
  const frontAt = (id: string, level: PlacedUnit["level"]) =>
    // Okap kominowy nie ma frontu: przy nim nie ma blendy narożnej (test 2026-12-17).
    onWall(id, level).some((item) => hasFront(byId.get(item.id)!)) ? FRONT_MM : 0;
  const lengthOf = (id: string) => layout.walls.find((wall) => wall.id === id)?.lengthMm ?? 0;

  // Wiszące równają górą do najwyższego słupka na ścianie (lodówka, piekarnik), bez niego 2100.
  const upperTop = (wallId: string) => {
    const tall = onWall(wallId, "floor")
      .map((item) => byId.get(item.id)!)
      .filter(
        (unit) =>
          unit.type === "kitchen-tall" ||
          (unit.type === "kitchen-base" && unit.dimensions.heightMm >= TALL_MM),
      )
      .map((unit) => unit.dimensions.heightMm);
    return tall.length ? Math.max(...tall) : null;
  };

  const toPlaced = (item: (typeof items)[number], wallId: string, alongMm: number): PlacedUnit => {
    const unit = byId.get(item.id)!;
    const level = levelOf(unit);
    // Wiszące: podana wysokość zawieszenia, inaczej równo z górą słupka, inaczej 1400 mm.
    const column = upperTop(wallId);
    const bottomMm =
      level !== "upper"
        ? 0
        : item.mountHeightMm !== undefined
          ? item.mountHeightMm
          : unit.type === "mirror"
            ? MIRROR_BOTTOM_MM
            : column !== null
            ? Math.max(0, column - unit.dimensions.heightMm)
            : unit.yMm;
    const corner = cornerKind(unit);
    const depthMm = effectiveDepth(unit);
    return {
      unit: {
        ...unit,
        ...(depthMm !== unit.dimensions.depthMm
          ? { dimensions: { ...unit.dimensions, depthMm } }
          : {}),
        xMm: alongMm,
        yMm: bottomMm,
      },
      wallId,
      alongMm,
      widthMm: unit.dimensions.widthMm,
      depthMm,
      level,
      bottomMm,
      topMm: bottomMm + unit.dimensions.heightMm,
      fixed: item.placement!.alongMm !== null,
      ...(corner ? { corner } : {}),
    };
  };

  /**
   * Ściana od podanych początków (osobno dla dolnych i wiszących). Meble z podaną odległością
   * stoją, gdzie kazano; reszta szuka miejsca, w którym na nic nie nachodzi: dolne za
   * poprzednią szafką, wiszące w pierwszym wolnym od lewej (omijając też słupki).
   */
  const wallRun = (
    wallId: string,
    start: Record<PlacedUnit["level"], number>,
    avoidRisers = true,
  ) => {
    const result = new Map<string, PlacedUnit>();
    // Drzwi (z opaską) i piony: mebel bez podanej odległości staje za nimi, nie w nich.
    const taken: WallRect[] = [
      ...layout.openings
        .filter((o) => o.kind === "door" && o.wallId === wallId)
        .map((o) => ({
          x0: o.alongMm - o.frameMm,
          x1: o.alongMm + o.widthMm + o.frameMm,
          z0: 0,
          z1: o.heightMm ?? 2050,
        })),
      ...layout.installations
        .filter((i) => avoidRisers && i.kind === "riser" && i.wallId === wallId)
        .map((i) => {
          const box = riserBox(i);
          return { x0: box.from, x1: box.to, z0: 0, z1: 100000 };
        }),
    ];
    const put = (item: (typeof items)[number], alongMm: number) => {
      const unit = toPlaced(item, wallId, alongMm);
      result.set(item.id, unit);
      taken.push(wallRect(unit));
    };
    const here = (level: PlacedUnit["level"]) => onWall(wallId, level);
    for (const item of [...here("floor"), ...here("upper")]) {
      if (item.placement!.alongMm !== null) put(item, item.placement!.alongMm);
    }
    for (const level of ["floor", "upper"] as const) {
      let cursor = start[level];
      for (const item of here(level)) {
        if (!result.has(item.id)) {
          const probe = toPlaced(item, wallId, 0);
          const from = level === "floor" ? cursor : start.upper;
          put(item, freeX(from, probe.widthMm, probe.bottomMm, probe.topMm, taken));
        }
        const placedUnit = result.get(item.id)!;
        cursor = placedUnit.alongMm + placedUnit.widthMm;
      }
    }
    return (level: PlacedUnit["level"]) => here(level).map((item) => result.get(item.id)!);
  };
  /**
   * Pion (np. gazowy w rogu) nie może wypchnąć ciągu za koniec ściany: gdy omijanie pionu
   * kończy się poza ścianą, szafki stoją po kolei od podanego początku, a kolizję z pionem
   * zgłasza audyt (wycięcie pleców / skrócenie szafki).
   */
  const runOf = (wallId: string, start: Record<PlacedUnit["level"], number>) => {
    const over = (run: ReturnType<typeof wallRun>) =>
      (["floor", "upper"] as const).some((level) =>
        run(level).some((unit) => unit.alongMm + unit.widthMm > lengthOf(wallId) + 0.5),
      );
    const run = wallRun(wallId, start);
    if (!over(run)) return run;
    const plain = wallRun(wallId, start, false);
    return over(plain) ? run : plain;
  };
  const reach = (list: PlacedUnit[]) =>
    Math.max(0, ...list.map((unit) => unit.alongMm + unit.widthMm));
  // Wstępne ciągi od narożnika — do sprawdzenia, czy ciąg poprzedniej ściany dochodzi do narożnika.
  const draft = new Map(
    layout.walls.flatMap((wall) => {
      const run = runOf(wall.id, { floor: 0, upper: 0 });
      return (["floor", "upper"] as const).map(
        (level) => [wall.id + ":" + level, run(level)] as const,
      );
    }),
  );

  const placed: PlacedUnit[] = [];
  const blendas: CornerBlenda[] = [];
  const corners: LayoutPlacement["corners"] = [];
  const final = new Map<string, PlacedUnit[]>();
  const blindOpen = new Map<string, number>();
  for (const wall of layout.walls) {
    const previous = neighbourWall(layout, wall.id, "start");
    const previousLength = layout.walls.find((item) => item.id === previous)?.lengthMm ?? 0;
    // Narożnik zajęty: ciąg poprzedniej ściany sięga tam, gdzie stałyby szafki tej ściany.
    // Wtedy ten ciąg zaczyna się za nim (z frontem) i za blendą narożną.
    const cornerDepthAt = (level: PlacedUnit["level"]) => {
      if (!onWall(wall.id, level).length) return 0;
      const before = previous
        ? (final.get(previous + ":" + level) ?? draft.get(previous + ":" + level)!)
        : [];
      // W narożniku stoją tylko meble sięgające za lico ciągu tej ściany: ich głębokość, nie
      // najgłębszego mebla poprzedniej ściany (szafa 600 daleko od narożnika, szafka na buty 350
      // w narożniku → ciąg tej ściany zaczyna się za szafką na buty).
      const line = previousLength - depth(wall.id, level) - frontAt(wall.id, level) + 0.5;
      const inCorner = before.filter((unit) => unit.alongMm + unit.widthMm > line);
      return inCorner.length ? Math.max(...inCorner.map((unit) => unit.depthMm)) : 0;
    };
    const cornerFrontAt = (level: PlacedUnit["level"]) => {
      if (!previous) return 0;
      const before = final.get(previous + ":" + level) ?? draft.get(previous + ":" + level)!;
      const line = previousLength - depth(wall.id, level) - frontAt(wall.id, level) + 0.5;
      const inCorner = before.filter((unit) => unit.alongMm + unit.widthMm > line);
      return inCorner.length
        ? inCorner.some((unit) => hasFront(unit.unit))
          ? FRONT_MM
          : 0
        : frontAt(previous, level);
    };
    const cornerDepths = { floor: cornerDepthAt("floor"), upper: cornerDepthAt("upper") };
    // Szafka narożna na końcu poprzedniej ściany: L zajmuje tę ścianę ramieniem (ciąg zaczyna
    // się za nim, bez blendy), ślepa chowa się za tym ciągiem (ciąg od jej frontu, bez blendy).
    const beforeFloor = previous
      ? (final.get(previous + ":floor") ?? draft.get(previous + ":floor")!)
      : [];
    const cornerUnit = beforeFloor.length
      ? beforeFloor.reduce((a, b) => (b.alongMm + b.widthMm > a.alongMm + a.widthMm ? b : a))
      : undefined;
    const atCorner =
      cornerUnit !== undefined &&
      cornerUnit.alongMm + cornerUnit.widthMm > previousLength - CORNER_L_DEPTH_MM - FRONT_MM;
    const armMm =
      atCorner && cornerUnit.corner === "L" ? byId.get(cornerUnit.unit.id)!.dimensions.depthMm : 0;
    const blind = atCorner && cornerUnit.corner === "blind";
    // Ślepa szafka chowa się za ciągiem tej ściany: front (drzwi) tylko na części dostępnej.
    if (blind && cornerDepths.floor) {
      const open = blindOpeningMm(previousLength, depth(wall.id, "floor"), cornerUnit.alongMm);
      if (open < cornerUnit.widthMm) blindOpen.set(cornerUnit.unit.id, Math.max(0, open));
    }
    // Blenda narożna tylko, gdy oba ciągi mają fronty (zabudowa otwarta stoi pod ścianą).
    const gapAt = (level: PlacedUnit["level"]) =>
      previous
        ? cornerFrontAt(level) +
          (cornerFrontAt(level) && frontAt(wall.id, level) ? CORNER_BLENDA_MM : 0)
        : 0;
    const startAt = (cornerDepth: number, level: PlacedUnit["level"]) =>
      cornerDepth ? cornerDepth + gapAt(level) : 0;
    const run = runOf(wall.id, {
      floor: armMm
        ? armMm
        : blind && cornerDepths.floor
          ? cornerDepths.floor + FRONT_MM
          : startAt(cornerDepths.floor, "floor"),
      upper: startAt(cornerDepths.upper, "upper"),
    });
    // Blenda dystansowa szafki ślepej ("z blendą 50") stoi przy jej boku od strony narożnika.
    const blindBlenda = blind ? blindBlendaMm(cornerUnit.unit) : 0;
    if (
      cornerUnit &&
      blindBlenda &&
      cornerUnit.alongMm + cornerUnit.widthMm + blindBlenda <= previousLength + 0.5
    ) {
      blendas.push({
        wallId: previous!,
        alongMm: cornerUnit.alongMm + cornerUnit.widthMm,
        widthMm: blindBlenda,
        distMm: depth(previous!, "floor"),
        bottomMm: cornerUnit.bottomMm,
        topMm: cornerUnit.topMm,
        level: "floor",
      });
    }
    for (const level of ["floor", "upper"] as const) {
      const list = run(level);
      if (!list.length) continue;
      const cornerDepth = cornerDepths[level];
      final.set(wall.id + ":" + level, list);
      placed.push(...list);
      if (cornerDepth) {
        corners.push({ wallId: wall.id, level, depthMm: cornerDepth });
      }
      const blendaMm = cornerFrontAt(level) && frontAt(wall.id, level) ? CORNER_BLENDA_MM : 0;
      // Blenda tylko przy meblu dosuniętym do narożnika: mebel stojący dalej (okap w osi płyty,
      // test 2026-12-17) ma luz na drzwi, a sama blenda wisiałaby samotnie na ścianie.
      const blendaAt = cornerDepth + cornerFrontAt(level);
      // Wąska szczelina (do 150 mm, np. zlew w osi okna) nadal dostaje blendę przy narożniku.
      const nearCorner = Math.min(...list.map((unit) => unit.alongMm)) <= blendaAt + CORNER_GAP_MM;
      if (cornerDepth && blendaMm && nearCorner && !(level === "floor" && (armMm || blind))) {
        blendas.push({
          auto: true,
          wallId: wall.id,
          alongMm: blendaAt,
          widthMm: blendaMm,
          distMm: depth(wall.id, level),
          bottomMm: list[0]!.bottomMm,
          topMm: list[0]!.topMm,
          level,
        });
      }
    }
    // Ramię szafki narożnej L na tej ścianie: od frontu ciągu poprzedniej ściany do 900 mm.
    const armFrom = CORNER_L_DEPTH_MM + FRONT_MM;
    if (armMm > armFrom && cornerUnit) {
      const widthMm = armMm - armFrom;
      placed.push({
        unit: {
          ...cornerUnit.unit,
          id: `${cornerUnit.unit.id}#ramie`,
          dimensions: { ...cornerUnit.unit.dimensions, widthMm, depthMm: CORNER_L_DEPTH_MM },
          xMm: armFrom,
        },
        wallId: wall.id,
        alongMm: armFrom,
        widthMm,
        depthMm: CORNER_L_DEPTH_MM,
        level: "floor",
        bottomMm: cornerUnit.bottomMm,
        topMm: cornerUnit.topMm,
        fixed: true,
        armOf: cornerUnit.unit.id,
      });
    }
  }

  // Nic nie wychodzi poza obrys: mebel, który nie mieści się na ścianie, nie stoi na niej.
  const inside = (wallId: string, from: number, width: number) =>
    from >= -0.5 && from + width <= lengthOf(wallId) + 1;
  const stand = blindOpen.size
    ? placed.map((unit) =>
        blindOpen.has(unit.unit.id)
          ? { ...unit, unit: { ...unit.unit, blindFrontMm: blindOpen.get(unit.unit.id)! } }
          : unit,
      )
    : placed;
  // Blendy boczne szafy we wnęce ("po bokach blendy po 30"): po obu stronach korpusu.
  for (const unit of stand) {
    const size = sideBlendaMm(unit.unit);
    if (!size || unit.armOf) continue;
    // Szafa pod skosem: blenda przy niskim boku kończy się na jego wysokości, nie nad skosem.
    const slope = unit.unit.dimensions.slope;
    const lowTop = slope ? unit.bottomMm + slope.lowHeightMm : unit.topMm;
    const sides: Array<["left" | "right", number]> = [
      ["left", unit.alongMm - size],
      ["right", unit.alongMm + unit.widthMm],
    ];
    for (const [side, alongMm] of sides) {
      blendas.push({
        wallId: unit.wallId,
        alongMm,
        widthMm: size,
        distMm: unit.depthMm,
        bottomMm: unit.bottomMm,
        topMm: slope && slope.side === side ? lowTop : unit.topMm,
        level: unit.level,
      });
    }
  }
  const overflow = stand.filter((unit) => !inside(unit.wallId, unit.alongMm, unit.widthMm));
  const kept = overflow.length ? stand.filter((unit) => !overflow.includes(unit)) : stand;
  return {
    placed: kept,
    corners,
    counters: counters(layout, kept, corners),
    blendas: blendas.filter((blenda) => inside(blenda.wallId, blenda.alongMm, blenda.widthMm)),
    unassigned: [
      ...unassigned,
      ...overflow.flatMap((unit) => (unit.armOf ? [] : [byId.get(unit.unit.id)!])),
    ],
    overflow: overflow.filter((unit) => !unit.armOf),
    island,
  };
}

/** Blat 38 mm wspólny dla szafek dolnych stojących obok siebie (bez przerw). */
function counters(
  layout: RoomLayout,
  placed: PlacedUnit[],
  corners: LayoutPlacement["corners"],
): CounterPiece[] {
  // Pierwsza i ostatnia szafka stojąca na ścianie (także wysoka) — blat łączy się w narożniku
  // tylko między szafkami pod blat, które w nim stoją.
  const floorEnds = (wallId: string) => {
    const list = placed
      .filter((unit) => unit.wallId === wallId && unit.level === "floor")
      .sort((a, b) => a.alongMm - b.alongMm);
    return {
      first: list[0],
      last: list.reduce<PlacedUnit | undefined>(
        (a, b) => (!a || b.alongMm + b.widthMm > a.alongMm + a.widthMm ? b : a),
        undefined,
      ),
    };
  };
  // Blat łączy sąsiadujące szafki dolne: kuchenne i zwykłe ("szafka z szufladami") obok nich.
  const underCounter = (unit: PlacedUnit) =>
    unit.unit.countertop ||
    (unit.unit.type === "cabinet" && unit.unit.dimensions.heightMm < TALL_MM);
  const runs = new Map<string, PlacedUnit[][]>();
  for (const wall of layout.walls) {
    const base = placed
      .filter((unit) => unit.wallId === wall.id && unit.level === "floor" && underCounter(unit))
      .sort((a, b) => a.alongMm - b.alongMm);
    const groups: PlacedUnit[][] = [];
    for (const unit of base) {
      const last = groups[groups.length - 1];
      const end = last ? last[last.length - 1]! : null;
      if (last && end && unit.alongMm - (end.alongMm + end.widthMm) < 5) last.push(unit);
      else groups.push([unit]);
    }
    // Ciąg bez ani jednej szafki kuchennej (np. same komody w pokoju) nie dostaje blatu.
    runs.set(
      wall.id,
      groups.filter((group) => group.some((unit) => unit.unit.countertop)),
    );
  }
  const counted = new Set([...runs.values()].flat(2).map((unit) => unit.unit.id));
  const joined = (wallId: string) => {
    const corner = corners.find((item) => item.wallId === wallId && item.level === "floor");
    const previous = neighbourWall(layout, wallId, "start");
    return Boolean(
      corner &&
      previous &&
      counted.has(floorEnds(previous).last?.unit.id ?? "") &&
      counted.has(floorEnds(wallId).first?.unit.id ?? ""),
    );
  };
  const counterDepth = (group: PlacedUnit[]) =>
    Math.max(...group.map((unit) => unit.depthMm)) + FRONT_MM + COUNTERTOP_OVERHANG_MM;

  return layout.walls.flatMap((wall) =>
    (runs.get(wall.id) ?? []).map((group, index, all): CounterPiece => {
      const first = group[0]!;
      const last = group[group.length - 1]!;
      let fromMm = first.alongMm;
      let toMm = last.alongMm + last.widthMm;
      // Narożnik L/U: blat poprzedniej ściany zajmuje narożnik, ten zaczyna się za nim.
      const previous = neighbourWall(layout, wall.id, "start");
      const before = previous ? runs.get(previous)?.at(-1) : undefined;
      if (index === 0 && before && joined(wall.id) && floorEnds(wall.id).first === first) {
        // Blat poprzedniej ściany kończy się na swojej głębokości — także nad ramieniem narożnej L.
        fromMm = counterDepth(before);
      }
      const next = neighbourWall(layout, wall.id, "end");
      if (index === all.length - 1 && next && joined(next) && floorEnds(wall.id).last === last) {
        toMm = wall.lengthMm;
      }
      const niches = layout.openings.flatMap((opening) => {
        if (opening.wallId !== wall.id || !opening.counterInNiche || !opening.revealMm) return [];
        const a = Math.max(fromMm, opening.alongMm);
        const b = Math.min(toMm, opening.alongMm + opening.widthMm);
        return b > a ? [{ fromMm: a, toMm: b, depthMm: opening.revealMm }] : [];
      });
      return {
        wallId: wall.id,
        fromMm,
        toMm,
        depthMm: counterDepth(group),
        bottomMm: Math.max(...group.map((unit) => unit.topMm)),
        niches,
      };
    }),
  );
}

/**
 * Jak daleko od lica ściany sięga zabudowa stojąca w danym miejscu ściany (z frontem i blatem);
 * 0, gdy nic tam nie stoi. Opisy instalacji na rzucie stoją przed nią, a nie na szafkach.
 */
export function runDepthAt(placement: LayoutPlacement, wallId: string, alongMm: number): number {
  const units = placement.placed.filter(
    (unit) =>
      unit.wallId === wallId &&
      unit.level === "floor" &&
      alongMm >= unit.alongMm - 1 &&
      alongMm <= unit.alongMm + unit.widthMm + 1,
  );
  const counter = placement.counters
    .filter((piece) => piece.wallId === wallId && alongMm >= piece.fromMm && alongMm <= piece.toMm)
    .map((piece) => piece.depthMm);
  return Math.max(0, ...units.map((unit) => unit.depthMm + FRONT_MM), ...counter);
}

/** Listwa cokołowa ściany: pod ciągiem sąsiadujących szafek stojących. */
export interface PlinthRun {
  wallId: string;
  fromMm: number;
  toMm: number;
  heightMm: number;
}

/**
 * Cokoły ścian (jak blat, tylko od spodu) — do zestawienia: ciąg stykających się szafek stojących
 * dostaje jedną listwę na całą długość (także pod zmywarką bez własnego cokołu), gdy choć jedna
 * jego szafka ma cokół; wysokość — najwyższa w ciągu.
 */
export function plinthRuns(placement: LayoutPlacement): PlinthRun[] {
  const groups: PlacedUnit[][] = [];
  const floor = placement.placed
    .filter((unit) => unit.level === "floor")
    .sort((a, b) => a.wallId.localeCompare(b.wallId) || a.alongMm - b.alongMm);
  for (const unit of floor) {
    const last = groups.at(-1);
    const end = last && Math.max(...last.map((u) => u.alongMm + u.widthMm));
    if (last && last[0]!.wallId === unit.wallId && unit.alongMm - end! < 5) last.push(unit);
    else groups.push([unit]);
  }
  return groups.flatMap((group) => {
    const heightMm = Math.max(...group.map((unit) => plinthHeight(unit.unit)));
    if (!heightMm) return [];
    return [
      {
        wallId: group[0]!.wallId,
        fromMm: Math.min(...group.map((unit) => unit.alongMm)),
        toMm: Math.max(...group.map((unit) => unit.alongMm + unit.widthMm)),
        heightMm,
      },
    ];
  });
}

/** Góra blatu od podłogi. */
export const counterTop = (piece: CounterPiece) => piece.bottomMm + COUNTERTOP_MM;

/** Rzut mebla w układzie ściany: od lica ściany do lica frontu. */
export function footprint(unit: PlacedUnit) {
  return {
    fromMm: unit.alongMm,
    toMm: unit.alongMm + unit.widthMm,
    depthMm: unit.depthMm + FRONT_MM,
    plinthMm: unit.level === "floor" ? plinthHeight(unit.unit) : 0,
    plinthSetbackMm: PLINTH_SETBACK_MM,
  };
}
