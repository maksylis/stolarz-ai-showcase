/**
 * Liczebniki z transkrypcji na cyfry ("trzy tysiące sto" → "3100"). Rozpoznawanie mowy raz
 * zapisuje liczby cyframi, a raz słowami; wszystkie zabezpieczenia porównują wynik modeli z
 * liczbami z nagrania, więc tekst musi mieć cyfry.
 *
 * Mowa potoczna stolarza: "dwa dwieście" → 2200, "dwanaście set" → 1200,
 * "dwa pięćdziesiąt" (metry) → "2,50".
 */

type Order = "unit" | "teen" | "ten" | "hundred";
type NumberWord = { value: number; order: Order } | { multiplier: 1000 | 100 };

const WORDS = new Map<string, NumberWord>();
const add = (value: number, order: Order, ...forms: string[]) => {
  for (const form of forms) WORDS.set(form, { value, order });
};
add(1, "unit", "jeden", "jedna", "jedno", "jednego", "jednej");
add(2, "unit", "dwa", "dwie", "dwóch", "dwu");
add(3, "unit", "trzy", "trzech");
add(4, "unit", "cztery", "czterech");
add(5, "unit", "pięć", "pięciu");
add(6, "unit", "sześć", "sześciu");
add(7, "unit", "siedem", "siedmiu");
add(8, "unit", "osiem", "ośmiu");
add(9, "unit", "dziewięć", "dziewięciu");
add(10, "teen", "dziesięć", "dziesięciu");
add(11, "teen", "jedenaście", "jedenastu");
add(12, "teen", "dwanaście", "dwunastu");
add(13, "teen", "trzynaście", "trzynastu");
add(14, "teen", "czternaście", "czternastu");
add(15, "teen", "piętnaście", "piętnastu");
add(16, "teen", "szesnaście", "szesnastu");
add(17, "teen", "siedemnaście", "siedemnastu");
add(18, "teen", "osiemnaście", "osiemnastu");
add(19, "teen", "dziewiętnaście", "dziewiętnastu");
add(20, "ten", "dwadzieścia", "dwudziestu");
add(30, "ten", "trzydzieści", "trzydziestu");
add(40, "ten", "czterdzieści", "czterdziestu");
add(50, "ten", "pięćdziesiąt", "pięćdziesięciu");
add(60, "ten", "sześćdziesiąt", "sześćdziesięciu");
add(70, "ten", "siedemdziesiąt", "siedemdziesięciu");
add(80, "ten", "osiemdziesiąt", "osiemdziesięciu");
add(90, "ten", "dziewięćdziesiąt", "dziewięćdziesięciu");
add(100, "hundred", "sto", "stu");
add(200, "hundred", "dwieście", "dwustu");
add(300, "hundred", "trzysta", "trzystu");
add(400, "hundred", "czterysta", "czterystu");
add(500, "hundred", "pięćset", "pięciuset");
add(600, "hundred", "sześćset", "sześciuset");
add(700, "hundred", "siedemset", "siedmiuset");
add(800, "hundred", "osiemset", "ośmiuset");
add(900, "hundred", "dziewięćset", "dziewięciuset");
for (const form of ["tysiąc", "tysiąca", "tysiące", "tysięcy"])
  WORDS.set(form, { multiplier: 1000 });

const RANK: Record<Order, number> = { hundred: 3, ten: 2, teen: 1, unit: 0 };

/** Jedna liczba złożona z kolejnych słów; `end` — ile słów zużyła. */
function readNumber(words: string[]): { text: string; end: number } | null {
  const word0 = WORDS.get(words[0]!);
  // Samo "tysiąc" (bez liczby przed nim) = 1000; "tysięcy" bez liczby nie jest liczbą.
  const first =
    word0 && "multiplier" in word0
      ? words[0] === "tysiąc"
        ? ({ value: 1, order: "unit", alone: true } as const)
        : null
      : word0;
  if (!first) return null;
  const thousandOnly = "alone" in first;
  let thousands = thousandOnly ? 1000 : 0;
  let current = thousandOnly ? 0 : first.value;
  let rank = thousandOnly ? 4 : RANK[first.order];
  let i = 1;
  // Potocznie "dwa dwieście" = 2200, "dwa pięćdziesiąt" = 2,50 m: tylko po samej jedności.
  const lone = first.order === "unit" && !thousandOnly;
  for (; i < words.length; i++) {
    const word = WORDS.get(words[i]!);
    if (!word) break;
    if ("multiplier" in word) {
      if (word.multiplier === 1000) {
        if (thousands || current === 0) break;
        thousands = current * 1000;
        current = 0;
        rank = 4;
        continue;
      }
      break;
    }
    if (lone && i === 1 && word.order === "hundred") {
      thousands = first.value * 1000;
      current = word.value;
      rank = RANK.hundred;
      continue;
    }
    if (lone && i === 1 && word.order === "ten") {
      const unit = words[2] ? WORDS.get(words[2]) : undefined;
      const cm = word.value + (unit && "value" in unit && unit.order === "unit" ? unit.value : 0);
      return { text: `${first.value},${cm}`, end: cm % 10 ? 3 : 2 };
    }
    // Jedności nie łączą się z nastkami, a każdy rząd pojawia się raz i malejąco.
    const next = RANK[word.order];
    if (next >= rank || (rank === RANK.teen && word.order === "unit")) break;
    current += word.value;
    rank = next;
  }
  // "Dwanaście set" = 1200.
  if (i < words.length && words[i] === "set" && !thousands && current > 0 && current < 100) {
    return { text: String(current * 100), end: i + 1 };
  }
  return { text: String(thousands + current), end: i };
}

