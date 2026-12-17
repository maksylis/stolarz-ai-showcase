/**
 * Odległości powiedziane w zdaniu: "500 od lewej", "od prawej 50 cm", "od okna 300", "od rogu
 * 1,5 m". Jeden odczyt dla mebli, instalacji, okien i drzwi — model bywa, że gubi położenie, liczy
 * "od prawej" od lewej albo "od okna" od narożnika, więc liczy je aplikacja, wprost ze zdania.
 */
import type { LayoutPatch } from "./layout-voice";

export type DistanceRef = "left" | "right" | "window" | "door";

export interface SpokenDistance {
  mm: number;
  ref: DistanceRef;
  /** Od okna / drzwi: strona powiedziana w zdaniu ("w prawo", "z lewej", "za", "przed"). */
  side: "left" | "right" | null;
  /** Miejsce frazy w tekście. */
  start: number;
  end: number;
}

const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
const UNIT = String.raw`(?:\s*(mm|cm|m(?!\p{L})|milimetr\p{L}*|centymetr\p{L}*|metr\p{L}*))?`;
/** "Od lewej (strony)", "od prawego rogu", "od rogu", "od okna", "od drzwi". */
const REF = String.raw`od\s+(?:(lew\p{L}*|praw\p{L}*)(?:\s+(?:strony|rogu|naro[żz]nika|ko[ńn]ca|kraw[ęe]dzi|[śs]ciany))?|(rogu|naro[żz]nika|pocz[ąa]tku)|(okna)|(drzwi)|(?:kraw[ęe]dzi\s+|boku\s+)(okna|drzwi))(?!\p{L})`;
/** Liczba nie należy do listy ("1500 i 2100", "od lewej 600, 800") ani do wymiaru ("600 wysokości"). */
const NOT_LIST = String.raw`(?![\d]|[.,]\d|\s*(?:,|i\s|oraz\s)\s*\d|\s*(?:pod\s+zlew|szeroko|wysoko|g[łl][ęe]boko))`;

/**
 * Najpierw "od lewej 500": w "okno 1200 od lewej 1800" liczbą od lewej jest 1800, a 1200 to
 * szerokość — dlatego "500 od lewej" nie liczy się, gdy zaraz po "od lewej" stoi inna liczba.
 */
const PATTERNS = [
  new RegExp(
    String.raw`(?<!\p{L})${REF}\s+(?:o\s+|jakie[śs]\s+)?(?<number>${NUMBER})(?<unit>${UNIT})${NOT_LIST}`,
    "giu",
  ),
  new RegExp(
    String.raw`(?<![\d.,]|\d\s*(?:i|oraz)\s*)(?<number>${NUMBER})(?<unit>${UNIT})\s+${REF}(?!\s+(?:o\s+)?\d)`,
    "giu",
  ),
];

const toMm = (value: string, unit: string | undefined) => {
  const n = Number(value.replace(",", "."));
  const u = (unit ?? "").trim().toLocaleLowerCase("pl");
  if (u.startsWith("c")) return Math.round(n * 10);
  if (u === "m" || u.startsWith("metr")) return Math.round(n * 1000);
  // "2,6" bez jednostki to metry (jak przy długości ściany).
  return Math.round(!u && /[.,]/.test(value) && n < 20 ? n * 1000 : n);
};

const SIDE_RIGHT = /(?:w\s+prawo|z\s+prawej|po\s+prawej|za\s+(?:oknem|drzwiami))/iu;
const SIDE_LEFT = /(?:w\s+lewo|z\s+lewej|po\s+lewej|przed\s+(?:oknem|drzwiami))/iu;

/**
 * "Wysokość od lewej 2600, od prawej 2200" to wysokości po obu stronach skosu, nie odległości:
 * słowo "wysokość" tuż przed (także przez ", od prawej …") albo "… wysokości" zaraz po liczbie.
 */
