import { furnitureSpec } from "./furniture-type";
import type { MeasurementItem } from "./measurements";

/**
 * "Na ścianie A dodaj cokół na całą szerokość szafek dolnych o wysokości 100 mm": cokół to
 * listwa pod szafkami dolnymi i słupkami ściany (jak blat, tylko od spodu), a nie osobny moduł
 * w rzędzie. Zapisujemy go jako cokół (interior.plinthMm) każdej szafki stojącej na tej ścianie —
 * stąd biorą go rysunek ściany, bryła 3D, BOM i raport.
 */
export interface PlinthRequest {
  /** Ściana z nagrania; null — wszystkie szafki stojące w układzie. */
  wallId: string | null;
  heightMm: number;
}

const PLINTH = /cok[óo][łl]\p{L}*/iu;
/** Standardowy cokół kuchenny, gdy wysokości nie podano. */
export const DEFAULT_PLINTH_MM = 100;
const MIN_PLINTH_MM = 30;
const MAX_PLINTH_MM = 250;
/** Mebel niższy niż to nie jest szafką, pod którą stoi cokół (np. sam "cokół 100" jako pozycja). */
const MIN_CABINET_MM = 300;

/** Zdania z cokołem dla całego ciągu / ściany (nie "szafka z cokołem 100" jednego mebla). */
export const isPlinthSentence = (sentence: string) =>
  PLINTH.test(sentence) &&
  /[śs]cian\p{L}*\s+[A-D](?!\p{L})|ca[łl]\p{L}*|wszystk\p{L}*|pod\s+szafk|pod\s+ci[ąa]g|dodaj/iu.test(
    sentence,
  );

export function detectPlinths(text: string): PlinthRequest[] {
  const requests: PlinthRequest[] = [];
  for (const match of text.matchAll(/[^.!?;]+/gu)) {
    const sentence = match[0];
    if (!isPlinthSentence(sentence)) continue;
    const wall = sentence.match(/[śs]cian\p{L}*\s+([A-D])(?!\p{L})/iu)?.[1]?.toUpperCase() ?? null;
    // Wysokość: "o wysokości 100", "wysokość 10 cm", "cokół 120", "100 mm".
    const found =
      sentence.match(/wysoko\p{L}*\s+(?:o\s+)?(\d+(?:[.,]\d+)?)\s*(mm|cm|centymetr\p{L}*)?/iu) ??
      sentence.match(
        /cok[óo][łl]\p{L}*\s+(?:o\s+)?(\d+(?:[.,]\d+)?)\s*(mm|cm|centymetr\p{L}*)?/iu,
      ) ??
      sentence.match(/(\d+(?:[.,]\d+)?)\s*(mm|cm|centymetr\p{L}*)(?!\p{L})/iu);
    let heightMm = DEFAULT_PLINTH_MM;
    if (found) {
      const value = Number(found[1]!.replace(",", "."));
      const mm = found[2] && /^c/iu.test(found[2]) ? value * 10 : value;
      if (mm >= MIN_PLINTH_MM && mm <= MAX_PLINTH_MM) heightMm = Math.round(mm);
    }
    requests.push({ wallId: wall, heightMm });
  }
  return requests;
}

const isPlinthItem = (item: MeasurementItem) => /^\s*cok[óo][łl]/iu.test(item.label);

/** Szafki dolne i słupki stojące na ścianie (bez wiszących, bez samego "cokołu"). */
const standsOn = (item: MeasurementItem, wallId: string | null) =>
  Boolean(item.dimensions) &&
  !isPlinthItem(item) &&
  furnitureSpec(item.label).kind !== "upper" &&
  item.dimensions!.heightMm >= MIN_CABINET_MM &&
  (wallId === null ? Boolean(item.placement) : item.placement?.wallId === wallId);

/**
 * Cokół z nagrania na szafkach ściany. Pozycja "Cokół", którą model zrobił z tego zdania jako
 * mebel (stawiany w rzędzie, a przy pełnej ścianie — poza obrysem), znika.
 */
export function withSpokenPlinths(
  items: MeasurementItem[],
  spoken: string,
): { items: MeasurementItem[]; message: string | null } {
  const requests = detectPlinths(spoken);
  if (!requests.length) return { items, message: null };
  let next = items.filter((item) => !isPlinthItem(item));
  const messages: string[] = [];
  for (const request of requests) {
    const where = request.wallId ? `na ścianie ${request.wallId}` : "w układzie";
    const targets = next.filter((item) => standsOn(item, request.wallId));
    if (!targets.length) {
      messages.push(`Cokół: ${where} nie ma szafek dolnych ani słupków.`);
      continue;
    }
    const ids = new Set(targets.map((item) => item.id));
    next = next.map((item) =>
      ids.has(item.id)
        ? {
            ...item,
            interior: {
              ...(item.interior ?? { plinthMm: null, columns: [] }),
              plinthMm: request.heightMm,
            },
          }
        : item,
    );
    const lengthMm = targets.reduce((sum, item) => sum + item.dimensions!.widthMm, 0);
    messages.push(
      `Cokół ${request.heightMm} mm pod szafkami ${where}: ${targets.length} szt., razem ${lengthMm} mm.`,
    );
  }
  return { items: next, message: messages.join(" ") };
}
