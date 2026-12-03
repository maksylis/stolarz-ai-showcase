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
  other: { kind: "base", countertop: false, defaultDepthMm: null },
};

const KITCHEN =
  /kuchen|kuchni|zlew|cargo|zmywar|piekarnik|lod[óo]w|blat|p[łl]yt|indukc|szafk\S* doln|szafk\S* naro[żz]n/;

function typeFromName(name: string): FurnitureType {
  // Kolejność ma znaczenie: "szafka wisząca" to szafka wisząca, "szafka" to nie "szafa".
  if (/skos|poddasz/.test(name)) return "slope-wardrobe";
  if (/wisz|g[óo]rn|okap/.test(name)) return "upper";
  if (/s[łl]upek|s[łl]upk/.test(name)) return "kitchen-tall";
  if (KITCHEN.test(name)) return "kitchen-base";
  if (/komod/.test(name)) return "dresser";
  if (/\brtv\b/.test(name)) return "tv";
  if (/witryn/.test(name)) return "display";
  if (/rega[łl]/.test(name)) return "shelving";
  if (/szafk|szafek/.test(name)) return "cabinet";
  if (/szaf|garderob/.test(name)) return "wardrobe";
  if (/zabudow|wn[ęe]k|korpus/.test(name)) return "built-in";
  return "other";
}

export function furnitureSpec(label: string): FurnitureSpec {
  const type = typeFromName(label.toLocaleLowerCase("pl"));
  return { type, ...SPECS[type] };
}
