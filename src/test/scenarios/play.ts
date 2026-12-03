import { mergeMeasurements, toMeasurementItems } from "@/lib/ai-measurements";
import { fixCabinetCentimetres } from "@/lib/centimetres";
import { getCabinetUnits, getFronts } from "@/lib/furniture";
import { missingDimensions } from "@/lib/layout-checklist";
import { placeFurniture } from "@/lib/layout-placement";
import { guardLayoutPatch, hasLayoutCue, isEmptyPatch, toLayoutPatch } from "@/lib/layout-voice";
import { planVoiceResult } from "@/lib/layout-voice-apply";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type MeasurementItem,
  type MeasurementProject,
  type RedFlagWarning,
} from "@/lib/measurements";
import { dropUnspoken } from "@/lib/spoken-guard";

/**
 * Scenariusz z montażu: nagranie + odpowiedzi modelu (zasymulowane albo nagrane z prawdziwego
 * modelu) + oczekiwania. Pliki w ./data/*.json — nowy scenariusz to nowy plik, bez kodu.
 *
 * Dwa rodzaje:
 * - układ pomieszczenia (kuchnia L / U / wnęka / z wyspą): `items` (lista mebli) + `patch`
 *   (odpowiedź modelu od układu),
 * - meble (szafa, szafka z szufladami, półkami, drążkami): `payload` (odpowiedź modelu od
 *   pomiarów, jak z API).
 */
export interface Scenario {
  title: string;
  /** "simulated" = odpowiedź modelu napisana ręcznie; "recorded" = zapis z prawdziwego modelu. */
  source: "simulated" | "recorded";
  /** Tryb projektu: "room" (pomiar pomieszczenia, domyślny w aplikacji) albo "furniture". */
  mode?: "room" | "furniture";
  /** Nagrane: model i data nagrania. */
  model?: string;
  recordedAt?: string;
  /** Luki ujawnione przez scenariusz (do decyzji), zanim staną się oczekiwaniami. */
  knownGaps?: string[];
  text: string;
  /** Układ: lista z nagrania o meblach: [nazwa, wysokość, szerokość, głębokość]. */
  items?: Array<[string, number, number, number]>;
  /** Układ: odpowiedź modelu od układu (surowy JSON, jak z API). */
  patch?: unknown;
  /** Meble: odpowiedź modelu od pomiarów ({ items: [...] }, jak z API). */
  payload?: unknown;
  /**
   * "Dograj / aktualizuj głosem" na projekcie z powyższego nagrania: tekst dogrania, odpowiedź
   * modelu w trybie aktualizacji ({ changes, removeIds }) i odpowiedź od układu.
   */
  update?: { text: string; payload: unknown; patch?: unknown };
  expect?: {
    openings?: Array<Record<string, unknown>>;
    openingCount?: number;
    installations?: Array<[string, string, number, number | null]>;
    installationCount?: number;
    /** Klucz "ściana:poziom" (floor / upper) → lista [nazwa, odległość, szerokość, wysokość]. */
    placed?: Record<string, Array<[string, number, number, number]>>;
    island?: Record<string, unknown>;
    /** Blendy: [ściana, od, szerokość]. */
    blendas?: Array<[string, number, number]>;
    /** Cokoły ścian w zestawieniu: [ściana, wysokość, długość]. */
    plinths?: Array<[string, number, number]>;
    /** Komunikat po nagraniu (ciąg, cokół) zawiera te fragmenty. */
    run?: string[];
    /** Żadna pozycja projektu nie ma takiej nazwy (np. "Cokół" jako mebel). */
    noLabels?: string[];
    /** Meble: [nazwa, wysokość, szerokość, głębokość] i kolumny wnętrza [półki, drążki, szuflady]. */
    cabinets?: Array<{
      label: string;
      size?: [number, number, number];
      columns?: number[][];
      /** Zabudowa otwarta: bez frontów (liczba frontów 0). */
      open?: boolean;
      /** Własne elementy: [nazwa, liczba, rozmiar]. */
      details?: Array<[string, number | null, string]>;
    }>;
    flags?: string[];
    noFlags?: string[];
    todo?: string[];
  };
}

