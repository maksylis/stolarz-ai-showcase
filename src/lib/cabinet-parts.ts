import {
  BOARD_MM,
  DEFAULT_SHELF_SPACING_MM,
  getDrawerGroups,
  pinShelvesAboveRods,
  plinthHeight,
  sectionName,
  type CabinetUnit,
} from "./furniture";
import {
  cleanText,
  validateMeasurementMm,
  type CabinetInterior,
  type CountKind,
  type InteriorColumn,
  type InteriorDetail,
  type ShelfLayout,
} from "./measurements";

export { sectionName };

// Formy: 1 / 2–4 / 5 i więcej.
const FORMS: Record<CountKind, [string, string, string]> = {
  shelves: ["półka", "półki", "półek"],
  rods: ["drążek", "drążki", "drążków"],
  drawers: ["szuflada", "szuflady", "szuflad"],
};

export function counted(count: number, kind: CountKind): string {
  const [one, few, many] = FORMS[kind];
  const isFew = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  return `${count} ${count === 1 ? one : isFew ? few : many}`;
}
export type { CountKind };
export type CabinetPartRef =
  { kind: "plinth" } | { kind: CountKind; column: number } | { kind: "detail"; index: number };

export type CabinetPart = CabinetPartRef & {
  key: string;
  label: string;
  /** Krótki opis do tabeli. */
  value: string;
  /** Dane poszczególnych sztuk (do PDF), gdy się różnią lub mają ręczne wysokości. */
  lines?: string[];
};

const NAMES: Record<CountKind, string> = {
  drawers: "Szuflady",
  shelves: "Półki",
  rods: "Drążki",
};
const MAX_COUNT: Record<CountKind, number> = { drawers: 8, shelves: 12, rods: 3 };
const EMPTY_COLUMN: InteriorColumn = { widthMm: null, shelves: 0, rods: 0, drawers: 0 };

/** Opis do tabeli: wspólny wymiar albo informacja, że się różnią. */
function shortSizes(sizes: string[] | undefined): string {
  if (!sizes?.some(Boolean)) return "";
  return sizes.every((size) => size === sizes[0]) ? sizes[0]! : "różne wymiary";
}

function shortPlacement(column: InteriorColumn): string {
  const spacing = column.shelvesSpacingMm ?? DEFAULT_SHELF_SPACING_MM;
  const layout = column.shelvesLayout
    ? `od ${column.shelvesLayout === "from_top" ? "góry" : "dołu"} co ${spacing} mm`
    : "";
  const parts = [column.shelvesZone ? ZONE_NAMES[column.shelvesZone] : "", layout].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}

const ZONE_NAMES = {
  above_rod: "nad drążkiem",
  below_rod: "pod drążkiem",
  above_drawers: "nad szufladami",
} as const;

function pieceLines(
  count: number,
  heights: Array<number | null> | undefined,
  sizes: string[] | undefined,
  heightLabel: string,
): string[] {
  const differ = sizes?.some((size) => size !== sizes[0]);
  if (!differ && !heights?.some((height) => height !== null)) return [];
  return Array.from({ length: count }, (_, i) => {
    const height = heights?.[i];
    const parts = [height != null ? `${heightLabel} ${height}` : "", sizes?.[i] ?? ""];
    return `Sztuka ${i + 1}: ${parts.filter(Boolean).join(" · ") || "auto"}`;
  });
}

/** Parametry sztuk: wspólny raz, różne z numerami sztuk. */
export function summarizeSizes(sizes: string[] | undefined): string {
  if (!sizes?.some(Boolean)) return "";
  if (sizes.every((size) => size === sizes[0])) return sizes[0]!;
  return sizes.flatMap((size, index) => (size ? [`${index + 1}: ${size}`] : [])).join("; ");
}

