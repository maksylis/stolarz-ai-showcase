import { cabinetMm } from "./centimetres";
import { CORNER_BLENDA_MM, neighbourWall, placeFurniture } from "./layout-placement";
import { createLayout, getRoomLayout, type RoomLayout } from "./layout";
import type { LayoutPatch } from "./layout-voice";
import {
  withUpdatedLayout,
  withUpdatedMeasurements,
  type FurnitureDimensions,
  type MeasurementItem,
  type MeasurementProject,
} from "./measurements";
import { FRONT_MM } from "./construction";
import { furnitureSpec } from "./furniture-type";
import { TALL_MM } from "./furniture";
import { riserBox } from "./layout-items";
import { isPlinthSentence } from "./plinth-voice";

/** Ergonomiczny zakres szerokości szafki dolnej, gdy żadnej nie podano. */
const AUTO_LOWER = { min: 600, max: 900, ideal: 800 };
/** Szafki wiszące: węższe fronty (np. 2000 mm → 4 × 500). */
const AUTO_UPPER = { min: 400, max: 600, ideal: 600 };
const LOWER = { heightMm: 820, depthMm: 560 };
const UPPER = { heightMm: 720, depthMm: 320 };

export interface RunRequest {
  lower: boolean;
  upper: boolean;
  /** "w równych długościach" — wszystkie moduły tej samej szerokości, do końca ściany. */
  equal: boolean;
  /** "takie same / jak poprzedni" — wymiary ostatniej szafki. */
  sameAsPrevious: boolean;
  widthMm: number | null;
  heightMm: number | null;
  depthMm: number | null;
  wallId: string | null;
  /** Długość ściany podana w tym zdaniu (gdy projekt nie ma jeszcze układu). */
  wallLengthMm: number | null;
  /** "od 600 do 2600": początek odcinka ciągu (null — od pierwszego wolnego miejsca). */
  fromMm?: number | null;
  /** Koniec odcinka (null — do końca ściany). */
  toMm?: number | null;
}

/** "od 600 do 2600", "od 600 do końca ściany". */
const RANGE =
  /(?<!\p{L})od\s+(\d{2,5})\s*(?:mm\s+)?do\s+(?:(\d{2,5})(?!\d)|ko[ńn]ca\s+[śs]cian\p{L}*)/iu;

const WHOLE_WALL =
  /(?:przez|na)\s+ca[łl][ąa]\s+(?:d[łl]ugo[śs][ćc]\s+)?(?:[śs]cian\p{L}*)?|do\s+ko[ńn]ca\s+[śs]cian\p{L}*|w\s+r[óo]wnych\s+(?:d[łl]ugo[śs]ciach|szeroko[śs]ciach|cz[ęe][śs]ciach)|r[óo]wn\p{L}+\s+szaf/iu;
const SIDES: Array<[RegExp, string]> = [
  [/[śs]cian\p{L}*\s+([A-D])(?!\p{L})/iu, ""],
  [/(?:lew\p{L}+\s+[śs]cian|[śs]cian\p{L}*\s+(?:po\s+)?lew)/iu, "A"],
  [/(?:tyln\p{L}+\s+[śs]cian|[śs]cian\p{L}*\s+tyln)/iu, "B"],
  [/(?:praw\p{L}+\s+[śs]cian|[śs]cian\p{L}*\s+(?:po\s+)?praw)/iu, "C"],
];

/** Liczba (z ewentualnymi centymetrami) po jednym z podanych słów. */
function numberAfter(text: string, words: string): number | null {
  const match = new RegExp(`(?:${words})\\s*(?:wynosi\\s+|po\\s+)?(\\d{2,5})(?![\\d])`, "iu").exec(
    text,
  );
  return match ? cabinetMm(Number(match[1]), text) : null;
}

/**
 * Część nagrania, która opisuje sam ciąg: od zdania z "całą ścianą", a w nim od ostatniego słowa
 * otwierającego opis ("obok niego", "ciąg", "szafki dolne"…). Wymiary słupka podane wcześniej
 * nie mogą trafić do szafek ciągu.
 */
