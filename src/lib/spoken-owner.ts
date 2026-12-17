/**
 * Do czego należy liczba w zdaniu: "Górne szafki nad płytą i zmywarką 300 od blatu, wysokość 700"
 * — 300 i 700 należą do górnych szafek; płyta i zmywarka stoją po "nad", więc są tylko
 * odniesieniem. "Zlew 800, zmywarka 600" — każda liczba do swojego mebla. "Pod oknem kredens 900" —
 * okno jest odniesieniem, 900 należy do kredensu.
 */

/** Rzeczowniki mebli i elementów (rdzenie): to one są właścicielami liczb. */
const NOUN =
  /^(?:szaf|s[łl]up|komod|rega[łl]|biurk|konten|p[óo][łl]k|witryn|kredens|wiesz|[łl]awk|zlew|zmywar|p[łl]yt|piekar|lod[óo]w|zabudow|toalet|szuflad|mebel|mebl|okap|wysp|okn|drzwi|gniazd|w[łl][ąa]cznik|grzejnik)/iu;
/** Określenia przy rzeczowniku ("górne szafki", "szafka dolna"). */
const MODIFIER = /^(?:doln|g[óo]rn|wisz|naro[żz]n|[śs]lep|wysok|nisk|podblat|indukc|gazow)/iu;
const PREPOSITION =
  /^(?:nad|pod|obok|przy|za|mi[ęe]dzy|od|do|przed|ponad|ko[łl]o|naprzeciw|wzd[łl]u[żz])$/iu;
const CONJUNCTION = /^(?:i|oraz|a)$/iu;
/** Rdzenie, które nie odróżniają mebli ("szafka" jest i dolna, i górna). */
const GENERIC = new Set(["szaf", "mebe", "mebl"]);

export const stemOf = (word: string) => word.toLocaleLowerCase("pl").slice(0, 4);

export interface OwnedNumber {
  /** Liczba tak, jak padła. */
  value: number;
  /** Rdzenie nazwy właściciela; null — liczba bez właściciela (np. wysokość pokoju). */
  owner: Set<string> | null;
}

export function ownedNumbers(spoken: string): OwnedNumber[] {
  const result: OwnedNumber[] = [];
  for (const sentence of spoken.split(/[.;!?](?:\s|$)/u)) {
    let owner: Set<string> | null = null;
    // Określenia przed rzeczownikiem ("górne" w "górne szafki") albo bez niego ("dolne 600").
    let pending: string[] = [];
    // 0 — zwykły tekst, 1 — czekamy na dopełnienie przyimka, 2 — po dopełnieniu.
    let reference = 0;
    let afterNoun = false;
    for (const token of sentence.matchAll(/\p{L}+|\d+(?:[.,]\d+)?/gu)) {
      const word = token[0];
      if (/^\d/.test(word)) {
        if (pending.length) owner = new Set(pending);
        result.push({ value: Number(word.replace(",", ".")), owner });
        pending = [];
        reference = 0;
        afterNoun = false;
        continue;
      }
      if (PREPOSITION.test(word)) {
        reference = 1;
        afterNoun = false;
        continue;
      }
      if (CONJUNCTION.test(word)) {
        if (reference === 2) reference = 1;
        afterNoun = false;
        continue;
      }
      const noun = NOUN.test(word);
      const modifier = !noun && MODIFIER.test(word);
      if (reference === 1) {
        // Dopełnienie przyimka ("nad dolnymi szafkami", "nad płytą") to tylko odniesienie.
        if (!modifier) reference = 2;
        continue;
      }
      reference = 0;
      if (noun) {
        owner = new Set([...pending, stemOf(word)]);
        pending = [];
        afterNoun = true;
      } else if (modifier) {
        if (afterNoun && owner) owner.add(stemOf(word));
        else pending.push(stemOf(word));
      } else {
        afterNoun = false;
      }
    }
  }
  return result;
}

/** Czy liczba o tym właścicielu mówi o meblu o tej nazwie. */
export function ownedBy(owner: Set<string> | null, label: string): boolean {
  if (!owner) return false;
  const own = new Set(
    (label.toLocaleLowerCase("pl").match(/\p{L}{3,}/gu) ?? [])
      .map(stemOf)
      .filter((stem) => !GENERIC.has(stem)),
  );
  const said = [...owner].filter((stem) => !GENERIC.has(stem));
  if (!own.size) return said.length === 0;
  return said.some((stem) => own.has(stem));
}
