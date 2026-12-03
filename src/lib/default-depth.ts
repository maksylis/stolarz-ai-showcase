import { furnitureSpec } from "./furniture-type";

/** Domyślna głębokość mebla wg nazwy; null = to nie jest nazwa mebla. */
export function defaultDepthMm(label: string): number | null {
  return furnitureSpec(label).defaultDepthMm;
}
