import {
  BOARD_MM,
  COUNTERTOP_MM,
  DEFAULT_DRAWER_MM,
  DEFAULT_SHELF_SPACING_MM,
  DESK_DRAWER_MM,
  DESK_DRAWER_WIDTH_MM,
  DESK_RAIL_MM,
  MIN_HANGING_MM,
  MIN_SECTION_MM,
  MIN_SLOPE_PIECE_MM,
  ROD_DIAMETER_MM,
  ROD_HANGER_CLEARANCE_MM,
  SHELF_ABOVE_ROD_MM,
  SHELF_BELOW_ROD_MM,
  UPPER_DEFAULT_BOTTOM_MM,
  UPPER_GAP_MM,
} from "./construction";
import { furnitureSpec, MIRROR_BOTTOM_MM, type FurnitureType } from "./furniture-type";
import { explicitCountertop, isKitchenProject } from "./kitchen-context";
import { freeX, type WallRect } from "./wall-fit";

/** Mebel od tej wysokości to zabudowa wysoka (słupek), nie szafka pod blat. */
export const TALL_MM = 1200;
import { slopeLine, type SlopeLine } from "./slope";
import type {
  CabinetInterior,
  FurnitureDimensions,
  InteriorColumn,
  ItemDeviation,
  MeasurementItem,
  MeasurementProject,
} from "./measurements";

export { BOARD_MM, DEFAULT_SHELF_SPACING_MM } from "./construction";

export interface CabinetUnit {
  id: string;
  label: string;
  dimensions: FurnitureDimensions;
  xMm: number;
  yMm: number;
  kind: "base" | "upper" | "wardrobe";
  type: FurnitureType;
  /** Blat 38 mm nad korpusem — tylko dolne szafki kuchenne. */
  countertop: boolean;
  /** Wyspa: wykończone plecy z płyty 18 mm (za korpusem) zamiast HDF. */
  finishedBack?: boolean;
  /**
   * Szafka narożna ślepa stojąca w układzie: szerokość części dostępnej od lewej. Reszta chowa się
   * za ciągiem sąsiedniej ściany i nie ma frontu (drzwi, które by się nie otworzyły).
   */
  blindFrontMm?: number;
  /** Zabudowa otwarta (regał, garderoba bez drzwi): bez frontów. */
  open?: boolean;
  /** Drzwi przesuwne: skrzydła na prowadnicach, bez zawiasów. */
  slidingDoors?: boolean;
  /** Liczba skrzydeł przesuwnych podana głosem lub ręcznie. */
  slidingPanels?: number;
  /** Nierówności zmierzone na szerokości mebla. */
  deviations?: ItemDeviation[];
  interior: CabinetInterior;
}

/** Prostokąt we współrzędnych mebla: (0,0) to lewy dolny róg frontu, y rośnie w górę. */
export interface InteriorRect {
  type: "plinth" | "divider" | "shelf" | "rod" | "drawer" | "door";
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  /** Tylko półki: numer sztuki w sekcji i czy wysokość podano ręcznie. */
  shelf?: { column: number; index: number; fixed: boolean };
  /** Tylko drążki. */
  rod?: { column: number; index: number; fixed: boolean };
  /** Półka lub drążek skrócony pod skosem: pełna szerokość sekcji przed skróceniem. */
  fullWidthMm?: number;
  /** Tylko drzwi: strona zawiasów (drzwi uchylne). */
  hinge?: "left" | "right";
  /** Tylko drzwi przesuwne: numer prowadnicy (0 — przednia, 1 — tylna). */
  track?: 0 | 1;
}

/** Blendy boczne szafy we wnęce ("po bokach blendy po 30"): szerokość jednej, 0 gdy ich nie ma. */
export function sideBlendaMm(unit: CabinetUnit): number {
  const size = Number(
    unit.interior.details?.find((detail) => /blend\p{L}*\s+boczn/iu.test(detail.name))?.size,
  );
  return size > 0 ? size : 0;
}

/** Linia skosu mebla; null dla zwykłego korpusu. */
export function unitSlope(unit: CabinetUnit): SlopeLine | null {
  const { widthMm, heightMm, slope } = unit.dimensions;
  return slopeLine(widthMm, heightMm, slope);
}

/** Górna krawędź korpusu w punkcie x (przy skosie niższa niż W_max). */
export function unitTopAt(unit: CabinetUnit, xMm: number): number {
  return unitSlope(unit)?.topAt(xMm) ?? unit.dimensions.heightMm;
}

/** Spód wieńca nad sekcją w najniższym punkcie — granica wnętrza dla układu automatycznego. */
function sectionTop(unit: CabinetUnit, xMm: number, widthMm: number): number {
  const line = unitSlope(unit);
  const flat = unit.dimensions.heightMm - BOARD_MM;
  return line ? Math.min(line.innerTopAt(xMm), line.innerTopAt(xMm + widthMm)) : flat;
}

/**
 * Część sekcji [x0, x1], w której element sięgający do wysokości yTop mieści się pod wieńcem.
 * null = nie mieści się wcale (lub zostaje krótszy niż sensowne minimum).
 */
function fitUnderTop(
  unit: CabinetUnit,
  x0: number,
  x1: number,
  yTop: number,
): { x0: number; x1: number } | null {
  const line = unitSlope(unit);
  if (!line) return { x0, x1 };
  if (yTop > unit.dimensions.heightMm - BOARD_MM + 0.5) return null;
  // Spód skośnego wieńca: y = a·x + b; element mieści się po wysokiej stronie przecięcia.
  const cross = (yTop - line.inner.b) / line.inner.a;
  const fit =
    line.side === "right" ? { x0, x1: Math.min(x1, cross) } : { x0: Math.max(x0, cross), x1 };
  return fit.x1 - fit.x0 >= Math.min(MIN_SLOPE_PIECE_MM, x1 - x0) - 0.5 ? fit : null;
}

const ROD_DROP_MM = 80;
/**
 * Najwyżej, jak aplikacja sama wiesza drążek (oś od podłogi): w szafie do sufitu 80 mm pod wieńcem
 * to ~2500 — nikt nie sięgnie (test 12). Wyżej tylko z wysokością podaną w zdaniu.
 */
const ROD_MAX_AXIS_MM = 1900;
const MAX_SHELF_GAP_MM = 350;

// CAD geometry is generated from measured dimensions, never from decorative models.
/** "lewa", "środkowa", "prawa" — pusty tekst, gdy mebel ma jedną sekcję. */
export function sectionName(index: number, count: number): string {
  if (count < 2) return "";
  const side = index === 0 ? "lewa" : index === count - 1 ? "prawa" : count === 3 ? "środkowa" : "";
  return `sekcja ${index + 1}${side ? ` (${side})` : ""}`;
}

