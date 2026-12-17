/**
 * "Dodaj wieszak 400 na B, 100 od lewej", "dołóż komodę 1000 na A": polecenie dodania mebla czytane
 * wprost ze zdania. Model w Dograj potrafi pominąć nowy mebel (ani na liście, ani w układzie), więc
 * gdy go nie oddał, aplikacja dokłada ustawienie z nazwą, szerokością, ścianą i położeniem od lewej.
 * Tylko meble, które aplikacja rozpoznaje z nazwy (wyposażenie wnętrza, okna i gniazdka — nie).
 */
import { furnitureSpec } from "./furniture-type";
import { toLayoutPatch, type LayoutPatch } from "./layout-voice";
import type { MeasurementItem } from "./measurements";
import { wordStem } from "./spoken-removal";

const VERB = /^(?:dodaj\p{L}*|do[łl][óo][żz]\p{L}*|dostaw\p{L}*|wstaw\p{L}*)$/iu;
/** Słowa przed nazwą, które nie są nazwą ("drugi regał", "jeszcze jedną szafkę"). */
const FILLER =
  /^(?:drug\p{L}*|kolejn\p{L}*|jeszcze|now\p{L}*|jed\p{L}*|te[żz]|tak[iżą]\p{L}*|sam\p{L}*)$/iu;
/** Po nazwie: miejsce albo odniesienie. */
const STOP = /^(?:na|w|we|przy|obok|pod|nad|po|od|do|za|mi[ęe]dzy|szeroko\p{L}*|o)$/iu;
/** Wyposażenie mebla i elementy pomieszczenia: to nie nowy mebel. */
const NOT_FURNITURE =
  /p[óo][łl]k|szuflad|dr[ąa][żz]|cok[óo][łl]|n[óo][żz]k|front|drzwi|okn|gniazd|w[łl][ąa]cznik|lamp|o[śs]wietl|kosz|cargo|przegr|uchwyt|zawias|blend/iu;

export interface SpokenAddition {
  label: string;
  widthMm: number | null;
  wallId: string | null;
  alongMm: number | null;
}

/** Biernik na mianownik w nazwach mebli: "szafkę dolną" → "szafka dolna", "wieszak" bez zmian. */
const nominative = (word: string) => word.replace(/[ęą]$/u, "a");

export function spokenAdditions(spoken: string): SpokenAddition[] {
  return parseAdditions(spoken)
    .filter((addition) => addition.known)
    .map(({ known: _known, ...addition }) => addition);
}

/**
 * "Dodaj łóżko 1600 na B": nazwy z polecenia "dodaj …", których aplikacja nie zna jako mebla —
 * nic z nich nie powstanie, więc podgląd ma to powiedzieć (test 9.1), a nie pominąć po cichu.
 * Małymi literami, w mianowniku ("łóżko", "fotel").
 */
export function spokenUnknownAdditions(spoken: string): string[] {
  return [
    ...new Set(
      parseAdditions(spoken)
        .filter((addition) => !addition.known)
        .map((addition) => addition.label.toLocaleLowerCase("pl")),
    ),
  ];
}

function parseAdditions(spoken: string): Array<SpokenAddition & { known: boolean }> {
  const result: Array<SpokenAddition & { known: boolean }> = [];
  for (const sentence of spoken.split(/[.;!?]+/u)) {
    const words = sentence.match(/\p{L}+|\d+/gu) ?? [];
    const verb = words.findIndex((word) => VERB.test(word));
    if (verb < 0) continue;
    const name: string[] = [];
    let widthMm: number | null = null;
    let index = verb + 1;
    for (; index < words.length; index++) {
      const word = words[index]!;
      if (/^\d/.test(word)) {
        widthMm = Number(word);
        break;
      }
      if (STOP.test(word)) break;
      if (!name.length && FILLER.test(word)) continue;
      name.push(nominative(word.toLocaleLowerCase("pl")));
    }
    if (!name.length || NOT_FURNITURE.test(name.join(" "))) continue;
    const label = name.join(" ").replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase("pl"));
    const known = furnitureSpec(label).type !== "other";
    const rest = sentence.slice(sentence.search(new RegExp(words[verb]!, "u")));
    const wallId =
      rest.match(/\bna\s+([A-Z])\b/u)?.[1] ??
      rest.match(/\bna\s+[śs]cian\p{L}*\s+([A-Z])\b/iu)?.[1] ??
      null;
    const left =
      rest.match(/(\d{1,4})\s*(?:mm\s+)?od\s+lewej/iu)?.[1] ??
      rest.match(/od\s+lewej\s+(\d{1,4})/iu)?.[1] ??
      null;
    result.push({ label, widthMm, wallId, alongMm: left === null ? null : Number(left), known });
  }
  return result;
}

/**
 * Dokłada do układu meble z polecenia "dodaj …", których model nie ustawił: nie ma ich w ustawieniach
 * ani na liście ze ścianą (sam wpis na liście bez ściany zostałby "bez przypisania"). Mebel o tej
 * nazwie, który już stał, nie blokuje dodania drugiego.
 */
export function withSpokenAdditions(
  patch: LayoutPatch | null,
  items: MeasurementItem[] | null,
  before: MeasurementItem[],
  spoken: string,
): LayoutPatch | null {
  const additions = spokenAdditions(spoken);
  if (!additions.length) return patch;
  const known = new Set(before.map((item) => item.id));
  const stemsOf = (label: string) => (label.match(/\p{L}{3,}/gu) ?? []).map(wordStem);
  const named = (label: string, addition: SpokenAddition) => {
    const own = new Set(stemsOf(label));
    return stemsOf(addition.label).every((stem) => own.has(stem));
  };
  // Bez ściany nie zgadujemy, gdzie stoi.
  const missing = additions.filter(
    (addition): addition is SpokenAddition & { wallId: string } =>
      addition.wallId !== null &&
      // Nowy mebel od modelu bez ściany (test 8.1) nie wystarcza: ścianę i miejsce bierzemy ze zdania.
      !(items ?? []).some(
        (item) => !known.has(item.id) && named(item.label, addition) && item.placement?.wallId,
      ) &&
      !(patch?.placements ?? []).some(
        (p) => named(p.label, addition) && !before.some((item) => named(item.label, addition)),
      ),
  );
  if (!missing.length) return patch;
  const base = patch ?? toLayoutPatch({});
  return {
    ...base,
    placements: [
      ...base.placements,
      ...missing.map((addition) => ({
        label: addition.label,
        wallId: addition.wallId,
        alongMm: addition.alongMm,
        side: null,
        widthMm: addition.widthMm,
        heightMm: null,
        depthMm: null,
      })),
    ],
  };
}