function runScope(text: string): string {
  const whole = WHOLE_WALL.exec(text);
  const at = whole?.index ?? 0;
  const sentenceStart =
    Math.max(...[".", "!", "?", ";"].map((mark) => text.lastIndexOf(mark, Math.max(0, at - 1)))) +
    1;
  // Zdanie kończy się na kropce, wykrzykniku, pytajniku albo średniku po frazie o ścianie —
  // dalsze zdania (np. "Ściana A ucieka 8 mm na wysokości 2200") nie dotyczą ciągu.
  const after = whole ? at + whole[0].length : at;
  const ends = [".", "!", "?", ";"]
    .map((mark) => text.indexOf(mark, after))
    .filter((index) => index >= 0);
  const sentenceEnd = ends.length ? Math.min(...ends) : text.length;
  const sentence = text.slice(sentenceStart, sentenceEnd);
  const marker =
    /obok\s+nie\p{L}*|nast[ęe]pnie|potem|dalej|ci[ąa]g|szafk\p{L}*\s+(?:doln|wisz|g[óo]rn)\p{L}*/giu;
  const before = [...sentence.matchAll(marker)]
    .map((match) => match.index!)
    .filter((index) => index <= at - sentenceStart);
  return sentence.slice(before.length ? Math.max(...before) : 0);
}

const RUN_WORDS = /szaf|ci[ąa]g|zabudow|modu[łl]/iu;
const WALL_NAME = /[śs]cian\p{L}*\s+([A-D])(?!\p{L})/giu;

/** Ściana ciągu: ze zdania ciągu, inaczej ostatnia nazwana przed nim, inaczej pierwsza w tekście. */
function runWall(text: string, sentence: string, sentenceStart: number): string | null {
  for (const [pattern, id] of SIDES) {
    const match = pattern.exec(sentence);
    if (match) return id || match[1]!.toUpperCase();
  }
  const before = [...text.slice(0, sentenceStart).matchAll(WALL_NAME)].at(-1);
  if (before) return before[1]!.toUpperCase();
  for (const [pattern, id] of SIDES) {
    const match = pattern.exec(text);
    if (match) return id || match[1]!.toUpperCase();
  }
  return null;
}

/**
 * Wszystkie ciągi z nagrania — każde zdanie z "całą ścianą", "do końca ściany" albo odcinkiem
 * "od N do M" i słowem o szafkach to osobny ciąg na swojej ścianie.
 */
export function detectRuns(text: string): RunRequest[] {
  const length =
    /[śs]cian\p{L}*(?:\s+[A-D](?!\p{L}))?\s+(?:o\s+d[łl]ugo[śs]ci\s+|ma\s+|d[łl]ug\p{L}+\s+(?:na\s+)?)?(\d{3,5})(?!\d)/iu.exec(
      text,
    )?.[1];
  const requests: RunRequest[] = [];
  for (const match of text.matchAll(/[^.!?;]+/gu)) {
    const sentence = match[0];
    const range = RANGE.exec(sentence);
    const whole = WHOLE_WALL.test(sentence);
    if ((!whole && !range) || !RUN_WORDS.test(sentence)) continue;
    // "Cokół na całą szerokość szafek dolnych" to listwa pod szafkami, nie ciąg nowych szafek.
    if (isPlinthSentence(sentence)) continue;
    // "Szafa do sufitu na całą ścianę" to jeden mebel na szerokość ściany, nie ciąg szafek.
    if (/szaf(?:a|ę|ą|y)(?!\p{L})/iu.test(sentence) && !/szafk|ci[ąa]g/iu.test(sentence)) continue;
    // Odcinek bez słowa "ciąg" to nie ciąg ("szafka od 600 do 1200" to jedna szafka).
    if (!whole && !/ci[ąa]g/iu.test(sentence)) continue;
    // Opis ciągu: od słowa "ciąg" (wcześniej mogą paść inne szafki — "nad szafkami dolnymi").
    const at = sentence.search(/ci[ąa]g/iu);
    const scope = whole ? runScope(sentence) : sentence.slice(Math.max(0, at));
    const upper = /wisz|g[óo]rn/iu.test(scope);
    const lower = /doln|stoj[ąa]c/iu.test(scope) || !upper;
    requests.push({
      lower,
      upper,
      equal: /r[óo]wn/iu.test(sentence),
      sameAsPrevious:
        /(?:tych|takich)\s+samych|tak\p{L}{1,3}\s+sam|jak\s+(?:poprzedni|wcze[śs]niejsz)/iu.test(
          sentence.replace(/taka\s+sama\s+zasada/giu, ""),
        ),
      widthMm: numberAfter(scope, "szeroko[śs]ci|szeroko[śs][ćc]|po|szer\\.?"),
      heightMm: numberAfter(scope, "wysoko[śs]ci|wysoko[śs][ćc]"),
      depthMm: numberAfter(scope, "g[łl][ęe]boko[śs]ci|g[łl][ęe]boko[śs][ćc]"),
      wallId: runWall(text, sentence, match.index!),
      wallLengthMm: length ? Number(length) : null,
      fromMm: range ? Number(range[1]) : null,
      toMm: range?.[2] ? Number(range[2]) : null,
    });
  }
  return requests;
}