export function unitKind(label: string): CabinetUnit["kind"] {
  return furnitureSpec(label).kind;
}

/** Największa rozpiętość półki 18 mm bez przegrody i typowy odstęp półek w regale. */
const SHELF_SPAN_MM = 900;
const SHELF_PITCH_MM = 350;

/** Mebel nazwany od szuflad i ich domyślna liczba, gdy nie padła. */
const DRAWER_LABEL = /szuflad/iu;
const DEFAULT_DRAWERS = 3;

/** Szafki bez miejsca na półkę: zlew (syfon), sprzęt AGD, cargo, szuflady, okap. */
const NO_DEFAULT_SHELF =
  /zlew|zmywar|piekarn|lod[óo]w|cargo|p[łl]yt|indukc|kuchenk|okap|szuflad|^p[óo][łl]k\p{L}*\s+wisz/iu;

/**
 * Kuchenna szafka dolna lub wisząca bez podanego wnętrza: jedna pozioma półka w połowie
 * wysokości, jak w typowej kuchni (nie pionowa przegroda).
 */
function withDefaultShelf(
  interior: CabinetInterior,
  type: FurnitureType,
  label: string,
  size?: FurnitureDimensions,
): CabinetInterior {
  // Biurko nie ma sekcji z półkami ani drążkami (pod blatem miejsce na nogi): rysunki, trasowanie
  // i BOM pokazują to samo — bez półek, których bryła nie ma.
  if (type === "desk")
    return {
      ...interior,
      columns: interior.columns
        .filter((column) => column.drawers > 0)
        .map((column) => ({ ...column, shelves: 0, rods: 0 })),
    };
  if (!interior.columns.length && type === "shelving" && size) {
    // Regał bez podanego wnętrza: półki co ok. 350 mm, a przy szerokim regale pionowe przegrody,
    // żeby półka 18 mm nie miała więcej niż ~900 mm rozpiętości (inaczej się ugina).
    const columns = Math.max(1, Math.ceil(size.widthMm / SHELF_SPAN_MM));
    const shelves = Math.max(1, Math.round(size.heightMm / SHELF_PITCH_MM) - 1);
    return {
      ...interior,
      columns: Array.from({ length: columns }, () => ({
        widthMm: null,
        shelves,
        rods: 0,
        drawers: 0,
      })),
    };
  }
  // "Szafka z szufladami", "komoda szufladowa" bez podanego wnętrza: szuflady, nie drzwi i pusta
  // skrzynia (test 13). Szafa, regał i zabudowa mają szuflady tylko wtedy, gdy padły w zdaniu.
  if (
    !interior.columns.length &&
    DRAWER_LABEL.test(label) &&
    !["upper", "wardrobe", "built-in", "shelving", "desk", "hallway"].includes(type)
  )
    return {
      ...interior,
      columns: [{ widthMm: null, shelves: 0, rods: 0, drawers: DEFAULT_DRAWERS }],
    };
  if (interior.columns.length || (type !== "kitchen-base" && type !== "upper")) return interior;
  if (NO_DEFAULT_SHELF.test(label)) return interior;
  return { ...interior, columns: [{ widthMm: null, shelves: 1, rods: 0, drawers: 0 }] };
}

/** Bryła z pozycji z wymiarami — wspólna dla rysunków, audytu i scalania głosowego. */
export function toCabinetUnit(
  item: Pick<
    MeasurementItem,
    "id" | "label" | "interior" | "deviations" | "open" | "slidingDoors" | "slidingPanels"
  > & {
    dimensions: FurnitureDimensions;
  },
  xMm = 0,
  yMm = 0,
): CabinetUnit {
  const spec = furnitureSpec(item.label);
  return {
    id: item.id,
    label: item.label,
    dimensions: item.dimensions,
    xMm,
    yMm,
    kind: spec.kind,
    type: spec.type,
    // Wysoka zabudowa (lodówka, piekarnik w słupku) nie dostaje blatu, nawet z nazwą kuchenną.
    countertop: spec.countertop && item.dimensions.heightMm < TALL_MM,
    interior: withDefaultShelf(
      item.interior ?? { plinthMm: null, columns: [] },
      spec.type,
      item.label,
      item.dimensions,
    ),
    ...(item.deviations?.length ? { deviations: item.deviations } : {}),
    ...(item.open === true ||
    spec.type === "desk" ||
    spec.type === "mirror" ||
    (item.open === undefined && (spec.type === "shelving" || spec.type === "hallway"))
      ? { open: true }
      : {}),
    ...(item.slidingDoors === true ? { slidingDoors: true } : {}),
    ...(item.slidingDoors === true && item.slidingPanels
      ? { slidingPanels: item.slidingPanels }
      : {}),
  };
}

/** Czy mebel dostaje blat: życzenie wygrywa; inaczej tylko dolna szafka kuchenna w zabudowie. */
function withCountertop(
  unit: CabinetUnit,
  asked: boolean | undefined,
  inKitchen: boolean,
): CabinetUnit {
  // Biurko ma własny blat (część bryły), nie blat kuchenny 38 mm nad korpusem.
  if (unit.type === "desk") return { ...unit, countertop: false };
  const countertop =
    asked !== undefined
      ? asked && unit.kind !== "upper" && unit.dimensions.heightMm < TALL_MM
      : unit.countertop && inKitchen;
  return { ...unit, countertop };
}