export const cabinet = (
  id: string,
  [label, h, w, d]: NonNullable<Scenario["items"]>[number],
): MeasurementItem => ({
  id,
  label,
  valueMm: h,
  dimensions: { heightMm: h, widthMm: w, depthMm: d },
});

export interface Played {
  project: MeasurementProject;
  run: string | null;
  flags: RedFlagWarning[];
  todo: string[];
  placed: Record<string, Array<[string, number, number, number]>>;
  cabinets: Array<{
    label: string;
    size: [number, number, number];
    columns: number[][];
    open: boolean;
    fronts: number;
    details: Array<[string, number | null, string]>;
  }>;
}

/** Przepuszcza scenariusz przez cały tor: strażnik → układ lub pomiary → audyt → lista pomiarów. */
export function play(s: Scenario): Played {
  const mode = s.mode ?? "furniture";
  const created = createMeasurementProject(s.title, "Test", "scenariusz", mode);
  let project = created;
  let run: string | null = null;
  if (s.source === "recorded") {
    // Nagrane odpowiedzi modelu: ten sam tor co aplikacja po "ZAKOŃCZ" — pomiary i układ razem,
    // układ tylko przy słowach o pomieszczeniu, pusty układ = brak zmian układu.
    const items = dropUnspoken(
      [],
      fixCabinetCentimetres([], toMeasurementItems(s.payload, mode), s.text),
      s.text,
    );
    const guarded =
      s.patch && hasLayoutCue(s.text) ? guardLayoutPatch(toLayoutPatch(s.patch), s.text) : null;
    const patch = guarded && !isEmptyPatch(guarded) ? guarded : null;
    ({ project, run } = planVoiceResult(created, items.length ? items : null, patch, s.text));
  } else if (s.payload !== undefined) {
    const items = dropUnspoken(
      [],
      fixCabinetCentimetres([], toMeasurementItems(s.payload, "furniture"), s.text),
      s.text,
    );
    project = { ...created, measurements: items };
  } else {
    const items = (s.items ?? []).map((item, i) => cabinet(`m-${i}`, item));
    ({ project, run } = planVoiceResult(
      created,
      items,
      guardLayoutPatch(toLayoutPatch(s.patch), s.text),
      s.text,
    ));
  }

  if (s.update) {
    // Dogranie: model zwraca zmiany względem zapisanych pozycji, scala je aplikacja.
    const before = project.measurements;
    const merged = mergeMeasurements(before, s.update.payload, mode);
    const items = dropUnspoken(
      before,
      fixCabinetCentimetres(before, merged, s.update.text),
      s.update.text,
    );
    const guarded =
      s.update.patch && hasLayoutCue(s.update.text)
        ? guardLayoutPatch(toLayoutPatch(s.update.patch), s.update.text)
        : null;
    const patch = guarded && !isEmptyPatch(guarded) ? guarded : null;
    ({ project, run } = planVoiceResult(project, items, patch, s.update.text));
  }

  const layout = project.layout;
  const placed: Played["placed"] = {};
  if (layout) {
    const placement = placeFurniture(project, layout);
    for (const unit of [...placement.placed].sort((a, b) => a.alongMm - b.alongMm)) {
      (placed[`${unit.wallId}:${unit.level}`] ??= []).push([
        unit.unit.label,
        unit.alongMm,
        unit.widthMm,
        unit.topMm - unit.bottomMm,
      ]);
    }
  }
  return {
    project,
    run,
    flags: analyzeRedFlags(project.measurements, layout),
    todo: missingDimensions(project).map((item) => item.text),
    placed,
    cabinets: getCabinetUnits(project).map((unit) => ({
      label: unit.label,
      size: [unit.dimensions.heightMm, unit.dimensions.widthMm, unit.dimensions.depthMm],
      columns: unit.interior.columns.map((c) => [c.shelves, c.rods, c.drawers]),
      open: unit.open === true,
      fronts: getFronts(unit).length,
      details: (unit.interior.details ?? []).map((d) => [d.name, d.count, d.size]),
    })),
  };
}
