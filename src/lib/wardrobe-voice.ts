import { shelvesFitting, toCabinetUnit } from "./furniture";
import type { InteriorColumn, InteriorDetail, MeasurementItem } from "./measurements";
import { NAMED_FURNITURE } from "./room-element";

/**
 * Szafy wnękowe i garderoby z nagrania: wnętrze modułów (półki, drążki, szuflady), powielanie
 * "w każdym", liczba półek z odstępu "co N", blendy boczne i zabudowa otwarta. Model zapisuje to
 * niedokładnie, więc te słowa czytamy też wprost z nagrania.
 */

/** Półka pawlaczowa, drążek, wieszak, szuflada: wyposażenie modułu, nie mebel obok innych. */
const INTERIOR_PART = /pawlacz|dr[ąa][żz]e?k|wieszak|szuflad|przegrod/iu;
export const isInteriorPart = (label: string): boolean =>
  !NAMED_FURNITURE.test(label) && INTERIOR_PART.test(label);

const WORD_NUMBERS: Record<string, number> = {
  dwa: 2,
  dwie: 2,
  trzy: 3,
  cztery: 4,
  pięć: 5,
  sześć: 6,
};
const countWord = (word: string): number => WORD_NUMBERS[word.toLowerCase()] ?? Number(word);

const ROD = /dr[ąa][żzg]|rur|wiesz|pr[ęe]t/iu;
const SHELF = /p[óo][łl](?:k|ek|ecz)|pawlacz|poziom/iu;
const DRAWER = /szuflad/iu;

const equipped = (column: InteriorColumn) => column.shelves + column.rods + column.drawers > 0;

const SHELF_KEYS = [
  "shelvesSizes",
  "shelvesLayout",
  "shelvesSpacingMm",
  "shelvesZone",
  "shelvesHeights",
] as const;
const ROD_KEYS = ["rodsSizes", "rodsHeights"] as const;
const DRAWER_KEYS = ["drawerHeightMm", "drawersHeights", "drawersSizes"] as const;

function without(column: InteriorColumn, keys: readonly (keyof InteriorColumn)[]): InteriorColumn {
  const next = { ...column };
  for (const key of keys) delete next[key];
  return next;
}

const SECTION_WORDS: Array<[RegExp, "first" | "second" | "third" | "last"]> = [
  [/lewym/iu, "first"],
  [/pierwszym/iu, "first"],
  [/[śs]rodkowym/iu, "second"],
  [/drugim/iu, "second"],
  [/trzecim/iu, "third"],
  [/prawym/iu, "last"],
];
const SECTION_MARK =
  /(?<!\p{L})w(?:e)?\s+(lewym|pierwszym|[śs]rodkowym|drugim|trzecim|prawym)(?!\p{L})/giu;

/** Zdania nagrania ("kropka" kończy zdanie). */
const sentences = (spoken: string) => spoken.split(/[.!?]\s*/u).filter(Boolean);

/** Treść zdań o kolejnych sekcjach: "w lewym module …, w środkowym …, w prawym …". */
function sectionClauses(spoken: string, count: number): Array<string | null> | null {
  const result: Array<string | null> = Array.from({ length: count }, () => null);
  let found = 0;
  for (const sentence of sentences(spoken)) {
    const marks = [...sentence.matchAll(SECTION_MARK)];
    if (!marks.length) continue;
    marks.forEach((mark, i) => {
      const clause = sentence.slice(mark.index!, marks[i + 1]?.index ?? sentence.length);
      const which = SECTION_WORDS.find(([pattern]) => pattern.test(mark[1]!))?.[1];
      const index =
        which === "first"
          ? 0
          : which === "last"
            ? count - 1
            : which === "second"
              ? 1
              : which === "third"
                ? 2
                : -1;
      if (index >= 0 && index < count && result[index] === null) {
        result[index] = clause;
        found += 1;
      }
    });
  }
  return found >= 2 ? result : null;
}

const SPACING = /(?<!\p{L})co\s+(\d{2,4})(?!\d)/iu;

/**
 * Sekcje z nagrania: drążek, półki i szuflady tylko tam, gdzie padły; odstęp "co N" i liczba
 * półek wyliczona z wysokości sekcji (a nie wysokości zmyślone z "co 400").
 */
function withSectionClauses(item: MeasurementItem, spoken: string): MeasurementItem {
  const interior = item.interior;
  if (!interior || !item.dimensions || interior.columns.length < 2) return item;
  const clauses = sectionClauses(spoken, interior.columns.length);
  if (!clauses) return item;
  const columns = interior.columns.map((column, index) => {
    const clause = clauses[index];
    if (!clause) return column;
    let next = column;
    if (next.rods > 0 && !ROD.test(clause)) next = without({ ...next, rods: 0 }, ROD_KEYS);
    if (next.drawers > 0 && !DRAWER.test(clause))
      next = without({ ...next, drawers: 0 }, DRAWER_KEYS);
    if (next.shelves > 0 && !SHELF.test(clause))
      next = without({ ...next, shelves: 0 }, SHELF_KEYS);
    const spacing = Number(SPACING.exec(clause)?.[1]);
    if (SHELF.test(clause) && spacing) {
      next = without(next, ["shelvesHeights", "shelvesSizes"]);
      next.shelvesSpacingMm = spacing;
      next.shelvesLayout = /od\s+g[óo]ry/iu.test(clause) ? "from_top" : "from_bottom";
      if (next.drawers > 0 && /wy[żz]ej|nad\s+szuflad/iu.test(clause)) {
        next.shelvesZone = "above_drawers";
      }
      if (next.shelves === 0) next.shelves = 1;
    }
    return next;
  });
  return { ...item, interior: { ...interior, columns } };
}