/** "od góry co 300 · wys. 1: 1800" — pusty tekst dla układu równego bez wysokości. */
export function summarizeShelfPlacement(column: InteriorColumn): string {
  const spacing = column.shelvesSpacingMm ?? DEFAULT_SHELF_SPACING_MM;
  const layout = column.shelvesLayout
    ? `od ${column.shelvesLayout === "from_top" ? "góry" : "dołu"} co ${spacing}`
    : "";
  const heights = (column.shelvesHeights ?? []).flatMap((height, index) =>
    height === null ? [] : [column.shelves > 1 ? `${index + 1}: ${height}` : String(height)],
  );
  const zone = column.shelvesZone ? ZONE_NAMES[column.shelvesZone] : "";
  return [zone, layout, heights.length ? `wys. ${heights.join("; ")}` : ""]
    .filter(Boolean)
    .join(" · ");
}

const joined = (...parts: string[]) => parts.filter(Boolean).join(" · ");
const withSection = (label: string, section: string) => (section ? `${label}, ${section}` : label);

/** Składowe mebla jako osobne wiersze tabeli. */
export function getCabinetParts(unit: CabinetUnit): CabinetPart[] {
  const { plinthMm, plinthSize, columns, details = [] } = unit.interior;
  const drawers = getDrawerGroups(unit);
  const parts: CabinetPart[] = plinthMm
    ? [
        {
          kind: "plinth",
          key: "plinth",
          label: "Cokół",
          value: joined(String(plinthMm), plinthSize ?? ""),
        },
      ]
    : [];

  columns.forEach((column, index) => {
    for (const kind of ["drawers", "shelves", "rods"] as const) {
      const count = column[kind];
      if (!count) continue;
      const group = drawers.find((item) => item.column === index);
      const computed =
        kind === "drawers" && group
          ? `${group.heightText} × ${group.widthMm} (${group.note ? `${group.note}, ` : ""}w świetle)`
          : `${count} szt.${kind === "shelves" ? shortPlacement(column) : ""}`;
      const placed =
        kind === "shelves"
          ? column.shelvesHeights
          : kind === "rods"
            ? column.rodsHeights
            : undefined;
      const manual = (placed ?? []).filter((height) => height !== null);
      const lines = pieceLines(
        count,
        kind === "drawers" ? column.drawersHeights : placed,
        column[`${kind}Sizes`],
        kind === "drawers" ? "wys." : "H",
      );
      parts.push({
        kind,
        column: index,
        key: `${kind}-${index}`,
        label: withSection(`${NAMES[kind]} (${count}×)`, sectionName(index, columns.length)),
        value: joined(
          computed,
          manual.length ? `H ${manual.join(", ")}` : "",
          shortSizes(column[`${kind}Sizes`]),
        ),
        ...(lines.length ? { lines } : {}),
      });
    }
  });

  details.forEach((detail, index) => {
    const count = detail.count ? ` (${detail.count}×)` : "";
    const section =
      detail.column === null ? "" : sectionName(detail.column, Math.max(1, columns.length));
    parts.push({
      kind: "detail",
      index,
      key: `detail-${index}`,
      label: withSection(`${detail.name}${count}`, section),
      value:
        detail.size || shortSizes(detail.sizes) || (detail.count ? `${detail.count} szt.` : "—"),
      ...(detail.sizes
        ? { lines: pieceLines(detail.sizes.length, undefined, detail.sizes, "") }
        : {}),
    });
  });
  return parts;
}

export interface PartInput {
  /** Wysokość cokołu albo liczba sztuk (dla własnego elementu opcjonalna). */
  value: string;
  /** Tylko szuflady: pusta = wysokość dobierana automatycznie. */
  drawerHeight?: string;
  /** Parametr cokołu lub własnego elementu. */
  size?: string;
  /** Parametry kolejnych sztuk. */
  sizes?: string[];
  /** Tylko półki. */
  layout?: ShelfLayout;
  spacing?: string;
  /** Wysokości kolejnych półek; pusta = automatycznie. */
  heights?: string[];
  /** Własny element. */
  name?: string;
  column?: number | null;
}

export type PartResult = { interior: CabinetInterior } | { error: string };