export function getCabinetUnits(project: MeasurementProject): CabinetUnit[] {
  let items = project.measurements.filter((item) => item.dimensions);
  if (items.length === 0 && project.floorPlanType === "wardrobe") {
    const find = (pattern: RegExp) =>
      project.measurements.find(
        (item) => item.room?.role !== "odleglosc" && pattern.test(item.label),
      )?.valueMm;
    const h = find(/wysoko/i),
      w = find(/szeroko/i),
      d = find(/głęboko|gleboko/i);
    if (h && w && d) {
      items = [
        {
          id: "wardrobe-carcass",
          label: "Szafa — korpus",
          valueMm: h,
          dimensions: { heightMm: h, widthMm: w, depthMm: d },
          interior: { plinthMm: find(/cok[óo][łl]/i) ?? null, columns: [] },
        },
      ];
    }
  }
  // Szafki wiszące nad blatem szafek kuchennych; bez nich na stałej wysokości.
  const counterHeight = Math.max(
    0,
    ...items.map((item) =>
      item.dimensions && furnitureSpec(item.label).countertop ? item.dimensions.heightMm : 0,
    ),
  );
  // Standardowo 1400 mm od podłogi; nad wyższą szafką dolną — 540 mm nad jej blatem.
  const upperY = Math.max(
    UPPER_DEFAULT_BOTTOM_MM,
    counterHeight ? counterHeight + COUNTERTOP_MM + UPPER_GAP_MM : 0,
  );
  const mountOf = (item: MeasurementItem) =>
    item.mountHeightMm ?? (furnitureSpec(item.label).type === "mirror" ? MIRROR_BOTTOM_MM : upperY);
  // Dolne w rzędzie; wiszące w pierwszym miejscu, gdzie nie nachodzą na słupki ani na siebie.
  const taken: WallRect[] = [];
  const positions = new Map<string, number>();
  let lowerX = 0;
  for (const item of items) {
    if (!item.dimensions || unitKind(item.label) === "upper") continue;
    const { widthMm, heightMm } = item.dimensions;
    positions.set(item.id, lowerX);
    taken.push({ x0: lowerX, x1: lowerX + widthMm, z0: 0, z1: heightMm });
    lowerX += widthMm;
  }
  for (const item of items) {
    if (!item.dimensions || unitKind(item.label) !== "upper") continue;
    const { widthMm, heightMm } = item.dimensions;
    const z = mountOf(item);
    const x = freeX(0, widthMm, z, z + heightMm, taken);
    positions.set(item.id, x);
    taken.push({ x0: x, x1: x + widthMm, z0: z, z1: z + heightMm });
  }
  // Blat: tylko w zabudowie kuchennej (nazwa, ciąg, ustawienie przy ścianie) albo na życzenie.
  const kitchen = isKitchenProject(project.title ?? "", items);
  return items.flatMap((item: MeasurementItem) => {
    if (!item.dimensions) return [];
    const upper = unitKind(item.label) === "upper";
    return [
      withCountertop(
        toCabinetUnit(
          { ...item, dimensions: item.dimensions },
          positions.get(item.id)!,
          upper ? mountOf(item) : 0,
        ),
        explicitCountertop(item),
        kitchen || Boolean(item.placement),
      ),
    ];
  });
}

type Column = InteriorColumn & { xMm: number; widthMm: number };

/** Cokół na rysunku i w obliczeniach: najwyżej połowa wysokości mebla (wyższy zgłasza audyt). */
export function plinthHeight(unit: CabinetUnit): number {
  return Math.min(unit.interior.plinthMm ?? 0, unit.dimensions.heightMm / 2);
}

/** Światło mebla między bokami po odjęciu przegród. */
function clearWidth(unit: CabinetUnit, sections: number): number {
  return unit.dimensions.widthMm - BOARD_MM * (sections + 1);
}

function sourceColumns(unit: CabinetUnit): InteriorColumn[] {
  return unit.interior.columns.length
    ? unit.interior.columns
    : [{ widthMm: null, shelves: 0, rods: 0, drawers: 0 }];
}

/**
 * Szerokości sekcji w świetle. Podane są zachowane dokładnie, a reszta światła dzielona
 * po równo między sekcje bez szerokości. Tylko gdy podane się nie mieszczą (albo nie sumują
 * do światła), rysunek skaluje je proporcjonalnie — i zgłasza to audyt.
 */
function sectionWidths(unit: CabinetUnit): { widths: number[]; scaled: boolean } {
  const source = sourceColumns(unit);
  const clear = Math.max(1, clearWidth(unit, source.length));
  const known = sum(source.map((column) => column.widthMm ?? 0));
  const unknown = source.filter((column) => column.widthMm === null).length;
  const rest = unknown ? (clear - known) / unknown : 0;
  const fits =
    unknown === source.length || (unknown ? rest >= MIN_SECTION_MM : Math.abs(clear - known) <= 1);
  const widths = source.map((column) => column.widthMm ?? (fits ? rest : clear / source.length));
  // "Dwie sekcje po 131,1" przy szafie 262,3 (zapiski stolarza): sekcje razem to szerokość mebla —
  // szerokości modułów z bokami, nie w świetle. Skalujemy bez ostrzeżenia.
  const modules = !unknown && source.length > 1 && Math.abs(known - unit.dimensions.widthMm) <= 10;
  const scale = fits ? 1 : clear / sum(widths);
  return { widths: widths.map((width) => width * scale), scaled: !fits && !modules };
}

/** Moduły (sekcje) mebla: odległość lewego boku sekcji od lewego boku mebla i szerokość w świetle. */
export function columnSpans(unit: CabinetUnit): Array<{ xMm: number; widthMm: number }> {
  return layoutColumns(unit).map(({ xMm, widthMm }) => ({ xMm, widthMm }));
}

function layoutColumns(unit: CabinetUnit): Column[] {
  const { widths } = sectionWidths(unit);
  let x = BOARD_MM;
  return sourceColumns(unit).map((column, index) => {
    const widthMm = widths[index]!;
    const result = { ...column, xMm: x, widthMm };
    x += widthMm + BOARD_MM;
    return result;
  });
}

interface DrawerStack {
  heights: number[];
  /** true = wysokość tej szuflady podano (głosem lub ręcznie). */
  given: boolean[];
  /** Szuflady nie mieszczą się w sekcji — rysunek je ścisnął. */
  overflow: boolean;
}

/** Wysokości kolejnych szuflad od dołu: podane albo wyliczone z pozostałego miejsca. */
function drawerStack(unit: CabinetUnit, column: Column, innerHeight: number): DrawerStack {
  if (!column.drawers) return { heights: [], given: [], overflow: false };
  const manual = Array.from(
    { length: column.drawers },
    (_, i) => column.drawersHeights?.[i] ?? column.drawerHeightMm ?? null,
  );
  const used = manual.reduce<number>((total, height) => total + (height ?? 0), 0);
  const autos = manual.filter((height) => height === null).length;
  const onlyDrawers = column.shelves === 0 && column.rods === 0;
  // Szafka dolna z samymi szufladami: szuflady na całej wysokości.
  const fill = onlyDrawers && unit.kind === "base";
  const share = (innerHeight * (onlyDrawers ? 1 : 0.6) - used) / Math.max(1, autos);
  const auto = Math.max(20, fill ? share : Math.min(DEFAULT_DRAWER_MM, share));
  const heights = manual.map((height) => height ?? auto);
  const total = sum(heights);
  const overflow = total > innerHeight + 0.5;
  return {
    heights: overflow ? heights.map((height) => (height * innerHeight) / total) : heights,
    given: manual.map((height) => height !== null),
    overflow,
  };
}

