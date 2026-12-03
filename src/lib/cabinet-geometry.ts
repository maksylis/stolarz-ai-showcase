import {
  BACK_MM,
  BOARD_MM,
  COUNTERTOP_MM,
  COUNTERTOP_OVERHANG_MM,
  FRONT_MM,
  PLINTH_SETBACK_MM,
} from "./construction";
import {
  getFronts,
  getInteriorLayout,
  plinthHeight,
  unitSlope,
  type CabinetUnit,
  type InteriorRect,
} from "./furniture";
import type { HalfPlane } from "./slope";

export type Point = [number, number];

export type SolidType =
  | "plinth"
  | "side"
  | "bottom"
  | "top"
  | "back"
  | "divider"
  | "shelf"
  | "drawer"
  | "rod"
  | "door"
  | "drawer-front"
  | "countertop";

export type Range = [number, number];

/**
 * Jedna płyta lub element bryły w mm: obrys w widoku z przodu wyciągnięty na głębokość z.
 * Zwykle prostokąt (x × y); pod skosem wielokąt w `profile`, a x i y to jego obrys.
 * x — od lewego boku, y — od podłogi (szafki wiszące: od spodu szafki),
 * z — od lica korpusu w głąb, do ściany; fronty i wysunięcie blatu mają z < 0.
 */
export interface Solid {
  type: SolidType;
  x: Range;
  y: Range;
  z: Range;
  /** Obrys z przodu (przeciwnie do ruchu wskazówek zegara), gdy element nie jest prostokątem. */
  profile?: Point[];
  /** Prostokąt rysunku wnętrza, z którego powstał element (półki, drążki, szuflady). */
  part?: InteriorRect;
  /** Tylko boki. */
  edge?: "left" | "right";
  /** Tylko wieniec: skośny odcinek pod skosem. */
  sloped?: boolean;
}

const rect = (x: Range, y: Range): Point[] => [
  [x[0], y[0]],
  [x[1], y[0]],
  [x[1], y[1]],
  [x[0], y[1]],
];

/** Obrys elementu z przodu: wielokąt albo prostokąt. */
export function solidOutline(solid: Solid): Point[] {
  return solid.profile ?? rect(solid.x, solid.y);
}

function area(points: Point[]): number {
  return (
    points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length]!;
      return sum + x * ny - nx * y;
    }, 0) / 2
  );
}

/** Część wielokąta pod prostą y = a·x + b (obcinanie Sutherlanda–Hodgmana). */
export function clipBelow(points: Point[], { a, b }: HalfPlane): Point[] {
  const inside = ([x, y]: Point) => y <= a * x + b + 1e-6;
  const result: Point[] = [];
  points.forEach((current, i) => {
    const previous = points[(i + points.length - 1) % points.length]!;
    if (inside(current) !== inside(previous)) {
      // Przecięcie odcinka z prostą.
      const [x0, y0] = previous;
      const [x1, y1] = current;
      const t = (a * x0 + b - y0) / (y1 - y0 - a * (x1 - x0));
      result.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    }
    if (inside(current)) result.push(current);
  });
  return result;
}

/** Element przycięty prostą: bez zmian, z obrysem wielokąta albo null, gdy nic nie zostaje. */
function clipSolid(solid: Solid, line: HalfPlane): Solid | null {
  const outline = solidOutline(solid);
  const clipped = clipBelow(outline, line);
  const kept = area(clipped);
  if (kept < 1) return null;
  if (Math.abs(kept - area(outline)) < 0.5) return solid;
  const xs = clipped.map(([x]) => x);
  const ys = clipped.map(([, y]) => y);
  return {
    ...solid,
    profile: clipped,
    x: [Math.min(...xs), Math.max(...xs)],
    y: [Math.min(...ys), Math.max(...ys)],
  };
}

/** Bryła w układzie całej zabudowy: z = 0 to lico najgłębszego korpusu, z = głębokość to ściana. */
export interface WorldSolid extends Solid {
  unitId: string;
  unitIndex: number;
}

export const FRONT_TYPES: readonly SolidType[] = ["door", "drawer-front"];

/**
 * Wszystkie elementy bryły z danych mebla. Jedyne miejsce z zasadami konstrukcji:
 * korpus stoi na cokole, plecy HDF nabite na tył, fronty nakładane przed licem,
 * blat tylko nad dolną szafką kuchenną.
 */
