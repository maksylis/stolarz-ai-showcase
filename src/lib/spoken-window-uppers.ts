/**
 * "Górne szafki nad oknem usuń" (test 2026-12-16): zdejmuje szafki wiszące, które zasłaniają okno
 * na swojej ścianie (zachodzą na nie w poziomie i wiszą niżej niż góra okna). Model w Dograj
 * oddaje zwykle całą listę bez zmian, więc polecenie czytamy ze zdania, a miejsce z rysunku.
 */
import { getRoomLayout } from "./layout";
import { placeFurniture } from "./layout-placement";
import type { MeasurementItem, MeasurementProject } from "./measurements";

const REMOVE = /usu[ńn]|wyrzu[ćc]|wywal|skasuj|zdejm|zdejmij/iu;
const UPPERS = /g[óo]rn\p{L}*|wisz[ąa]c\p{L}*/iu;
const OVER_WINDOW = /nad\s+okn\p{L}*|przy\s+okn\p{L}*|zas[łl]ania\p{L}*\s+okn\p{L}*/iu;
/** Okap i lustro nie są szafką górną do zdjęcia. */
const KEEP = /okap|lustr/iu;

export function withoutUppersOverWindow(
  project: MeasurementProject,
  spoken: string,
): MeasurementProject {
  const said = spoken
    .split(/[.;!?]+/u)
    .some((clause) => REMOVE.test(clause) && UPPERS.test(clause) && OVER_WINDOW.test(clause));
  const layout = getRoomLayout(project);
  if (!said || !layout) return project;
  const windows = layout.openings.filter((o) => o.kind === "window");
  const gone = new Set(
    placeFurniture(project, layout)
      .placed.filter(
        (u) =>
          u.level === "upper" &&
          !KEEP.test(u.unit.label) &&
          windows.some(
            (w) =>
              w.wallId === u.wallId &&
              u.alongMm < w.alongMm + w.widthMm &&
              w.alongMm < u.alongMm + u.widthMm &&
              u.bottomMm < w.bottomMm + (w.heightMm ?? 0),
          ),
      )
      .map((u) => u.unit.id),
  );
  if (!gone.size) return project;
  return { ...project, measurements: project.measurements.filter((item) => !gone.has(item.id)) };
}

/** Szafki wiszące przy oknie (zachodzą na nie na swojej ścianie): id. */
function uppersOverWindow(project: MeasurementProject): { over: Set<string>; uppers: Set<string> } {
  const layout = getRoomLayout(project);
  const over = new Set<string>();
  const uppers = new Set<string>();
  if (!layout) return { over, uppers };
  const windows = layout.openings.filter((o) => o.kind === "window");
  for (const u of placeFurniture(project, layout).placed) {
    if (u.level !== "upper" || KEEP.test(u.unit.label)) continue;
    uppers.add(u.unit.id);
    if (
      windows.some(
        (w) =>
          w.wallId === u.wallId &&
          u.alongMm < w.alongMm + w.widthMm &&
          w.alongMm < u.alongMm + u.widthMm &&
          u.bottomMm < w.bottomMm + (w.heightMm ?? 0),
      )
    )
      over.add(u.unit.id);
  }
  return { over, uppers };
}

/**
 * "Górne szafki nad oknem usuń" (test 2026-12-17): model wyrzucił też górną szafkę daleko od okna.
 * Zdanie mówi tylko o tych przy oknie — pozostałe górne, których model nie oddał, wracają na swoje
 * miejsce w liście.
 */
export function withUppersBesideWindowKept(
  project: MeasurementProject,
  items: MeasurementItem[],
  spoken: string,
): MeasurementItem[] {
  const said = spoken
    .split(/[.;!?]+/u)
    .some((clause) => REMOVE.test(clause) && UPPERS.test(clause) && OVER_WINDOW.test(clause));
  if (!said) return items;
  const { over, uppers } = uppersOverWindow(project);
  const present = new Set(items.map((item) => item.id));
  const lost = project.measurements.filter(
    (item) => uppers.has(item.id) && !over.has(item.id) && !present.has(item.id),
  );
  if (!lost.length) return items;
  const order = new Map(project.measurements.map((item, i) => [item.id, i]));
  return [...items, ...lost].sort(
    (a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity),
  );
}