/** Liczba półek z odstępu "co N" liczona z wysokości sekcji po zbudowaniu mebla. */
function withSpacingCounts(item: MeasurementItem, onlyColumns?: number[]): MeasurementItem {
  const interior = item.interior;
  if (!interior || !item.dimensions) return item;
  const unit = toCabinetUnit({ ...item, dimensions: item.dimensions, interior });
  const columns = interior.columns.map((column, index) => {
    const spacing = column.shelvesSpacingMm;
    if (!spacing || column.rods > 0 || (onlyColumns && !onlyColumns.includes(index))) return column;
    const count = shelvesFitting(unit, index, spacing);
    return count > 0 ? { ...column, shelves: count } : column;
  });
  return { ...item, interior: { ...interior, columns } };
}

/** "Trzy równe moduły po 700, w każdym …": wyposażenie powielone na wszystkie sekcje. */
const EVERY = new RegExp(
  `(\\d{1,2}|${Object.keys(WORD_NUMBERS).join("|")})\\s+(?:r[óo]wn\\p{L}*\\s+)?(?:modu[łl]\\p{L}*|sekcj\\p{L}*|kolumn\\p{L}*|cz[ęe][śs]c\\p{L}*)\\s+po\\s+(\\d{3,4})[^.]*?w\\s+ka[żz]d\\p{L}*`,
  "iu",
);

function withEveryModule(items: MeasurementItem[], known: Set<string>, spoken: string) {
  const match = EVERY.exec(spoken);
  if (!match) return items;
  const count = countWord(match[1]!);
  const width = Number(match[2]);
  if (!(count >= 2 && count <= 8 && width > 0)) return items;
  // Mebel z tej wypowiedzi, który ma wyposażenie; najlepiej o szerokości zbliżonej do count × width.
  const candidates = items.filter(
    (item) => !known.has(item.id) && item.dimensions && item.interior?.columns.some(equipped),
  );
  const target =
    candidates.find((item) => Math.abs(item.dimensions!.widthMm - count * width) <= 120) ??
    candidates[0];
  if (!target) return items;
  const source = target.interior!.columns;
  const template = source.reduce((best, column) =>
    column.shelves + column.rods + column.drawers > best.shelves + best.rods + best.drawers
      ? column
      : best,
  );
  const nominal = Math.abs(target.dimensions!.widthMm - count * width) <= 120;
  const columns = Array.from({ length: count }, (_, index) => {
    const own = source[index];
    const base = own && equipped(own) ? own : { ...template };
    return { ...base, widthMm: nominal ? null : width };
  });
  return items.map((item) =>
    item === target ? { ...item, interior: { ...item.interior!, columns } } : item,
  );
}

/** Moduły o równej szerokości nominalnej (3 × 800 = szerokość mebla) dzielą światło po równo. */
function withNominalWidths(item: MeasurementItem): MeasurementItem {
  const interior = item.interior;
  if (!interior || !item.dimensions || interior.columns.length < 2) return item;
  const widths = interior.columns.map((column) => column.widthMm);
  const first = widths[0];
  if (first == null || widths.some((width) => width !== first)) return item;
  if (Math.abs(first * widths.length - item.dimensions.widthMm) > 100) return item;
  return {
    ...item,
    interior: {
      ...interior,
      columns: interior.columns.map((column) => ({ ...column, widthMm: null })),
    },
  };
}

// "Plędy", "blędy": tak rozpoznawanie mowy potrafi zapisać "blendy".
const SIDE_BLENDA =
  /(?:po\s+bokach|z\s+obu\s+stron|po\s+obu\s+stronach)[^.]{0,30}?(?:blend|[bp]l[ęe]d)\p{L}*[^.]{0,30}?po\s+(\d{1,3})(?!\d)|(?:blend|[bp]l[ęe]d)\p{L}*[^.]{0,30}?po\s+(\d{1,3})(?!\d)[^.]{0,20}?(?:po\s+bokach|z\s+obu\s+stron)|(?:blend|[bp]l[ęe]d)\p{L}*\s+(?:po\s+bokach|z\s+obu\s+stron|po\s+obu\s+stronach)\s+po\s+(\d{1,3})(?!\d)/iu;

/**
 * "Szafa we wnęce 2460, po bokach blendy po 30": korpus ma 2460 − 2 × 30 = 2400, a blendy to dwie
 * osobne sztuki (do zestawienia i PDF), nie część korpusu.
 */
