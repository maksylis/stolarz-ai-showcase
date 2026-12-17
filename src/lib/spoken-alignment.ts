import { furnitureSpec } from "./furniture-type";
import { getRoomLayout, type RoomLayout } from "./layout";
import { POINT_KINDS, type InstallationKind } from "./layout-items";
import { placeFurniture } from "./layout-placement";
import { withUpdatedLayout, type MeasurementProject } from "./measurements";

/**
 * "X nad Y" / "Y pod X": to, co jest nad, stoi w osi tego, co jest pod (i odwrotnie).
 * Element bez podanego położenia (przyjęte: `estimated`) dostaje oś drugiego elementu na tej
 * samej ścianie — "okno 1200 nad zlewem", "okap nad płytą", "grzejnik pod oknem", "gniazdko nad
 * zmywarką". Położenie podane w nagraniu zostaje. Przesunięte nadal jest do zmierzenia.
 */

type Term =
  | { kind: "opening"; opening: "window" | "door" }
  | { kind: "installation"; installation: InstallationKind[] }
  | { kind: "unit"; label: RegExp };

const TERMS: Array<[RegExp, Term]> = [
  [/^okn/u, { kind: "opening", opening: "window" }],
  [/^drzw/u, { kind: "opening", opening: "door" }],
  [/^okap/u, { kind: "installation", installation: ["hood"] }],
  [/^(?:grzejnik|kaloryfer)/u, { kind: "installation", installation: ["radiator"] }],
  [/^krat/u, { kind: "installation", installation: ["vent"] }],
  [/^gniazd/u, { kind: "installation", installation: ["socket", "socket400"] }],
  [/^w[łl][ąa]cznik/u, { kind: "installation", installation: ["switch"] }],
  [/^zlew/u, { kind: "unit", label: /zlew/iu }],
  [/^(?:p[łl]yt|indukc|kuchenk)/u, { kind: "unit", label: /p[łl]yt|indukc|kuchenk/iu }],
  [/^zmywar/u, { kind: "unit", label: /zmywar/iu }],
  [/^lod[óo]w/u, { kind: "unit", label: /lod[óo]w/iu }],
  [/^piekarn/u, { kind: "unit", label: /piekarn/iu }],
  [/^s[łl]up/u, { kind: "unit", label: /s[łl]up/iu }],
];

/**
 * Meble z listy jako wyrazy zdania ("pod oknem biurko", "komoda pod oknem"): rdzeń pierwszego
 * wyrazu nazwy (4 litery). Stałe nazwy (zlew, płyta…) mają pierwszeństwo.
 */
function furnitureTerms(project: MeasurementProject): Array<[RegExp, Term]> {
  const stems = new Set(
    project.measurements
      .filter((item) => item.dimensions && item.placement)
      .map((item) =>
        item.label
          .toLocaleLowerCase("pl")
          .match(/^\p{L}{4,}/u)?.[0]
          .slice(0, 4),
      )
      .filter((stem): stem is string => Boolean(stem)),
  );
  return [...stems].map((stem) => [
    new RegExp(`^${stem}`, "u"),
    { kind: "unit", label: new RegExp(`^${stem}`, "iu") },
  ]);
}

const termOf = (word: string, extra: Array<[RegExp, Term]> = []): Term | null =>
  [...TERMS, ...extra].find(([stem]) => stem.test(word.toLocaleLowerCase("pl")))?.[1] ?? null;

/** Pary (górny, dolny) z nagrania: "okno … nad zlewem", "pod oknem grzejnik", "zlew pod oknem". */
export function spokenAbovePairs(
  text: string,
  extra: Array<[RegExp, Term]> = [],
): Array<{ upper: Term; lower: Term }> {
  const termOf_ = (word: string) => termOf(word, extra);
  const pairs: Array<{ upper: Term; lower: Term }> = [];
  for (const clause of text.split(/[.;,]/u)) {
    const words = clause.match(/\p{L}+/gu) ?? [];
    words.forEach((word, i) => {
      const relation = word.toLocaleLowerCase("pl");
      if (relation !== "nad" && relation !== "pod") return;
      const target = words[i + 1] ? termOf_(words[i + 1]!) : null;
      if (!target) return;
      // Drugi element: najbliższy rozpoznany wyraz przed relacją, a gdy go nie ma — po celu.
      const before =
        words
          .slice(0, i)
          .reverse()
          .map((w) => termOf_(w))
          .find(Boolean) ?? null;
      const after =
        words
          .slice(i + 2)
          .map((w) => termOf_(w))
          .find(Boolean) ?? null;
      const other = before ?? after;
      if (!other) return;
      pairs.push(
        relation === "nad" ? { upper: other, lower: target } : { upper: target, lower: other },
      );
    });
  }
  return pairs;
}

