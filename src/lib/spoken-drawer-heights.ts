/**
 * "W każdej trzy szuflady: 15,7, 23,8 i 31,8 cm od góry" (zapiski stolarza, 2026-12-17): różne
 * wysokości kolejnych szuflad. Model ma tylko jedną wysokość szuflady na sekcję, więc listę
 * czytamy ze zdania (już w mm) i zapisujemy od dołu, jak trzyma je aplikacja.
 */
import type { MeasurementItem } from "./measurements";

const LIST =
  /(\d+)\s+(?:ma[łl]\p{L}*\s+)?szuflad\p{L}*[\s:,-]+((?:\d+(?:\s*mm)?\s*(?:,|i|oraz)\s*)+\d+)(?:\s*mm)?(?:\s+(od\s+(?:g[óo]ry|do[łl]u)))?/giu;
const MIN_MM = 60;
const MAX_MM = 600;

export function withSpokenDrawerHeights(
  items: MeasurementItem[] | null,
  spoken: string,
): MeasurementItem[] | null {
  if (!items) return items;
  let result = items;
  for (const match of spoken.matchAll(LIST)) {
    const count = Number(match[1]);
    const heights = [...match[2]!.matchAll(/\d+/g)].map((m) => Number(m[0]));
    if (heights.length !== count || heights.some((h) => h < MIN_MM || h > MAX_MM)) continue;
    const fromTop = !/do[łl]u/iu.test(match[3] ?? "");
    // Kolejność szuflad w aplikacji: od dołu. Bez "od dołu" stolarz czyta je z góry.
    const fromBottom = fromTop ? [...heights].reverse() : heights;
    if (new Set(fromBottom).size === 1) continue;
    result = result.map((item) => {
      const columns = item.interior?.columns;
      if (!columns?.some((column) => column.drawers === count)) return item;
      return {
        ...item,
        interior: {
          ...item.interior!,
          columns: columns.map((column) => {
            if (column.drawers !== count) return column;
            const { drawerHeightMm: _single, ...rest } = column;
            return { ...rest, drawersHeights: fromBottom };
          }),
        },
      };
    });
  }
  return result;
}