function isHeight(text: string, start: number, end: number): boolean {
  if (/^\s*wysoko[śs]ci/iu.test(text.slice(end))) return true;
  const sentence = text
    .slice(0, start)
    .split(/[.;!?](?=\s)/u)
    .pop()!;
  const chain =
    /wysoko\p{L}*(?:\s+(?:[śs]cian\p{L}*|pomieszczenia|wn[ęe]ki))?\s*:?\s*(?:od\s+(?:lew|praw)\p{L}*\s+(?:strony\s+)?\d+(?:[.,]\d+)?\s*(?:mm|cm|m)?\s*(?:(?:,|i|a|oraz)\s*)*)*$/iu;
  return chain.test(sentence);
}

export function spokenDistances(text: string): SpokenDistance[] {
  const found: SpokenDistance[] = [];
  for (const pattern of PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (found.some((other) => start < other.end && other.start < end)) continue;
      if (isHeight(text, start, end)) continue;
      const words = match[0].toLocaleLowerCase("pl");
      const ref: DistanceRef = /od\s+(?:\p{L}+\s+)?okna/u.test(words)
        ? "window"
        : /od\s+(?:\p{L}+\s+)?drzwi/u.test(words)
          ? "door"
          : /od\s+praw/u.test(words)
            ? "right"
            : "left";
      // Strona przy "od okna": w tym samym członie zdania.
      const clause =
        text.slice(0, start).split(/[.;,]/u).pop()! +
        match[0] +
        text.slice(end).split(/[.;,]/u)[0]!;
      const side =
        ref !== "window" && ref !== "door"
          ? null
          : SIDE_RIGHT.test(clause)
            ? ("right" as const)
            : SIDE_LEFT.test(clause)
              ? ("left" as const)
              : null;
      found.push({
        mm: toMm(match.groups!["number"]!, match.groups!["unit"]),
        ref,
        side,
        start,
        end,
      });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

type Anchor = { at: number; word: string; kind: string | null; joined: boolean };

/** Słowa, do których może należeć odległość. kind — rodzaj instalacji lub otworu; null — mebel. */
const ANCHORS: Array<[RegExp, string | null]> = [
  [/^gniazd/u, "socket"],
  [/^w[łl][ąa]cznik/u, "switch"],
  [/^wod[ay]/u, "water"],
  [/^(?:odp[łl]yw|kanaliz)/u, "waste"],
  [/^gaz(?:u|$)/u, "gas"],
  [/^grzejnik|^kaloryfer/u, "radiator"],
  [/^kratk/u, "vent"],
  [/^pion/u, "riser"],
  [/^rur/u, "pipe"],
  [/^okn/u, "window"],
  [/^drzwi/u, "door"],
  [/^(?:skos|[śs]ciank|parapet|przy[łl][ąa]cz|punkt|wysp|blend)/u, "other"],
  [
    /^(?:szaf|s[łl]up|komod|rega|biurk|konten|p[óo][łl]k|witryn|kredens|wiesz|[łl]awk|zlew|zmywar|p[łl]yt|piekar|lod[óo]w|doln|naro[żz]n|zabudow|toalet|szuflad|mebel|szafk)/u,
    null,
  ],
];

function anchorsIn(sentence: string, offset: number, distances: SpokenDistance[]): Anchor[] {
  const result: Anchor[] = [];
  for (const match of sentence.matchAll(/\p{L}+/gu)) {
    const at = offset + match.index;
    // "Od okna 300": okno jest tu punktem odniesienia, nie rzeczą, którą ustawiamy.
    if (distances.some((d) => at >= d.start && at < d.end)) continue;
    const word = match[0].toLocaleLowerCase("pl");
    const hit = ANCHORS.find(([pattern]) => pattern.test(word));
    if (!hit) continue;
    // "Drzwi przesuwne" przy szafie to nie otwór.
    const after = sentence.slice(match.index + match[0].length);
    if (hit[1] === "other" && /(?<!\p{L})pod\s+$/iu.test(sentence.slice(0, match.index))) continue;
    if (hit[1] === "door" && /^\s+(?:przesuw|szklan|z\s+lustr)/iu.test(after)) continue;
    const before = sentence.slice(0, match.index);
    result.push({
      at,
      word,
      kind: hit[1],
      joined: /(?:(?<!\p{L})(?:i|oraz)\s+)$/iu.test(before),
    });
  }
  return result;
}

type Placed = { wallId?: unknown };

export interface SpokenPosition {
  anchor: Anchor;
  /** Który z kolei element tego rodzaju (albo mebel o tym słowie) w całym zdaniu. */
  nth: number;
  /** Ile razy to słowo padło w zdaniu. */
  mentions: number;
  wallId: string | null;
  distance: SpokenDistance;
}

/** Każda odległość z nagrania przy rzeczy, o której mówi: poprzedniej w zdaniu, inaczej następnej. */
export function spokenPositions(text: string): SpokenPosition[] {
  const distances = spokenDistances(text);
  if (!distances.length) return [];
  const result: Array<Omit<SpokenPosition, "mentions">> = [];
  const seen = new Map<string, number>();
  let offset = 0;
  let wall: string | null = null;
  for (const sentence of text.split(/(?<=[.;!?])(?=\s)/u)) {
    const anchors = anchorsIn(sentence, offset, distances);
    const walls = [
      ...sentence.matchAll(/(?:[śs]cian\p{L}*|(?<!\p{L})[Nn]a)\s+([A-D])(?![\p{L}\d])/gu),
    ];
    const numbered = anchors.map((anchor) => {
      const key = anchor.kind ?? anchor.word.slice(0, 4);
      const nth = seen.get(key) ?? 0;
      seen.set(key, nth + 1);
      return { anchor, nth };
    });
    for (const distance of distances.filter(
      (d) => d.start >= offset && d.start < offset + sentence.length,
    )) {
      const before = numbered.filter((n) => n.anchor.at < distance.start);
      const target = before.at(-1) ?? numbered.find((n) => n.anchor.at >= distance.end);
      if (!target) continue;
      const said = walls.filter((m) => offset + m.index < distance.start).at(-1)?.[1];
      const wallId = said ?? walls[0]?.[1] ?? wall;
      result.push({ ...target, wallId, distance });
      // "Woda i kanalizacja na A 1000 od lewej": obie w tym samym miejscu.
      const index = numbered.indexOf(target);
      if (target.anchor.joined && index > 0)
        result.push({ ...numbered[index - 1]!, wallId, distance });
    }
    wall = walls.at(-1)?.[1] ?? wall;
    offset += sentence.length;
  }
  return result.map((position) => ({
    ...position,
    mentions: seen.get(position.anchor.kind ?? position.anchor.word.slice(0, 4)) ?? 0,
  }));
}

const stems = (label: string) =>
  (label.toLocaleLowerCase("pl").match(/\p{L}{3,}/gu) ?? []).map((word) => word.slice(0, 4));

const SOCKETS = new Set(["socket", "socket400"]);
const sameKind = (spoken: string, kind: string) =>
  spoken === kind || (spoken === "socket" && SOCKETS.has(kind));

type Openings = Array<{ kind: string; wallId: string; alongMm: number; widthMm: number }>;

/** Lewy bok elementu o szerokości `width` w odległości podanej w zdaniu; null — nie da się. */
function resolveAlong(
  distance: SpokenDistance,
  width: number,
  wallMm: number | null,
  openings: Openings,
  wallId: string,
): { alongMm: number; assumedSide: boolean } | null {
  const { mm, ref } = distance;
  if (ref === "left") return { alongMm: mm, assumedSide: false };
  if (ref === "right") {
    const along = wallMm === null ? null : wallMm - mm - width;
    return along === null || along < 0 ? null : { alongMm: along, assumedSide: false };
  }
  const opening = openings.find((o) => o.kind === ref && o.wallId === wallId);
  if (!opening) return null;
  const right = opening.alongMm + opening.widthMm + mm;
  const left = opening.alongMm - mm - width;
  const fitsRight = wallMm === null || right + width <= wallMm;
  const side = distance.side ?? (fitsRight ? "right" : "left");
  const along = side === "right" ? right : left;
  return along < 0 ? null : { alongMm: along, assumedSide: distance.side === null };
}

/**
 * Położenia ze zdania wpisane do zmian układu: meble, instalacje, okna i drzwi. Zdanie ma
 * pierwszeństwo przed liczbą od modelu.
 */
export function withSpokenDistances(
  patch: LayoutPatch,
  spoken: string,
  saved: { walls: Array<{ id: string; lengthMm: number }>; openings: Openings },
): LayoutPatch {
  const positions = spokenPositions(spoken);
  if (!positions.length) return patch;
  const lengthOf = (id: string) =>
    patch.walls.find((w) => w.id === id)?.lengthMm ??
    saved.walls.find((w) => w.id === id)?.lengthMm ??
    null;

  // n-ty element danego rodzaju na liście zmian, w kolejności wypowiadania.
  const pick = <T extends object>(
    list: T[],
    matches: (item: T) => boolean,
    position: SpokenPosition,
  ) => {
    const all = list.filter(matches);
    if (all.length === 1) return all[0];
    const here = all.filter(
      (item) => !position.wallId || (item as Placed).wallId === position.wallId,
    );
    if (here.length === 1) return here[0];
    return position.mentions >= all.length ? all[position.nth] : undefined;
  };

  const openings = patch.openings.map((o) => ({ ...o }));
  const installations = patch.installations.map((i) => ({ ...i }));
  const placements = patch.placements.map((p) => ({ ...p }));
  const known = (): Openings => [
    ...openings.flatMap((o) =>
      typeof o["alongMm"] === "number" && typeof o["widthMm"] === "number" && o["wallId"]
        ? [
            {
              kind: o.kind,
              wallId: String(o["wallId"]),
              alongMm: o["alongMm"],
              widthMm: o["widthMm"],
            },
          ]
        : [],
    ),
    ...saved.openings,
  ];
  // Najpierw odległości od ścian, potem od okien i drzwi (te muszą już stać).
  const ordered = [...positions].sort(
    (a, b) =>
      Number(a.distance.ref === "window" || a.distance.ref === "door") -
      Number(b.distance.ref === "window" || b.distance.ref === "door"),
  );
  const perAnchor = new Map<Anchor, Set<number>>();
  for (const { anchor, distance } of positions)
    perAnchor.set(anchor, (perAnchor.get(anchor) ?? new Set()).add(distance.start));
  for (const position of ordered) {
    const { anchor, distance } = position;
    if (perAnchor.get(anchor)!.size > 1) continue;
    if (anchor.kind === "window" || anchor.kind === "door") {
      const target = pick(openings, (o) => o.kind === anchor.kind, position);
      if (!target) continue;
      const wallId = String(target["wallId"] ?? position.wallId ?? "");
      const width = typeof target["widthMm"] === "number" ? target["widthMm"] : 0;
      const at = resolveAlong(distance, width, lengthOf(wallId), known(), wallId);
      if (!at) continue;
      target["alongMm"] = at.alongMm;
      target["centered"] = null;
      if (at.assumedSide) target["estimated"] = true;
    } else if (anchor.kind) {
      const target = pick(installations, (i) => sameKind(anchor.kind!, i.kind), position);
      if (!target) continue;
      const wallId = String(target["wallId"] ?? position.wallId ?? "");
      const at = resolveAlong(distance, 0, lengthOf(wallId), known(), wallId);
      if (!at) continue;
      target["alongMm"] = at.alongMm;
      delete target["afterDoor"];
      delete target["atEnd"];
      if (at.assumedSide) target["estimated"] = true;
    } else {
      const stem = anchor.word.slice(0, 4);
      const target = pick(placements, (p) => stems(p.label).includes(stem), position);
      if (!target || target.wallId === "island" || target.widthMm == null) continue;
      const at = resolveAlong(
        distance,
        target.widthMm,
        lengthOf(target.wallId),
        known(),
        target.wallId,
      );
      if (!at) continue;
      target.alongMm = at.alongMm;
      if (at.assumedSide) target.sideAssumedFrom = distance.ref === "door" ? "drzwi" : "okna";
    }
  }
  return { ...patch, openings, installations, placements };
}