function drawerHeights(unit: CabinetUnit, column: Column, innerHeight: number): number[] {
  return drawerStack(unit, column, innerHeight).heights;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Środki półek bez ręcznej wysokości, w kolejności numeracji sztuk. */
function autoShelfCenters(
  column: Column,
  count: number,
  free: number,
  top: number,
  fixed: number[],
): number[] {
  const space = Math.max(0, top - free);
  const mode = column.shelvesLayout;
  const isTaken = (y: number) => fixed.some((other) => Math.abs(other - y) < BOARD_MM);

  if (!mode && column.rods === 0) {
    // Równo: auto-półki dzielą przedziały między półkami o stałej wysokości.
    const edges = [free, ...fixed.filter((y) => y > free && y < top).sort((a, b) => a - b), top];
    const intervals = edges.slice(1).map((end, i) => ({ start: edges[i]!, end, count: 0 }));
    for (let i = 0; i < count; i += 1) {
      const room = (item: (typeof intervals)[number]) => (item.end - item.start) / (item.count + 1);
      intervals.reduce((best, item) => (room(item) > room(best) ? item : best)).count += 1;
    }
    return intervals.flatMap(({ start, end, count: n }) =>
      Array.from({ length: n }, (_, i) => start + ((end - start) * (i + 1)) / (n + 1)),
    );
  }

  // Odstęp podany/domyślny, zmniejszony gdy półki się nie mieszczą.
  const step = mode
    ? Math.min(
        column.shelvesSpacingMm ?? DEFAULT_SHELF_SPACING_MM,
        (space - BOARD_MM / 2) / Math.max(1, count),
      )
    : Math.min(MAX_SHELF_GAP_MM, (space * 0.5) / Math.max(1, count));
  const centers: number[] = [];
  for (let k = 1; centers.length < count && k <= count + fixed.length; k += 1) {
    const y = mode === "from_bottom" ? free + step * k : top - step * k;
    if (!isTaken(y)) centers.push(y);
  }
  return centers;
}

/** Oś drążka o ręcznie podanej wysokości (przycięta do wnętrza). */
const rodAxis = (height: number, plinth: number, heightMm: number) =>
  Math.min(Math.max(height, plinth), heightMm - BOARD_MM);

/** Środki n półek dzielących przedział na n + 1 równych prześwitów (po odjęciu płyt). */
function equalGapCenters(lower: number, upper: number, count: number): number[] {
  const gap = Math.max(0, (upper - lower - count * BOARD_MM) / (count + 1));
  return Array.from({ length: count }, (_, i) => lower + gap * (i + 1) + BOARD_MM * (i + 0.5));
}

/**
 * Środki auto-półek. Strefa ("nad drążkiem", "pod drążkiem", "nad szufladami") zawęża podział
 * do przedziału wysokości; bez strefy półki w sekcji z drążkiem nie schodzą pod jego osłonę.
 */
function zonedShelfCenters(
  column: Column,
  count: number,
  free: number,
  top: number,
  fixed: number[],
  rodAxes: number[],
): number[] {
  if (count <= 0) return [];
  const zone = column.shelvesZone;
  // Wszystko od podłogi: oś drążka, góra dna (free) i spód wieńca górnego (top).
  const lowestRod = rodAxes.length ? Math.min(...rodAxes) : null;
  // [dół, góra] strefy do równego podziału oraz granice dla układu "od góry / od dołu".
  let equal: [number, number];
  let limits: [number, number];
  if (zone === "above_rod" && rodAxes.length) {
    const axis = Math.max(...rodAxes);
    equal = [axis, top];
    limits = [Math.max(free, axis + SHELF_ABOVE_ROD_MM), top];
  } else if (zone === "below_rod" && column.rods) {
    const axis = lowestRod ?? top - ROD_DROP_MM;
    equal = [free, Math.max(free, axis)];
    limits = [free, Math.max(free, axis - SHELF_BELOW_ROD_MM)];
  } else if (zone === "above_drawers") {
    const upper = lowestRod === null ? top : Math.max(free, lowestRod);
    equal = [free, upper];
    limits = [free, lowestRod === null ? top : Math.max(free, lowestRod - SHELF_BELOW_ROD_MM)];
  } else {
    const centers = autoShelfCenters(column, count, free, top, fixed);
    // Domyślny układ nie może wejść pod drążek o podanej wysokości.
    const safe = rodAxes.length ? Math.max(...rodAxes) + SHELF_ABOVE_ROD_MM : free;
    const hits = rodAxes.length && centers.some((y) => y - BOARD_MM / 2 < safe - 0.5);
    return hits && top - safe >= count * 3 * BOARD_MM
      ? autoShelfCenters(column, count, safe, top, fixed)
      : centers;
  }
  if (column.shelvesLayout) return autoShelfCenters(column, count, ...limits, fixed);
  return equalGapCenters(...equal, count);
}

/**
 * Elementy wnętrza wyłącznie z danych mebla: szuflady na dole, półki wg trybu rozmieszczenia
 * lub ręcznej wysokości. Bez trybu półki nad drążkiem trzymają się góry.
 */
export function getInteriorLayout(unit: CabinetUnit): InteriorRect[] {
  if (unit.type === "desk") return deskDrawerParts(unit).parts;
  const { widthMm, heightMm } = unit.dimensions;
  const plinth = plinthHeight(unit);
  const bottom = plinth + BOARD_MM;
  const innerHeight = Math.max(1, heightMm - BOARD_MM - bottom);
  const columns = layoutColumns(unit);
  const result: InteriorRect[] = [];
  if (plinth > 0) result.push({ type: "plinth", xMm: 0, yMm: 0, widthMm, heightMm: plinth });

  columns.forEach((column, index) => {
    const { xMm, widthMm: width, shelves, rods } = column;
    // Pod skosem układ automatyczny mieści się pod najniższym punktem sekcji.
    const top = sectionTop(unit, xMm, width);
    // Półka lub drążek: pod skosem skrócone do styku z wieńcem albo pominięte (audyt zgłasza).
    const place = (part: InteriorRect, yTop: number) => {
      const fit = fitUnderTop(unit, part.xMm, part.xMm + part.widthMm, yTop);
      if (!fit) return;
      const width = fit.x1 - fit.x0;
      const shortened = width < part.widthMm - 0.5;
      result.push({
        ...part,
        xMm: fit.x0,
        widthMm: width,
        ...(shortened ? { fullWidthMm: part.widthMm } : {}),
      });
    };
    if (index > 0) {
      result.push({
        type: "divider",
        xMm: xMm - BOARD_MM,
        yMm: bottom,
        widthMm: BOARD_MM,
        heightMm: innerHeight,
      });
    }

    let free = bottom;
    for (const height of drawerHeights(unit, column, innerHeight)) {
      result.push({ type: "drawer", xMm, yMm: free, widthMm: width, heightMm: height });
      free += height;
    }

    const heights = Array.from({ length: shelves }, (_, i) => column.shelvesHeights?.[i] ?? null);
    // Ręczna wysokość to spód półki od poziomu 0 (tam trasuje się podpórki); cokół się w niej
    // mieści. Poza obrysem mebla przycinamy tylko rysunek — audyt to zgłasza.
    const fixed = heights.map((height) =>
      height === null
        ? null
        : Math.min(Math.max(height, plinth), heightMm - BOARD_MM) + BOARD_MM / 2,
    );
    const manual = fixed.filter((y): y is number => y !== null);
    const rodAxes = Array.from({ length: rods }, (_, i) => column.rodsHeights?.[i] ?? null)
      .filter((height): height is number => height !== null)
      .map((height) => rodAxis(height, plinth, heightMm));
    const auto = zonedShelfCenters(column, shelves - manual.length, free, top, manual, rodAxes);
    let next = 0;
    fixed.forEach((center, i) => {
      const y = center ?? auto[next++];
      if (y === undefined) return;
      place(
        {
          type: "shelf",
          xMm,
          yMm: y - BOARD_MM / 2,
          widthMm: width,
          heightMm: BOARD_MM,
          shelf: { column: index, index: i, fixed: center !== null },
        },
        y + BOARD_MM / 2,
      );
    });

    if (!rods) return;
    const rodHeights = Array.from({ length: rods }, (_, i) => column.rodsHeights?.[i] ?? null);
    const autoRods = rodHeights.filter((height) => height === null).length;
    // Drążek mieści się nad półkami od dołu; w pozostałych układach wisi w największym wolnym
    // odcinku między półkami (także z podaną wysokością, np. pod półką pawlaczową na 2150).
    const fromBottom = column.shelvesLayout === "from_bottom";
    let lower = fromBottom ? Math.max(free, ...auto) : free;
    let upper = top;
    if (!fromBottom) {
      const shelfYs = [...manual, ...auto].filter((y) => y > free && y < top).sort((a, b) => a - b);
      const edges = [free, ...shelfYs, top];
      for (let i = 1; i < edges.length; i += 1) {
        if (edges[i]! - edges[i - 1]! > upper - lower || i === 1) {
          lower = edges[i - 1]!;
          upper = edges[i]!;
        }
      }
    }
    const rodZone = Math.max(0, upper - lower) / Math.max(1, autoRods);
    let zone = 0;
    rodHeights.forEach((height, i) => {
      let center: number;
      if (height === null && column.shelvesZone === "below_rod") {
        // Półki są pod drążkiem, więc sam drążek wisi pod wieńcem.
        zone += 1;
        center = top - ROD_DROP_MM * zone;
      } else if (height === null) {
        zone += 1;
        center = lower + rodZone * zone - Math.min(ROD_DROP_MM, rodZone / 4);
        // Mebel stojący: drążek w zasięgu ręki, ale nie niżej niż dół jego strefy.
        if (furnitureSpec(unit.label).kind !== "upper")
          center = Math.max(lower + ROD_HANGER_CLEARANCE_MM, Math.min(center, ROD_MAX_AXIS_MM));
      } else {
        // Ręczna wysokość to oś drążka od poziomu 0; przycinany jest tylko rysunek.
        center = Math.min(Math.max(height, plinth), heightMm - BOARD_MM);
      }
      place(
        {
          type: "rod",
          xMm,
          yMm: center - ROD_DIAMETER_MM / 2,
          widthMm: width,
          heightMm: ROD_DIAMETER_MM,
          rod: { column: index, index: i, fixed: height !== null },
        },
        center + ROD_HANGER_CLEARANCE_MM,
      );
    });
  });
  return result;
}

/**
 * Szuflady biurka ("biurko z jedną szufladą"): podwieszone pod blatem przy prawym boku, jedna pod
 * drugą od blatu w dół, a obok przegroda wisząca pod blatem (na niej i na boku prowadnice). Reszta
 * pod blatem zostaje wolna na nogi — szuflady zajmują najwyżej połowę wysokości i szerokości.
 */
export function deskDrawerParts(unit: CabinetUnit): {
  parts: InteriorRect[];
  heights: number[];
  given: boolean[];
} {
  const column = unit.interior.columns.find((item) => item.drawers > 0);
  if (!column) return { parts: [], heights: [], given: [] };
  const { widthMm: w, heightMm: h } = unit.dimensions;
  const under = h - BOARD_MM;
  const width = Math.min(column.widthMm ?? DESK_DRAWER_WIDTH_MM, (w - 3 * BOARD_MM) / 2);
  const manual = Array.from(
    { length: column.drawers },
    (_, i) => column.drawersHeights?.[i] ?? column.drawerHeightMm ?? null,
  );
  const wanted = manual.map((height) => height ?? DESK_DRAWER_MM);
  const squeeze = Math.min(1, under / 2 / sum(wanted));
  const heights = wanted.map((height) => height * squeeze);
  const stack = sum(heights);
  const x = w - BOARD_MM - width;
  const divider = Math.min(under, Math.max(stack, Math.min(DESK_RAIL_MM, under / 2)));
  const parts: InteriorRect[] = [
    {
      type: "divider",
      xMm: x - BOARD_MM,
      yMm: under - divider,
      widthMm: BOARD_MM,
      heightMm: divider,
    },
  ];
  // Od dołu, jak w szafkach: najniższa szuflada pierwsza.
  let y = under - stack;
  for (const height of heights) {
    parts.push({ type: "drawer", xMm: x, yMm: y, widthMm: width, heightMm: height });
    y += height;
  }
  return { parts, heights, given: manual.map((height) => height !== null) };
}

/** Spód i góra wolnej przestrzeni sekcji (nad szufladami, pod wieńcem). */
function columnSpace(unit: CabinetUnit, column: Column) {
  const bottom = plinthHeight(unit) + BOARD_MM;
  const inner = Math.max(1, unit.dimensions.heightMm - BOARD_MM - bottom);
  const free = bottom + sum(drawerHeights(unit, column, inner));
  return { free, top: sectionTop(unit, column.xMm, column.widthMm) };
}

export interface ShelfClearance {
  column: number;
  xMm: number;
  widthMm: number;
  fromMm: number;
  toMm: number;
  clearMm: number;
}

/** Wysokości w świetle — tylko dla sekcji z ręcznym układem (od dołu/góry lub z wysokością). */
export function getShelfClearances(unit: CabinetUnit, all = false): ShelfClearance[] {
  const layout = getInteriorLayout(unit);
  return layoutColumns(unit).flatMap((column, index) => {
    const manual =
      column.shelvesLayout ||
      column.shelvesZone ||
      column.shelvesHeights?.some((height) => height !== null);
    if (!column.shelves || !(manual || all)) return [];
    const space = columnSpace(unit, column);
    const axis = layout.find((part) => part.rod?.column === index);
    const rod = axis ? axis.yMm + axis.heightMm / 2 : null;
    const free = column.shelvesZone === "above_rod" && rod !== null ? rod : space.free;
    const top = column.shelvesZone === "below_rod" && rod !== null ? rod : space.top;
    const shelves = layout
      .filter((part) => part.shelf?.column === index && part.yMm >= free - 0.5)
      .filter((part) => part.yMm + part.heightMm <= top + 0.5)
      .sort((a, b) => a.yMm - b.yMm);
    const edges = [free, ...shelves.flatMap((part) => [part.yMm, part.yMm + part.heightMm]), top];
    return Array.from({ length: edges.length / 2 }, (_, i) => ({
      column: index,
      xMm: column.xMm,
      widthMm: column.widthMm,
      fromMm: edges[i * 2]!,
      toMm: edges[i * 2 + 1]!,
      clearMm: Math.round(edges[i * 2 + 1]! - edges[i * 2]!),
    })).filter((gap) => gap.clearMm > 0);
  });
}

export interface ShelfIssue {
  type:
    | "outside"
    | "drawers"
    | "rod"
    | "compressed"
    | "rod_outside"
    | "rod_shelf"
    | "rod_drawers"
    | "drawers_overflow"
    | "section_narrow"
    | "section_width"
    | "plinth_high"
    | "slope_shelf_above"
    | "slope_rod_above"
    | "slope_shelf_short"
    | "slope_rod_short"
    | "slope_drawers"
    | "rod_section_low"
    | "rod_no_room";
  /** Sekcja; -1 = dotyczy całego mebla. */
  column: number;
  /** Numer sztuki (od 0); przy "compressed" dotyczy całej grupy. */
  shelf: number;
  valueMm: number;
  /** Wartość, która by pasowała (np. światło mebla przy "section_width"). */
  expectedMm?: number;
}

/** Problemy całego mebla: cokół i szerokości sekcji, które rysunek musiał zmienić. */
function unitIssues(unit: CabinetUnit): ShelfIssue[] {
  const issues: ShelfIssue[] = [];
  const plinth = unit.interior.plinthMm ?? 0;
  if (plinth > unit.dimensions.heightMm / 2) {
    issues.push({
      type: "plinth_high",
      column: -1,
      shelf: 0,
      valueMm: plinth,
      expectedMm: Math.floor(unit.dimensions.heightMm / 2),
    });
  }
  const source = sourceColumns(unit);
  if (sectionWidths(unit).scaled) {
    issues.push({
      type: "section_width",
      column: -1,
      shelf: 0,
      valueMm: Math.round(sum(source.map((column) => column.widthMm ?? 0))),
      expectedMm: Math.round(clearWidth(unit, source.length)),
    });
  }
  return issues;
}

export function getShelfIssues(unit: CabinetUnit): ShelfIssue[] {
  // Biurko nie ma sekcji: szuflady pod blatem układa deskDrawerParts (zawsze się mieszczą).
  if (unit.type === "desk") return [];
  const plinth = plinthHeight(unit);
  const layout = getInteriorLayout(unit);
  const innerHeight = Math.max(1, unit.dimensions.heightMm - plinth - 2 * BOARD_MM);
  return [
    ...unitIssues(unit),
    ...layoutColumns(unit).flatMap((column, index) => {
      const issues: ShelfIssue[] = [];
      const { free, top } = columnSpace(unit, column);
      if (column.widthMm < MIN_SECTION_MM) {
        issues.push({
          type: "section_narrow",
          column: index,
          shelf: 0,
          valueMm: Math.round(column.widthMm),
          expectedMm: MIN_SECTION_MM,
        });
      }
      if (drawerStack(unit, column, innerHeight).overflow) {
        issues.push({
          type: "drawers_overflow",
          column: index,
          shelf: 0,
          valueMm: Math.round(
            sum(
              Array.from(
                { length: column.drawers },
                (_, i) => column.drawersHeights?.[i] ?? column.drawerHeightMm ?? 20,
              ),
            ),
          ),
          expectedMm: Math.round(innerHeight),
        });
      }
      const rods = layout.filter((part) => part.rod?.column === index);
      // Poza meblem = ponad wieńcem po wysokiej stronie; kolizje ze skosem zgłasza kontrola skosu.
      const ceiling = unit.dimensions.heightMm - BOARD_MM;

      (column.shelvesHeights ?? []).forEach((height, shelf) => {
        if (height === null) return;
        const add = (type: ShelfIssue["type"]) =>
          issues.push({ type, column: index, shelf, valueMm: height });
        const underside = height;
        const surface = underside + BOARD_MM;
        const placed = layout.some(
          (part) => part.shelf?.column === index && part.shelf.index === shelf,
        );
        if (surface > ceiling || underside < plinth + BOARD_MM) add("outside");
        else if (column.drawers && underside < free - 0.5) add("drawers");
        // Pod skosem półka nad linią wieńca nie mieści się nigdzie w sekcji.
        else if (!placed) add("slope_shelf_above");
        // Kolizję z ręcznie ustawionym drążkiem zgłasza kontrola drążka.
        else if (
          rods.some(
            (rod) => !rod.rod?.fixed && underside < rod.yMm + rod.heightMm && surface > rod.yMm,
          )
        ) {
          add("rod");
        }
      });

      (column.rodsHeights ?? []).forEach((height, rodIndex) => {
        if (height === null) return;
        const add = (type: ShelfIssue["type"]) =>
          issues.push({ type, column: index, shelf: rodIndex, valueMm: height });
        const rod = rods.find((part) => part.rod?.index === rodIndex);
        if (height > ceiling || height < plinth + BOARD_MM) add("rod_outside");
        // Pod skosem nad drążkiem brakuje miejsca na wieszak w całej sekcji.
        else if (!rod) add("slope_rod_above");
        else if (column.drawers && rod.yMm < free - 0.5) add("rod_drawers");
        else if (
          layout.some(
            (part) =>
              part.shelf?.column === index &&
              part.yMm < rod.yMm + rod.heightMm &&
              part.yMm + part.heightMm > rod.yMm,
          )
        ) {
          add("rod_shelf");
        }
      });

      // Drążek bez podanej wysokości, który nie zmieścił się nigdzie w sekcji (półki zajmują całą
      // wysokość nad szufladami albo skos zostawia za mało miejsca na wieszak) — nie może zniknąć
      // z rysunku po cichu, skoro lista części go zawiera.
      for (let rodIndex = 0; rodIndex < column.rods; rodIndex += 1) {
        if (column.rodsHeights?.[rodIndex] != null) continue;
        if (rods.some((part) => part.rod?.index === rodIndex)) continue;
        issues.push({
          type: "rod_no_room",
          column: index,
          shelf: rodIndex,
          valueMm: Math.round(Math.max(0, top - free)),
        });
      }

      // Skrócone pod skosem półki i drążki — informacja do rozkroju.
      for (const part of layout) {
        const piece = part.shelf ?? part.rod;
        if (piece?.column !== index || part.fullWidthMm === undefined) continue;
        issues.push({
          type: part.shelf ? "slope_shelf_short" : "slope_rod_short",
          column: index,
          shelf: piece.index,
          valueMm: Math.round(part.widthMm),
          expectedMm: Math.round(part.fullWidthMm),
        });
      }
      if (column.drawers && free > top + 0.5) {
        issues.push({
          type: "slope_drawers",
          column: index,
          shelf: 0,
          valueMm: Math.round(free),
          expectedMm: Math.round(top),
        });
      }
      // Wysokość pod drążkiem liczona w najniższym punkcie sekcji (pod skosem).
      if (column.rods && top - free < MIN_HANGING_MM) {
        issues.push({
          type: "rod_section_low",
          column: index,
          shelf: 0,
          valueMm: Math.round(Math.max(0, top - free)),
          expectedMm: MIN_HANGING_MM,
        });
      }

      const autos =
        column.shelves - (column.shelvesHeights ?? []).filter((height) => height !== null).length;
      const spacing = column.shelvesSpacingMm ?? DEFAULT_SHELF_SPACING_MM;
      if (column.shelvesLayout && autos > 0 && spacing * autos > top - free - BOARD_MM / 2) {
        issues.push({ type: "compressed", column: index, shelf: 0, valueMm: spacing });
      }
      return issues;
    }),
  ];
}

/**
 * Po usunięciu drążka półki, które były nad nim, zostają na swoim miejscu (od góry),
 * zamiast rozjechać się na całą wysokość.
 */
export function pinShelvesAboveRods(
  unit: CabinetUnit,
  next: CabinetInterior,
  isExplicit: (column: number) => boolean = () => false,
): CabinetInterior {
  const columns = layoutColumns(unit);
  return {
    ...next,
    columns: next.columns.map((column, index) => {
      const old = columns[index];
      // Bez drążka strefa "nad/pod drążkiem" traci sens — półki przypinamy jak dotąd.
      if (
        old?.rods &&
        !column.rods &&
        column.shelvesZone &&
        column.shelvesZone !== "above_drawers"
      ) {
        const { shelvesZone: _zone, ...rest } = column;
        column = rest;
      }
      if (!old?.rods || column.rods || !column.shelves || column.shelvesLayout) return column;
      if (isExplicit(index) || !old.shelves) return column;
      const { free, top } = columnSpace(unit, old);
      const gap = Math.min(MAX_SHELF_GAP_MM, ((top - free) * 0.5) / old.shelves);
      return { ...column, shelvesLayout: "from_top", shelvesSpacingMm: Math.round(gap) };
    }),
  };
}

/** Zamknięte fronty: szuflady na dole kolumny, drzwi nad nimi. */
/** Zakładka sąsiednich skrzydeł przesuwnych (mm). */
export const SLIDING_OVERLAP_MM = 30;
/** Najszersze skrzydło przesuwne bez dzielenia (mm). */
const SLIDING_MAX_MM = 1200;

/** Najwęższe skrzydło przesuwne, które ma sens (mm). */
const SLIDING_MIN_MM = 500;

/**
 * Drzwi przesuwne: liczba skrzydeł podana (głosem lub ręcznie); inaczej po jednym skrzydle na
 * podany moduł (3 moduły po 1000 → 3 skrzydła), gdy skrzydła wychodzą 500–1200 mm; inaczej równe
 * skrzydła do 1200 mm (szafa 1200 → 2, nie 3 po 420 z domyślnego podziału — test 14).
 * Sąsiednie skrzydła na przemian na przedniej i tylnej prowadnicy, z zakładką.
 * Szuflady w sekcjach zostają wewnętrzne — za drzwiami.
 */
function slidingDoors(unit: CabinetUnit, plinth: number): InteriorRect[] {
  const { widthMm, heightMm } = unit.dimensions;
  const columnCount = unit.interior.columns.length;
  const byColumns =
    columnCount >= 2 &&
    widthMm / columnCount <= SLIDING_MAX_MM &&
    widthMm / columnCount >= SLIDING_MIN_MM;
  const count =
    unit.slidingPanels ??
    (byColumns ? columnCount : Math.max(2, Math.ceil(widthMm / SLIDING_MAX_MM)));
  const panel = (widthMm + (count - 1) * SLIDING_OVERLAP_MM) / count;
  return Array.from({ length: count }, (_, i) => ({
    type: "door" as const,
    xMm: i * (panel - SLIDING_OVERLAP_MM),
    yMm: plinth,
    widthMm: panel,
    heightMm: heightMm - plinth,
    track: (i % 2) as 0 | 1,
  }));
}

/**
 * Okap: kominowy (domyślnie — urządzenie na ścianie, bez szafki) albo w szafce ("okap
 * podszafkowy", "w szafce", "do zabudowy", "teleskopowy": szafka z wysuwaną listwą okapu).
 */
export type HoodStyle = "chimney" | "builtin";
export function hoodStyle(unit: Pick<CabinetUnit, "label">): HoodStyle | null {
  if (!/okap/iu.test(unit.label)) return null;
  return /podszafk|wbudow|w\s+szafc|do\s+zabud|teleskop|wysuw|w\s+zabud/iu.test(unit.label)
    ? "builtin"
    : "chimney";
}

export function getFronts(unit: CabinetUnit): InteriorRect[] {
  if (unit.open || hoodStyle(unit) === "chimney") return [];
  const { widthMm, heightMm } = unit.dimensions;
  const plinth = plinthHeight(unit);
  const maxDoor = unit.kind === "wardrobe" ? 800 : 600;
  const slope = unit.dimensions.slope;
  const high = slope && unitSlope(unit) ? (slope.side === "right" ? "left" : "right") : null;
  // Zawiasy: zwykłe meble w parach otwieranych na zewnątrz. Pod skosem wszystkie skrzydła od
  // wysokiej strony, żeby otwarte drzwi nie uderzały w sufit; opcja "drzwi w parach" przywraca
  // układ na zewnątrz (środkowe skrzydło zostaje od wysokiej strony).
  const hinge = (i: number, count: number): "left" | "right" => {
    const outward = i < count / 2 ? "left" : "right";
    if (!high) return outward;
    const middle = count % 2 === 1 && i === (count - 1) / 2;
    return slope?.doorPairs && !middle ? outward : high;
  };
  // Liczba skrzydeł z szerokości w świetle (sekcji), nie frontu: front skrajnej sekcji zachodzi
  // na bok i byłby o grubość płyty szerszy — równe moduły dostawałyby różną liczbę drzwi.
  const doors = (x: number, width: number, y: number, clearMm = width): InteriorRect[] => {
    const count = Math.max(1, Math.ceil(clearMm / maxDoor));
    return Array.from({ length: count }, (_, i) => ({
      type: "door" as const,
      xMm: x + (i * width) / count,
      yMm: y,
      widthMm: width / count,
      heightMm: heightMm - y,
      hinge: hinge(i, count),
    }));
  };

  const columns = layoutColumns(unit);
  if (unit.slidingDoors) return slidingDoors(unit, plinth);
  if (unit.blindFrontMm !== undefined && !columns.some((column) => column.drawers > 0))
    return unit.blindFrontMm > 0 ? doors(0, Math.min(widthMm, unit.blindFrontMm), plinth) : [];
  // Jedna sekcja: drzwi dzielą całą szerokość. Kilka sekcji: drzwi każdej sekcji kończą się na
  // przegrodzie (3 moduły po 1000 → 3 pary po 500, nie 4 skrzydła po 750 w poprzek przegród).
  if (columns.length <= 1 && !columns.some((column) => column.drawers > 0))
    return doors(0, widthMm, plinth);

  const innerHeight = Math.max(1, heightMm - plinth - 2 * BOARD_MM);
  return columns.flatMap((column, index) => {
    // Front kolumny zachodzi na boki i połowę przegrody.
    const left = index === 0 ? 0 : column.xMm - BOARD_MM / 2;
    const right =
      index === columns.length - 1 ? widthMm : column.xMm + column.widthMm + BOARD_MM / 2;
    if (column.drawers === 0) return doors(left, right - left, plinth, column.widthMm);

    const heights = drawerHeights(unit, column, innerHeight);
    const stackTop = plinth + BOARD_MM + sum(heights);
    const full = heightMm - stackTop <= BOARD_MM + 1;
    let end = plinth + BOARD_MM;
    const fronts: InteriorRect[] = heights.map((height, i) => {
      // Pierwszy front zakrywa też dno korpusu.
      const y = i === 0 ? plinth : end;
      end += height;
      const upper = i === heights.length - 1 && full ? heightMm : end;
      return { type: "drawer", xMm: left, yMm: y, widthMm: right - left, heightMm: upper - y };
    });
    return full ? fronts : [...fronts, ...doors(left, right - left, stackTop, column.widthMm)];
  });
}

export interface DrawerGroup {
  column: number;
  /** Lewa krawędź kolumny i góra stosu, we współrzędnych mebla. */
  xMm: number;
  topMm: number;
  count: number;
  heightMm: number;
  /** Wysokości kolejnych szuflad od dołu i ich zapis, np. "150/200". */
  heightsMm: number[];
  heightText: string;
  /** "auto", "część auto" albo "" (wszystkie wysokości podane). */
  note: string;
  /** Szerokość w świetle korpusu, nie gotowego frontu. */
  widthMm: number;
  /** true = wysokość nie została podana, wynika z przyjętego układu. */
  estimated: boolean;
}

export function getDrawerGroups(unit: CabinetUnit): DrawerGroup[] {
  if (unit.type === "desk") {
    const { parts, heights, given } = deskDrawerParts(unit);
    const drawers = parts.filter((part) => part.type === "drawer");
    if (!drawers.length) return [];
    const rounded = heights.map(Math.round);
    const autos = given.filter((isGiven) => !isGiven).length;
    return [
      {
        column: 0,
        xMm: drawers[0]!.xMm,
        topMm: unit.dimensions.heightMm - BOARD_MM,
        count: drawers.length,
        heightMm: rounded[0]!,
        heightsMm: rounded,
        heightText: [...new Set(rounded)].join("/"),
        widthMm: Math.round(drawers[0]!.widthMm),
        estimated: autos > 0,
        note: !autos
          ? "pod blatem"
          : autos === rounded.length
            ? "pod blatem, auto"
            : "pod blatem, część auto",
      },
    ];
  }
  const innerHeight = Math.max(1, unit.dimensions.heightMm - plinthHeight(unit) - 2 * BOARD_MM);
  return layoutColumns(unit).flatMap((column, index) => {
    if (!column.drawers) return [];
    const { heights, given, overflow } = drawerStack(unit, column, innerHeight);
    const rounded = heights.map(Math.round);
    // Podana wysokość zostaje podaną także po ściśnięciu; ściśnięcie ma osobny opis.
    const autos = given.filter((isGiven) => !isGiven).length;
    return [
      {
        column: index,
        xMm: column.xMm,
        topMm: plinthHeight(unit) + BOARD_MM + sum(heights),
        count: column.drawers,
        heightMm: rounded[0]!,
        heightsMm: rounded,
        heightText: [...new Set(rounded)].join("/"),
        widthMm: Math.round(column.widthMm),
        estimated: autos > 0 || overflow,
        note: overflow
          ? "nie mieszczą się"
          : !autos
            ? ""
            : autos === rounded.length
              ? "auto"
              : "część auto",
      },
    ];
  });
}

export function formatDrawerGroup(group: DrawerGroup): string {
  return `${group.count}× szuflada ${group.heightText} × ${group.widthMm} mm${group.note ? ` (${group.note})` : ""}`;
}

/** Opisy cokołu i szuflad wspólne dla rysunku, tabeli i raportu. */
export function describeUnitDetails(unit: CabinetUnit): string[] {
  const plinth = plinthHeight(unit);
  return [
    ...(plinth ? [`Cokół ${plinth} mm`] : []),
    ...getDrawerGroups(unit).map(formatDrawerGroup),
  ];
}

/**
 * Ile półek mieści sekcja przy podanym odstępie ("półki co 350"): od dna (nad szufladami) do
 * wieńca, ostatnia półka musi się jeszcze zmieścić pod wieńcem.
 */
export function shelvesFitting(unit: CabinetUnit, columnIndex: number, spacingMm: number): number {
  const column = layoutColumns(unit)[columnIndex];
  if (!column || spacingMm <= 0) return 0;
  const { free, top } = columnSpace(unit, column);
  return Math.max(0, Math.floor((top - free - BOARD_MM / 2) / spacingMm));
}
