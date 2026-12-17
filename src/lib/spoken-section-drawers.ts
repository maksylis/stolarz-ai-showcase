/**
 * "W lewej półki co 28 cm, a w środku cztery małe szuflady po 14 cm. W prawej półka, drążek…"
 * (zapiski stolarza, 2026-12-17): model wstawił szuflady do prawej sekcji. Zdanie zaczęte od
 * sekcji ("W lewej", "W prawej", "W środkowej") mówi, gdzie są szuflady — przenosimy je tam,
 * gdy model dał je sekcji, której jej własne zdanie o szufladach nie mówi.
 */
import type { MeasurementItem } from "./measurements";

const SECTION =
  /^\s*(?:a\s+)?w\s+(lew\p{L}*|praw\p{L}*|[śs]rodkow\p{L}*|pierwsz\p{L}*|drug\p{L}*|trzeci\p{L}*)/iu;
const DRAWERS = /(\d+)\s+(?:ma[łl]\p{L}*\s+|du[żz]\p{L}*\s+)?szuflad/iu;

function sectionIndex(word: string, count: number): number | null {
  const w = word.toLocaleLowerCase("pl");
  if (w.startsWith("lew") || w.startsWith("pierw")) return 0;
  if (w.startsWith("praw")) return count - 1;
  if (w.startsWith("drug")) return count > 1 ? 1 : null;
  if (w.startsWith("trzec")) return count > 2 ? 2 : null;
  return count === 3 ? 1 : null;
}

type Column = NonNullable<MeasurementItem["interior"]>["columns"][number];

export function withSpokenSectionDrawers(
  items: MeasurementItem[] | null,
  spoken: string,
): MeasurementItem[] | null {
  if (!items) return items;
  const sentences = spoken.split(/[.;!?]+/u);
  return items.map((item) => {
    const columns = item.interior?.columns;
    if (!columns || columns.length < 2) return item;
    const said = new Map<number, number>();
    const rodSaid = new Map<number, boolean>();
    for (const sentence of sentences) {
      const section = SECTION.exec(sentence);
      if (!section) continue;
      const index = sectionIndex(section[1]!, columns.length);
      if (index === null) continue;
      const drawers = DRAWERS.exec(sentence);
      said.set(index, drawers ? Number(drawers[1]) : 0);
      rodSaid.set(index, /dr[ąa][żz]/iu.test(sentence));
    }
    let next: Column[] = columns;
    for (const [target, count] of said) {
      if (!count || next[target]!.drawers === count) continue;
      const from = next.findIndex(
        (column, i) => i !== target && column.drawers === count && said.get(i) === 0,
      );
      if (from < 0) continue;
      const source = next[from]!;
      const { drawers, drawerHeightMm, drawersHeights, drawersSizes, ...left } = source;
      next = next.map((column, i) =>
        i === from
          ? { ...left, drawers: 0 }
          : i === target
            ? {
                ...column,
                drawers,
                ...(drawerHeightMm !== undefined ? { drawerHeightMm } : {}),
                ...(drawersHeights !== undefined ? { drawersHeights } : {}),
              }
            : column,
      );
      void drawersSizes; // "14 × 56,6" od modelu to szerokość drzwi, nie wymiar szuflady
    }
    // Drążek tak samo (Parte 1: "W lewej półki…" bez drążka, "W środkowej… drążek, 175 na wieszaki"):
    // drążek z sekcji, której zdanie o nim nie mówi, idzie do sekcji, której zdanie go wymienia.
    next.forEach((source, from) => {
      if (!source.rods || rodSaid.get(from) !== false) return;
      const target = next.findIndex(
        (column, i) =>
          i !== from && rodSaid.get(i) === true && (!column.rods || !column.rodsHeights?.some((h) => h != null)),
      );
      if (target < 0) return;
      const { rods, rodsHeights, rodsSizes: _sizes, ...left } = source;
      const goal = next[target]!;
      next = next.map((column, i) =>
        i === from
          ? { ...left, rods: 0 }
          : i === target
            ? {
                ...column,
                rods: Math.max(column.rods, rods),
                ...(rodsHeights?.some((h) => h != null) && !goal.rodsHeights?.some((h) => h != null)
                  ? { rodsHeights }
                  : {}),
              }
            : column,
      );
    });
    return next === columns ? item : { ...item, interior: { ...item.interior!, columns: next } };
  });
}
