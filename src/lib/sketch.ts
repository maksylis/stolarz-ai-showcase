import { mergeMeasurements } from "./ai-measurements";
import { toLayoutPatch, type LayoutPatch } from "./layout-voice";
import type { MeasurementItem, MeasurementMode } from "./measurements";

/** Największe zdjęcie szkicu wysyłane do odczytu (po kompresji jest ok. 300 KB). */
export const SKETCH_MAX_BYTES = 4 * 1024 * 1024;
const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Czy to poprawne zdjęcie do wysłania (typ i rozmiar). */
export function isSketchDataUrl(value: string): boolean {
  return value.length <= (SKETCH_MAX_BYTES * 4) / 3 + 64 && DATA_URL.test(value);
}

/** Dopisek do promptów: dane pochodzą z obrazu, a nie z nagrania. */
export const SKETCH_NOTE = `

ŹRÓDŁO DANYCH: zamiast NAGRANIA dostajesz ZDJĘCIE odręcznego szkicu, rzutu architekta albo
zdjęcie z budowy z dopisanymi wymiarami. Odczytaj tylko liczby, które są NAPISANE na obrazie,
i przypisz je do elementów, przy których stoją (strzałki, linie wymiarowe). Nie mierz niczego
"na oko" ze skali rysunku. Nieczytelna albo niepewna liczba = null. Liczby na szkicach
stolarskich są zwykle w mm, ale gdy przy wymiarach jest "cm" albo wartości typu 60, 82, 240
dotyczą mebla lub ściany — to centymetry. Niczego nie usuwaj (removeIds = []).
WIDOK Z PRZODU: wysokość szafki to front RAZEM z cokołem (front 72 i cokół 12 → heightMm 840,
plinthMm 120). Wymiar od blatu do szafki wiszącej to odstęp, nie wysokość mebla.
NIE twórz pozycji z napisów objaśniających ("blat od 2 cm", "barek max 115 cm", "cokół 10–15 cm"),
z samych urządzeń (piekarnik, ekspres, zlew, płyta) ani z mebli bez żadnego wymiaru na rysunku.
placements = [] — ustawienie mebli na ścianach ze zdjęcia jest zbyt niepewne.`;

export interface SketchReading {
  items: MeasurementItem[];
  layout: LayoutPatch | null;
}

/**
 * Odpowiedzi modelu (meble w formacie zmian + układ) jako zmiany projektu. Ze zdjęcia nic nie
 * znika: usunięcia z odpowiedzi są pomijane.
 */
export function toSketchReading(
  current: MeasurementItem[],
  measurements: unknown,
  layout: unknown,
  mode: MeasurementMode,
): SketchReading {
  const changes = (measurements as { changes?: unknown } | null)?.changes;
  const items = mergeMeasurements(current, { changes, removeIds: [] }, mode);
  // Ustawienie mebli ze zdjęcia pomijamy (model myli urządzenia z szafkami).
  const patch = { ...toLayoutPatch(layout), placements: [] };
  const empty =
    !patch.shape &&
    [patch.walls, patch.openings, patch.installations, patch.deviations, patch.placements].every(
      (list) => !list.length,
    ) &&
    patch.cornersDeg.every((angle) => angle === null) &&
    patch.heightMm === null &&
    !patch.island &&
    !patch.ceilingSlope;
  return { items, layout: empty ? null : patch };
}
