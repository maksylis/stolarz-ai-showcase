import {
  normalizeDeviations,
  normalizeInstallations,
  normalizeOpenings,
  type Installation,
  type Opening,
  type SurfaceDeviation,
} from "./layout-items";
import type { MeasurementItem, RoomMeta, WallSide } from "./measurements";
import { buildRoomPlan, inferRoomMeta } from "./room-plan";
import { roomHeightMm } from "./slope-audit";

/**
 * Układ pomieszczenia / aneksu kuchennego: ściany jako łamana z kątami narożników.
 *
 * Konwencje (ustalone z warsztatem):
 * - ściany A, B, C… zgodnie z ruchem wskazówek zegara, od lewej, patrząc ze środka pomieszczenia,
 * - odległości na ścianie zawsze od jej lewego końca (patrząc ze środka),
 * - kąt narożnika to kąt wewnętrzny między ścianami od strony kuchni (90° = prosty),
 * - otwarty aneks nie ma ostatniej ściany — nic nie zamyka kuchni sztucznie.
 */
export interface LayoutWall {
  /** "A", "B", "C"… */
  id: string;
  lengthMm: number;
}

/**
 * Skos sufitu opadający ku ścianie: przy niej wysokość niska, skos na szerokości od ściany.
 * Z `side`: skos wzdłuż ściany `wallId` — sufit opada ku jej lewemu albo prawemu końcowi na
 * ostatnich `widthMm` (ścianka kolankowa poza pomiarem: "skos od prawej, zaczyna się 1,20 m od
 * prawego rogu").
 */
export interface CeilingSlope {
  wallId: string;
  lowHeightMm: number;
  widthMm: number;
  side?: "left" | "right";
}

export interface RoomLayout {
  walls: LayoutWall[];
  /** Kąt wewnętrzny między ścianą i oraz i+1; przy zamkniętym obrysie także ostatnią i pierwszą. */
  cornersDeg: number[];
  /** Ostatnia ściana łączy się z pierwszą (zamknięte pomieszczenie). */
  closed: boolean;
  /** Gdzie stoi ściana A (patrząc ze środka) — orientacja rysunku i słowa "lewa/tylna/prawa". */
  firstWall: WallSide;
  heightMm: number | null;
  ceilingSlope: CeilingSlope | null;
  openings: Opening[];
  island: KitchenIsland | null;
  /** Odchyłki pionu ścian i poziomu podłogi. */
  deviations: SurfaceDeviation[];
  installations: Installation[];
}

/**
 * Wyspa kuchenna wolnostojąca. Położenie względem ściany odniesienia: wzdłuż niej (od lewego
 * końca) i przejście od ciągu tej ściany (krawędź blatu, fronty albo lico ściany) do blatu wyspy.
 * Obrót 0° = wyspa równoległa do ściany, strona kuchenna patrzy na ścianę; 90° = prostopadła,
 * zaczyna się przy ciągu ściany, strona kuchenna patrzy w lewo (patrząc na ścianę).
 */
export interface KitchenIsland {
  wallId: string;
  alongMm: number;
  gapMm: number;
  rotationDeg: 0 | 90;
  /** Długość korpusów wyspy; szafki przypisane do wyspy mogą ją wydłużyć. */
  lengthMm: number;
  /** Szafki od kuchni i od salonu (plecami do siebie). */
  twoSided: boolean;
  kitchenDepthMm: number;
  salonDepthMm: number;
  /** Występ barowy blatu od strony salonu (na hokery). */
  overhangMm: number;
  /** Wysokość korpusów z cokołem (bez blatu), gdy na wyspie nie ma jeszcze szafek. */
  heightMm: number;
  plinthMm: number;
  /**
   * Z nagrania, do potwierdzenia na pomiarze: przyjęta konstrukcja (pełna zabudowa / barek),
   * odstęp (od frontów czy od ściany), punkt bazowy odległości bocznej.
   */
  toConfirm?: IslandConfirm[];
}

export type IslandConfirm = "build" | "gap" | "side";
const ISLAND_CONFIRM: readonly IslandConfirm[] = ["build", "gap", "side"];

/** Nawis blatu wyspy bez barku (jak przy ciągu przyściennym). */
export const ISLAND_EDGE_OVERHANG_MM = 20;
/** Nawis barowy na hokery, gdy padło "z barkiem" bez wymiaru. */
export const ISLAND_BAR_OVERHANG_MM = 300;