function resize(sizes: string[] | undefined, count: number): string[] {
  return Array.from({ length: count }, (_, index) => cleanText(sizes?.[index]));
}

function withSizes(column: InteriorColumn, kind: CountKind, sizes: string[]): InteriorColumn {
  const next = { ...column };
  if (sizes.some(Boolean)) next[`${kind}Sizes`] = sizes;
  else delete next[`${kind}Sizes`];
  return next;
}

function withPlinth(interior: CabinetInterior, plinthMm: number, size: string): CabinetInterior {
  const next: CabinetInterior = { ...interior, plinthMm };
  if (size) next.plinthSize = size;
  else delete next.plinthSize;
  return next;
}

function parsePlinth(unit: CabinetUnit, value: string): number | { error: string } {
  const plinthMm = validateMeasurementMm(value);
  const max = Math.floor(unit.dimensions.heightMm / 2);
  return plinthMm === null || plinthMm > max ? { error: `Cokół: podaj 10–${max} mm` } : plinthMm;
}

function parseDrawerHeight(
  unit: CabinetUnit,
  raw: string,
  count: number,
): number | { error: string } {
  const height = validateMeasurementMm(raw);
  const inner = unit.dimensions.heightMm - plinthHeight(unit) - 2 * BOARD_MM;
  const max = Math.floor(inner / count);
  return height === null || height > max
    ? { error: `Przy ${count} szufladach wysokość może mieć 10–${max} mm` }
    : height;
}

/** Nakłada tryb, odstęp i ręczne wysokości na sekcję z półkami. */
function placeShelves(
  column: InteriorColumn,
  input: PartInput,
): InteriorColumn | { error: string } {
  const next = { ...column };
  if (input.layout !== undefined) {
    delete next.shelvesLayout;
    delete next.shelvesSpacingMm;
    if (input.layout !== "even") {
      // Wybrany ręcznie układ od góry / dołu dotyczy całej sekcji.
      delete next.shelvesZone;
      next.shelvesLayout = input.layout;
      if (input.spacing?.trim()) {
        const spacing = validateMeasurementMm(input.spacing);
        if (spacing === null || spacing < 50 || spacing > 2000) {
          return { error: "Odstęp półek: 50–2000 mm" };
        }
        next.shelvesSpacingMm = spacing;
      }
    }
  }

  const raw = input.heights ?? (next.shelvesHeights ?? []).map((height) => String(height ?? ""));
  const heights: Array<number | null> = [];
  for (let i = 0; i < next.shelves; i += 1) {
    const text = raw[i]?.trim() ?? "";
    const height = text ? validateMeasurementMm(text) : null;
    if (text && height === null) {
      return { error: `Sztuka ${i + 1}: podaj wysokość w mm albo zostaw puste` };
    }
    heights.push(height);
  }
  if (heights.some((height) => height !== null)) next.shelvesHeights = heights;
  else delete next.shelvesHeights;
  return next;
}

/** Wysokości osi drążków; puste = automatycznie. */
function placeRods(column: InteriorColumn, raw: string[]): InteriorColumn | { error: string } {
  const heights: Array<number | null> = [];
  for (let i = 0; i < column.rods; i += 1) {
    const text = raw[i]?.trim() ?? "";
    const height = text ? validateMeasurementMm(text) : null;
    if (text && height === null) {
      return { error: `Drążek ${i + 1}: podaj wysokość w mm albo zostaw puste` };
    }
    heights.push(height);
  }
  const next = { ...column };
  if (heights.some((height) => height !== null)) next.rodsHeights = heights;
  else delete next.rodsHeights;
  return next;
}

