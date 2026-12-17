/**
 * "Górne szafki nad płytą i szufladami 300 od blatu, wysokość 700" / "górne nad nimi": model oddaje
 * jedną górną szafkę bez położenia, a zdanie mówi, nad czym wiszą i na jakiej wysokości. Aplikacja
 * stawia po jednej górnej szafce nad każdą wskazaną dolną (jej szerokość i miejsce) i liczy spód
 * od blatu: wysokość dolnej + blat + podana odległość.
 */
import { COUNTERTOP_MM } from "./construction";
import { furnitureSpec } from "./furniture-type";
import { getRoomLayout } from "./layout";
import { placeFurniture } from "./layout-placement";
import { DEFAULT_UPPER_CABINET, HANGING_SHELF_MM } from "./layout-voice";
import type { MeasurementItem, MeasurementProject } from "./measurements";

const ABOVE =
  /(?:g[óo]rn|wisz)\p{L}*(?:\s+szafk\p{L}*)?(?:\s+na\s+[śs]cian\p{L}*\s+([A-D])(?!\p{L}))?\s+nad\s+(.+?)(?=\s+\d+\s*(?:mm|cm)?\s+od\s+blatu|,|$)/iu;
const FROM_COUNTER = /(\d+)\s*(?:mm|cm)?\s+od\s+blatu/iu;
/** "400 nad nimi": spód tyle nad górą każdego mebla pod spodem (komoda, szafka RTV). */
const OVER_TOP = /(\d+)\s*(mm|cm)?\s+nad\s+(?:nimi|ni[mą]|tymi|meblami|każd\p{L}*)(?!\p{L})/iu;
/** "Półki wiszące nad …": otwarte półki na ścianie, nie szafki górne z drzwiami. */
const HANGING = /p[óo][łl]k\p{L}*\s+wisz|wisz\p{L}*\s+p[óo][łl]k/iu;
// "Nad całą ścianą A" = nad każdą dolną tej ściany (bez słupków), jak "nad nimi".
const ALL = /^(?:nimi|dolnymi|tymi|wszystkimi|dolnych|ca[łl]\p{L}*)$/iu;

const stems = (text: string) =>
  (text.toLocaleLowerCase("pl").match(/\p{L}{3,}/gu) ?? []).map((word) => word.slice(0, 4));

