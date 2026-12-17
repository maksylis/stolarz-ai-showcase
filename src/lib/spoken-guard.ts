import { cabinetMm } from "./centimetres";
import type { InteriorColumn, MeasurementItem } from "./measurements";
import type { FurnitureSlope, SlopeSide } from "./slope";

const ROD_WORDS = /dr[ąa][żzg]|rur|wiesz|pr[ęe]t/i;
const SHELF_WORDS = /p[óo][łl](?:k|ek|ecz)|pawlacz|poziom/i;
const DRAWER_WORDS = /szuflad/i;
const SECTION_WORDS =
  /sekcj|kolumn|modu[łl]|przegrod|komor|cz[ęe][śs]|podzia[łl]|na p[óo][łl](?!\p{L})|(?<!\p{L})w\s+(?:lewym|prawym|[śs]rodkowym|pierwszym|drugim|trzecim)(?!\p{L})/iu;
const PLINTH_WORDS = /cok[óo]|n[óo][żz](?:k|ek)/i;
/** "druga taka sama" kopiuje wyposażenie bez wymieniania go. */
const COPY_WORDS = /tak[aąi]\p{L}*\s+sam/iu;
const LEFT = /(?<!\p{L})lew(a|ej|ą|ym|o)(?!\p{L})/iu;
const RIGHT = /(?<!\p{L})praw(a|ej|ą|ym|o)(?!\p{L})/iu;

/** "Skos opada w prawo", "niska strona po lewej" — strona skosu, nie sekcji. */
const SLOPE_SIDE =
  /(?<!\p{L})(?:opada\p{L}*|spada\p{L}*|skos\p{L}*|nisk\p{L}*(?:\s+stron\p{L}*)?)[^.,;]{0,20}?(?<!\p{L})(?:lew|praw)\p{L}*/giu;

const ZONES = [
  ["above_rod", /nad\s+(?:nim(?!\p{L})|dr[ąa][żzg]\p{L}*|wiesza\p{L}*|rurk\p{L}*|pr[ęe]tem)/iu],
  ["below_rod", /pod\s+(?:nim(?!\p{L})|dr[ąa][żzg]\p{L}*|wiesza\p{L}*|rurk\p{L}*|pr[ęe]tem)/iu],
  ["above_drawers", /nad\s+(?:szuflad\p{L}*)/iu],
] as const;
/** "od góry", "od dołu", "co 300": układ półek wypowiedziany wprost. */
export const SPOKEN_SHELF_LAYOUT = /od\s+(?:g[óo]r|do[łl])\p{L}*|(?<!\p{L})co\s+\d/iu;
/** "drążek na (wysokości) 1000" — ta liczba to oś drążka. */
const ROD_HEIGHT = /(?:dr[ąa][żzg]|wiesza)\p{L}*\s+(?:na\s+)?(?:wysoko\p{L}*\s+)?(\d{2,4})(?!\d)/iu;

/**
 * Strefa półek i wysokość drążka wprost ze słów: model bywa, że pomija strefę albo przypisuje
 * liczbę przy drążku półkom. Przy dwóch różnych strefach w zdaniu ufamy modelowi.
 */
function applyShelfZone(
  columns: InteriorColumn[],
  old: InteriorColumn[] | undefined,
  transcript: string,
): InteriorColumn[] {
  const spoken = ZONES.filter(([, pattern]) => pattern.test(transcript)).map(([zone]) => zone);
  if (spoken.length > 1) return columns;
  const zone = spoken[0];
  const changed = (column: InteriorColumn, i: number) =>
    column.shelves > 0 && (!old?.[i] || !same(column, old[i]));
  // Strefy, o której nikt nie mówił, model nie dodaje.
  if (!zone) {
    return columns.map((column, i) => {
      if (!column.shelvesZone || column.shelvesZone === old?.[i]?.shelvesZone) return column;
      const { shelvesZone: _zone, ...rest } = column;
      return old?.[i]?.shelvesZone ? { ...rest, shelvesZone: old[i]!.shelvesZone! } : rest;
    });
  }
  const aboutRod = zone !== "above_drawers";
  const anyRod = columns.some((column) => column.rods > 0);
  const target = columns.map(
    (column, i) =>
      changed(column, i) &&
      (aboutRod
        ? !anyRod || column.rods > 0
        : !columns.some((c) => c.drawers) || column.drawers > 0),
  );
  const match = ROD_HEIGHT.exec(transcript)?.[1];
  const height = match ? cabinetMm(Number(match), transcript) : null;
  let addRod = aboutRod && !anyRod && ROD_WORDS.test(transcript);
  return columns.map((column, i) => {
    if (!target[i]) return column;
    const next: InteriorColumn = { ...column, shelvesZone: zone };
    if (addRod) {
      next.rods = 1;
      addRod = false;
    }
    if (
      aboutRod &&
      height !== null &&
      next.rods > 0 &&
      !next.rodsHeights?.some((h) => h !== null)
    ) {
      next.rodsHeights = Array.from({ length: next.rods }, (_, n) => (n === 0 ? height : null));
    }
    // Liczba przy drążku (ani żadna poniżej niego) nie jest wysokością półki nad nim.
    const axis = next.rodsHeights?.find((h): h is number => h !== null);
    if (next.shelvesHeights && axis !== undefined && aboutRod) {
      const heights = next.shelvesHeights.map((h) =>
        h === null || h === axis || (zone === "above_rod" ? h < axis : h > axis) ? null : h,
      );
      if (heights.some((h) => h !== null)) next.shelvesHeights = heights;
      else delete next.shelvesHeights;
    }
    // "Równo" to brak trybu od góry / od dołu.
    if (/r[óo]wn/iu.test(transcript)) {
      delete next.shelvesLayout;
      delete next.shelvesSpacingMm;
    }
    return next;
  });
}

