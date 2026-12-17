import { INSTALLATION_KINDS, type InstallationKind } from "./layout-items";

/**
 * Instalacje odczytane wprost z nagrania — niezależnie od modelu, który potrafi pomylić
 * "na 1050" (wysokość) z "od 1050" (odległość od lewej), zgubić element albo zrobić z zaworu
 * gazu rurę.
 */
export interface SpokenInstallation {
  kind: InstallationKind;
  wallId: string | null;
  /** "od N", "N od lewej": odległość od lewego końca ściany. */
  alongMm: number | null;
  /** "na N", "na wysokości N": wysokość od podłogi. */
  heightMm: number | null;
  /** "N na M" (pion: szerokość × głębokość obudowy; grzejnik, kratka: szerokość × wysokość). */
  sizeMm: [number, number] | null;
  /** Jedna liczba bez "na"/"od" (szerokość grzejnika, kratki). */
  bareMm: number | null;
  /** "N szerokości", "szerokość N". */
  widthWordMm: number | null;
  /** "N głębokości", "głębokość N" (grzejnik: odstanie od ściany). */
  depthWordMm: number | null;
  /** "N wysokości", "wysokość N" bez "na" (wysokość grzejnika, kratki). */
  heightWordMm: number | null;
  /** "w rogu", "w narożniku". */
  corner: boolean;
  /** "w prawym rogu", "przy prawym narożniku": koniec ściany (jej długość). */
  cornerRight: boolean;
  /** "za drzwiami", "obok drzwi", "przy drzwiach": tuż za ościeżnicą drzwi. */
  afterDoor: boolean;
  /** "przy suficie", "pod sufitem". */
  nearCeiling: boolean;
  /** "przy podłodze", "nad podłogą". */
  nearFloor: boolean;
  /** "Pion gazowy": pion instalacji gazowej (nie wod-kan). */
  gas: boolean;
}

/** Kolejność ma znaczenie: dłuższe nazwy przed krótszymi ("gniazdko siłowe" przed "gniazdko"). */
const KINDS: Array<[InstallationKind, string]> = [
  [
    "socket400",
    String.raw`gniazd\p{L}*\s+(?:si[łl]ow\p{L}*|400\s*V)|(?<!\p{L})si[łl][aęy](?!\p{L})|400\s*V`,
  ],
  ["socket", String.raw`gniazd\p{L}*`],
  ["switch", String.raw`w[łl][ąa]cznik\p{L}*`],
  [
    "water",
    String.raw`(?:przy[łl][ąa]cz\p{L}*|zaw[óo]r\p{L}*|pod[łl][ąa]czeni\p{L}*)\s+(?:do\s+)?wod\p{L}*|(?<!\p{L})wod[aęy](?!\p{L})`,
  ],
  ["waste", String.raw`kanaliz\p{L}*|odp[łl]yw\p{L}*`],
  [
    "gas",
    String.raw`(?:zaw[óo]r\p{L}*|kur\p{L}*|przy[łl][ąa]cz\p{L}*)\s+(?:od\s+)?gaz\p{L}*|(?<!\p{L}|na\s)gaz(?!\p{L})`,
  ],
  ["riser", String.raw`(?<!\p{L})pion(?:\s+gaz\p{L}*)?(?!\p{L})(?!\s+[śs]cian)`],
  ["pipe", String.raw`(?<!\p{L})rur\p{L}*`],
  ["radiator", String.raw`grzejnik\p{L}*|kaloryfer\p{L}*`],
  ["vent", String.raw`krat\p{L}*(?:\s+wentyl\p{L}*)?|(?<!krat\p{L}*\s)wentylac\p{L}*`],
  ["hood", String.raw`wylot\p{L}*(?:\s+(?:z\s+|od\s+)?okap\p{L}*)?`],
];
const KEYWORD = new RegExp(KINDS.map(([kind, source]) => `(?<${kind}>${source})`).join("|"), "giu");

const NUMBER = String.raw`(\d+(?:[.,]\d+)?)\s*(mm|cm|centymetr\p{L}*|m(?!\p{L})|metr\p{L}*)?`;
const toMm = (value: string, unit: string | undefined) => {
  const n = Number(value.replace(",", "."));
  if (!unit || /^mm/i.test(unit)) return Math.round(n);
  return Math.round(/^c/i.test(unit) ? n * 10 : n * 1000);
};