export function getCabinetSolids(unit: CabinetUnit): Solid[] {
  const { widthMm: w, heightMm: h, depthMm: d } = unit.dimensions;
  const plinth = plinthHeight(unit);
  // Wyspa: plecy z płyty 18 mm za korpusem (widoczne od salonu) zamiast HDF w głębokości.
  const carcass: Range = unit.finishedBack ? [0, d] : [0, Math.max(BOARD_MM, d - BACK_MM)];
  const back: Range = unit.finishedBack ? [d, d + BOARD_MM] : [carcass[1], d];
  const solids: Solid[] = [];

  if (plinth > 0) {
    const setback = Math.min(PLINTH_SETBACK_MM, carcass[1] / 2);
    solids.push({ type: "plinth", x: [0, w], y: [0, plinth], z: [setback, setback + BOARD_MM] });
  }
  solids.push(
    { type: "side", edge: "left", x: [0, BOARD_MM], y: [plinth, h], z: carcass },
    { type: "bottom", x: [BOARD_MM, w - BOARD_MM], y: [plinth, plinth + BOARD_MM], z: carcass },
    { type: "back", x: [0, w], y: [plinth, h], z: back },
  );

  for (const part of getInteriorLayout(unit)) {
    if (part.type === "plinth" || part.type === "door") continue;
    const x: Range = [part.xMm, part.xMm + part.widthMm];
    const y: Range = [part.yMm, part.yMm + part.heightMm];
    if (part.type === "rod") {
      const middle = carcass[1] / 2;
      const radius = part.heightMm / 2;
      solids.push({ type: "rod", x, y, z: [middle - radius, middle + radius], part });
    } else {
      solids.push({ type: part.type, x, y, z: carcass, part });
    }
  }

  solids.push(
    { type: "top", x: [BOARD_MM, w - BOARD_MM], y: [h - BOARD_MM, h], z: carcass },
    { type: "side", edge: "right", x: [w - BOARD_MM, w], y: [plinth, h], z: carcass },
  );
  for (const front of getFronts(unit)) {
    solids.push({
      type: front.type === "drawer" ? "drawer-front" : "door",
      x: [front.xMm, front.xMm + front.widthMm],
      y: [front.yMm, front.yMm + front.heightMm],
      z: [-FRONT_MM, 0],
      part: front,
    });
  }
  if (unit.countertop) {
    solids.push({
      type: "countertop",
      x: [0, w],
      y: [h, h + COUNTERTOP_MM],
      z: [-(FRONT_MM + COUNTERTOP_OVERHANG_MM), d],
    });
  }
  return underSlope(unit, solids);
}

/**
 * Skos: boki proste (wysoki do W_max, niski do W_min), skośny wieniec między bokami z cięciem α
 * na obu końcach (plus prosty wieniec nad odcinkiem prostym), plecy i fronty pod linią skosu,
 * przegrody i szuflady pod spodem wieńca.
 */
function underSlope(unit: CabinetUnit, solids: Solid[]): Solid[] {
  const line = unitSlope(unit);
  if (!line) return solids;
  const { widthMm: w, heightMm: h } = unit.dimensions;
  const right = line.side === "right";
  const lowSide = right ? "right" : "left";
  // Wewnętrzne lico niskiego boku i koniec wieńca po wysokiej stronie.
  const lowInner = right ? w - BOARD_MM : BOARD_MM;
  const highInner = right ? BOARD_MM : w - BOARD_MM;
  const result: Solid[] = [];
  for (const solid of solids) {
    if (solid.type === "side") {
      result.push(solid.edge === lowSide ? { ...solid, y: [solid.y[0], line.lowMm] } : solid);
    } else if (solid.type === "top") {
      const thickness = BOARD_MM / line.cos;
      const [from, to] = right ? [line.breakXMm, lowInner] : [lowInner, line.breakXMm];
      const at = (x: number) => line.outer.a * x + line.outer.b;
      const profile: Point[] = [
        [from, at(from) - thickness],
        [to, at(to) - thickness],
        [to, at(to)],
        [from, at(from)],
      ];
      const ys = profile.map(([, y]) => y);
      result.push({
        ...solid,
        sloped: true,
        profile,
        x: [from, to],
        y: [Math.min(...ys), Math.max(...ys)],
      });
      // Prosty wieniec nad odcinkiem prostym sufitu.
      if (Math.abs(line.breakXMm - highInner) > 0.5) {
        const flat: Range = right ? [highInner, line.breakXMm] : [line.breakXMm, highInner];
        result.push({ ...solid, x: flat, y: [h - BOARD_MM, h] });
      }
    } else if (["divider", "shelf", "drawer", "rod"].includes(solid.type)) {
      const clipped = clipSolid(solid, line.inner);
      if (clipped) result.push(clipped);
    } else if (solid.type === "back" || FRONT_TYPES.includes(solid.type)) {
      const clipped = clipSolid(solid, line.outer);
      if (clipped) result.push(clipped);
    } else {
      result.push(solid);
    }
  }
  return result;
}