export function withUppersOverLowers(
  project: MeasurementProject,
  spoken: string,
  known: ReadonlySet<string>,
): MeasurementProject {
  const layout = getRoomLayout(project);
  if (!layout) return project;
  let measurements = project.measurements;
  let wall: string | null = layout.walls.length === 1 ? layout.walls[0]!.id : null;
  for (const sentence of spoken.split(/(?<=[.;!?])\s+/u)) {
    const said = ABOVE.exec(sentence);
    const own = [...sentence.matchAll(/(?:[śs]cian\p{L}*|(?<!\p{L})na)\s+([A-D])(?![\p{L}\d])/gu)];
    const saidWall = said?.[1]?.toUpperCase() ?? own.at(-1)?.[1] ?? wall;
    wall = own.at(-1)?.[1] ?? wall;
    if (!said) continue;
    const counter = FROM_COUNTER.exec(sentence);
    const over = OVER_TOP.exec(sentence);
    const overMm = over ? Number(over[1]) * (over[2]?.toLowerCase() === "cm" ? 10 : 1) : null;
    const hanging = HANGING.test(sentence);
    const placed = placeFurniture({ ...project, measurements }, layout).placed;
    // Ściana z mebli pod spodem, gdy zdanie jej nie podaje (Dograj: "górne nad zmywarką …").
    const lowers = placed
      .filter(
        (u) =>
          (saidWall ? u.wallId === saidWall : true) &&
          u.level === "floor" &&
          u.unit.type !== "kitchen-tall" &&
          !u.armOf,
      )
      .sort((a, b) => a.alongMm - b.alongMm);
    const words = said[2]!.trim().split(/\s+/u);
    const hits = ALL.test(words[0]!)
      ? saidWall
        ? lowers
        : []
      : words
          .filter((word) => word.length > 2 && !/^(?:i|oraz|a)$/iu.test(word))
          .flatMap((word) => {
            const stem = stems(word)[0];
            const hit = lowers.filter((u) => stems(u.unit.label).includes(stem ?? "-"));
            return hit.length === 1 ? hit : [];
          });
    // "Szafką z szufladami": dwa słowa, ta sama szafka — każda dolna raz. Od lewej, jak dolne.
    const targets = [...new Set(hits)].sort((a, b) => a.alongMm - b.alongMm);
    if (!targets.length) continue;
    const wallId = saidWall ?? targets[0]!.wallId;
    if (targets.some((target) => target.wallId !== wallId)) continue;
    // Górne od modelu na tej ścianie albo bez ściany (model w Dograj często jej nie podaje).
    const mine = measurements.filter(
      (item) =>
        !known.has(item.id) &&
        item.dimensions &&
        (!item.placement ||
          (item.placement.wallId === wallId && item.placement.alongMm === null)) &&
        furnitureSpec(item.label).kind === "upper" &&
        // Okap to nie szafka górna: stawia go osobna reguła ("nad płytą okap").
        !/okap/iu.test(item.label),
    );
    // Model nie oddał żadnej górnej (test 10.3), a zdanie mówi, nad czym wiszą: standardowa szafka
    // górna nad każdą wskazaną dolną, nad którą jeszcze nic nie wisi (powtórzone zdanie nie dubluje).
    if (!mine.length) {
      const free = targets.filter(
        (target) =>
          !placed.some(
            (u) =>
              u.level === "upper" &&
              u.wallId === wallId &&
              u.alongMm < target.alongMm + target.widthMm &&
              target.alongMm < u.alongMm + u.widthMm,
          ),
      );
      if (free.length !== targets.length) continue;
      mine.push(
        hanging
          ? {
              id: `polka-wiszaca-glos-${Date.now().toString(36)}-nad`,
              label: "Półka wisząca",
              valueMm: HANGING_SHELF_MM.heightMm,
              dimensions: { widthMm: 600, ...HANGING_SHELF_MM },
              assumedDepth: true,
              assumedSize: true,
              confirmedSize: ["widthMm"],
              open: true,
            }
          : {
              id: `szafka-gorna-glos-${Date.now().toString(36)}-nad`,
              label: "Szafka górna",
              valueMm: DEFAULT_UPPER_CABINET.heightMm,
              dimensions: { ...DEFAULT_UPPER_CABINET },
              assumedDepth: true,
              assumedSize: true,
              confirmedSize: ["widthMm"],
            },
      );
    }
    // Jedna górna szafka dla kilku dolnych: kopia nad każdą; tyle co dolnych: po kolei; inaczej nie zgadujemy.
    if (mine.length !== 1 && mine.length !== targets.length) continue;
    // "Od blatu": blat jest nad wszystkimi wskazanymi dolnymi na tej samej wysokości (najwyższa + blat).
    const mount = counter
      ? Math.max(...targets.map((target) => target.unit.dimensions.heightMm)) +
        COUNTERTOP_MM +
        Number(counter[1])
      : undefined;
    const made = targets
      .map((target, index): MeasurementItem => {
        const template = mine.length === 1 ? mine[0]! : mine[index]!;
        return {
          ...template,
          id: mine.length === 1 && index > 0 ? `${template.id}-nad-${index + 1}` : template.id,
          dimensions: {
            ...template.dimensions!,
            widthMm: target.widthMm,
            // "500 od blatu" to odległość, nie wysokość: model potrafi ją wpisać jako wysokość szafki.
            ...(counter &&
            template.dimensions!.heightMm === Number(counter[1]) &&
            !/wysoko\p{L}*/iu.test(sentence)
              ? { heightMm: DEFAULT_UPPER_CABINET.heightMm }
              : {}),
          },
          placement: { wallId, alongMm: target.alongMm },
          ...(mount !== undefined
            ? { mountHeightMm: mount }
            : overMm !== null
              ? { mountHeightMm: target.topMm + overMm }
              : {}),
        };
      })
      .map((item) => ({ ...item, valueMm: item.dimensions!.heightMm }));
    const replaced = new Set(mine.map((item) => item.id));
    const found = measurements.findIndex((item) => replaced.has(item.id));
    const first = found < 0 ? measurements.length : found;
    measurements = [
      ...measurements.slice(0, first).filter((item) => !replaced.has(item.id)),
      ...made,
      ...measurements.slice(first).filter((item) => !replaced.has(item.id)),
    ];
  }
  return measurements === project.measurements ? project : { ...project, measurements };
}

/**
 * Górna szafka postawiona nad dolną (to samo miejsce i szerokość, np. "górne nad całą ścianą")
 * idzie za nią, gdy dolna zmieni szerokość albo miejsce (test 2026-12-17: narożna 1100 → 900,
 * a górna nad nią została na 1100). Górne z innym położeniem niż dolna zostają.
 */
export function withUppersFollowingLowers(
  before: MeasurementProject,
  after: MeasurementProject,
): MeasurementProject {
  const layoutBefore = getRoomLayout(before);
  const layoutAfter = getRoomLayout(after);
  if (!layoutBefore || !layoutAfter) return after;
  const was = placeFurniture(before, layoutBefore).placed.filter((u) => u.level === "floor");
  const now = new Map(
    placeFurniture(after, layoutAfter)
      .placed.filter((u) => u.level === "floor")
      .map((u) => [u.unit.id, u] as const),
  );
  let changed = false;
  const measurements = after.measurements.map((item) => {
    const along = item.placement?.alongMm;
    if (along == null || !item.dimensions || furnitureSpec(item.label).kind !== "upper") return item;
    const under = was.find(
      (u) =>
        u.wallId === item.placement!.wallId &&
        Math.abs(u.alongMm - along) < 1 &&
        Math.abs(u.widthMm - item.dimensions!.widthMm) < 1,
    );
    const moved = under && now.get(under.unit.id);
    if (!moved || moved.wallId !== under.wallId) return item;
    if (Math.abs(moved.alongMm - along) < 1 && Math.abs(moved.widthMm - item.dimensions.widthMm) < 1)
      return item;
    changed = true;
    return {
      ...item,
      placement: { ...item.placement!, alongMm: moved.alongMm },
      dimensions: { ...item.dimensions, widthMm: moved.widthMm },
    };
  });
  return changed ? { ...after, measurements } : after;
}
