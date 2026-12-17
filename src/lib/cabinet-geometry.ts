import {
  BACK_MM,
  BOARD_MM,
  COUNTERTOP_MM,
  COUNTERTOP_OVERHANG_MM,
  DESK_RAIL_MM,
  FRONT_MM,
  PLINTH_SETBACK_MM,
} from "./construction";
import {
  getFronts,
  getInteriorLayout,
  plinthHeight,
  sideBlendaMm,
  unitSlope,
  hoodStyle,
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
  | "countertop"
  | "blenda"
  /** Blenda tylna (trawers) biurka pod blatem. */
  | "rail"
  /** Lustro: płyta pod lustro przy ścianie i szkło lustra przed nią. */
  | "panel"
  | "mirror"
  /** Uchwyt frontu — tylko do rysunku 3D (getHandles), nie jest płytą. */
  | "handle"
  /** Okap (stal): kominowy cały, w szafce — listwa wysuwana pod drzwiami. Nie jest płytą. */
  | "hood";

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
  if (unit.type === "desk") return deskSolids(unit);
  if (unit.type === "mirror") return mirrorSolids(unit);
  if (hoodStyle(unit) === "chimney") return chimneyHoodSolids(unit);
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
      // Drzwi przesuwne: skrzydło przedniej prowadnicy stoi przed skrzydłem tylnej (z luzem 4 mm).
      z: front.track === 0 ? [-2 * FRONT_MM - 4, -FRONT_MM - 4] : [-FRONT_MM, 0],
      part: front,
    });
  }
  // Okap w szafce: stalowa listwa wysuwana pod drzwiami (widać ją z przodu i w 3D).
  if (hoodStyle(unit) === "builtin") {
    solids.push({ type: "hood", x: [BOARD_MM, w - BOARD_MM], y: [0, HOOD_VISOR_MM], z: [-FRONT_MM - 8, d * 0.8] });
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

/** Wysokość listwy okapu w szafce i daszka okapu kominowego. */
const HOOD_VISOR_MM = 45;
const HOOD_CANOPY = { lipMm: 60, bodyMm: 160, depthMm: 500, chimneyMm: 260 };

/**
 * Okap kominowy w obrysie miejsca z pomiaru: płaski daszek na dole (głębszy niż szafki wiszące),
 * nad nim korpus i komin do góry obrysu. Sprzęt AGD — żadnych płyt do cięcia.
 */
function chimneyHoodSolids(unit: CabinetUnit): Solid[] {
  const { widthMm: w, heightMm: h, depthMm: d } = unit.dimensions;
  const lip = Math.min(HOOD_CANOPY.lipMm, h);
  const body = Math.min(lip + HOOD_CANOPY.bodyMm, h);
  const front = Math.min(0, d - HOOD_CANOPY.depthMm);
  const chimney = Math.min(HOOD_CANOPY.chimneyMm, w * 0.5);
  const solids: Solid[] = [
    { type: "hood", x: [0, w], y: [0, lip], z: [front, d] },
  ];
  if (body > lip) solids.push({ type: "hood", x: [w * 0.08, w * 0.92], y: [lip, body], z: [Math.max(front, d - 340), d] });
  if (h > body) solids.push({ type: "hood", x: [(w - chimney) / 2, (w + chimney) / 2], y: [body, h], z: [d - 240, d] });
  return solids;
}

/** Lustro: płyta 18 mm przy ścianie, a przed nią szkło (reszta głębokości, zwykle 4 mm). */
function mirrorSolids(unit: CabinetUnit): Solid[] {
  const { widthMm: w, heightMm: h, depthMm: d } = unit.dimensions;
  const glass = Math.max(1, d - BOARD_MM);
  return [
    { type: "mirror", x: [0, w], y: [0, h], z: [0, glass] },
    { type: "panel", x: [0, w], y: [0, h], z: [glass, Math.max(glass + 1, d)] },
  ];
}

/**
 * Biurko z płyty: blat na całą szerokość i głębokość (w podanej wysokości), dwa pełne boki pod
 * blatem i blenda tylna (trawers) przy ścianie. Bez dna, pleców i cokołu — pod blatem jest
 * miejsce na nogi. Szuflady ("z jedną szufladą") podwieszone pod blatem przy prawym boku, obok
 * przegroda wisząca; czoła wpuszczone w lico blatu (nie wystają przed biurko).
 */
function deskSolids(unit: CabinetUnit): Solid[] {
  const { widthMm: w, heightMm: h, depthMm: d } = unit.dimensions;
  const under = h - BOARD_MM;
  const rail = Math.min(DESK_RAIL_MM, under / 2);
  const inner: Range = [0, d - BOARD_MM];
  const drawers = getInteriorLayout(unit).flatMap((part): Solid[] => {
    const x: Range = [part.xMm, part.xMm + part.widthMm];
    const y: Range = [part.yMm, part.yMm + part.heightMm];
    if (part.type === "divider") return [{ type: "divider", x, y, z: inner, part }];
    if (part.type !== "drawer") return [];
    return [
      { type: "drawer", x, y, z: [FRONT_MM, inner[1]], part },
      { type: "drawer-front", x, y, z: [0, FRONT_MM], part },
    ];
  });
  return [
    { type: "side", edge: "left", x: [0, BOARD_MM], y: [0, under], z: [0, d] },
    { type: "rail", x: [BOARD_MM, w - BOARD_MM], y: [under - rail, under], z: [d - BOARD_MM, d] },
    ...drawers,
    { type: "top", x: [0, w], y: [under, h], z: [0, d] },
    { type: "side", edge: "right", x: [w - BOARD_MM, w], y: [0, under], z: [0, d] },
  ];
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

/**
 * Blendy boczne szafy we wnęce, w mm mebla: przed licem, po obu stronach korpusu
 * (lewa ma x < 0). Pod skosem blenda przy niskim boku kończy się na jego wysokości.
 * Te same wymiary rozstawia layout-placement w widoku pomieszczenia.
 */
export function sideBlendaSolids(unit: CabinetUnit): Solid[] {
  const size = sideBlendaMm(unit);
  if (!size) return [];
  const { widthMm: w, heightMm: h } = unit.dimensions;
  const slope = unit.dimensions.slope;
  const top = (side: "left" | "right") => (slope && slope.side === side ? slope.lowHeightMm : h);
  return [
    { type: "blenda", x: [-size, 0], y: [0, top("left")], z: [-FRONT_MM, 0], edge: "left" },
    { type: "blenda", x: [w, w + size], y: [0, top("right")], z: [-FRONT_MM, 0], edge: "right" },
  ];
}

/**
 * Bryły wszystkich mebli w jednym układzie; płytsze korpusy dosunięte do ściany.
 * `sideBlendas`: z blendami bocznymi (pojedynczy mebel — w pomieszczeniu stawia je rozstaw ścian).
 */
export function getWorldSolids(
  units: CabinetUnit[],
  { sideBlendas = false }: { sideBlendas?: boolean } = {},
): WorldSolid[] {
  const wall = deepest(units);
  return units.flatMap((unit, unitIndex) => {
    const shift = wall - unit.dimensions.depthMm;
    const own = getCabinetSolids(unit);
    return (sideBlendas ? [...own, ...sideBlendaSolids(unit)] : own).map((solid) => ({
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
export function cabinetBounds(units: CabinetUnit[], options: { sideBlendas?: boolean } = {}) {
  const solids = getWorldSolids(units, options);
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

/** Uchwyt: listwa 160 mm (drzwi pionowo, szuflady poziomo), 12 mm, odstaje 25 mm od frontu. */
const HANDLE = { lengthMm: 160, thickMm: 12, standOffMm: 25, edgeMm: 50 };

/**
 * Uchwyty frontów do rysunku 3D (tylko wygląd: nie są płytą, więc nie trafiają do zestawienia ani
 * do cięć pod skosem). Drzwi: pionowo przy krawędzi bez zawiasów — w szafce dolnej u góry,
 * w wiszącej u dołu, w wysokiej na wysokości ręki; szuflady: poziomo pośrodku, u góry czoła.
 * Drzwi przesuwne i zabudowa otwarta bez uchwytów.
 */
export function getHandles(unit: CabinetUnit): Solid[] {
  // Okap nie ma uchwytu (to urządzenie, nie szafka z drzwiami).
  if (unit.open || unit.slidingDoors || /okap/iu.test(unit.label)) return [];
  const z: Range = [-FRONT_MM - HANDLE.standOffMm, -FRONT_MM];
  const half = HANDLE.lengthMm / 2;
  const t = HANDLE.thickMm;
  return getFronts(unit).flatMap((front): Solid[] => {
    if (front.track !== undefined) return [];
    const x0 = front.xMm;
    const x1 = front.xMm + front.widthMm;
    const y0 = front.yMm;
    const y1 = front.yMm + front.heightMm;
    if (front.type === "drawer") {
      const cx = (x0 + x1) / 2;
      const y = Math.max(y0 + t, y1 - HANDLE.edgeMm);
      return [{ type: "handle", x: [cx - half, cx + half], y: [y - t, y], z }];
    }
    if (front.type !== "door") return [];
    const x = front.hinge === "right" ? x0 + HANDLE.edgeMm : x1 - HANDLE.edgeMm - t;
    const length = Math.min(HANDLE.lengthMm, front.heightMm - 2 * HANDLE.edgeMm);
    if (length < 40) return [];
    const yTop =
      unit.kind === "upper"
        ? y0 + HANDLE.edgeMm + length
        : front.heightMm > 1200
          ? Math.min(y1 - HANDLE.edgeMm, 1100 + length / 2)
          : y1 - HANDLE.edgeMm;
    return [{ type: "handle", x: [x, x + t], y: [yTop - length, yTop], z }];
  });
}