/** "zawieszona na wysokości 1500", "montaż od podłogi 150 cm" — spód szafki wiszącej. */
function spokenMount(transcript: string): number | null {
  const found = [
    ...transcript.matchAll(
      /(?:zawieszon\p{L}*|monta[żz]\p{L}*|spodem)\s+(?:na\s+wysoko[śs]ci\s+|od\s+pod[łl]og\p{L}*\s+|na\s+)?(\d{2,4})(?![\d])/giu,
    ),
  ];
  return found.length === 1 ? cabinetMm(Number(found[0]![1]), transcript) : null;
}

/** "z blatem", "blat 38 mm", "dodaj blat" / "bez blatu". */
function spokenCountertop(transcript: string): boolean | undefined {
  if (/bez\s+blat/iu.test(transcript)) return false;
  return /z\s+blatem|blat\p{L}*\s*(?:o\s+grubości\s+)?\d{2}|dodaj\p{L}*\s+blat/iu.test(transcript)
    ? true
    : undefined;
}

const SLOPE_WORDS = /skos|poddasz|kolankow|ukośn|ukosn|opada|spadek\s+dachu|k[ąa]t\w*\s+\d/iu;

/** Jedyna skrajna sekcja, o której mowa; null, gdy żadna albo obie. */
export function spokenSide(transcript: string): "lewa" | "prawa" | null {
  const text = transcript.replace(SLOPE_SIDE, " ");
  const left = LEFT.test(text);
  const right = RIGHT.test(text);
  return left === right ? null : left ? "lewa" : "prawa";
}

/** Strona skosu wypowiedziana w nagraniu; null, gdy nie padła. */
export function spokenSlopeSide(transcript: string): SlopeSide | null {
  const sides = [...transcript.matchAll(SLOPE_SIDE)].map((match): SlopeSide =>
    /lew\p{L}*$/iu.test(match[0]) ? "left" : "right",
  );
  return sides.length ? sides[sides.length - 1]! : null;
}

/**
 * Skos tylko z wypowiedzianych liczb: kąt (tryb z kątem) albo wysokość niska (dwie wysokości).
 * Zmyślona wartość cofa skos do poprzedniego; strona, której nie wymieniono, jest przyjęta.
 */