/** Wartości domyślne wyspy (ustalone z warsztatem): pełna zabudowa, bez nawisu barowego. */
export const ISLAND_DEFAULTS = {
  gapMm: 1100,
  rotationDeg: 0 as const,
  lengthMm: 2200,
  twoSided: false,
  kitchenDepthMm: 560,
  salonDepthMm: 300,
  overhangMm: ISLAND_EDGE_OVERHANG_MM,
  heightMm: 820,
  plinthMm: 100,
};

function normalizeIsland(value: unknown, wallIds: string[]): KitchenIsland | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const wallId =
    typeof raw["wallId"] === "string" && wallIds.includes(raw["wallId"]) ? raw["wallId"] : null;
  if (!wallId) return null;
  const pick = (key: keyof typeof ISLAND_DEFAULTS, min = 0) =>
    mm(raw[key], min) ?? (ISLAND_DEFAULTS[key] as number);
  return {
    wallId,
    alongMm: mm(raw["alongMm"], 0) ?? 0,
    gapMm: pick("gapMm"),
    rotationDeg: raw["rotationDeg"] === 90 ? 90 : 0,
    lengthMm: pick("lengthMm", 100),
    twoSided: raw["twoSided"] === true,
    kitchenDepthMm: pick("kitchenDepthMm", 100),
    salonDepthMm: pick("salonDepthMm", 100),
    overhangMm: pick("overhangMm"),
    heightMm: pick("heightMm", 100),
    plinthMm: pick("plinthMm"),
    ...(Array.isArray(raw["toConfirm"])
      ? (() => {
          const list = ISLAND_CONFIRM.filter((key) =>
            (raw["toConfirm"] as unknown[]).includes(key),
          );
          return list.length ? { toConfirm: list } : {};
        })()
      : {}),
  };
}

export type LayoutShape = "line" | "L" | "U" | "closed";

export const SHAPES: Record<LayoutShape, { walls: number; closed: boolean; label: string }> = {
  line: { walls: 1, closed: false, label: "Jedna ściana" },
  L: { walls: 2, closed: false, label: "L" },
  U: { walls: 3, closed: false, label: "U" },
  closed: { walls: 4, closed: true, label: "Zamknięte" },
};

export const wallName = (index: number) => String.fromCharCode(65 + index);

export function layoutShape(layout: RoomLayout): LayoutShape {
  if (layout.closed) return "closed";
  return layout.walls.length === 1 ? "line" : layout.walls.length === 2 ? "L" : "U";
}

/** Nowy układ danego kształtu; zachowuje podane długości kolejnych ścian. */
export function createLayout(shape: LayoutShape, lengths: number[] = []): RoomLayout {
  const { walls, closed } = SHAPES[shape];
  return {
    walls: Array.from({ length: walls }, (_, i) => ({
      id: wallName(i),
      lengthMm: lengths[i] ?? 3000,
    })),
    cornersDeg: Array.from({ length: closed ? walls : walls - 1 }, () => 90),
    closed,
    firstWall: walls === 1 ? "tylna" : "lewa",
    heightMm: null,
    ceilingSlope: null,
    openings: [],
    island: null,
    deviations: [],
    installations: [],
  };
}

/** Liczba narożników: między kolejnymi ścianami (+ zamykający przy obrysie zamkniętym). */
export const cornerCount = (layout: Pick<RoomLayout, "walls" | "closed">) =>
  Math.max(0, layout.closed ? layout.walls.length : layout.walls.length - 1);

const mm = (value: unknown, min = 10, max = 30000): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max
    ? Math.round(value)
    : null;

const SIDES: readonly WallSide[] = ["lewa", "tylna", "prawa", "przednia"];