/** Tekst z liczebnikami zamienionymi na cyfry i metrami po stolarsku ("metr 80" → "1,80 m"). */
export const withDigits = (text: string): string =>
  withMeters(wordsToDigits(repairTranscript(text)));

/** Typowe błędy rozpoznawania mowy: "podzlew" to "pod zlew", "ściana A3000" to "ściana A 3000". */
export const repairTranscript = (text: string): string =>
  text
    .replace(/(?<!\p{L})pod\s*zlew(?=\p{L}*)/giu, "pod zlew")
    .replace(/((?<!\p{L})[śs]cian\p{L}*\s+[A-D])(?=\d)/giu, "$1 ");

/** Tekst z liczebnikami zamienionymi na cyfry; reszta zdania bez zmian. */
function wordsToDigits(text: string): string {
  const pattern = /\p{L}+/gu;
  const tokens = [...text.matchAll(pattern)];
  if (!tokens.some((token) => WORDS.has(token[0].toLocaleLowerCase("pl")))) return text;
  let out = "";
  let last = 0;
  for (let t = 0; t < tokens.length;) {
    const token = tokens[t]!;
    const start = token.index!;
    // Kolejne słowa liczby: rozdzielone samymi spacjami.
    const run: string[] = [];
    let k = t;
    while (k < tokens.length) {
      const word = tokens[k]![0].toLocaleLowerCase("pl");
      if (!WORDS.has(word) && word !== "set") break;
      if (k > t) {
        const gap = text.slice(tokens[k - 1]!.index! + tokens[k - 1]![0].length, tokens[k]!.index!);
        if (!/^\s+$/u.test(gap)) break;
      }
      run.push(word);
      k++;
    }
    const read = run.length ? readNumber(run) : null;
    if (!read) {
      t++;
      continue;
    }
    const lastToken = tokens[t + read.end - 1]!;
    out += text.slice(last, start) + read.text;
    last = lastToken.index! + lastToken[0].length;
    t += read.end;
  }
  return out + text.slice(last);
}

const NOT_CM_MM = String.raw`(?!\d)(?![,.]\d)(?!\s*(?:cm|mm|centymetr|milimetr))`;
const pad = (cm: string) => (cm.length === 1 ? `0${cm}` : cm);

/**
 * Metry po stolarsku: "metr 80" → "1,80 m", "2 metry 10" → "2,10 m", "na metr od lewej" →
 * "na 1 m od lewej". Model brał samo "80" (ściana 800 zamiast 1800) i gubił "na metr".
 */
function withMeters(text: string): string {
  return (
    text
      // "Półtora metra", "pół metra", "dwa i pół metra", "1 m 20 cm", "2 metry i 10 centymetrów".
      .replace(/(?<!\p{L})p[óo][łl]tora\s+metra(?!\p{L})/giu, "1,50 m")
      .replace(/(\d+)\s+i\s+p[óo][łl]\s+metr\p{L}*/giu, (_, m: string) => `${m},50 m`)
      .replace(/(?<!\p{L})p[óo][łl]\s+metra(?!\p{L})/giu, "0,50 m")
      .replace(
        /(\d+)\s*(?:m|metr\p{L}*)\s+(?:i\s+)?(\d{1,2})\s*(?:cm|centymetr\p{L}*)(?!\p{L})/giu,
        (_, m: string, cm: string) => `${m},${pad(cm)} m`,
      )
      // "Od lewej metr", "metr od okna", "wysokość metr".
      .replace(
        /((?:lewej|prawej|rogu|okna|drzwi|strony|naro[żz]nika|wysoko\p{L}*|szeroko\p{L}*|g[łl][ęe]boko\p{L}*)\s+)metr(?!\p{L})(?!\s*\d)/giu,
        (_, before: string) => `${before}1 m`,
      )
      .replace(/(?<![\p{L}\d,]\s*)(?<!\p{L})metr(?=\s+od\s)/giu, "1 m")
      .replace(
        new RegExp(String.raw`(\d+)\s+metr\p{L}*\s+(\d{1,2})${NOT_CM_MM}`, "giu"),
        (_, m: string, cm: string) => `${m},${pad(cm)} m`,
      )
      .replace(
        new RegExp(String.raw`(^|[^\p{L}\d,]\s*)metr\s+(\d{1,2})${NOT_CM_MM}`, "giu"),
        (_, before: string, cm: string) => `${before}1,${pad(cm)} m`,
      )
      .replace(/(\d+(?:,\d+)?)\s+metr(?:y|ów|a)?(?!\p{L})(?!\s*\d)/giu, (_, m: string) => `${m} m`)
      .replace(
        /(^|[^\p{L}])(na|od|do|o)\s+metr(?:a|ze)?(?!\p{L})(?!\s*\d)/giu,
        (_, before: string, word: string) => `${before}${word} 1 m`,
      )
  );
}
