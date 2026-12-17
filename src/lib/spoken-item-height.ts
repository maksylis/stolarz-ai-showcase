/**
 * "Na C od lewej zmywarka 60, szafka 116, słupek z lodówką 60, wysokość 205" (zapiski stolarza,
 * 2026-12-17): wysokość w zdaniu o meblach należy do ostatniego mebla przed nią, a model wpisał ją
 * jako wysokość pomieszczenia (kuchnia wyszła 2050 mm). Wysokość pomieszczenia zostaje, gdy zdanie
 * mówi o pomieszczeniu ("kuchnia…, ściana A…, wysokość 2500").
 */
import type { LayoutPatch } from "./layout-voice";
import type { MeasurementItem } from "./measurements";

const HEIGHT = /wysoko\p{L}*\s+(\d+)/iu;
const FURNITURE =
  /szaf\p{L}*|s[łl]up\p{L}*|lod[óo]wk\p{L}*|rega[łl]\p{L}*|komod\p{L}*|biurk\p{L}*|zmywar\p{L}*|zlew\p{L}*|piekarn\p{L}*|szuflad\p{L}*|p[óo][łl]k\p{L}*/giu;
const ROOM = /pomieszcz|pok[oó]j|kuchni|sufit|[śs]cian\p{L}*\s+[A-F](?![\p{L}])/iu;

export function withItemHeightNotRoom(
  patch: LayoutPatch | null,
  items: MeasurementItem[] | null,
  spoken: string,
): { patch: LayoutPatch | null; items: MeasurementItem[] | null } {
  const room = patch?.heightMm;
  if (!patch || !room) return { patch, items };
  for (const sentence of spoken.split(/[.;!?]+/u)) {
    const said = HEIGHT.exec(sentence);
    if (!said) continue;
    const value = Number(said[1]);
    if (value !== room && value * 10 !== room) continue;
    if (ROOM.test(sentence)) continue;
    const before = sentence.slice(0, said.index);
    const nouns = [...before.matchAll(FURNITURE)];
    const noun = nouns.at(-1)?.[0];
    if (!noun) continue;
    const stem = noun.toLocaleLowerCase("pl").slice(0, 4);
    let done = false;
    const next =
      items?.map((item) => {
        if (done || !item.dimensions || !item.label.toLocaleLowerCase("pl").includes(stem)) return item;
        done = true;
        return {
          ...item,
          valueMm: room,
          dimensions: { ...item.dimensions, heightMm: room },
          confirmedSize: [...new Set([...(item.confirmedSize ?? []), "heightMm" as const])],
        };
      }) ?? null;
    return { patch: { ...patch, heightMm: null }, items: next };
  }
  return { patch, items };
}
