import { BOARD_MM, COUNTERTOP_MM, COUNTERTOP_OVERHANG_MM, FRONT_MM } from "./construction";
import { getCabinetUnits, type CabinetUnit } from "./furniture";
import type { KitchenIsland, RoomLayout } from "./layout";
import { wallPoint, wallSegments, type Pt, type WallSegment } from "./layout-geometry";
import type { LayoutPlacement, PlacedUnit } from "./layout-placement";
import type { MeasurementProject } from "./measurements";

export interface IslandUnit extends PlacedUnit {
  side: "kitchen" | "salon";
}

/**
 * Wyspa w przekroju (k — od krawędzi blatu po stronie kuchni w głąb wyspy):
 * wysunięcie blatu 20 → fronty 18 → korpusy kuchenne → (korpusy od salonu → fronty 18 |
 * plecy z płyty 18) → występ barowy blatu.
 */
export interface IslandPlacement {
  island: KitchenIsland;
  /** Szafki wyspy; alongMm liczone od lewej patrząc z danej strony. */
  units: IslandUnit[];
  lengthMm: number;
  kitchenDepthMm: number;
  /** 0 dla wyspy jednostronnej. */
  salonDepthMm: number;
  /** Granice warstw przekroju (k w mm od kuchennej krawędzi blatu). */
  layers: { kitchenFront: number; kitchenBody: number; bodyEnd: number; counterEnd: number };
  /** Góra korpusów (spód blatu) od podłogi. */
  bottomMm: number;
  plinthMm: number;
}

/** Szafki przypisane do wyspy po stronach; długość wyspy = najdłuższy ciąg albo podana. */
export function placeIsland(
  project: Pick<MeasurementProject, "measurements">,
  layout: RoomLayout,
): IslandPlacement | null {
  const island = layout.island;
  if (!island) return null;
  const units = getCabinetUnits({ ...project, floorPlanType: "kitchen" } as MeasurementProject);
  const assigned = (side: IslandUnit["side"]) =>
    project.measurements.flatMap((item) => {
      if (item.placement?.wallId !== "island") return [];
      const itemSide = item.placement.side ?? "kitchen";
      // Wyspa jednostronna: szafki "od salonu" stoją od kuchni.
      if ((island.twoSided ? itemSide : "kitchen") !== side) return [];
      const unit = units.find((entry) => entry.id === item.id);
      return unit && unit.kind !== "upper" ? [{ item, unit }] : [];
    });
  const sides = { kitchen: assigned("kitchen"), salon: island.twoSided ? assigned("salon") : [] };
  const run = (list: typeof sides.kitchen) =>
    list.reduce((sum, { unit }) => sum + unit.dimensions.widthMm, 0);
  const lengthMm = Math.max(island.lengthMm, run(sides.kitchen), run(sides.salon));
  const depthOf = (list: typeof sides.kitchen, fallback: number) =>
    list.length ? Math.max(...list.map(({ unit }) => unit.dimensions.depthMm)) : fallback;
  const kitchenDepthMm = depthOf(sides.kitchen, island.kitchenDepthMm);
  const salonDepthMm = island.twoSided ? depthOf(sides.salon, island.salonDepthMm) : 0;
  const all = [...sides.kitchen, ...sides.salon];
  const bottomMm = all.length
    ? Math.max(...all.map(({ unit }) => unit.dimensions.heightMm))
    : island.heightMm;

  const placed: IslandUnit[] = (["kitchen", "salon"] as const).flatMap((side) => {
    let cursor = 0;
    return sides[side].map(({ item, unit }) => {
      const alongMm = item.placement!.alongMm ?? cursor;
      cursor = alongMm + unit.dimensions.widthMm;
      const placedUnit: CabinetUnit = {
        ...unit,
        xMm: alongMm,
        yMm: 0,
        countertop: false,
        // Jednostronna: plecy szafek kuchennych są widoczne od salonu.
        finishedBack: !island.twoSided,
      };
      return {
        unit: placedUnit,
        wallId: "island",
        side,
        alongMm,
        widthMm: unit.dimensions.widthMm,
        depthMm: unit.dimensions.depthMm,
        level: "floor" as const,
        bottomMm: 0,
        topMm: unit.dimensions.heightMm,
        fixed: item.placement!.alongMm !== null,
      };
    });
  });

  const kitchenFront = COUNTERTOP_OVERHANG_MM;
  const kitchenBody = kitchenFront + FRONT_MM;
  const bodyEnd = island.twoSided
    ? kitchenBody + kitchenDepthMm + salonDepthMm + FRONT_MM
    : kitchenBody + kitchenDepthMm + BOARD_MM;
  return {
    island,
    units: placed,
    lengthMm,
    kitchenDepthMm,
    salonDepthMm,
    layers: {
      kitchenFront,
      kitchenBody,
      bodyEnd,
      counterEnd:
        bodyEnd + Math.max(island.overhangMm, island.twoSided ? COUNTERTOP_OVERHANG_MM : 0),
    },
    bottomMm,
    plinthMm: island.plinthMm,
  };
}