/** Wysokości poszczególnych szuflad; puste = automatycznie. */
function placeDrawers(
  unit: CabinetUnit,
  column: InteriorColumn,
  raw: string[],
): InteriorColumn | { error: string } {
  const heights: Array<number | null> = [];
  for (let i = 0; i < column.drawers; i += 1) {
    const text = raw[i]?.trim() ?? "";
    const height = text ? validateMeasurementMm(text) : null;
    if (text && height === null) {
      return { error: `Sztuka ${i + 1}: podaj wysokość w mm albo zostaw puste` };
    }
    heights.push(height);
  }
  const inner = unit.dimensions.heightMm - plinthHeight(unit) - 2 * BOARD_MM;
  const needed = heights.reduce<number>((total, height) => total + (height ?? 20), 0);
  if (needed > inner) return { error: `Szuflady nie mieszczą się: razem najwyżej ${inner} mm` };

  const next = { ...column };
  delete next.drawerHeightMm;
  delete next.drawersHeights;
  if (heights.some((height) => height !== heights[0])) next.drawersHeights = heights;
  else if (heights[0] != null) next.drawerHeightMm = heights[0];
  return next;
}

function parseDetail(input: PartInput): InteriorDetail | { error: string } {
  const name = cleanText(input.name);
  if (!name) return { error: "Podaj nazwę elementu" };
  // Karty sztuk: liczba wynika z listy, wymiar wspólny albo osobny dla każdej.
  if (input.sizes) {
    const sizes = input.sizes.map(cleanText);
    const common = sizes.every((size) => size === sizes[0]);
    return {
      name,
      count: sizes.length || null,
      size: common ? (sizes[0] ?? "") : "",
      column: input.column ?? null,
      ...(common ? {} : { sizes }),
    };
  }
  const count = input.value.trim() ? Number(input.value.trim()) : null;
  if (count !== null && (!Number.isInteger(count) || count < 1 || count > 99)) {
    return { error: "Liczba sztuk: 1–99 albo puste pole" };
  }
  return { name, count, size: cleanText(input.size), column: input.column ?? null };
}

/** Sprawdza wpisane wartości i zwraca nowe wnętrze albo komunikat błędu. */
export function updateCabinetPart(
  unit: CabinetUnit,
  part: CabinetPartRef,
  input: PartInput,
): PartResult {
  const { interior } = unit;

  if (part.kind === "plinth") {
    const plinth = parsePlinth(unit, input.value);
    if (typeof plinth !== "number") return plinth;
    const size = input.size === undefined ? (interior.plinthSize ?? "") : cleanText(input.size);
    return { interior: withPlinth(interior, plinth, size) };
  }

  if (part.kind === "detail") {
    const detail = parseDetail(input);
    if ("error" in detail) return detail;
    const details = (interior.details ?? []).map((old, index) =>
      index === part.index ? detail : old,
    );
    return { interior: { ...interior, details } };
  }

  const count = Number(input.value.trim());
  const maxCount = MAX_COUNT[part.kind];
  if (!Number.isInteger(count) || count < 1 || count > maxCount) {
    return { error: `Podaj liczbę sztuk od 1 do ${maxCount}` };
  }

  let drawerHeightMm: number | null = null;
  if (part.kind === "drawers" && !input.heights && input.drawerHeight?.trim()) {
    const height = parseDrawerHeight(unit, input.drawerHeight, count);
    if (typeof height !== "number") return height;
    drawerHeightMm = height;
  }

  const kind = part.kind;
  const old = interior.columns[part.column];
  if (!old) return { error: "Nie ma już tej sekcji" };
  const sizes = resize(input.sizes ?? old[`${kind}Sizes`], count);
  let next = withSizes({ ...old, [kind]: count }, kind, sizes);
  if (kind === "rods" && input.heights) {
    const placed = placeRods(next, input.heights);
    if ("error" in placed) return placed;
    next = placed;
  }
  if (kind === "drawers" && input.heights) {
    const placed = placeDrawers(unit, next, input.heights);
    if ("error" in placed) return placed;
    next = placed;
  } else if (kind === "drawers") {
    delete next.drawersHeights;
    if (drawerHeightMm === null) delete next.drawerHeightMm;
    else next.drawerHeightMm = drawerHeightMm;
  }
  if (kind === "shelves") {
    const placed = placeShelves(next, input);
    if ("error" in placed) return placed;
    next = placed;
  }
  const columns = interior.columns.map((column, index) => (index === part.column ? next : column));
  return { interior: { ...interior, columns } };
}

