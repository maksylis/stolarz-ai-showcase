/**
 * "Usuń komodę", "wyrzuć szafkę górną i biurko", "komodę usuwamy", "rezygnujemy z regału":
 * polecenie usunięcia mebla czytane wprost ze zdania. Model w Dograj potrafi oddać pełną listę
 * razem z meblem, który miał zniknąć (bez removeIds), więc na nim nie polegamy.
 *
 * Mebel znika tylko wtedy, gdy każde słowo z nazwy po poleceniu jest w jego nazwie i pasuje
 * dokładnie jeden mebel ("usuń szafkę dolną" przy trzech dolnych nie zgaduje).
 */
import type { MeasurementItem } from "./measurements";

const VERB =
  /^(?:usu[ńn]\p{L}*|usuwa\p{L}*|wyrzu[ćc]\p{L}*|wyrzuca\p{L}*|skasuj\p{L}*|wykre[śs]l\p{L}*|wywal\p{L}*)$/iu;
/** "(z)rezygnuj z …", "rezygnujemy z …": czasownik z przyimkiem "z". */
const RESIGN = /^(?:z?rezygnuj\p{L}*)$/iu;
/** Słowa, które nie należą do nazwy mebla. */
const FILLER =
  /^(?:t[ęąa]|ten|to|te|tego|t[ąe]|też|jeszcze|ca[łl]\p{L}*|ju[żz]|prosz[ęe]|mi|nam|jednak|lepiej|mo[żz]e|wszystk\p{L}*)$/iu;
/** Przyimek po nazwie: część nazwy ("z szufladami") albo miejsce ("ze ściany A", "na B"). */
const PLACE = /^(?:z|ze|na|w|we|ze[sś]ciany)$/iu;
const SEPARATOR = /^(?:i|oraz|albo|lub)$/iu;
/** "…, a szafa 2000", "…, ale biurko zostaje": dalej już nie lista do usunięcia. */
const CONTRAST = /^(?:a|ale|natomiast|zamiast|tylko|zostaw\p{L}*|zostaj\p{L}*)$/iu;

/** Rdzeń słowa: bez końcówki przypadka ("komodę" = "komoda", "słupka" = "słupek"). */
export function wordStem(word: string): string {
  const lower = word.toLocaleLowerCase("pl");
  const bare = lower.length > 4 ? lower.replace(/(?:ami|ach|om|em|ie|[aeęiouyąó])$/u, "") : lower;
  return bare.replace(/e(\p{L})$/u, "$1");
}

const stems = (text: string) =>
  (text.match(/\p{L}+/gu) ?? []).filter((word) => !FILLER.test(word)).map(wordStem);

/** Nazwy mebli (jako listy rdzeni), które zdanie każe usunąć. */
export function spokenRemovals(spoken: string): string[][] {
  const names: string[][] = [];
  for (const clause of spoken.split(/[.;!?]+/u)) {
    const words: string[] = clause.match(/\p{L}+|\d+|,/gu) ?? [];
    const verb = words.findIndex((word) => VERB.test(word) || RESIGN.test(word));
    // "Nie usuwaj komody" to nie polecenie usunięcia.
    if (verb < 0 || /^nie$/iu.test(words[verb - 1] ?? "")) continue;
    let after = words.slice(verb + 1);
    if (RESIGN.test(words[verb]!) && after[0] && /^(?:z|ze)$/iu.test(after[0]))
      after = after.slice(1);
    // "Komodę usuń": nazwa przed poleceniem (od początku zdania lub przecinka).
    const before = words.slice(words.lastIndexOf(",", verb) + 1, verb);
    const source = after.some((word) => /\p{L}/u.test(word) && !FILLER.test(word)) ? after : before;
    let name: string[] = [];
    const flush = () => {
      if (name.length) names.push(name);
      name = [];
    };
    for (const word of source) {
      if (word === "," || SEPARATOR.test(word)) flush();
      // "Usuń komodę, szafa 2000": nazwa przed liczbą to wymiar, nie usunięcie.
      else if (/^\d/.test(word)) {
        name = [];
        break;
      } else if (VERB.test(word) || CONTRAST.test(word)) break;
      // "z", "na", "ze": część nazwy ("szafka z szufladami") albo miejsce ("ze ściany A").
      else if (PLACE.test(word)) name.push(`@${wordStem(word)}`);
      else if (!FILLER.test(word)) name.push(wordStem(word));
    }
    flush();
  }
  return names;
}

/**
 * Usuwa z listy mebel, który już był w projekcie, a zdanie każe go usunąć. Nowe pozycje
 * z tego samego nagrania zostają.
 */
export function spokenRemovedItems(
  items: MeasurementItem[],
  before: MeasurementItem[],
  spoken: string,
): MeasurementItem[] {
  const names = spokenRemovals(spoken);
  if (!names.length) return [];
  const existing = new Set(before.map((item) => item.id));
  const candidates = before.filter((item) => existing.has(item.id) && item.dimensions);
  const removed = new Map<string, MeasurementItem>();
  for (const name of names) {
    const matching = (words: string[]) =>
      candidates.filter((item) => {
        const label = new Set(stems(item.label));
        return words.every((stem) => label.has(stem));
      });
    // Cała nazwa ("szafka z szufladami"), a gdy nic nie pasuje — ucięta przed kolejnym przyimkiem
    // od końca ("szafkę z szufladami ze ściany B" → "szafkę z szufladami").
    const cuts = [
      name.length,
      ...name.flatMap((stem, i) => (stem.startsWith("@") ? [i] : [])).reverse(),
    ];
    let matches: MeasurementItem[] = [];
    for (const cut of cuts.filter((n) => n > 0)) {
      matches = matching(name.slice(0, cut).map((stem) => stem.replace(/^@/u, "")));
      if (matches.length) break;
    }
    if (matches.length === 1) removed.set(matches[0]!.id, matches[0]!);
  }
  // Tylko to, co model jeszcze zostawił (sam usunięty mebel już zniknął).
  const kept = new Set(items.map((item) => item.id));
  return [...removed.values()].filter((item) => kept.has(item.id));
}

export function withoutSpokenRemovals(
  items: MeasurementItem[],
  before: MeasurementItem[],
  spoken: string,
): MeasurementItem[] {
  const removed = new Set(spokenRemovedItems(items, before, spoken).map((item) => item.id));
  return removed.size ? items.filter((item) => !removed.has(item.id)) : items;
}

/** Ustawienie od modelu dla usuniętego mebla nie może go z powrotem wstawić. */
export function sameLabel(a: string, b: string): boolean {
  const x = stems(a);
  const y = stems(b);
  return x.length === y.length && x.every((stem, i) => stem === y[i]);
}