/** Część korpusu wyspy poza przypisanymi szafkami: l wzdłuż (patrząc od kuchni), k w poprzek. */
export interface IslandFiller {
  side: "kitchen" | "salon";
  part: "carcass" | "front" | "back";
  l0: number;
  l1: number;
  k0: number;
  k1: number;
  y0: number;
  y1: number;
}

/** Szczelina między sąsiednimi frontami — dzięki niej widać podział na moduły. */
const FRONT_GAP_MM = 2;

/**
 * Baza wyspy jest zawsze pełna: dopełnienia obok szafek (korpus z frontem), za płytszą szafką
 * i nad niższą. Dla wyspy jednostronnej od salonu idą plecy z płyty.
 */
export function islandFillers(island: IslandPlacement): IslandFiller[] {
  const { kitchenFront, kitchenBody, bodyEnd } = island.layers;
  const L = island.lengthMm;
  const { plinthMm, bottomMm } = island;
  const twoSided = island.island.twoSided;
  const fillers: IslandFiller[] = [];
  for (const side of twoSided ? (["kitchen", "salon"] as const) : (["kitchen"] as const)) {
    const kitchen = side === "kitchen";
    // Warstwy w poprzek: front po stronie patrzącego, korpus w głąb (do środka albo do pleców).
    const front = kitchen ? [kitchenFront, kitchenBody] : [bodyEnd - FRONT_MM, bodyEnd];
    const body = kitchen
      ? [kitchenBody, twoSided ? kitchenBody + island.kitchenDepthMm : bodyEnd - BOARD_MM]
      : [kitchenBody + island.kitchenDepthMm, bodyEnd - FRONT_MM];
    const add = (
      part: IslandFiller["part"],
      [l0, l1]: [number, number],
      [k0, k1]: number[],
      y0: number,
      y1: number,
    ) => {
      if (l1 - l0 > 1 && k1! - k0! > 1 && y1 - y0 > 1)
        fillers.push({ side, part, l0, l1, k0: k0!, k1: k1!, y0, y1 });
    };
    // Plecy z płyty dopełnienia (szafki wyspy jednostronnej mają je we własnej bryle).
    const back = (range: [number, number], y0: number, y1: number) => {
      if (!twoSided) add("back", range, [bodyEnd - BOARD_MM, bodyEnd], y0, y1);
    };
    const units = island.units
      .filter((unit) => unit.side === side)
      .map((unit) => {
        const l0 = kitchen ? unit.alongMm : L - unit.alongMm - unit.widthMm;
        return { unit, l0: Math.max(0, l0), l1: Math.min(L, l0 + unit.widthMm) };
      })
      .sort((a, b) => a.l0 - b.l0);
    let cursor = 0;
    for (const { l0, l1 } of [...units, { l0: L, l1: L }]) {
      if (l0 - cursor > 1) {
        add("carcass", [cursor, l0], body, plinthMm, bottomMm);
        add(
          "front",
          [cursor + FRONT_GAP_MM, l0 - FRONT_GAP_MM],
          front,
          plinthMm + FRONT_GAP_MM,
          bottomMm - FRONT_GAP_MM,
        );
        back([cursor, l0], plinthMm, bottomMm);
      }
      cursor = Math.max(cursor, l1);
    }
    for (const { unit, l0, l1 } of units) {
      // Nad niższą szafką (pod blatem).
      add("carcass", [l0, l1], [body[0]!, body[1]!], unit.topMm, bottomMm);
      back([l0, l1], unit.topMm, bottomMm);
      // Za płytszą szafką.
      if (kitchen) {
        const behind = kitchenBody + unit.depthMm + (twoSided ? 0 : BOARD_MM);
        const end = twoSided ? body[1]! : bodyEnd - BOARD_MM;
        if (end - behind > 1) {
          add("carcass", [l0, l1], [behind, end], plinthMm, unit.topMm);
          back([l0, l1], plinthMm, unit.topMm);
        }
      } else {
        add(
          "carcass",
          [l0, l1],
          [body[0]!, bodyEnd - FRONT_MM - unit.depthMm],
          plinthMm,
          unit.topMm,
        );
      }
    }
  }
  return fillers;
}