function withSideBlendas(item: MeasurementItem, spoken: string): MeasurementItem {
  const match = SIDE_BLENDA.exec(spoken);
  const blenda = Number(match?.[1] ?? match?.[2] ?? match?.[3]);
  if (!blenda || blenda > 100 || !item.dimensions) return item;
  if (!/szaf|garderob|zabudow|wn[ęe]k/iu.test(item.label)) return item;
  // Model potrafi zapisać te same blendy jako zwykły detal "blenda" (2 × 30): to nie są osobne.
  const details = (item.interior?.details ?? []).filter(
    (detail) => !(/^blend\p{L}*$/iu.test(detail.name.trim()) && Number(detail.size) === blenda),
  );
  if (details.some((detail) => /blend\p{L}*\s+boczn/iu.test(detail.name))) return item;
  const detail: InteriorDetail = {
    name: "Blenda boczna",
    column: null,
    count: 2,
    size: String(blenda),
  };
  const interior = item.interior ?? { plinthMm: null, columns: [] };
  return {
    ...item,
    dimensions: { ...item.dimensions, widthMm: item.dimensions.widthMm - 2 * blenda },
    interior: { ...interior, details: [...details, detail] },
  };
}

/** Pierwsze słowo nazwy mebla (rdzeń do szukania w zdaniu): "Regał z półkami" → "rega". */
const stem = (label: string) =>
  label.toLocaleLowerCase("pl").split(/\s+/)[0]!.slice(0, 5).replace(/[łl]$/u, "");

/** "Regał z półkami co 320": odstęp półek mebla bez sekcji (jedna kolumna). */
function withSingleSpacing(item: MeasurementItem, spoken: string): MeasurementItem {
  if (!item.dimensions || (item.interior?.columns.length ?? 0) > 1) return item;
  const key = stem(item.label);
  if (key.length < 3) return item;
  const sentence = sentences(spoken).find(
    (text) =>
      text.toLocaleLowerCase("pl").includes(key) && /p[óo][łl]\p{L}*\s+co\s+\d/iu.test(text),
  );
  const spacing = Number(/p[óo][łl]\p{L}*\s+co\s+(\d{2,4})/iu.exec(sentence ?? "")?.[1]);
  if (!spacing) return item;
  const old = item.interior?.columns[0];
  const column: InteriorColumn = {
    ...(old ?? { widthMm: null, shelves: 0, rods: 0, drawers: 0 }),
    shelvesSpacingMm: spacing,
    shelvesLayout: "from_bottom",
  };
  const interior = { ...(item.interior ?? { plinthMm: null }), columns: [column] };
  return withSpacingCounts({ ...item, interior });
}

/** Model wpisuje do rozmiaru półki jej wysokość ("2150 × 700"): rozmiar półki to szerokość × głębokość. */
function withoutHeightSizes(item: MeasurementItem): MeasurementItem {
  const interior = item.interior;
  if (!interior) return item;
  const columns = interior.columns.map((column) => {
    const heights = (column.shelvesHeights ?? []).filter((h): h is number => h !== null);
    const bad = column.shelvesSizes?.some((size) =>
      heights.includes(Number(size.split(/\s*[×x]\s*/u)[0])),
    );
    return bad ? without(column, ["shelvesSizes"]) : column;
  });
  return { ...item, interior: { ...interior, columns } };
}

/** Zabudowa otwarta: słowo "otwarta" w nazwie albo "bez frontów / drzwi" w zdaniu o meblu. */
export function withOpenFlag(items: MeasurementItem[], known: Set<string>, spoken: string) {
  return items.map((item) => {
    if (known.has(item.id) || !item.dimensions || item.open !== undefined) return item;
    const key = stem(item.label);
    const said =
      /otwart/iu.test(item.label) ||
      sentences(spoken).some(
        (text) =>
          key.length >= 3 &&
          text.toLocaleLowerCase("pl").includes(key) &&
          /otwart\p{L}*\s+(?:zabudow|szaf|rega|garderob)|(?:zabudow|szaf|garderob)\p{L}*\s+otwart|bez\s+(?:front|drzwi)/iu.test(
            text,
          ),
      );
    return said ? { ...item, open: true } : item;
  });
}

/**
 * Wnętrze szaf i garderób z nagrania dla nowych pozycji (znane — już zapisane — zostają).
 * Kolejność: powielenie "w każdym", sekcje z nagrania, szerokości nominalne, blendy boczne,
 * odstęp półek (liczba z wysokości), mebel otwarty.
 */
export function withSpokenInterior(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  if (!spoken) return items;
  const every = withEveryModule(items, known, spoken);
  const result = every.map((item) => {
    if (known.has(item.id) || !item.dimensions) return item;
    let next = withSectionClauses(item, spoken);
    next = withNominalWidths(next);
    next = withSideBlendas(next, spoken);
    next = withSpacingCounts(next);
    return withSingleSpacing(withoutHeightSizes(next), spoken);
  });
  return withOpenFlag(result, known, spoken);
}