/** Dalszy człon "…, szerokość 1000", "…, wysokość 600" po przecinku. */
const DIMENSION_TAIL =
  /^,\s*((?:o\s+)?(?:szeroko|wysoko|g[łl][ęe]boko)\p{L}*\s+(?:o\s+)?\d+(?:[.,]\d+)?\s*(?:mm|cm)?)/iu;

/** Punkty na ścianie (położenie i wysokość od podłogi, bez wymiarów). */
const POINTS = new Set<InstallationKind>([
  "water",
  "waste",
  "socket",
  "socket400",
  "switch",
  "gas",
]);
/** ", wysokość 60" / ", na wysokości 600" po przecinku. */
const POINT_HEIGHT_TAIL =
  /^,\s*(?:na\s+)?wysoko\p{L}*\s+(\d+(?:[.,]\d+)?\s*(?:mm|cm|m(?!\p{L}))?)/iu;

/** Fragment zdania należący do elementu: do przecinka, kropki, "dalej" albo kolejnej instalacji. */
const CLAUSE_END = /[,.;]|\s(?:dalej|potem|następnie|oraz|a\s+obok)\s/iu;

/** Ściana bez słowa "ściana": "Na B", "na A" — tylko wielka litera. */
const SHORT_WALL = /(?<!\p{L})[Nn]a\s+([A-D])(?![\p{L}\d])/gu;