/** Odczyt z zapisu; null, gdy brak lub uszkodzony. Brakujące kąty = 90°. */
export function normalizeLayout(value: unknown): RoomLayout | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const walls = (Array.isArray(raw["walls"]) ? raw["walls"] : []).flatMap(
    (wall: unknown, index): LayoutWall[] => {
      const length = mm((wall as Record<string, unknown> | null)?.["lengthMm"]);
      return length === null ? [] : [{ id: wallName(index), lengthMm: length }];
    },
  );
  if (!walls.length) return null;
  const closed = raw["closed"] === true && walls.length >= 3;
  const corners = Array.isArray(raw["cornersDeg"]) ? raw["cornersDeg"] : [];
  const cornersDeg = Array.from({ length: cornerCount({ walls, closed }) }, (_, i) => {
    const angle = corners[i];
    return typeof angle === "number" && angle > 0 && angle < 180 ? angle : 90;
  });
  const slope = raw["ceilingSlope"] as Record<string, unknown> | null | undefined;
  const slopeWall = walls.find((wall) => wall.id === slope?.["wallId"]);
  const low = mm(slope?.["lowHeightMm"]);
  const width = mm(slope?.["widthMm"]);
  const ids = walls.map((wall) => wall.id);
  return {
    walls,
    cornersDeg,
    closed,
    firstWall: SIDES.includes(raw["firstWall"] as WallSide)
      ? (raw["firstWall"] as WallSide)
      : walls.length === 1
        ? "tylna"
        : "lewa",
    heightMm: mm(raw["heightMm"]),
    ceilingSlope:
      slopeWall && low !== null && width !== null
        ? {
            wallId: slopeWall.id,
            lowHeightMm: low,
            widthMm: width,
            ...(slope?.["side"] === "left" || slope?.["side"] === "right"
              ? { side: slope["side"] as "left" | "right" }
              : {}),
          }
        : null,
    openings: normalizeOpenings(raw["openings"], ids),
    installations: normalizeInstallations(raw["installations"], ids),
    island: normalizeIsland(raw["island"], ids),
    deviations: normalizeDeviations(raw["deviations"], ids),
  };
}

export interface LegacyConversion {
  layout: RoomLayout;
  /** Pozycje przeniesione do układu — po zapisie układu znikają z tabeli. */
  usedIds: string[];
  /** Pozycje pomieszczenia, których nie da się umieścić (np. okno bez ściany). */
  unplaced: string[];
}

/** Stare pozycje pomieszczenia pogrupowane jak w dawnym rzucie (ten sam element = jedna grupa). */
function legacyGroups(measurements: MeasurementItem[]) {
  const groups = new Map<string, Array<{ item: MeasurementItem; meta: RoomMeta }>>();
  for (const item of measurements) {
    if (item.dimensions || item.valueMm <= 0) continue;
    const meta = item.room ?? inferRoomMeta(item);
    if (!meta) continue;
    const key = `${meta.kind}:${meta.element}`;
    groups.set(key, [...(groups.get(key) ?? []), { item, meta }]);
  }
  return [...groups.values()].map((group) => {
    const value = (role: RoomMeta["role"]) =>
      group.find((entry) => entry.meta.role === role)?.item.valueMm ?? null;
    return {
      kind: group[0]!.meta.kind,
      wall: group.find((entry) => entry.meta.wall)?.meta.wall ?? null,
      ids: group.map((entry) => entry.item.id),
      text: group.map((entry) => `${entry.item.label} ${entry.item.valueMm} mm`).join(", "),
      width: value("szerokosc"),
      depth: value("glebokosc"),
      height: value("wysokosc"),
      offset: value("odleglosc"),
    };
  });
}

/**
 * Układ ze starych, luźnych pozycji ("Ściana lewa 2645", wnęka S×G, okna, gniazdka…). Ściany
 * muszą tworzyć ciągły łańcuch lewa → tylna → prawa → przednia; inaczej null (stary rzut).
 */