function guardSlope(
  item: MeasurementItem,
  old: MeasurementItem | undefined,
  transcript: string,
  numbers: number[],
): MeasurementItem {
  const slope = item.dimensions?.slope;
  const previous = old?.dimensions?.slope;
  if (!item.dimensions || !slope || same(slope, previous)) return item;
  // "Ściana ucieka 8 mm na wysokości 2200" to krzywa ściana, nie skos mebla.
  if (!SLOPE_WORDS.test(transcript)) {
    const { slope: _dropped, ...rest } = item.dimensions;
    return { ...item, dimensions: previous ? { ...rest, slope: previous } : rest };
  }
  const value = slope.input === "angle" ? slope.angleDeg : slope.lowHeightMm;
  const known = slope.input === "angle" ? previous?.angleDeg : previous?.lowHeightMm;
  const spoken =
    !numbers.length ||
    value === undefined ||
    value === known ||
    (slope.input === "angle"
      ? numbers.some((n) => Math.abs(n - value) < 0.05)
      : isSpoken(value, numbers));
  if (!spoken) {
    const { slope: _dropped, ...rest } = item.dimensions;
    return { ...item, dimensions: previous ? { ...rest, slope: previous } : rest };
  }
  const side = spokenSlopeSide(transcript);
  const confirmed = previous && !previous.sideAssumed ? previous.side : null;
  const next: FurnitureSlope = side
    ? { ...slope, side }
    : { ...slope, side: confirmed ?? previous?.side ?? "right" };
  if (side || confirmed) delete next.sideAssumed;
  else next.sideAssumed = true;
  return { ...item, dimensions: { ...item.dimensions, slope: next } };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Gdy mowa tylko o jednej skrajnej sekcji, zmiany gdzie indziej to pomyłka modelu.
 * Jeśli obie sekcje miały w zmienianych polach to samo, zmianę przenosimy na właściwą;
 * inaczej odrzucamy (lepiej brak zmiany niż element po złej stronie).
 */
function keepSpokenSection(
  columns: InteriorColumn[],
  old: InteriorColumn[],
  transcript: string,
): InteriorColumn[] {
  const side = spokenSide(transcript);
  if (!side || columns.length < 2 || columns.length !== old.length) return columns;
  const target = side === "lewa" ? 0 : columns.length - 1;
  const result = columns.map((column, index) => (index === target ? column : old[index]!));

  const wrong = columns.flatMap((column, i) => (i !== target && !same(column, old[i]) ? [i] : []));
  if (wrong.length !== 1 || !same(columns[target], old[target])) return result;
  const from = wrong[0]!;
  const keys = [...new Set([...Object.keys(columns[from]!), ...Object.keys(old[from]!)])] as Array<
    keyof InteriorColumn
  >;
  const changed = keys.filter((key) => !same(columns[from]![key], old[from]![key]));
  if (!changed.every((key) => same(old[from]![key], old[target]![key]))) return result;

  const moved = { ...old[target]! } as Record<string, unknown>;
  for (const key of changed) moved[key] = columns[from]![key];
  result[target] = moved as unknown as InteriorColumn;
  return result;
}

/**
 * Wysokości półek podane wprost: "na wysokości 1000" albo "półka (…) na 2150". Liczby z innych
 * zdań ("półki co 400", drążek na 2100) nie są wysokościami półek.
 */
function explicitShelfHeights(transcript: string): number[] {
  const numbers = (text: string) => [...text.matchAll(/\d{2,4}(?!\d)/g)].map((n) => Number(n[0]));
  return [
    // "na wysokości 400 i 800" — wszystkie liczby listy.
    ...[
      ...transcript.matchAll(
        /na\s+wysoko[śs]ci\s+(\d{2,4}(?:\s*(?:,|i|oraz)\s*\d{2,4}(?!\d))*)/giu,
      ),
    ].flatMap((match) => numbers(match[1]!)),
    ...[
      ...transcript.matchAll(
        /(?:p[óo][łl]\p{L}*|pawlacz\p{L}*)[^.;,—]{0,30}?\s(?:na|wysoko[śs]ci)\s+(\d{2,4})(?!\d)/giu,
      ),
    ].map((match) => Number(match[1])),
  ];
}

/** Czy wartość w mm wynika z liczby w tekście (mm, cm albo metry). */
function isSpoken(value: number, numbers: number[]): boolean {
  return numbers.some((n) => [n, n * 10, n * 1000].some((mm) => Math.abs(mm - value) < 0.5));
}

function guardColumn(
  column: InteriorColumn,
  old: InteriorColumn | undefined,
  transcript: string,
  numbers: number[],
): InteriorColumn {
  const next = { ...column };
  // Nowe sztuki tylko wtedy, gdy mowa o danym wyposażeniu — nic "domyślnego".
  const kinds = [
    ["rods", ROD_WORDS],
    ["shelves", SHELF_WORDS],
    ["drawers", DRAWER_WORDS],
  ] as const;
  for (const [kind, words] of kinds) {
    const before = old?.[kind] ?? 0;
    if (next[kind] > before && !words.test(transcript) && !COPY_WORDS.test(transcript)) {
      next[kind] = before;
    }
  }

  // Układ "od góry co 300", o którym nikt nie mówił, model nie dodaje (półka nad drążkiem
  // trafiałaby pod wieniec zamiast w połowę miejsca nad drążkiem).
  if (next.shelvesLayout && !old?.shelvesLayout && !SPOKEN_SHELF_LAYOUT.test(transcript)) {
    delete next.shelvesLayout;
    delete next.shelvesSpacingMm;
  }
  // Bez cyfr w tekście (liczby słownie) nie da się zweryfikować wartości.
  if (!numbers.length) return next;
  const known = [
    ...(old?.shelvesHeights ?? []),
    ...(old?.rodsHeights ?? []),
    old?.shelvesSpacingMm,
  ];
  const allowed = (value: number) => known.includes(value) || isSpoken(value, numbers);

  if (next.shelvesSpacingMm !== undefined && !allowed(next.shelvesSpacingMm)) {
    delete next.shelvesSpacingMm;
  }
  if (next.shelvesHeights) {
    const explicit = explicitShelfHeights(transcript);
    const shelfAllowed = (value: number) =>
      (old?.shelvesHeights ?? []).includes(value) ||
      explicit.some((n) => [n, n * 10, n * 1000].some((mm) => Math.abs(mm - value) < 0.5));
    const heights = next.shelvesHeights.map((height, index) =>
      height === null || shelfAllowed(height) ? height : (old?.shelvesHeights?.[index] ?? null),
    );
    if (heights.some((height) => height !== null)) next.shelvesHeights = heights;
    else delete next.shelvesHeights;
  }
  if (next.rodsHeights) {
    const heights = next.rodsHeights.map((height, index) =>
      height === null || allowed(height) ? height : (old?.rodsHeights?.[index] ?? null),
    );
    if (heights.some((height) => height !== null)) next.rodsHeights = heights;
    else delete next.rodsHeights;
  }
  return next;
}

/** Sekcja bez wyposażenia i bez podanej szerokości. */
const isEmpty = (column: InteriorColumn) =>
  !column.shelves && !column.rods && !column.drawers && column.widthMm === null;

/**
 * Wnętrze nowego mebla po odsianiu zmyśleń: bez wzmianki o sekcjach znikają puste sekcje,
 * bez wzmianki o cokole — cokół. Gdy nic nie zostaje, mebel jest czystym korpusem.
 */
function cleanNewInterior(
  item: MeasurementItem,
  columns: InteriorColumn[],
  transcript: string,
): MeasurementItem {
  const interior = item.interior!;
  const copied = COPY_WORDS.test(transcript);
  const kept =
    copied || SECTION_WORDS.test(transcript)
      ? columns
      : columns.filter((column) => !isEmpty(column));
  const plinthSaid = copied || PLINTH_WORDS.test(transcript);
  const next = { ...interior, plinthMm: plinthSaid ? interior.plinthMm : null, columns: kept };
  if (!plinthSaid) delete next.plinthSize;
  if (kept.length || next.plinthMm !== null || next.details?.length) {
    return { ...item, interior: next };
  }
  const { interior: _empty, ...bare } = item;
  return bare;
}

/**
 * Siatka bezpieczeństwa na zmyślenia modelu: wyposażenie, wysokości lub odstęp półek,
 * o których nie ma mowy w wypowiedzi, nie trafiają do projektu.
 */
export function dropUnspoken(
  before: MeasurementItem[],
  after: MeasurementItem[],
  transcript: string,
): MeasurementItem[] {
  const numbers = (transcript.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) =>
    Number(n.replace(",", ".")),
  );
  const counter = spokenCountertop(transcript);
  const mount = spokenMount(transcript);
  return after.map((raw) => {
    const old0 = before.find((other) => other.id === raw.id);
    // Tylko przy meblu, który to nagranie dodało lub zmieniło.
    const changed = Boolean(raw.dimensions) && (!old0 || !same(old0, raw));
    const withCounter = counter !== undefined && changed ? { ...raw, countertop: counter } : raw;
    const entry =
      mount !== null && changed && /wisz|g[óo]rn/iu.test(raw.label)
        ? { ...withCounter, mountHeightMm: mount }
        : withCounter;
    const item = guardSlope(
      entry,
      before.find((other) => other.id === entry.id),
      transcript,
      numbers,
    );
    if (!item.interior) return item;
    const old = before.find((other) => other.id === item.id)?.interior;
    const placed = old
      ? keepSpokenSection(item.interior.columns, old.columns, transcript)
      : item.interior.columns;
    const columns = applyShelfZone(
      placed.map((column, index) => guardColumn(column, old?.columns[index], transcript, numbers)),
      old?.columns,
      transcript,
    );
    if (!before.some((other) => other.id === item.id)) {
      const only = columns.length === 1 ? columns[0]! : null;
      const whole =
        only?.widthMm != null && item.dimensions && only.widthMm >= item.dimensions.widthMm - 40;
      return cleanNewInterior(item, whole ? [{ ...only, widthMm: null }] : columns, transcript);
    }
    return { ...item, interior: { ...item.interior, columns } };
  });
}