export function spokenInstallations(text: string): SpokenInstallation[] {
  const matches = [...text.matchAll(KEYWORD)];
  const clauseOf = (i: number): string => {
    const match = matches[i]!;
    const after = match.index! + match[0].length;
    const nextKeyword = matches[i + 1]?.index ?? text.length;
    const between = text.slice(after, nextKeyword);
    // "Woda i kanalizacja na 1500 od lewej": obie instalacje dzielą opis położenia.
    if (i + 1 < matches.length && /^\s*(?:i|oraz|,)\s*$/iu.test(between)) return clauseOf(i + 1);
    const end = between.search(CLAUSE_END);
    let own = end >= 0 ? between.slice(0, end) : between;
    // "Grzejnik na 400 od lewej, szerokość 1000, wysokość 600": wymiary po przecinkach to wciąż
    // ten grzejnik (inaczej 600 zostaje u modelu jako wysokość zawieszenia).
    if (end >= 0 && match.groups?.["radiator"] !== undefined) {
      let tail = between.slice(end);
      for (
        let part = tail.match(DIMENSION_TAIL);
        part;
        tail = tail.slice(part[0].length), part = tail.match(DIMENSION_TAIL)
      )
        own += `; ${part[1]}`; // średnik: "1000; wysokość 600" to nie "1000 wysokości"
    }
    // "Woda zimna i ciepła na 90 i 110 od lewej, wysokość 60": wysokość po przecinku to wciąż
    // wysokość tych punktów (od podłogi), gdy w ich części zdania jej nie było.
    if (end >= 0 && POINTS.has(INSTALLATION_KINDS.find((k) => match.groups?.[k] !== undefined)!)) {
      const tail = between.slice(end).match(POINT_HEIGHT_TAIL);
      if (tail && !/wysoko/iu.test(own)) own += `; na wysokości ${tail[1]}`;
    }
    // Napięcie to nie wymiar ("gniazdko 230 V").
    return own.replace(/\d+\s*V(?!\p{L})/giu, " ");
  };
  return matches.flatMap((match, i) => {
    const kind = INSTALLATION_KINDS.find((k) => match.groups?.[k] !== undefined)!;
    const start = match.index!;
    const clause = clauseOf(i);

    const sentenceStart = Math.max(
      text.lastIndexOf(".", start),
      text.lastIndexOf("!", start),
      text.lastIndexOf("?", start),
    );
    const sentence = text.slice(sentenceStart + 1, start);
    // "Na ścianie B" albo krótko "Na B" (wielka litera — nie spójnik "na a").
    const walls = [
      ...sentence.matchAll(/[śs]cian\p{L}*\s+([A-D])(?!\p{L})/giu),
      ...sentence.matchAll(SHORT_WALL),
    ].sort((a, b) => a.index! - b.index!);
    // Ściana podana po nazwie punktu ("włącznik na ścianie B na 300") ma pierwszeństwo przed
    // ścianą wymienioną wcześniej w zdaniu ("woda na ścianie A …, włącznik na ścianie B …").
    const ownWall =
      clause.match(/(?:na|przy|w)\s+[śs]cian\p{L}*\s+([A-D])(?!\p{L})/iu)?.[1] ??
      [...clause.matchAll(SHORT_WALL)][0]?.[1];
    // Tylko ta część zdania, która należy do elementu ("w rogu pion", nie "w rogu pion, gniazdko").
    const lead = text.slice(Math.max(sentenceStart + 1, start - 20), start);
    const before = lead.slice(lead.search(/[^,;]*$/));

    let alongMm: number | null = null;
    let heightMm: number | null = null;
    let sizeMm: [number, number] | null = null;
    let bareMm: number | null = null;
    const pair = clause.match(new RegExp(`${NUMBER}\\s+na\\s+${NUMBER}`, "iu"));
    if (pair) sizeMm = [toMm(pair[1]!, pair[2]), toMm(pair[3]!, pair[4])];
    const rest = pair ? clause.replace(pair[0], " ") : clause;
    // Kilka punktów jednego rodzaju: "dwa gniazdka na 1500 i 2100 od lewej" — każdy osobno.
    const list = rest.match(
      /(?:(?<!\p{L})(?:na|od)\s+)?(\d+)((?:\s*(?:i|oraz)\s*\d+)+)\s*(?:mm\s+)?od\s+(?:lew|rog|naro[żz]|kraw|ko[ńn]c|pocz|[śs]cian)/iu,
    );
    const alongs = list ? [list[1]!, ...list[2]!.match(/\d+/g)!].map(Number) : [];
    // Odległość od lewej: "od N", "od lewego końca N", "N od lewej / od rogu / od końca ściany".
    const along =
      list ??
      rest.match(
        new RegExp(
          `(?<!\\p{L})od\\s+(?:lew\\p{L}*\\s+(?:ko[ńn]ca\\s+)?|rog\\p{L}*\\s+|naro[żz]nik\\p{L}*\\s+)?${NUMBER}`,
          "iu",
        ),
      ) ??
      rest.match(
        new RegExp(`${NUMBER}\\s+od\\s+(?:lew|rog|naro[żz]|kraw|ko[ńn]c|pocz|[śs]cian)`, "iu"),
      );
    if (along) alongMm = list ? alongs[0]! : toMm(along[1]!, along[2]);
    // Wysokość: "na N", "na wysokości N" — ale nie liczba, która jest odległością od lewej
    // ("na 1500 od lewego końca i na wysokości 2300": 1500 to X, 2300 to Z).
    const alongRange = along ? [along.index!, along.index! + along[0].length] : null;
    const height = [
      ...rest.matchAll(new RegExp(`(?<!\\p{L})na\\s+(?:wysoko\\p{L}*\\s+)?${NUMBER}`, "giu")),
    ].find(
      (hit) =>
        !alongRange || hit.index! + hit[0].length <= alongRange[0]! || hit.index! >= alongRange[1]!,
    );
    if (height) heightMm = toMm(height[1]!, height[2]);
    if (!pair) {
      const used = [height?.[0], along?.[0]].reduce<string>(
        (s, part) => (part ? s.replace(part, " ") : s),
        rest,
      );
      const bare = used.match(new RegExp(`(?<![\\d.,])${NUMBER}`, "iu"));
      if (bare) bareMm = toMm(bare[1]!, bare[2]);
    }
    // Wymiar nazwany słowem: "1000 szerokości i 120 głębokości", "wysokość 600".
    const named = (word: string): number | null => {
      const found =
        clause.match(new RegExp(String.raw`${NUMBER}\s+${word}`, "iu")) ??
        clause.match(new RegExp(String.raw`${word}\s+(?:o\s+)?${NUMBER}`, "iu"));
      return found ? toMm(found[1]!, found[2]) : null;
    };
    const near = clause + " " + before;
    const entry: SpokenInstallation = {
      kind,
      wallId: ownWall
        ? ownWall.toUpperCase()
        : walls.length
          ? walls[walls.length - 1]![1]!.toUpperCase()
          : null,
      alongMm,
      heightMm,
      sizeMm,
      bareMm,
      widthWordMm: named(String.raw`szeroko\p{L}*`),
      depthWordMm: named(String.raw`g[łl][ęe]boko\p{L}*`),
      heightWordMm: named(String.raw`(?<!na\s)wysoko\p{L}*`),
      corner: /(?:w|przy)\s+(?:lewym\s+)?(?:rogu|naro[żz]niku)/iu.test(near),
      cornerRight: /(?:w|przy)\s+praw(?:ym|ego)\s+(?:rogu|naro[żz]niku)/iu.test(near),
      afterDoor:
        /za\s+drzwiami/iu.test(clause) ||
        /(?:obok|przy|ko[łl]o)\s+drzwi(?:ach)?(?!\p{L})/iu.test(near),
      nearCeiling: /(?:przy|pod)\s+sufi/iu.test(clause),
      nearFloor: /(?:przy|nad)\s+pod[łl]og/iu.test(clause),
      gas: kind === "riser" && /gaz/iu.test(match[0]),
    };
    return alongs.length > 1 ? alongs.map((alongMm) => ({ ...entry, alongMm })) : [entry];
  });
}

