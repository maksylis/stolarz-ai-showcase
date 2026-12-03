import { furnitureSpec } from "./furniture-type";
import type { MeasurementItem } from "./measurements";

/** Nazwa mówi wprost o kuchni. */
export const KITCHEN_NAME = /kuch|aneks/iu;
/** Stół, biurko i wyspa mają blat zawsze. */
export const TOP_NAME = /(?<!\p{L})(?:st[óo]ł(?:u|em|y|ik\p{L}*)?(?!\p{L})|biurk|wysp)/iu;
const COUNTERTOP_NAME = /z\s+blat|blat/iu;

const kitchenType = (label: string) => /^kitchen/.test(furnitureSpec(label).type);

/**
 * Zabudowa kuchenna: nazwa zlecenia albo ciąg co najmniej dwóch mebli kuchennych.
 * Sama "szafka dolna" w pomiarze to wolnostojący mebel, nie kuchnia.
 */
export function isKitchenProject(
  title: string,
  measurements: Array<Pick<MeasurementItem, "label" | "dimensions">>,
): boolean {
  if (KITCHEN_NAME.test(title)) return true;
  return measurements.filter((item) => item.dimensions && kitchenType(item.label)).length >= 2;
}

/** Blat zażyczony wprost (flaga z dyktowania, nazwa lub dodany element) albo odrzucony. */
export function explicitCountertop(
  item: Pick<MeasurementItem, "label" | "interior" | "countertop">,
): boolean | undefined {
  if (item.countertop !== undefined) return item.countertop;
  if (/bez\s+blat/iu.test(item.label)) return false;
  const asked =
    COUNTERTOP_NAME.test(item.label) ||
    TOP_NAME.test(item.label) ||
    item.interior?.details?.some((detail) => /blat/iu.test(detail.name));
  return asked ? true : undefined;
}