/** Czy nagranie prosi o ciąg szafek na całą (pozostałą) ścianę; null, gdy nie. */
export function detectRun(text: string): RunRequest | null {
  return detectRuns(text)[0] ?? null;
}

/** Szerokości modułów (mm, całkowite) dla wolnego odcinka. */
/** Krok szerokości modułu przy podziale ciągu i dopuszczalne poszerzenie zakresu dla niego. */
const ROUND_MM = 50;
const ROUND_RELAX_MM = 100;

export function splitRun(
  freeMm: number,
  widthMm: number | null,
  equal: boolean,
  auto: { min: number; max: number; ideal: number } = AUTO_LOWER,
): number[] {
  const { min: MIN_AUTO_MM, max: MAX_AUTO_MM, ideal: IDEAL_MM } = auto;
  const free = Math.floor(freeMm);
  let count: number;
  if (widthMm) {
    if (free % widthMm === 0 || !equal) {
      return Array.from({ length: Math.floor(free / widthMm) }, () => widthMm);
    }
    // N albo N + 1 modułów — to, co bliżej podanej szerokości.
    const down = Math.max(1, Math.floor(free / widthMm));
    count =
      Math.abs(free / down - widthMm) <= Math.abs(free / (down + 1) - widthMm) ? down : down + 1;
  } else {
    const counts = Array.from({ length: Math.ceil(free / MIN_AUTO_MM) }, (_, i) => i + 1);
    const within = (n: number, max: number) => free / n >= MIN_AUTO_MM && free / n <= max;
    const options = counts.filter((n) => within(n, MAX_AUTO_MM));
    const closest = (list: number[]) =>
      list.sort((a, b) => Math.abs(free / a - IDEAL_MM) - Math.abs(free / b - IDEAL_MM))[0];
    // Szerokości stolarskie: równe moduły co 50 mm (1400 → 2 × 700, nie 467/467/466) — najpierw
    // w zwykłym zakresie, potem w poszerzonym o 100 mm (wisząca 700 tak, dolna 1100 nie);
    // dopiero potem podział bez ułamków.
    const round = (max: number) =>
      counts.filter((n) => within(n, max) && free % n === 0 && (free / n) % ROUND_MM === 0);
    const exact = options.filter((n) => free % n === 0);
    count =
      closest(round(MAX_AUTO_MM)) ??
      closest(round(MAX_AUTO_MM + ROUND_RELAX_MM)) ??
      closest(exact.length ? exact : options) ??
      Math.max(1, Math.ceil(free / MAX_AUTO_MM));
  }
  const base = Math.floor(free / count);
  const rest = free - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < rest ? 1 : 0));
}

const GENERIC = /ci[ąa]g|szafki|szafek|^szafka(\s+(doln|g[óo]rn|wisz|kuchenn)\S*)*$/iu;

/** Pozycje, które model sam zrobił ze zdania o ciągu — zastępuje je wyliczony ciąg. */
export function withoutRunItems(
  items: MeasurementItem[],
  before: MeasurementItem[],
): MeasurementItem[] {
  const known = new Set(before.map((item) => item.id));
  return items.filter((item) => known.has(item.id) || !GENERIC.test(item.label.trim()));
}

/**
 * Zwykłe szafki, które model sam zrobił ze zdania o ciągu (nowe, bez miejsca albo w odcinku
 * ciągu na jego ścianie) — zastępuje je wyliczony ciąg. Podyktowane szafki innego rzędu albo
 * na innej ścianie zostają.
 */
export function withoutRunDuplicates(
  project: MeasurementProject,
  request: RunRequest,
  known: Set<string>,
): MeasurementProject {
  const from = request.fromMm ?? 0;
  const to = request.toMm ?? Infinity;
  const keep = project.measurements.filter((item) => {
    if (known.has(item.id) || !GENERIC.test(item.label.trim())) return true;
    const upper = furnitureSpec(item.label).kind === "upper";
    if (upper ? !request.upper : !request.lower) return true;
    const spot = item.placement;
    if (!spot) return false;
    if (request.wallId && spot.wallId !== request.wallId) return true;
    if (spot.alongMm === null) return false;
    return spot.alongMm + (item.dimensions?.widthMm ?? 0) <= from || spot.alongMm >= to;
  });
  return keep.length === project.measurements.length
    ? project
    : withUpdatedMeasurements(project, keep);
}

export const withoutRunPlacements = (patch: LayoutPatch): LayoutPatch => ({
  ...patch,
  placements: patch.placements.filter((entry) => !GENERIC.test(entry.label.trim())),
});