export function convertLegacy(measurements: MeasurementItem[]): LegacyConversion | null {
  const plan = buildRoomPlan(measurements);
  if (!plan.walls.length) return null;
  const present = SIDES.filter((side) => plan.walls.some((wall) => wall.side === side));
  const length = (side: WallSide) => plan.walls.find((wall) => wall.side === side)!.lengthMm;
  let order: WallSide[] | null = null;
  if (present.length === 4) order = [...SIDES];
  else {
    for (let start = 0; start < 4 && !order; start += 1) {
      const chain = Array.from({ length: present.length }, (_, i) => SIDES[(start + i) % 4]!);
      if (chain.every((side) => present.includes(side))) order = chain;
    }
  }
  if (!order) return null;
  const closed = order.length === 4;
  const layout = createLayout(
    closed ? "closed" : order.length === 1 ? "line" : order.length === 2 ? "L" : "U",
  );
  const walls = order.map((side, i) => ({ id: wallName(i), lengthMm: length(side) }));
  const wallOf = (side: WallSide | null) => (side ? walls[order!.indexOf(side)] : undefined);
  const usedIds: string[] = [];
  const unplaced: string[] = [...plan.unplaced.filter((text) => !text.startsWith("Wnęka"))];
  const openings: Opening[] = [];
  const installations: Installation[] = [];
  let ceilingSlope: CeilingSlope | null = null;
  const empty = {
    heightMm: null,
    floorFromWallMm: null,
    protrudeMm: null,
    widthMm: null,
    sizeHeightMm: null,
    diameterMm: null,
    toAlongMm: null,
    toHeightMm: null,
  };

  for (const group of legacyGroups(measurements)) {
    if (group.kind === "sciana" || group.kind === "wneka") {
      if (plan.walls.length) usedIds.push(...group.ids);
      continue;
    }
    const wall = wallOf(group.wall);
    if (!wall) continue;
    // Bez odległości od narożnika: na środku ściany, oznaczone jako przyjęte.
    const width = group.width ?? (group.kind === "pion" ? group.depth : null) ?? 0;
    const estimated = group.offset === null;
    const alongMm = group.offset ?? Math.max(0, Math.round((wall.lengthMm - width) / 2));
    const id = `${group.kind}-${group.ids[0]}`;
    const mark = estimated ? { estimated: true } : {};
    if (group.kind === "okno" || group.kind === "drzwi") {
      if (group.width === null) continue;
      const window = group.kind === "okno";
      openings.push({
        id,
        kind: window ? "window" : "door",
        wallId: wall.id,
        alongMm,
        widthMm: group.width,
        heightMm: window ? null : group.height,
        // Dawne "okno, parapet 860": wysokość okna to wysokość parapetu.
        bottomMm: window ? (group.height ?? 0) : 0,
        hinge: "left",
        opensInward: true,
        frameMm: 0,
        sill:
          window && group.height !== null
            ? { topMm: group.height, thicknessMm: 20, projectionMm: 0, sideOverhangMm: 0 }
            : null,
        revealMm: null,
        counterInNiche: false,
        ...mark,
      });
    } else if (group.kind === "gniazdko") {
      installations.push({
        ...empty,
        id,
        kind: "socket",
        wallId: wall.id,
        alongMm,
        heightMm: group.height,
        ...mark,
      });
    } else if (group.kind === "grzejnik") {
      installations.push({
        ...empty,
        id,
        kind: "radiator",
        wallId: wall.id,
        alongMm,
        widthMm: group.width,
        sizeHeightMm: group.height,
        protrudeMm: group.depth,
        ...mark,
      });
    } else if (group.kind === "pion") {
      installations.push({
        ...empty,
        id,
        kind: "riser",
        wallId: wall.id,
        alongMm,
        diameterMm: group.width ?? group.depth,
        protrudeMm: group.depth,
        ...mark,
      });
    } else if (group.kind === "skos") {
      if (group.height === null || group.depth === null) continue;
      ceilingSlope = { wallId: wall.id, lowHeightMm: group.height, widthMm: group.depth };
    } else continue;
    usedIds.push(...group.ids);
  }

  return {
    layout: {
      ...layout,
      walls,
      firstWall: order[0]!,
      heightMm: plan.nicheHeightMm ?? roomHeightMm(measurements),
      ceilingSlope,
      openings,
      installations,
    },
    usedIds,
    unplaced,
  };
}

export function deriveLegacyLayout(measurements: MeasurementItem[]): RoomLayout | null {
  return convertLegacy(measurements)?.layout ?? null;
}

/** Zapisany układ albo przeniesiony ze starych pozycji. */
export function getRoomLayout(project: {
  layout?: RoomLayout;
  measurements: MeasurementItem[];
}): RoomLayout | null {
  return project.layout ?? deriveLegacyLayout(project.measurements);
}

/**
 * Pozycje pomieszczenia poza rysunkiem: przy przeniesionym układzie — nieumieszczone, przy
 * zapisanym — stare pozycje pomieszczenia dodane później (np. głosem), których układ nie obejmuje.
 */
export function unplacedRoomItems(project: {
  layout?: RoomLayout;
  measurements: MeasurementItem[];
}): string[] {
  if (!project.layout) return convertLegacy(project.measurements)?.unplaced ?? [];
  return project.measurements.flatMap((item) => {
    if (item.dimensions || item.valueMm <= 0) return [];
    const meta = item.room ?? inferRoomMeta(item);
    return meta ? [`${item.label} ${item.valueMm} mm`] : [];
  });
}
