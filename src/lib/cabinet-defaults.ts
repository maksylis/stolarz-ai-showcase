import { furnitureSpec } from "./furniture-type";
import type { FurnitureDimensions, MeasurementItem } from "./measurements";

const LOWER = { heightMm: 820, widthMm: 600, depthMm: 560 };
const UPPER = { heightMm: 720, widthMm: 600, depthMm: 320 };
const TALL = { heightMm: 2100, widthMm: 600, depthMm: 560 };
/** Komoda: typowa wysokość i głębokość (zapiski stolarza podają zwykle samą szerokość). */
const CHEST = { heightMm: 850, widthMm: 1000, depthMm: 450 };

/** Standardowe wymiary: tylko dla szafki dolnej, wiszącej i słupka nazwanych wprost. */
export function cabinetStandard(label: string): FurnitureDimensions | null {
  const name = label.toLocaleLowerCase("pl");
  if (/^s[łl]up(?:ek|ki|ka)(?!\p{L})|^wysok\p{L}*\s+zabudow/u.test(name)) return TALL;
  if (/^komod/u.test(name)) return CHEST;
  if (!/szafk/.test(name)) return null;
  if (furnitureSpec(label).kind === "upper") return UPPER;
  return /szafk\S*\s+(?:\S+\s+)?(?:doln|kuchenn)|zlew|pod\s+p[łl]yt/.test(name) ? LOWER : null;
}

const DIMENSION_TAIL =
  /[\s,;:—–-]+(?:o\s+|na\s+)?(?:szeroko\p{L}*|wysoko\p{L}*|g[łl][ęe]boko\p{L}*|szer\.?|wys\.?|g[łl]\.?)(?:\s*\d+(?:[.,]\d+)?)?(?:\s*(?:mm|cm|centymetr\p{L}*|milimetr\p{L}*))?\s*$/iu;

/** "Szafka dolna z szufladami szerokości" → "Szafka dolna z szufladami". */
export function cleanFurnitureLabel(label: string): string {
  let name = label.trim();
  if (furnitureSpec(name).type === "other") return name;
  while (DIMENSION_TAIL.test(name)) name = name.replace(DIMENSION_TAIL, "").trim();
  return name;
}

type Axis = keyof FurnitureDimensions & ("heightMm" | "widthMm" | "depthMm");

/** Uzupełnia brakujące wymiary standardowymi i oznacza je jako przyjęte. */
export function completeCabinet(
  label: string,
  given: Partial<Record<Axis, number>>,
):
  | (Pick<MeasurementItem, "valueMm" | "assumedDepth" | "assumedSize" | "confirmedSize"> & {
      dimensions: FurnitureDimensions;
    })
  | null {
  const standard = cabinetStandard(label);
  if (!standard) return null;
  const dimensions = { ...standard, ...given };
  const confirmed = (["heightMm", "widthMm"] as const).filter((axis) => given[axis] !== undefined);
  return {
    dimensions,
    valueMm: dimensions.heightMm,
    ...(given.depthMm === undefined ? { assumedDepth: true } : {}),
    ...(confirmed.length < 2 ? { assumedSize: true } : {}),
    ...(confirmed.length === 1 ? { confirmedSize: [...confirmed] } : {}),
  };
}

const axisOf = (label: string): Axis =>
  /wysoko/i.test(label) ? "heightMm" : /g[łl][ęe]boko/i.test(label) ? "depthMm" : "widthMm";

/**
 * Model bywa, że podaje szafkę jako pojedyncze wymiary ("Szafka dolna — szerokość"). Składa je
 * w jeden mebel z wymiarami, żeby dało się go narysować.
 */
export function completeSingles(items: MeasurementItem[]): MeasurementItem[] {
  const groups = new Map<
    string,
    { first: MeasurementItem; given: Partial<Record<Axis, number>> }
  >();
  const result: Array<MeasurementItem | string> = [];
  for (const item of items) {
    // Pojedynczy wymiar ma w nazwie oś; czystą nazwę przycinamy dopiero po jej odczytaniu.
    const name = item.label.replace(/[\s—–-]*(?:cok[óo]\p{L}*)\s*$/iu, "");
    const label = cleanFurnitureLabel(name);
    if (
      item.dimensions ||
      item.valueMm <= 0 ||
      !cabinetStandard(label) ||
      /cok[óo]/i.test(item.label)
    ) {
      result.push(item);
      continue;
    }
    const axis = axisOf(item.label);
    let group = groups.get(label);
    if (!group || group.given[axis] !== undefined) {
      group = { first: { ...item, label }, given: {} };
      groups.set(label, group);
      result.push(label);
    }
    group.given[axis] = item.valueMm;
  }
  return result.map((entry) => {
    if (typeof entry !== "string") return entry;
    const { first, given } = groups.get(entry)!;
    const { room: _room, valueMm: _value, ...rest } = first;
    return { ...rest, ...completeCabinet(entry, given)! };
  });
}