/** Od którego miejsca ściany jest wolne w obu rzędach, których dotyczy ciąg. */
function freeFrom(
  project: MeasurementProject,
  layout: RoomLayout,
  wallId: string,
  request: RunRequest,
): number {
  const placement = placeFurniture(project, layout);
  const onWall = placement.placed.filter((unit) => unit.wallId === wallId);
  // Dolny rząd zajmuje to, co stoi na podłodze; górny — wszystko, co sięga strefy wiszących.
  const upperZone = 1400;
  const taken = onWall.filter(
    (unit) =>
      (request.lower && unit.level === "floor") || (request.upper && unit.topMm > upperZone),
  );
  const end = Math.max(0, ...taken.map((unit) => unit.alongMm + unit.widthMm));
  // Narożnik zajęty przez ciąg poprzedniej ściany (z frontem i blendą).
  const previous = neighbourWall(layout, wallId, "start");
  const previousLength = layout.walls.find((wall) => wall.id === previous)?.lengthMm ?? 0;
  const corner = placement.placed.filter(
    (unit) =>
      unit.wallId === previous &&
      ((request.lower && unit.level === "floor") || (request.upper && unit.level === "upper")) &&
      unit.alongMm + unit.widthMm > previousLength - LOWER.depthMm - FRONT_MM,
  );
  const cornerEnd = corner.length
    ? Math.max(...corner.map((unit) => unit.depthMm)) + FRONT_MM + CORNER_BLENDA_MM
    : 0;
  return Math.max(end, cornerEnd);
}

/**
 * Odcinki ściany zajęte przez drzwi (oba rzędy), piony (oba) i grzejniki (szafki dolne).
 * Gdy ciąg ma dolne i wiszące, liczy się suma — oba rzędy mają ten sam podział.
 */
export function runObstacles(
  layout: RoomLayout,
  wallId: string,
  request: Pick<RunRequest, "lower" | "upper">,
): Array<[number, number]> {
  const doors = layout.openings
    .filter((o) => o.kind === "door" && o.wallId === wallId)
    .map((o): [number, number] => [o.alongMm - o.frameMm, o.alongMm + o.widthMm + o.frameMm]);
  const items = layout.installations.filter((i) => i.wallId === wallId);
  const risers = items
    .filter((i) => i.kind === "riser")
    .map((i): [number, number] => {
      const box = riserBox(i);
      return [box.from, box.to];
    });
  const radiators = request.lower
    ? items
        .filter((i) => i.kind === "radiator")
        .map((i): [number, number] => [i.alongMm, i.alongMm + (i.widthMm ?? 400)])
    : [];
  return [...doors, ...risers, ...radiators].sort((a, b) => a[0] - b[0]);
}

/** Wolne odcinki [od, do] między początkiem a końcem ściany, bez przeszkód; krótsze niż 300 mm pomijane. */
export function freeSegments(
  start: number,
  end: number,
  obstacles: Array<[number, number]>,
): Array<[number, number]> {
  const segments: Array<[number, number]> = [];
  let cursor = start;
  for (const [a, b] of obstacles) {
    if (b <= cursor) continue;
    if (a >= end) break;
    if (a > cursor) segments.push([cursor, Math.min(a, end)]);
    cursor = Math.max(cursor, b);
  }
  if (cursor < end) segments.push([cursor, end]);
  return segments
    .map(([a, b]): [number, number] => [Math.ceil(a), Math.floor(b)])
    .filter(([a, b]) => b - a >= 300);
}

export interface RunResult {
  project: MeasurementProject;
  /** Co zrobiono albo dlaczego nie. */
  message: string;
  added: number;
}