export type NewPartType = "plinth" | CountKind | "fronts" | "detail";

export const FRONTS_NAME = "Fronty";

export interface RodSize {
  diameter: string;
  length: string;
  /** Pozostały opis (np. z dyktowania), zachowywany przy edycji. */
  rest: string;
}

/** Parametr drążka to tekst w formacie "Ø 25, dł. 873". */
export function parseRodSize(size: string): RodSize {
  const result: RodSize = { diameter: "", length: "", rest: "" };
  const rest: string[] = [];
  for (const segment of size.split(/,\s+/)) {
    const diameter = segment.match(/^(?:Ø|fi)\s*(.*)$/i);
    const length = segment.match(/^d[łl]\.?\s*(.*)$/i);
    if (diameter && !result.diameter) result.diameter = diameter[1]!;
    else if (length && !result.length) result.length = length[1]!;
    else if (segment) rest.push(segment);
  }
  result.rest = rest.join(", ");
  return result;
}

export function composeRodSize({ diameter, length, rest }: RodSize): string {
  // Użytkownik może wpisać "25" albo "Ø 25" — przedrostek dodajemy raz.
  const d = diameter.replace(/^\s*(?:Ø|fi)\s*/i, "");
  const l = length.replace(/^\s*d[łl]\.?\s*/i, "");
  return [d && `Ø ${d}`, l && `dł. ${l}`, rest].filter(Boolean).join(", ");
}

/** Przywraca usunięty element (ze snapshotu sprzed usunięcia) do aktualnego wnętrza. */
export function restoreCabinetPart(
  current: CabinetInterior | undefined,
  before: CabinetInterior,
  part: CabinetPartRef,
): PartResult {
  const interior = current ?? { plinthMm: null, columns: [] };
  const taken = { error: "W tym miejscu jest już nowy element — nie przywrócono" };

  if (part.kind === "plinth") {
    if (interior.plinthMm || !before.plinthMm) return taken;
    return { interior: withPlinth(interior, before.plinthMm, before.plinthSize ?? "") };
  }
  if (part.kind === "detail") {
    const removed = before.details?.[part.index];
    if (!removed) return taken;
    const details = [...(interior.details ?? [])];
    details.splice(part.index, 0, removed);
    return { interior: { ...interior, details } };
  }

  const kind = part.kind;
  const old = before.columns[part.column];
  if (!old) return taken;
  // Pusty mebel mógł stracić zapis sekcji przy odczycie z pamięci.
  const columns = interior.columns.length
    ? [...interior.columns]
    : before.columns.map(() => EMPTY_COLUMN);
  const column = columns[part.column];
  if (!column || column[kind]) return taken;
  const next = withSizes({ ...column, [kind]: old[kind] }, kind, old[`${kind}Sizes`] ?? []);
  if (kind === "drawers" && old.drawerHeightMm) next.drawerHeightMm = old.drawerHeightMm;
  if (kind === "drawers" && old.drawersHeights) next.drawersHeights = old.drawersHeights;
  if (kind === "shelves") {
    if (old.shelvesLayout) next.shelvesLayout = old.shelvesLayout;
    if (old.shelvesZone) next.shelvesZone = old.shelvesZone;
    if (old.shelvesSpacingMm) next.shelvesSpacingMm = old.shelvesSpacingMm;
    if (old.shelvesHeights) next.shelvesHeights = old.shelvesHeights;
  }
  if (kind === "rods" && old.rodsHeights) next.rodsHeights = old.rodsHeights;
  // Cofnięcie drążka zdejmuje też przypięcie półek do góry, dodane przy usuwaniu.
  if (kind === "rods" && !old.shelvesLayout) {
    delete next.shelvesLayout;
    delete next.shelvesSpacingMm;
  }
  columns[part.column] = next;
  return { interior: { ...interior, columns } };
}