/** Element układu do wyrównania: oś na ścianie i (dla otworów, instalacji) możliwość przesunięcia. */
type Anchor = {
  wallId: string;
  center: number;
  movable: boolean;
  move?: (center: number, layout: RoomLayout) => RoomLayout;
  /** Mebel: nowe położenie w pozycji z listy (nie w układzie). */
  moveItem?: (center: number) => MeasurementProject;
};

function anchorOf(
  term: Term,
  layout: RoomLayout,
  project: MeasurementProject,
  known: ReadonlySet<string>,
): Anchor | null {
  const wallMm = (wallId: string) => layout.walls.find((wall) => wall.id === wallId)?.lengthMm ?? 0;
  if (term.kind === "unit") {
    const units = placeFurniture(project, layout).placed.filter((unit) =>
      term.label.test(unit.unit.label),
    );
    if (units.length !== 1) return null;
    const unit = units[0]!;
    // Mebel bez podanego położenia, jedyny taki na ścianie ("Na A pod oknem biurko 1200"): staje
    // w osi okna. W ciągu (szafki "obok" siebie) położenie wynika z kolejności — zostaje.
    const item = project.measurements.find((m) => m.id === unit.unit.id);
    const floating = (m: MeasurementProject["measurements"][number]) =>
      m.placement?.wallId === unit.wallId &&
      m.placement.alongMm === null &&
      furnitureSpec(m.label).kind !== "upper";
    const movable =
      !!item &&
      !known.has(item.id) &&
      floating(item) &&
      project.measurements.filter((m) => m.dimensions && floating(m)).length === 1;
    return {
      wallId: unit.wallId,
      center: unit.alongMm + unit.widthMm / 2,
      movable,
      moveItem: (center) => ({
        ...project,
        measurements: project.measurements.map((m) =>
          m.id === item?.id && m.placement
            ? {
                ...m,
                placement: {
                  ...m.placement,
                  alongMm: Math.round(
                    Math.max(
                      0,
                      Math.min(wallMm(unit.wallId) - unit.widthMm, center - unit.widthMm / 2),
                    ),
                  ),
                },
              }
            : m,
        ),
      }),
    };
  }
  if (term.kind === "opening") {
    const found = layout.openings.filter((o) => o.kind === term.opening);
    if (found.length !== 1) return null;
    const opening = found[0]!;
    return {
      wallId: opening.wallId,
      center: opening.alongMm + opening.widthMm / 2,
      movable: opening.estimated === true,
      move: (center, current) => ({
        ...current,
        openings: current.openings.map((o) =>
          o.id === opening.id
            ? {
                ...o,
                alongMm: Math.round(
                  Math.max(0, Math.min(wallMm(o.wallId) - o.widthMm, center - o.widthMm / 2)),
                ),
              }
            : o,
        ),
      }),
    };
  }
  const found = layout.installations.filter((item) => term.installation.includes(item.kind));
  if (found.length !== 1) return null;
  const item = found[0]!;
  // Punkt (gniazdko): położenie to jego oś; grzejnik, kratka, okap: lewa krawędź prostokąta.
  const width = POINT_KINDS.has(item.kind) ? 0 : (item.widthMm ?? 400);
  return {
    wallId: item.wallId,
    center: item.alongMm + width / 2,
    movable: item.estimated === true,
    move: (center, current) => ({
      ...current,
      installations: current.installations.map((i) =>
        i.id === item.id
          ? {
              ...i,
              alongMm: Math.round(
                Math.max(0, Math.min(wallMm(i.wallId) - width, center - width / 2)),
              ),
            }
          : i,
      ),
    }),
  };
}

export function withSpokenAlignment(
  project: MeasurementProject,
  spoken: string,
  /** Pozycje sprzed nagrania: ich położenia nie ruszamy. */
  known: ReadonlySet<string> = new Set(),
): MeasurementProject {
  const pairs = spokenAbovePairs(spoken, furnitureTerms(project));
  if (!pairs.length) return project;
  let current = project;
  for (const { upper, lower } of pairs) {
    const layout = getRoomLayout(current);
    if (!layout) return current;
    const top = anchorOf(upper, layout, current, known);
    const bottom = anchorOf(lower, layout, current, known);
    if (!top || !bottom || top.wallId !== bottom.wallId) continue;
    // Przesuwamy to, czego położenia nie podano; gdy oba przyjęte — górny nad dolnym.
    const canMove = (a: Anchor) => a.movable && Boolean(a.move ?? a.moveItem);
    const [moving, fixed] = canMove(top) ? [top, bottom] : canMove(bottom) ? [bottom, top] : [];
    if (!moving || !fixed) continue;
    current = moving.move
      ? withUpdatedLayout(current, moving.move(fixed.center, layout))
      : moving.moveItem!(fixed.center);
  }
  return current;
}