/** Wstawia ciąg szafek na pozostałą długość ściany. */
export function applyRun(project: MeasurementProject, request: RunRequest): RunResult {
  const fail = (message: string): RunResult => ({ project, message, added: 0 });
  let layout = getRoomLayout(project);
  if (!layout) {
    if (!request.wallLengthMm) {
      return fail("Ciąg na całą ścianę: podaj długość ściany albo ustaw „Ściany i obrys”.");
    }
    layout = createLayout("line", [request.wallLengthMm]);
  }
  const placedBefore = placeFurniture(project, layout).placed;
  const wallId = request.wallId ?? placedBefore.at(-1)?.wallId ?? layout.walls[0]!.id;
  const wall = layout.walls.find((entry) => entry.id === wallId);
  if (!wall) return fail(`Ciąg na całą ścianę: nie ma ściany ${wallId} w układzie.`);

  // Wzorzec "takie same": ostatnia szafka dolna na tej ścianie — nigdy słupek ani inny wysoki
  // mebel, bo jego wysokość nie jest wysokością szafki dolnej.
  const cabinets = project.measurements.filter(
    (item) =>
      item.dimensions &&
      item.dimensions.heightMm < TALL_MM &&
      furnitureSpec(item.label).kind !== "upper",
  );
  const onWall = cabinets.filter((item) => item.placement?.wallId === wallId);
  const pattern: FurnitureDimensions | undefined = request.sameAsPrevious
    ? (onWall.at(-1) ?? cabinets.at(-1))?.dimensions
    : undefined;
  const width = request.widthMm ?? pattern?.widthMm ?? null;

  // "od 600 do 2600": odcinek z nagrania (podany początek ma pierwszeństwo — audyt oceni narożnik).
  const start = request.fromMm ?? freeFrom(project, layout, wallId, request);
  const end = Math.min(wall.lengthMm, request.toMm ?? wall.lengthMm);
  const segments = freeSegments(start, end, runObstacles(layout, wallId, request));
  if (!segments.length) {
    return fail(`Ciąg na całą ścianę: na ścianie ${wallId} nie ma wolnego miejsca.`);
  }
  // Każdy wolny odcinek (np. za drzwiami, po obu stronach pionu) dzielony osobno.
  const modules = segments.flatMap(([a, b]) => {
    let x = a;
    const auto = request.upper && !request.lower ? AUTO_UPPER : AUTO_LOWER;
    return splitRun(b - a, width, request.equal, auto).map((widthMm) => {
      const alongMm = x;
      x += widthMm;
      return { alongMm, widthMm };
    });
  });
  if (!modules.length) {
    const longest = Math.max(...segments.map(([a, b]) => b - a));
    return fail(
      `Ciąg na całą ścianę: najdłuższy wolny odcinek ma ${longest} mm, a szafka ${width} mm. Podaj mniejszą szerokość.`,
    );
  }
  // Kilka ciągów z jednego nagrania powstaje w tej samej milisekundzie — id muszą się różnić.
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const rows = [
    ...(request.lower ? [{ upper: false, label: "Szafka dolna" }] : []),
    ...(request.upper ? [{ upper: true, label: "Szafka wisząca" }] : []),
  ];
  const created: MeasurementItem[] = rows.flatMap((row) => {
    const standard = row.upper ? UPPER : LOWER;
    // Wysokość i głębokość z nagrania dotyczą dolnych (albo jedynego rzędu).
    const spoken = !row.upper || !request.lower;
    const spokenHeight =
      (spoken ? request.heightMm : null) ?? (!row.upper ? pattern?.heightMm : null);
    // 1200 mm i więcej to nie szafka dolna ani wisząca (np. wysokość pomiaru krzywej ściany).
    const heightMm = spokenHeight && spokenHeight < TALL_MM ? spokenHeight : null;
    const depthMm = (spoken ? request.depthMm : null) ?? (!row.upper ? pattern?.depthMm : null);
    return modules.map(({ alongMm, widthMm }, i): MeasurementItem => {
      const dimensions = {
        heightMm: heightMm ?? standard.heightMm,
        widthMm,
        depthMm: depthMm ?? standard.depthMm,
      };
      return {
        id: `ciag-${row.upper ? "g" : "d"}-${stamp}-${i}`,
        label: row.label,
        valueMm: dimensions.heightMm,
        dimensions,
        placement: { wallId, alongMm },
        ...(depthMm ? {} : { assumedDepth: true }),
        ...(heightMm ? {} : { assumedSize: true, confirmedSize: ["widthMm"] }),
      };
    });
  });

  const measurements = [...project.measurements, ...created];
  const next = project.layout
    ? withUpdatedMeasurements(project, measurements)
    : withUpdatedLayout({ ...project, measurements }, layout);
  const parts = segments.flatMap(([a, b]) => {
    const inside = modules.filter((m) => m.alongMm >= a && m.alongMm < b);
    if (!inside.length) return [];
    const used = inside.reduce((sum, m) => sum + m.widthMm, 0);
    const sizes = [...new Set(inside.map((m) => m.widthMm))].join(" / ");
    return [
      `${a}–${b} mm: ${inside.length} × ${sizes} mm${b - a - used ? ` (zostaje ${b - a - used} mm)` : ""}`,
    ];
  });
  return {
    project: next,
    added: created.length,
    message:
      `Ciąg na ścianie ${wallId}${request.lower && request.upper ? " (dolne i wiszące)" : request.upper ? " (wiszące)" : " (dolne)"}: ` +
      parts.join("; ") +
      ".",
  };
}