/** Obrys korpusu z przodu (z cokołem): prostokąt albo wielokąt pod skosem, w mm mebla. */
export function unitOutline(unit: CabinetUnit): Point[] {
  const { widthMm: w, heightMm: h } = unit.dimensions;
  const box = rect([0, w], [0, h]);
  const line = unitSlope(unit);
  return line ? clipBelow(box, line.outer) : box;
}

const deepest = (units: CabinetUnit[]) =>
  Math.max(1, ...units.map((unit) => unit.dimensions.depthMm));

/** Bryły wszystkich mebli w jednym układzie; płytsze korpusy dosunięte do ściany. */
export function getWorldSolids(units: CabinetUnit[]): WorldSolid[] {
  const wall = deepest(units);
  return units.flatMap((unit, unitIndex) => {
    const shift = wall - unit.dimensions.depthMm;
    return getCabinetSolids(unit).map((solid) => ({
      ...solid,
      unitId: unit.id,
      unitIndex,
      x: [solid.x[0] + unit.xMm, solid.x[1] + unit.xMm] as Range,
      y: [solid.y[0] + unit.yMm, solid.y[1] + unit.yMm] as Range,
      z: [solid.z[0] + shift, solid.z[1] + shift] as Range,
      ...(solid.profile
        ? { profile: solid.profile.map(([x, y]): Point => [x + unit.xMm, y + unit.yMm]) }
        : {}),
    }));
  });
}

/** Obrys całej zabudowy: szerokość, wysokość z blatem, głębokość korpusów (bez frontów). */
export function cabinetBounds(units: CabinetUnit[]) {
  const solids = getWorldSolids(units);
  return {
    widthMm: Math.max(1, ...solids.map((solid) => solid.x[1])),
    heightMm: Math.max(1, ...solids.map((solid) => solid.y[1])),
    depthMm: deepest(units),
  };
}

export interface ScenePanel {
  /** Obrys prostopadłościanu (dla wielokąta — jego obwiednia). */
  size: [number, number, number];
  position: [number, number, number];
  /**
   * Tylko elementy z wielokątem: obrys w jednostkach sceny względem `position`,
   * wyciągany na głębokość size[2] symetrycznie wokół position[2].
   */
  shape?: Point[];
}

/**
 * Bryła w scenie 3D: ten sam prostopadłościan, przeskalowany. Oś z sceny rośnie do patrzącego,
 * a ściana leży na z = -głębokość/2.
 */
export function toScenePanel(solid: Solid, scale: number, depthMm: number): ScenePanel {
  const center = (range: Range) => (range[0] + range[1]) / 2;
  const [cx, cy] = [center(solid.x), center(solid.y)];
  return {
    size: [
      (solid.x[1] - solid.x[0]) * scale,
      (solid.y[1] - solid.y[0]) * scale,
      (solid.z[1] - solid.z[0]) * scale,
    ],
    position: [cx * scale, cy * scale, (depthMm / 2 - center(solid.z)) * scale],
    ...(solid.profile
      ? { shape: solid.profile.map(([x, y]): Point => [(x - cx) * scale, (y - cy) * scale]) }
      : {}),
  };
}

/** Elementy widoczne w 3D: otwarty mebel bez frontów, zamknięty bez skrzynek szuflad. */
export function visibleIn3d(solid: Solid, open: boolean): boolean {
  return open ? !FRONT_TYPES.includes(solid.type) : solid.type !== "drawer";
}

/** Elementy widoku z przodu (otwarty mebel): bez pleców i frontów. */
export function visibleInElevation(solid: Solid): boolean {
  return solid.type !== "back" && !FRONT_TYPES.includes(solid.type);
}
