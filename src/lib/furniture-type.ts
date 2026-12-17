/** Rodzaj mebla rozpoznany z nazwy — jedno źródło dla brył, głębokości domyślnych i ikon. */
export type FurnitureType =
  | "kitchen-base"
  | "kitchen-tall"
  | "upper"
  | "wardrobe"
  | "slope-wardrobe"
  | "built-in"
  | "dresser"
  | "tv"
  | "display"
  | "shelving"
  | "cabinet"
  | "hallway"
  | "desk"
  | "mirror"
  | "other";

export interface FurnitureSpec {
  type: FurnitureType;
  /** Sposób ustawienia bryły: stojąca, wisząca albo szafa (wyższe drzwi). */
  kind: "base" | "upper" | "wardrobe";
  /** Blat 38 mm — wyłącznie dolne szafki kuchenne. */
  countertop: boolean;
  /** Głębokość korpusu przyjmowana, gdy nie padła w dyktowaniu; null = to nie mebel. */
  defaultDepthMm: number | null;
}

/** Lustro na płycie: płyta 18 mm + lustro 4 mm. */
export const MIRROR_DEPTH_MM = 22;
/** Lustro bez podanych wymiarów: wysokość i spód nad podłogą (do sprawdzenia). */
export const MIRROR_HEIGHT_MM = 1200;
export const MIRROR_BOTTOM_MM = 600;

const SPECS: Record<FurnitureType, Omit<FurnitureSpec, "type">> = {
  "kitchen-base": { kind: "base", countertop: true, defaultDepthMm: 600 },
  "kitchen-tall": { kind: "base", countertop: false, defaultDepthMm: 600 },
  upper: { kind: "upper", countertop: false, defaultDepthMm: 320 },
  wardrobe: { kind: "wardrobe", countertop: false, defaultDepthMm: 600 },
  "slope-wardrobe": { kind: "wardrobe", countertop: false, defaultDepthMm: 600 },
  "built-in": { kind: "base", countertop: false, defaultDepthMm: 600 },
  dresser: { kind: "base", countertop: false, defaultDepthMm: 450 },
  tv: { kind: "base", countertop: false, defaultDepthMm: 450 },
  display: { kind: "base", countertop: false, defaultDepthMm: 400 },
  shelving: { kind: "base", countertop: false, defaultDepthMm: 350 },
  cabinet: { kind: "base", countertop: false, defaultDepthMm: 450 },
  // Wieszak, ławka, siedzisko w przedpokoju: otwarte i płytkie.
  hallway: { kind: "base", countertop: false, defaultDepthMm: 350 },
  // Biurko: blat na dwóch bokach, pod blatem pusto (miejsce na nogi); blat to część biurka.
  desk: { kind: "base", countertop: false, defaultDepthMm: 600 },
  // Lustro: płaski panel na ścianie (płyta + lustro), bez korpusu i drzwi.
  mirror: { kind: "upper", countertop: false, defaultDepthMm: MIRROR_DEPTH_MM },
  other: { kind: "base", countertop: false, defaultDepthMm: null },
};

const KITCHEN =
  /kuchen|kuchni|zlew|cargo|zmywar|piekarnik|lod[óo]w|blat|p[łl]yt|indukc|szafk\S* doln|doln\S* szafk|szafk\S* naro[żz]n/;

function typeFromName(name: string): FurnitureType {
  // Kolejność ma znaczenie: "szafka wisząca" to szafka wisząca, "szafka" to nie "szafa".
  // "Lustro", "lustro w ramie" — samo lustro; "szafa z lustrem" zostaje szafą.
  if (/^(?:panel\s+)?lustr/.test(name)) return "mirror";
  if (/skos|poddasz/.test(name)) return "slope-wardrobe";
  if (/wisz|g[óo]rn|okap/.test(name)) return "upper";
  if (/s[łl]upek|s[łl]upk/.test(name)) return "kitchen-tall";
  // Lodówka w zabudowie / wolnostojąca stoi do góry; podblatowa to zwykła szafka dolna.
  if (/lod[óo]wk/.test(name) && !/podblat|pod\s+blat/.test(name)) return "kitchen-tall";
  // "Biurko z blatem 36" to biurko; "szafka podbiurkowa" — nie.
  if (/(?<!pod\s*)biurk/.test(name)) return "desk";
  if (KITCHEN.test(name)) return "kitchen-base";
  // Kontener (podbiurkowy, z szufladami): mała szafka stojąca.
  if (/kontener/.test(name)) return "cabinet";
  if (/komod/.test(name)) return "dresser";
  if (/\brtv\b/.test(name)) return "tv";
  if (/witryn/.test(name)) return "display";
  if (/rega[łl]/.test(name)) return "shelving";
  if (/szafk|szafek/.test(name)) return "cabinet";
  if (/szaf|garderob/.test(name)) return "wardrobe";
  if (/zabudow|wn[ęe]k|korpus/.test(name)) return "built-in";
  if (/wieszak|[łl]awk|siedzisk/.test(name)) return "hallway";
  return "other";
}

export function furnitureSpec(label: string): FurnitureSpec {
  const type = typeFromName(label.toLocaleLowerCase("pl"));
  return { type, ...SPECS[type] };
}

const SLIDING_TYPES = new Set<FurnitureType>(["wardrobe", "built-in", "slope-wardrobe"]);

/** Szafa, zabudowa wnękowa, szafa pod skosem: mogą mieć drzwi przesuwne zamiast uchylnych. */
export const canHaveSlidingDoors = (label: string) => SLIDING_TYPES.has(furnitureSpec(label).type);
