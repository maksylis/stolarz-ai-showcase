import { furnitureSpec } from "./furniture-type";
import type { MeasurementItem } from "./measurements";

/** Poniżej tej wartości wymiar mebla to na pewno centymetry ("wysokości 72" = 720 mm). */
export const CM_BELOW_MM = 150;

const UNITS = { cm: "(?:cm(?!\\p{L})|centymetr)", mm: "(?:mm(?!\\p{L})|milimetr)" };

const AXES = ["heightMm", "widthMm", "depthMm"] as const;
type Axis = (typeof AXES)[number];
const AXIS_WORDS: Record<Axis, string> = {
  heightMm: "wysoko\\p{L}*",
  widthMm: "szeroko\\p{L}*",
  depthMm: "g[łl][ęe]boko\\p{L}*",
};

/** Czy w nagraniu padło "<value> cm" / "<value> mm". */
export function saidWithUnit(value: number, text: string, unit: keyof typeof UNITS): boolean {
  const number = String(value).replace(".", "[.,]");
  return new RegExp(`(?<![\\d.,])${number}\\s*${UNITS[unit]}`, "iu").test(text);
}

/** Wartość z jawnymi centymetrami, której model nie przeliczył. */
export const fromSpokenCm = (value: number, text: string): number =>
  saidWithUnit(value, text, "cm") && !saidWithUnit(value, text, "mm") ? value * 10 : value;

/** Wymiar szafki (wysokość, szerokość, głębokość) w mm. */
export function cabinetMm(value: number, text: string, axis?: Axis): number {
  if (saidWithUnit(value, text, "mm")) return value;
  if (value < CM_BELOW_MM) return value * 10;
  // "szerokość 600, głębokość 600 centymetrów": ta sama liczba, ale cm tylko przy jednej osi.
  const times = text.match(new RegExp(`(?<![\\d.,])${value}(?![\\d])`, "g"))?.length ?? 0;
  if (axis && times > 1) {
    const own = new RegExp(
      `${AXIS_WORDS[axis]}[^\\d]{0,15}${value}\\s*${UNITS.cm}|(?<![\\d.,])${value}\\s*${UNITS.cm}\\s*${AXIS_WORDS[axis]}`,
      "iu",
    );
    return own.test(text) ? value * 10 : value;
  }
  return fromSpokenCm(value, text);
}

/** "szerokość 600 [cm]" → wartość w mm; null, gdy kolejność słów jest niejednoznaczna. */
function spokenAxis(text: string, axis: Axis): number | null {
  // "600 szerokości 2400 wysokości": liczby stoją przed nazwami — nie zgadujemy.
  if (
    /\d\s*(?:cm|mm|centymetr\p{L}*|milimetr\p{L}*)?\s+(?:szeroko|wysoko|g[łl][ęe]boko)/iu.test(text)
  )
    return null;
  const found = [
    ...text.matchAll(
      new RegExp(
        `${AXIS_WORDS[axis]}\\s*:?\\s*(\\d{2,5})(?!\\d)(\\s*(?:${UNITS.cm}|${UNITS.mm}))?`,
        "giu",
      ),
    ),
  ];
  if (found.length !== 1) return null;
  const value = Number(found[0]![1]);
  const unit = found[0]![2]?.trim().toLocaleLowerCase("pl") ?? "";
  if (/^(?:cm|centy)/.test(unit)) return value * 10;
  return !unit && value < CM_BELOW_MM ? value * 10 : value;
}

const SINGLE_AXIS = /wysoko|szeroko|g[łl][ęe]boko/i;
const isFurniture = (label: string) => furnitureSpec(label).type !== "other";

/**
 * Poprawia wymiary mebli z nagrania, które zostały w centymetrach. Zmienia tylko to, co nagranie
 * dodało lub zmieniło — zapisanych (np. wpisanych ręcznie) wartości nie rusza.
 */
export function fixCabinetCentimetres(
  before: MeasurementItem[],
  after: MeasurementItem[],
  transcript: string,
): MeasurementItem[] {
  return after.map((item) => {
    const old = before.find((other) => other.id === item.id);
    if (!isFurniture(item.label)) return item;
    if (item.dimensions) {
      const dimensions = { ...item.dimensions };
      for (const axis of AXES) {
        const value = dimensions[axis];
        if (value === old?.dimensions?.[axis]) continue;
        const spoken = spokenAxis(transcript, axis);
        // Model potrafi pomylić jednostki między osiami (×10 / ÷10) — liczy się to, co padło.
        dimensions[axis] =
          spoken !== null && (value === spoken * 10 || value * 10 === spoken)
            ? spoken
            : cabinetMm(value, transcript, axis);
      }
      return { ...item, dimensions, valueMm: dimensions.heightMm };
    }
    // Pojedynczy wymiar mebla ("Szafka wisząca — wysokość").
    if (!SINGLE_AXIS.test(item.label) || item.valueMm <= 0 || item.valueMm === old?.valueMm) {
      return item;
    }
    return { ...item, valueMm: cabinetMm(item.valueMm, transcript) };
  });
}