/** Ręczne dodanie wyposażenia (bez mikrofonu i API). */
export function addCabinetPart(unit: CabinetUnit, type: NewPartType, input: PartInput): PartResult {
  const { interior } = unit;

  if (type === "plinth") {
    if (interior.plinthMm) return { error: "Cokół już jest — zmień go ikoną ołówka" };
    const plinth = parsePlinth(unit, input.value);
    if (typeof plinth !== "number") return plinth;
    return { interior: withPlinth(interior, plinth, cleanText(input.size)) };
  }

  if (type === "detail" || type === "fronts") {
    const detail = parseDetail(type === "fronts" ? { ...input, name: FRONTS_NAME } : input);
    if ("error" in detail) return detail;
    return { interior: { ...interior, details: [...(interior.details ?? []), detail] } };
  }

  const added = input.value.trim() ? Number(input.value.trim()) : 1;
  if (!Number.isInteger(added) || added < 1) return { error: "Liczba sztuk musi być dodatnia" };

  // Indeks równy liczbie sekcji oznacza nową sekcję.
  const target = input.column ?? 0;
  const sections = Math.max(1, interior.columns.length, target + 1);
  if (sections > 8) return { error: "Mebel może mieć najwyżej 8 sekcji" };
  const columns = Array.from({ length: sections }, (_, i) => interior.columns[i] ?? EMPTY_COLUMN);
  const column = columns[target]!;
  const total = column[type] + added;
  if (total > MAX_COUNT[type]) {
    return { error: `W sekcji może być najwyżej ${MAX_COUNT[type]} szt.` };
  }

  const size = cleanText(input.size);
  const sizes = [...resize(column[`${type}Sizes`], column[type]), ...Array(added).fill(size)];
  let next = withSizes({ ...column, [type]: total }, type, sizes);
  if (type === "rods" && input.heights?.[0]?.trim()) {
    if (added !== 1) return { error: "Wysokość dotyczy jednego drążka — dodaj je po jednym" };
    const heights = Array.from({ length: total }, (_, i) =>
      i < column.rods ? String(column.rodsHeights?.[i] ?? "") : input.heights![0]!,
    );
    const placed = placeRods(next, heights);
    if ("error" in placed) return placed;
    next = placed;
  }
  if (type === "shelves") {
    // "Równo" przy dodawaniu nie zmienia układu już ustawionego w sekcji.
    const placed = placeShelves(next, input.layout === "even" ? { value: "" } : input);
    if ("error" in placed) return placed;
    next = placed;
  }
  if (type === "drawers" && input.drawerHeight?.trim()) {
    const height = parseDrawerHeight(unit, input.drawerHeight, total);
    if (typeof height !== "number") return height;
    next.drawerHeightMm = height;
  }
  columns[target] = next;
  return { interior: { ...interior, columns } };
}

export function removeCabinetPart(
  interior: CabinetInterior,
  part: CabinetPartRef,
  /** Potrzebny przy drążku, by półki nad nim zostały na miejscu. */
  unit?: CabinetUnit,
): CabinetInterior {
  if (part.kind === "plinth") {
    const next: CabinetInterior = { ...interior, plinthMm: null };
    delete next.plinthSize;
    return next;
  }
  if (part.kind === "detail") {
    return { ...interior, details: (interior.details ?? []).filter((_, i) => i !== part.index) };
  }
  const removed: CabinetInterior = {
    ...interior,
    columns: interior.columns.map((column, index) => {
      if (index !== part.column) return column;
      const next = withSizes({ ...column, [part.kind]: 0 }, part.kind, []);
      if (part.kind === "rods") delete next.rodsHeights;
      if (part.kind === "drawers") {
        delete next.drawerHeightMm;
        delete next.drawersHeights;
      }
      if (part.kind === "shelves") {
        delete next.shelvesLayout;
        delete next.shelvesSpacingMm;
        delete next.shelvesZone;
        delete next.shelvesHeights;
      }
      return next;
    }),
  };
  return part.kind === "rods" && unit ? pinShelvesAboveRods(unit, removed) : removed;
}
