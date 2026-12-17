import { furnitureSpec, type FurnitureType } from "./furniture-type";
import { isKitchenProject, KITCHEN_NAME, TOP_NAME } from "./kitchen-context";
import type { MeasurementItem } from "./measurements";

export type FurnitureIconKind =
  "kitchen" | "living" | "wardrobe" | "slope" | "cabinet" | "shelf" | "table" | "measure";

/** Pojedynczy mebel: także "kuchenny" z nazwy to szafka, nie cała kuchnia. */
const ICONS: Partial<Record<FurnitureType, FurnitureIconKind>> = {
  "kitchen-base": "cabinet",
  "kitchen-tall": "cabinet",
  upper: "cabinet",
  cabinet: "cabinet",
  dresser: "cabinet",
  tv: "living",
  wardrobe: "wardrobe",
  "slope-wardrobe": "slope",
  shelving: "shelf",
  display: "shelf",
  hallway: "shelf",
};

const LIVING_NAME = /salon|pok[óo]j\p{L}*\s+dzienn|(?<!\p{L})rtv(?!\p{L})|telewiz/iu;

/** Ikona wynikająca z samej nazwy; null, gdy nazwa jest ogólna. */
function kindFromName(text: string): FurnitureIconKind | null {
  // "Szafa pod skos" to skos, nie zwykła szafa.
  if (/skos|poddasz|uko[śs]n/i.test(text)) return "slope";
  if (TOP_NAME.test(text)) return "table";
  // Salon, pokój dzienny, zabudowa RTV: telewizor na szafce (słupki RTV to nie kuchnia).
  if (LIVING_NAME.test(text)) return "living";
  // Prosta wnęka i zabudowa (bez nazwy mebla) mają ekierkę.
  return ICONS[furnitureSpec(text).type] ?? (/wn[ęe]k|zabudow/i.test(text) ? "measure" : null);
}

/** Pierwszy mebel (pozycja z W×S×G): nazwa, a gdy ogólna — wyposażenie. */
function kindFromFurniture(item: MeasurementItem): FurnitureIconKind | null {
  const named = kindFromName(item.label);
  if (named) return named;
  const columns = item.interior?.columns ?? [];
  if (columns.some((column) => column.rods)) return "wardrobe";
  return columns.some((column) => column.drawers) ? "cabinet" : null;
}

/**
 * Kuchnia tylko dla projektów kuchennych (nazwa albo ciąg mebli kuchennych); inaczej ikona
 * z nazwy zlecenia, a gdy jest ogólna — z pierwszego mebla; inaczej ekierka.
 */
export function furnitureIconKind(
  title: string,
  measurements: MeasurementItem[] = [],
): FurnitureIconKind {
  if (KITCHEN_NAME.test(title)) return "kitchen";
  const named = kindFromName(title);
  // Nazwa zlecenia mówiąca o konkretnym meblu ma pierwszeństwo.
  if (named) return named;
  if (isKitchenProject(title, measurements)) return "kitchen";
  const furniture = measurements.find((item) => item.dimensions);
  return (furniture && kindFromFurniture(furniture)) ?? "measure";
}

/** Formy liczebnikowe: 1 / 2–4 / 5 i więcej. */
export function plural(count: number, one: string, few: string, many: string): string {
  const isFew = count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14);
  return `${count} ${count === 1 ? one : isFew ? few : many}`;
}
