import { getCabinetUnits } from "./furniture";
import {
  analyzeRedFlags,
  withUpdatedMeasurements,
  type MeasurementItem,
  type MeasurementProject,
  type RedFlagWarning,
} from "./measurements";

const moduleCountertop = (main: MeasurementProject, id: string) =>
  getCabinetUnits(main).find((unit) => unit.id === id)?.countertop ?? false;

/**
 * Jeden mebel ze zlecenia jako osobny, mały projekt (widok warsztatowy bez ścian). To tylko
 * widok — zapis zawsze wraca do projektu głównego przez mergeModule.
 */
export function moduleProject(main: MeasurementProject, id: string): MeasurementProject | null {
  const item = main.measurements.find((entry) => entry.id === id && entry.dimensions);
  if (!item) return null;
  const { placement: _placement, ...rest0 } = item;
  const alone = { ...rest0, countertop: moduleCountertop(main, id) };
  const { layout: _layout, parsedTranscript: _parsed, ...rest } = main;
  // Uwagi samego mebla oraz te z całego projektu, które go dotyczą (np. kolizja).
  const flags = new Map<string, RedFlagWarning>(
    [...analyzeRedFlags([alone]), ...main.redFlags.filter((flag) => flag.elementId === id)].map(
      (flag) => [flag.id, flag],
    ),
  );
  return {
    ...rest,
    title: item.label,
    address: [main.title, main.address].filter(Boolean).join(" • "),
    measurementMode: "furniture",
    transcript: "",
    photos: [],
    measurements: [alone],
    redFlags: [...flags.values()],
  };
}

/**
 * Przenosi zmiany z widoku modułu do projektu: mebel zachowuje miejsce w układzie i kolejność,
 * usunięty znika, a dodane (np. głosem) trafiają na koniec listy.
 */
export function mergeModule(
  main: MeasurementProject,
  id: string,
  measurements: MeasurementItem[],
): MeasurementProject {
  const edited = measurements.find((entry) => entry.id === id);
  const known = new Set(main.measurements.map((entry) => entry.id));
  const list = main.measurements.flatMap((entry) => {
    if (entry.id !== id) return [entry];
    if (!edited) return [];
    const { placement: _view, countertop, ...changes } = edited;
    // Blat dopisany na potrzeby widoku modułu nie trafia do projektu; zmieniony — tak.
    const asked = countertop !== moduleCountertop(main, id) ? countertop : entry.countertop;
    return [
      {
        ...changes,
        ...(asked === undefined ? {} : { countertop: asked }),
        ...(entry.placement ? { placement: entry.placement } : {}),
      },
    ];
  });
  return withUpdatedMeasurements(main, [
    ...list,
    ...measurements.filter((entry) => !known.has(entry.id)),
  ]);
}
