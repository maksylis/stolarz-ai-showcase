/**
 * "Zmywarkę przestaw na lewo od zlewu", "przesuń lodówkę na prawo od szafki": zmiana kolejności
 * mebli w ciągu ściany. Meble bez podanego położenia stoją w kolejności listy, więc wystarczy
 * przenieść przestawiany mebel tuż przed (na lewo) albo tuż za (na prawo) wskazany mebel. Tylko gdy
 * oba rozpoznane jednoznacznie i oba stoją w ciągu bez stałego położenia.
 */
import type { MeasurementItem, MeasurementProject } from "./measurements";

const VERB = "(?:przestaw|przesu[ńn]|przenie[śs]|daj|postaw)\\p{L}*";
const SIDE = "na\\s+(lewo|prawo)\\s+od\\s+(\\p{L}+(?:\\s+\\p{L}+)?)";
const NOUN_FIRST = new RegExp(`(\\p{L}+(?:\\s+\\p{L}+)?)\\s+${VERB}\\s+${SIDE}`, "iu");
const VERB_FIRST = new RegExp(`${VERB}\\s+(\\p{L}+(?:\\s+\\p{L}+)?)\\s+${SIDE}`, "iu");

const stems = (text: string) =>
  (text.toLocaleLowerCase("pl").match(/\p{L}{3,}/gu) ?? []).map((word) => word.slice(0, 4));

/** Jedyny mebel, którego nazwa zawiera wszystkie (znaczące) słowa — albo null. */
function find(items: MeasurementItem[], said: string): MeasurementItem | null {
  const all = stems(said);
  // Dwa słowa ("szafkę dolną"), a gdy nie pasują — samo ostatnie albo pierwsze ("proszę zmywarkę").
  for (const words of [all, all.slice(-1), all.slice(0, 1)]) {
    if (!words.length) continue;
    const hits = items.filter((item) => {
      const own = stems(item.label);
      return words.every((stem) => own.includes(stem));
    });
    if (hits.length === 1) return hits[0]!;
  }
  return null;
}

export function withSpokenReorder(project: MeasurementProject, spoken: string): MeasurementProject {
  let measurements = project.measurements;
  for (const clause of spoken.split(/[.;!?]+/u)) {
    const said = NOUN_FIRST.exec(clause) ?? VERB_FIRST.exec(clause);
    if (!said) continue;
    const furniture = measurements.filter((item) => item.dimensions && item.placement);
    const moved = find(furniture, said[1]!);
    const anchor = find(furniture, said[3]!);
    if (!moved || !anchor || moved === anchor) continue;
    const auto = (item: MeasurementItem) => item.placement!.alongMm === null;
    if (!auto(moved) || !auto(anchor)) continue;
    const rest = measurements.filter((item) => item !== moved);
    const at = rest.indexOf(anchor) + (said[2]!.toLocaleLowerCase("pl") === "lewo" ? 0 : 1);
    const placed = {
      ...moved,
      placement: { ...moved.placement!, wallId: anchor.placement!.wallId },
    };
    measurements = [...rest.slice(0, at), placed, ...rest.slice(at)];
  }
  return measurements === project.measurements ? project : { ...project, measurements };
}