export const islandCounterTop = (placement: IslandPlacement) => placement.bottomMm + COUNTERTOP_MM;

/** Linia ciągu ściany na odcinku [a, b]: krawędź blatu, fronty szafek dolnych albo lico ściany. */
export function runLine(placement: LayoutPlacement, wallId: string, a: number, b: number): number {
  const overlaps = (x0: number, x1: number) => x0 < b && a < x1;
  const counters = placement.counters
    .filter((piece) => piece.wallId === wallId && overlaps(piece.fromMm, piece.toMm))
    .map((piece) => piece.depthMm);
  const fronts = placement.placed
    .filter(
      (unit) =>
        unit.wallId === wallId &&
        unit.level === "floor" &&
        overlaps(unit.alongMm, unit.alongMm + unit.widthMm),
    )
    .map((unit) => unit.depthMm + FRONT_MM);
  return Math.max(0, ...counters, ...fronts);
}

export interface IslandFrame {
  origin: Pt;
  /** Wzdłuż wyspy (od lewej patrząc od kuchni). */
  u: Pt;
  /** W poprzek: od kuchennej krawędzi blatu w stronę salonu. */
  n: Pt;
}

/** Układ współrzędnych wyspy na rzucie; przejście liczone od linii ciągu ściany odniesienia. */
export function islandFrame(
  layout: RoomLayout,
  placement: LayoutPlacement,
  island: IslandPlacement,
  walls: WallSegment[] = wallSegments(layout),
): IslandFrame | null {
  const wall = walls.find((item) => item.id === island.island.wallId);
  if (!wall) return null;
  const { alongMm, gapMm, rotationDeg } = island.island;
  // Odcinek ściany, który wyspa "widzi": jej długość (0°) albo szerokość z blatem (90°).
  const span = rotationDeg === 0 ? island.lengthMm : island.layers.counterEnd;
  const line = runLine(placement, wall.id, alongMm, alongMm + span);
  // Stojąc od kuchni twarzą do wyspy (plecami do ściany) lewa ręka wskazuje prawy koniec
  // ściany — tam jest lewy koniec wyspy (l = 0).
  if (rotationDeg === 0) {
    return {
      origin: wallPoint(wall, alongMm + island.lengthMm, line + gapMm),
      u: [-wall.dir[0], -wall.dir[1]],
      n: wall.normal,
    };
  }
  // 90°: strona kuchenna patrzy w lewo (patrząc na ścianę); od kuchni lewy koniec jest przy ścianie.
  return { origin: wallPoint(wall, alongMm, line + gapMm), u: wall.normal, n: wall.dir };
}

export const islandPoint = (frame: IslandFrame, l: number, k: number): Pt => [
  frame.origin[0] + frame.u[0] * l + frame.n[0] * k,
  frame.origin[1] + frame.u[1] * l + frame.n[1] * k,
];

/** Prostokąt w układzie wyspy (wzdłuż l0..l1, w poprzek k0..k1). */
export function islandRect(
  frame: IslandFrame,
  l0: number,
  l1: number,
  k0: number,
  k1: number,
): Pt[] {
  return [
    islandPoint(frame, l0, k0),
    islandPoint(frame, l1, k0),
    islandPoint(frame, l1, k1),
    islandPoint(frame, l0, k1),
  ];
}

/** Obrys szafki wyspy na rzucie (strona salonu liczona od lewej patrząc od salonu). */
export function islandUnitRect(
  frame: IslandFrame,
  island: IslandPlacement,
  unit: IslandUnit,
): Pt[] {
  const { kitchenBody, bodyEnd } = island.layers;
  if (unit.side === "kitchen") {
    return islandRect(
      frame,
      unit.alongMm,
      unit.alongMm + unit.widthMm,
      kitchenBody,
      kitchenBody + unit.depthMm,
    );
  }
  const l0 = island.lengthMm - unit.alongMm - unit.widthMm;
  const front = bodyEnd - FRONT_MM;
  return islandRect(frame, l0, l0 + unit.widthMm, front - unit.depthMm, front);
}