/** Okna i drzwi z szerokością ("okno 1200 na środku", "drzwi 800 od 0") wprost z nagrania. */
export interface SpokenOpening {
  kind: "window" | "door";
  wallId: string | null;
  widthMm: number;
  alongMm: number | null;
  centered: boolean;
}

const ORDINAL = String.raw`(?<!\p{L})(?:pierwsze|drugie|trzecie|czwarte)(?!\p{L})`;

/**
 * "Dwa okna: pierwsze na 500 od lewej, szerokość 900, drugie na 2600 od lewej, szerokość 1200":
 * okna wyliczone po kolei — każde ma szerokość i położenie we własnym odcinku zdania.
 */
function listedOpenings(text: string): SpokenOpening[] {
  const result: SpokenOpening[] = [];
  for (const sentence of text.split(/[.;!?](?:\s|$)/u)) {
    const head = sentence.match(/(?<!\p{L})(?:dwa|trzy|cztery|[2-4])\s+(okna|drzwi)(?!\p{L})/iu);
    if (!head) continue;
    const before = sentence.slice(0, head.index);
    const wall = [
      ...before.matchAll(/(?:[śs]cian\p{L}*|(?<!\p{L})na)\s+([A-D])(?![\p{L}\d])/gu),
    ].at(-1)?.[1];
    const rest = sentence.slice(head.index! + head[0].length);
    const parts = rest
      .split(new RegExp(`(?=${ORDINAL})`, "iu"))
      .filter((part) => new RegExp(`^${ORDINAL}`, "iu").test(part));
    for (const part of parts) {
      const width = part.match(new RegExp(String.raw`szeroko\p{L}*\s+(?:o\s+)?${NUMBER}`, "iu"));
      if (!width) continue;
      const along = part.match(
        new RegExp(String.raw`(?<!\p{L})(?:na|od)\s+${NUMBER}\s+od\s+lew\p{L}*`, "iu"),
      );
      result.push({
        kind: /^drzwi/iu.test(head[1]!) ? "door" : "window",
        wallId: wall ?? null,
        widthMm: toMm(width[1]!, width[2]),
        alongMm: along ? toMm(along[1]!, along[2]) : null,
        centered: /na\s+[śs]rodku/iu.test(part),
      });
    }
  }
  return result;
}

/** Położenie okna lub drzwi z nagrania, gdy model je zgubił (ta sama ściana i szerokość). */
export function withSpokenOpeningPlaces<T extends Record<string, unknown> & { kind: string }>(
  model: T[],
  transcript: string,
): T[] {
  const said = spokenOpenings(transcript).filter((s) => s.alongMm !== null);
  if (!said.length) return model;
  const used = new Set<number>();
  // "Na środku" od modelu, którego w zdaniu nie było, nie blokuje położenia podanego w zdaniu.
  const centeredSaid = /na\s+[śs]rodku/iu.test(transcript);
  return model.map((o) => {
    if (o["alongMm"] != null || (o["centered"] === true && centeredSaid)) return o;
    const k = said.findIndex(
      (s, j) =>
        !used.has(j) &&
        s.kind === o.kind &&
        s.widthMm === o["widthMm"] &&
        (!s.wallId || !o["wallId"] || s.wallId === o["wallId"]),
    );
    if (k < 0) return o;
    used.add(k);
    return {
      ...o,
      alongMm: said[k]!.alongMm,
      ...(o["centered"] === true ? { centered: false } : {}),
    };
  });
}

export function spokenOpenings(text: string): SpokenOpening[] {
  return [...namedOpenings(text), ...listedOpenings(text)];
}

