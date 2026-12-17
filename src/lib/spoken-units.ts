/**
 * Jednostki w zdaniu: cm, mm, metry i ich mieszanka zamienione na milimetry w jednym miejscu,
 * zanim cokolwiek odczyta liczby. Model raz przelicza je sam, a raz oddaje surowe ("komoda 80"),
 * więc te same przeliczenia trafiają też do jego odpowiedzi.
 *
 * Przeliczane jest tylko to, co jednoznaczne: jednostka powiedziana wprost, metry z przecinkiem
 * i całe dyktowanie w centymetrach (ściana "400"). Pojedyncze małe liczby w pokoju mierzonym
 * w milimetrach zostają dla reguł, które znają rzecz ("blendy po 30" to 30 mm).
 */
import { withDigits } from "./number-words";

const NUMBER = /(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)(?!\d|[.,]\d)/gu;
const UNIT = /^\s*(mm|cm|m(?![\p{L}²³])|milimetr\p{L}*|centymetr\p{L}*|metr\p{L}*)/iu;
/** Po tych słowach liczba nie jest długością. */
export const NOT_LENGTH = /^\s*(?:V(?!\p{L})|wolt|W(?!\p{L})|stop|°|%|szt|x\s|×)/u;

/** Długość ściany lub wnęki w centymetrach (bez jednostki 100–999) mówi, że to cm. */
const WALL =
  /(?:[śs]cian\p{L}*\s+[A-D]|wn[ęe]k\p{L}*[^.;]{0,20}?szeroko\p{L}*)[\s,:]*(?:ma\s+|d[łl]ugo[śs]\p{L}*\s+)?(\d+)(?!\d|[.,]\d)(\s*(?:mm|cm|centymetr\p{L}*|m(?!\p{L})))?/giu;
const ROOM_HEIGHT =
  /(?<!na\s)wysoko[śs][ćc]\s+(?:pomieszczenia\s+|pokoju\s+)?(?:od\s+(?:lew|praw)\p{L}*\s+)?(\d+)(?!\d|[.,]\d)(?!\s*(?:mm|cm|centy|m(?!\p{L})))/giu;

/**
 * Czy zdanie jest dyktowane w centymetrach (ściany "400", nie "4000"). Jedna ściana od 1000 w górę
 * mówi, że to milimetry: boczne ściany wnęki mają prawdziwe 700 mm.
 */
export function inCentimetres(text: string): boolean {
  const walls = [...text.matchAll(WALL)];
  if (walls.length) {
    const centimetres = walls.map((m) => {
      const unit = m[2]?.trim().toLocaleLowerCase("pl") ?? "";
      const value = Number(m[1]);
      if (unit.startsWith("c")) return !/\d\s*(?:mm(?!\p{L})|milimetr)/iu.test(text);
      if (unit) return null;
      return value >= 1000 ? false : value >= 100 ? true : null;
    });
    return centimetres.includes(true) && !centimetres.includes(false);
  }
  return [...text.matchAll(ROOM_HEIGHT)].some((m) => Number(m[1]) >= 150 && Number(m[1]) <= 450);
}

export interface Converted {
  /** Zdanie z długościami w milimetrach. */
  text: string;
  /** Liczba tak, jak padła → milimetry (tylko te, które się zmieniły). */
  values: Map<number, number>;
}

/**
 * @param spoken zdanie do przeliczenia
 * @param context cała wypowiedź pomiaru (dogranie "komoda od lewej 120" nie ma ścian)
 */
export function toMillimetres(spoken: string, context = spoken): Converted {
  const text = withDigits(spoken);
  const cm = inCentimetres(withDigits(context));
  const values = new Map<number, number>();
  let out = "";
  let last = 0;
  for (const match of text.matchAll(NUMBER)) {
    const said = match[1]!;
    const at = match.index;
    const after = text.slice(at + said.length);
    if (NOT_LENGTH.test(after)) continue;
    const value = Number(said.replace(",", "."));
    const unit = UNIT.exec(after);
    const word = unit?.[1]!.toLocaleLowerCase("pl") ?? "";
    let mm: number | null = null;
    if (word.startsWith("mm") || word.startsWith("milimetr")) mm = null;
    else if (word.startsWith("c")) mm = value * 10;
    // "Głęboka 50 m" to przesłyszane centymetry: pięćdziesięciu metrów w pokoju nie ma.
    else if (word) mm = value > 20 ? value * 10 : value * 1000;
    // "2,5" to metry, ale "15,7" (szuflada w zapiskach stolarza) to centymetry — 15,7 m w stolarce
    // się nie zdarza.
    else if (/[.,]/.test(said)) mm = value < 10 ? value * 1000 : value * 10;
    else if (cm && value >= 20 && value < 1000) mm = value * 10;
    if (mm === null) continue;
    mm = Math.round(mm);
    const length = said.length + (unit?.[0].length ?? 0);
    // Małe wyniki zostają z jednostką, żeby nic nie wzięło ich drugi raz za centymetry.
    out += text.slice(last, at) + (mm < 150 ? `${mm} mm` : String(mm));
    last = at + length;
    values.set(value, mm);
  }
  return { text: out + text.slice(last), values };
}

/** Surowe liczby w odpowiedzi modelu ("komoda 80") zamienione tak samo jak w zdaniu. */
export function convertModelValues<T>(value: T, converted: Converted): T {
  const { values } = converted;
  if (!values.size) return value;
  // Wartość równa przeliczonej innej liczbie ("60 cm" → 600) mogła już zostać przeliczona.
  const results = new Set(values.values());
  const walk = (node: unknown, key: string): unknown => {
    if (typeof node === "number")
      return /Mm$/.test(key) && values.has(node) && !results.has(node) ? values.get(node)! : node;
    if (Array.isArray(node)) return node.map((item) => walk(item, key));
    if (node && typeof node === "object")
      return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v, k)]));
    return node;
  };
  return walk(value, "") as T;
}
