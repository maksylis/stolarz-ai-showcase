import { applyRun, detectRuns, withoutRunDuplicates } from "./cabinet-run";
import { getRoomLayout } from "./layout";
import {
  applyLayoutPatch,
  isEmptyPatch,
  isSpoken,
  spokenNumbers,
  type LayoutPatch,
} from "./layout-voice";
import {
  withUpdatedLayout,
  withUpdatedMeasurements,
  type MeasurementItem,
  type MeasurementProject,
} from "./measurements";
import { withSpokenPlinths } from "./plinth-voice";
import { NAMED_FURNITURE, ROOM_ELEMENT } from "./room-element";
import { withSpokenInterior } from "./wardrobe-voice";

export { ROOM_ELEMENT };

/** Standardowa wysokość słupka: 2100 mm, ale pod sufitem (sufit − 450). */
export const columnHeight = (roomMm: number | null | undefined) =>
  Math.min(2100, (roomMm ?? 2600) - 450);

const COLUMN = /s[łl]up(?:ek|ki|ka)|wysok\p{L}*\s+zabudow/iu;

/**
 * Słupek (wysoka zabudowa) z nowych pozycji, którego wysokości nikt nie podał, ma standardowe
 * 2100 mm — nie wysokość szafki dolnej ani liczbę z innego zdania.
 */
export function withColumnHeights(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
  roomMm: number | null | undefined,
): MeasurementItem[] {
  if (!spoken) return items;
  const numbers = spokenNumbers(spoken);
  const standard = columnHeight(roomMm);
  return items.map((item) => {
    if (known.has(item.id) || !item.dimensions || !COLUMN.test(item.label)) return item;
    const { heightMm } = item.dimensions;
    if (isSpoken(heightMm, numbers) || heightMm >= standard) return item;
    return {
      ...item,
      valueMm: standard,
      dimensions: { ...item.dimensions, heightMm: standard },
      assumedSize: true,
    };
  });
}

/** "Szafka narożna ślepa 1050 z blendą 50": szerokość blendy dystansowej przy szafce ślepej. */
const SPOKEN_BLIND =
  /naro[żz]n\p{L}*[\s,]+(?:szafk\p{L}*\s+)?[śs]lep|[śs]lep\p{L}*[\s,]+(?:szafk\p{L}*\s+)?naro[żz]n/iu;

/**
 * "Narożna, ślepa 1050": model od układu bywa gubi słowo "ślepa" i zostawia samą "Narożną".
 * Gdy padło w nagraniu, a nowa szafka narożna jest jedna (i nie jest narożnikiem L o równych
 * ramionach), to ona jest ślepa — inaczej narożnik dostałby blendę i fronty jak zwykła szafka.
 */
export function withSpokenBlind(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  if (!SPOKEN_BLIND.test(spoken) || items.some((item) => /[śs]lep/iu.test(item.label)))
    return items;
  const corners = items.filter(
    (item) =>
      !known.has(item.id) &&
      item.dimensions &&
      /naro[żz]n/iu.test(item.label) &&
      item.dimensions.depthMm < item.dimensions.widthMm * 0.8,
  );
  if (corners.length !== 1) return items;
  return items.map((item) =>
    item === corners[0] ? { ...item, label: `${item.label} ślepa` } : item,
  );
}

const BLIND_BLENDA = /[śs]lep\p{L}*[^.;]{0,40}?blend\p{L}*\s+(?:o\s+)?(?:szeroko\p{L}*\s+)?(\d+)/iu;

/**
 * Szafka narożna ślepa z blendą z nagrania: model albo ustawienie z układu gubi blendę (sama
 * szerokość szafki) — dopisujemy ją jako szczegół wnętrza, z którego liczy ją rozmieszczenie.
 */
export function withBlindBlenda(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  const blendaMm = Number(spoken.match(BLIND_BLENDA)?.[1]);
  if (!blendaMm) return items;
  return items.map((item) => {
    if (known.has(item.id) || !item.dimensions || !/[śs]lep/iu.test(item.label)) return item;
    if (item.interior?.details?.some((detail) => /blend/iu.test(detail.name))) return item;
    const interior = item.interior ?? { plinthMm: null, columns: [] };
    return {
      ...item,
      interior: {
        ...interior,
        details: [
          ...(interior.details ?? []),
          { name: "Blenda", column: null, count: 1, size: String(blendaMm) },
        ],
      },
    };
  });
}