function namedOpenings(text: string): SpokenOpening[] {
  // "dół okna 900", "parapet okna 900", "wysokość okna 1400" to wymiary okna, nie nowe okno:
  // rzeczownik po słowie wymiarowym pomijamy ("szerokość okna 1200" zostaje — to szerokość).
  const dimensionWord = String.raw`(?<!(?:d[óo][łl]|d[óo][łl]u|g[óo]r[aey]|wysoko\p{L}*|parapet\p{L}*|kraw[ęe]d\p{L}*|[śs]rod\p{L}*|odleg[łl]o\p{L}*|poziom\p{L}*)\s+)`;
  const pattern = new RegExp(
    String.raw`${dimensionWord}(?<!\p{L})(okn[oa]|drzwi)(?:\s+balkonow\p{L}*)?\s+(?:o\s+)?(?:szeroko\p{L}*\s+)?${NUMBER}`,
    "giu",
  );
  return [...text.matchAll(pattern)].map((match) => {
    const start = match.index!;
    let clause = text.slice(start + match[0].length);
    const end = clause.search(CLAUSE_END);
    if (end >= 0) clause = clause.slice(0, end);
    const sentenceStart = Math.max(
      text.lastIndexOf(".", start),
      text.lastIndexOf("!", start),
      text.lastIndexOf("?", start),
    );
    const walls = [
      ...text.slice(sentenceStart + 1, start).matchAll(/[śs]cian\p{L}*\s+([A-D])(?!\p{L})/giu),
    ];
    const ownWall = clause.match(/(?:na|w)\s+[śs]cian\p{L}*\s+([A-D])(?!\p{L})/iu)?.[1];
    // "od 1350", "od lewej 1350", "na 1350 od lewej" albo zaraz po przecinku: "okno 1200, 900 od lewej".
    const along =
      clause.match(new RegExp(String.raw`(?<!\p{L})od\s+(?:lew\p{L}*\s+)?${NUMBER}`, "iu")) ??
      clause.match(new RegExp(String.raw`(?<!\p{L})na\s+${NUMBER}\s+od\s+lew\p{L}*`, "iu")) ??
      text
        .slice(start + match[0].length)
        .match(new RegExp(String.raw`^\s*,\s*${NUMBER}\s+od\s+lew\p{L}*`, "iu")) ??
      // "drzwi 900, od lewej 400" / "okno 1200, od 900": przecinek przed samym położeniem.
      text
        .slice(start + match[0].length)
        .match(new RegExp(String.raw`^\s*,\s*od\s+(?:lew\p{L}*\s+)?${NUMBER}`, "iu"));
    return {
      kind: /^drzwi/iu.test(match[1]!) ? "door" : "window",
      wallId: ownWall
        ? ownWall.toUpperCase()
        : walls.length
          ? walls[walls.length - 1]![1]!.toUpperCase()
          : null,
      widthMm: toMm(match[2]!, match[3]),
      alongMm: along ? toMm(along[1]!, along[2]) : null,
      centered: /na\s+[śs]rodku/iu.test(clause),
    };
  });
}

type RawOpening = Record<string, string | number | boolean | null> & { kind: "window" | "door" };

/** Okno lub drzwi z nagrania, których model nie zwrócił, trafiają do zmian układu. */
export function withSpokenOpenings(model: RawOpening[], transcript: string): RawOpening[] {
  const result = [...model];
  const used = new Set<number>();
  for (const said of spokenOpenings(transcript)) {
    const index = result.findIndex(
      (o, i) =>
        !used.has(i) &&
        o.kind === said.kind &&
        (!said.wallId || !o["wallId"] || o["wallId"] === said.wallId) &&
        o["widthMm"] === said.widthMm,
    );
    if (index >= 0) {
      used.add(index);
      continue;
    }
    result.push({
      kind: said.kind,
      wallId: said.wallId,
      widthMm: said.widthMm,
      alongMm: said.alongMm,
      heightMm: null,
      bottomMm: null,
      ...(said.centered && said.alongMm === null ? { centered: true } : {}),
    });
    used.add(result.length - 1);
  }
  return result;
}

type RawInstallation = Record<string, string | number | boolean | null> & { kind: string };

/**
 * Uzgadnia instalacje modelu z nagraniem: każda wymieniona instalacja jest na liście i ma
 * właściwy rodzaj, "na N" to wysokość (nie odległość od lewej), "w rogu pion 250 na 250" to
 * prostokątny pion w narożniku. Elementy modelu, których nagranie nie opisuje, zostają bez zmian.
 */
