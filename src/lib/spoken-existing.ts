/**
 * Dograj (test 14): zdania o meblach, które już stoją, i o nowym meblu obok nich.
 * - Model potrafi przenieść stojący mebel na inną ścianę, choć zdanie o tym nie mówi ("biurko →
 *   ściana A") — ściana i miejsce zostają jak przed nagraniem, chyba że zdanie wskazuje ścianę
 *   przy nazwie mebla ("biurko przenieś na ścianę A").
 * - "Obok biurka po lewej regał 600": nowy mebel na ścianie wskazanego mebla, tuż przy nim.
 * - "Szafa ma drzwi przesuwne": także szafa, która już stoi (nie tylko nowa).
 */
import { canHaveSlidingDoors } from "./furniture-type";
import { getRoomLayout } from "./layout";
import { placeFurniture } from "./layout-placement";
import type { MeasurementItem, MeasurementProject } from "./measurements";

const stems = (text: string) =>
  (text.toLocaleLowerCase("pl").match(/\p{L}{3,}/gu) ?? []).map((word) => word.slice(0, 4));
const clauses = (spoken: string) => spoken.split(/[.;!?]+/u).filter((c) => c.trim());
/** Wszystkie słowa nazwy padają w odcinku zdania. */
const named = (clause: string, label: string) => {
  const said = new Set(stems(clause));
  const own = stems(label);
  return own.length > 0 && own.every((stem) => said.has(stem));
};
const WALL_SAID = /(?:na|pod)\s+(?:[śs]cian\p{L}*\s+)?([A-D])(?![\p{L}\d])/u;

/** Stojący mebel nie zmienia ściany, jeśli zdanie nie wskazuje ściany przy jego nazwie. */
export function withoutUnspokenMoves(
  project: MeasurementProject,
  before: MeasurementItem[],
  spoken: string,
): MeasurementProject {
  const old = new Map(before.map((item) => [item.id, item]));
  let changed = false;
  const measurements = project.measurements.map((item) => {
    const was = old.get(item.id)?.placement;
    const now = item.placement;
    if (!was || !now || was.wallId === now.wallId) return item;
    const said = clauses(spoken).some(
      (clause) => named(clause, item.label) && WALL_SAID.exec(clause)?.[1] === now.wallId,
    );
    if (said) return item;
    changed = true;
    return { ...item, placement: was };
  });
  return changed ? { ...project, measurements } : project;
}

const BESIDE = /obok\s+(\p{L}+(?:\s+\p{L}+)?)\s+(?:po|z|od)\s+(lewej|prawej)(?:\s+strony)?/iu;

/** "Obok biurka po lewej regał 600": nowy mebel tuż przy wskazanym, na jego ścianie. */
export function withSpokenBeside(
  project: MeasurementProject,
  known: ReadonlySet<string>,
  spoken: string,
): MeasurementProject {
  const layout = getRoomLayout(project);
  if (!layout) return project;
  let measurements = project.measurements;
  for (const clause of clauses(spoken)) {
    const said = BESIDE.exec(clause);
    if (!said) continue;
    const rest = clause.slice(said.index + said[0].length);
    const fresh = measurements.filter(
      (item) => !known.has(item.id) && item.dimensions && named(rest, item.label),
    );
    if (fresh.length !== 1) continue;
    const added = fresh[0]!;
    const placed = placeFurniture({ ...project, measurements }, layout).placed;
    const anchors = placed.filter(
      (u) => u.unit.id !== added.id && u.level === "floor" && named(said[1]!, u.unit.label),
    );
    if (anchors.length !== 1) continue;
    const anchor = anchors[0]!;
    const width = added.dimensions!.widthMm;
    const alongMm =
      said[2]!.toLocaleLowerCase("pl") === "lewej"
        ? anchor.alongMm - width
        : anchor.alongMm + anchor.widthMm;
    const wall = layout.walls.find((w) => w.id === anchor.wallId);
    if (!wall || alongMm < 0 || alongMm + width > wall.lengthMm) continue;
    measurements = measurements.map((item) =>
      item === added
        ? { ...item, placement: { ...item.placement, wallId: anchor.wallId, alongMm } }
        : item,
    );
  }
  return measurements === project.measurements ? project : { ...project, measurements };
}

const SLIDING =
  /(?:drzw\p{L}*|front\p{L}*|skrzyd\p{L}*)\s+przesuw\p{L}*|przesuwa?n\p{L}*\s+(?:drzw\p{L}*|front\p{L}*)/iu;

const PANEL_WORDS: Record<string, number> = { dwa: 2, dwie: 2, dwoma: 2, trzy: 3, cztery: 4 };
/** "dwa skrzydła przesuwne", "2 skrzydła", "drzwi przesuwne dwuskrzydłowe". */
const PANELS =
  /(?<![\p{L}\d])(\d|dwa|dwie|dwoma|trzy|cztery)\s+skrzyd\p{L}*|(dwu|trzy|cztero)skrzyd\p{L}*/iu;
const COMPOUND: Record<string, number> = { dwu: 2, trzy: 3, cztero: 4 };
const panelsSaid = (clause: string): number | null => {
  const said = PANELS.exec(clause);
  if (!said) return null;
  const n = said[1]
    ? /^\d$/u.test(said[1])
      ? Number(said[1])
      : (PANEL_WORDS[said[1].toLocaleLowerCase("pl")] ?? null)
    : (COMPOUND[said[2]!.toLocaleLowerCase("pl")] ?? null);
  return n !== null && n >= 2 && n <= 6 ? n : null;
};

/** "Szafa ma drzwi przesuwne": szafa nazwana w tym odcinku zdania, także już stojąca. */
export function withSpokenSlidingExisting(
  project: MeasurementProject,
  spoken: string,
): MeasurementProject {
  let changed = false;
  const wardrobes = project.measurements.filter(
    (item) => !item.open && item.dimensions && canHaveSlidingDoors(item.label),
  );
  const measurements = project.measurements.map((item) => {
    if (!wardrobes.includes(item)) return item;
    let next = item;
    for (const clause of clauses(spoken)) {
      const panels = panelsSaid(clause);
      // Odcinek zdania o tej szafie — albo o jedynej szafie, gdy nazwa nie pada ("dwa skrzydła").
      const about = named(clause, item.label) || (wardrobes.length === 1 && panels !== null);
      if (!about || (!SLIDING.test(clause) && panels === null)) continue;
      if (!next.slidingDoors) next = { ...next, slidingDoors: true };
      if (panels !== null && next.slidingPanels !== panels)
        next = { ...next, slidingPanels: panels };
    }
    if (next !== item) changed = true;
    return next;
  });
  return changed ? { ...project, measurements } : project;
}