/**
 * "Kuchnia w kształcie L, ściana A 3600, wysokość pomieszczenia 2650": model od mebli potrafi
 * zrobić z tego mebel "Kuchnia" 2650 × 3600. Nowa pozycja bez nazwy konkretnego mebla, której
 * szerokość to długość podyktowanej ściany albo wysokość to wysokość pomieszczenia, jest
 * opisem pokoju — trafia tylko do układu.
 */
export function withoutRoomAsFurniture(
  items: MeasurementItem[],
  known: Set<string>,
  patch: LayoutPatch,
): MeasurementItem[] {
  const walls = new Set(patch.walls.flatMap((wall) => (wall.lengthMm ? [wall.lengthMm] : [])));
  return items.filter((item) => {
    if (known.has(item.id) || NAMED_FURNITURE.test(item.label)) return true;
    // Model od mebli potrafi dać oknu wymiary (wysunięcie parapetu jako głębokość).
    if (ROOM_ELEMENT.test(item.label)) return false;
    if (!item.dimensions) return true;
    // Garderoba z wyposażeniem sekcji to zabudowa, nawet gdy jej szerokość równa się ścianie.
    if (item.interior?.columns.some((c) => c.shelves + c.rods + c.drawers > 0)) return true;
    const { widthMm, heightMm } = item.dimensions;
    return !walls.has(widthMm) && heightMm !== patch.heightMm;
  });
}

/**
 * Łączy wynik nagrania: zmiany mebli (lista) i zmiany układu (patch). Gdy nagranie opisało układ,
 * nowe pozycje pomieszczenia bez wymiarów (ściany, okna jako wiersze tabeli) nie są dublowane.
 */
function mergeParsed(
  project: MeasurementProject,
  items: MeasurementItem[] | null,
  patch: LayoutPatch | null,
  spoken = "",
): MeasurementProject {
  const known = new Set(project.measurements.map((item) => item.id));
  const room = patch?.heightMm ?? getRoomLayout(project)?.heightMm;
  const fixed = (list: MeasurementItem[]) =>
    withSpokenInterior(
      withBlindBlenda(
        withSpokenBlind(withColumnHeights(list, known, spoken, room), known, spoken),
        known,
        spoken,
      ),
      known,
      spoken,
    );
  const hasPatch = patch !== null && !isEmptyPatch(patch);
  const proposed = items ?? project.measurements;
  const measurements = hasPatch
    ? withoutRoomAsFurniture(
        proposed.filter((item) => known.has(item.id) || item.dimensions),
        known,
        patch,
      )
    : proposed;
  const updated = withUpdatedMeasurements(project, fixed(measurements));
  if (!hasPatch) return updated;
  const result = applyLayoutPatch(getRoomLayout(project), patch, fixed(measurements));
  if (!result.layout) return updated;
  return withUpdatedLayout({ ...updated, measurements: fixed(result.measurements) }, result.layout);
}

/**
 * Wynik nagrania razem z ciągiem "na całą ścianę" (liczonym w aplikacji, nie przez model).
 * `run` opisuje wstawiony ciąg albo powód, dla którego go nie ma.
 */
export function planVoiceResult(
  project: MeasurementProject,
  items: MeasurementItem[] | null,
  patch: LayoutPatch | null,
  spoken = "",
): { project: MeasurementProject; run: string | null } {
  const requests = detectRuns(spoken);
  let current = mergeParsed(project, items, patch, spoken);
  const messages: string[] = [];
  // Każdy ciąg po kolei (np. wiszące na A i dolne na B). Zwykłe szafki, które model sam zrobił
  // z tych zdań, zastępuje wyliczony ciąg — podyktowane szafki innego rzędu i ściany zostają.
  const known = new Set(project.measurements.map((item) => item.id));
  for (const request of requests) {
    const result = applyRun(withoutRunDuplicates(current, request, known), request);
    current = result.project;
    for (const item of current.measurements) if (item.id.startsWith("ciag-")) known.add(item.id);
    messages.push(result.message);
  }
  // Cokół pod szafkami ściany — po ciągach, żeby dostały go też szafki wstawione tym nagraniem.
  const plinth = withSpokenPlinths(current.measurements, spoken);
  if (plinth.message) {
    current = withUpdatedMeasurements(current, plinth.items);
    messages.push(plinth.message);
  }
  return { project: current, run: messages.length ? messages.join(" ") : null };
}

export const mergeVoiceResult = (
  project: MeasurementProject,
  items: MeasurementItem[] | null,
  patch: LayoutPatch | null,
  spoken = "",
): MeasurementProject => planVoiceResult(project, items, patch, spoken).project;