export function reconcileInstallations(
  model: RawInstallation[],
  transcript: string,
): RawInstallation[] {
  const spoken = spokenInstallations(transcript);
  if (!spoken.length) return model;
  const result = model.map((item) => ({ ...item }));
  const used = new Set<number>();
  const spokenKinds = new Set(spoken.map((s) => s.kind));
  for (const said of spoken) {
    const sameWall = (item: RawInstallation) =>
      !said.wallId || !item["wallId"] || item["wallId"] === said.wallId;
    let index = result.findIndex(
      (item, i) => !used.has(i) && item.kind === said.kind && sameWall(item),
    );
    // Ten sam rodzaj na innej ścianie bierzemy tylko wtedy, gdy nagranie nie stawia takiej
    // instalacji na tamtej ścianie (gniazdko z B nie może stać się drugim gniazdkiem z A).
    if (index < 0)
      index = result.findIndex(
        (item, i) =>
          !used.has(i) &&
          item.kind === said.kind &&
          !spoken.some((other) => other.kind === said.kind && other.wallId === item["wallId"]),
      );
    if (index >= 0 && said.wallId) result[index]!["wallId"] = said.wallId;
    // Model zamienił rodzaj (np. zawór gazu → rura): bierzemy element, którego nikt nie wymienił.
    if (index < 0)
      index = result.findIndex(
        (item, i) =>
          !used.has(i) && !spokenKinds.has(item.kind as InstallationKind) && sameWall(item),
      );
    if (index < 0) {
      result.push({ kind: said.kind, wallId: said.wallId, alongMm: null, heightMm: null });
      index = result.length - 1;
    }
    used.add(index);
    const item = result[index]!;
    if (item.kind !== said.kind) {
      item.kind = said.kind;
      item["toAlongMm"] = null;
      item["toHeightMm"] = null;
    }
    if (!item["wallId"] && said.wallId) item["wallId"] = said.wallId;
    apply(item, said);
  }
  return result;
}

function apply(item: RawInstallation, said: SpokenInstallation) {
  const box =
    said.kind === "riser" ||
    said.kind === "radiator" ||
    said.kind === "vent" ||
    said.kind === "hood";
  if (said.heightMm !== null && said.kind !== "riser") {
    // "Włącznik na 1050": model wpisuje 1050 jako odległość od lewej.
    if (said.alongMm === null && item["alongMm"] === said.heightMm) item["alongMm"] = null;
    item["heightMm"] = said.heightMm;
  }
  if (said.alongMm !== null) item["alongMm"] = said.alongMm;
  if (said.corner && said.alongMm === null) item["alongMm"] = 0;
  if (said.cornerRight && said.alongMm === null) {
    item["alongMm"] = null;
    item["atEnd"] = true;
  }
  if (said.afterDoor && said.alongMm === null) {
    item["afterDoor"] = true;
    if (!said.corner) item["alongMm"] = null;
  }
  if (said.nearCeiling) item["nearCeiling"] = true;
  if (said.nearFloor) item["nearFloor"] = true;
  if (said.kind === "riser") {
    // "Pion gazowy" zostaje instalacją gazową (nazwa, uwagi audytu), z geometrią pionu.
    if (said.gas) item["gas"] = true;
    // Pion zawsze od podłogi do sufitu; "250 na 250" to obudowa, nie wysokość ani średnica.
    item["heightMm"] = null;
    item["sizeHeightMm"] = null;
    if (said.sizeMm) {
      item["widthMm"] = said.sizeMm[0];
      item["protrudeMm"] = said.sizeMm[1];
      item["diameterMm"] = null;
    }
  } else if (box && (said.widthWordMm !== null || said.depthWordMm !== null)) {
    // "Grzejnik 1000 szerokości i 120 głębokości": 120 to odstanie, nie wysokość listwy.
    if (said.widthWordMm !== null) item["widthMm"] = said.widthWordMm;
    if (said.depthWordMm !== null) {
      item["protrudeMm"] = said.depthWordMm;
      for (const key of ["heightMm", "sizeHeightMm"])
        if (item[key] === said.depthWordMm && said.heightWordMm !== said.depthWordMm)
          item[key] = null;
    }
    if (said.heightWordMm !== null) {
      item["sizeHeightMm"] = said.heightWordMm;
      // "Wysokość 600" to wymiar grzejnika — model wpisał ją jako wysokość zawieszenia.
      if (said.heightMm === null && item["heightMm"] === said.heightWordMm) item["heightMm"] = null;
    }
  } else if (box && said.sizeMm) {
    item["widthMm"] = said.sizeMm[0];
    item["sizeHeightMm"] = said.sizeMm[1];
  } else if (box && said.bareMm !== null && item["widthMm"] == null) {
    item["widthMm"] = said.bareMm;
  }
}
