/**
 * Podgląd Dograj: lista mebli taka, jaka trafi do projektu po zapisie — z tego samego wyniku
 * (planVoiceResult), a nie z surowej odpowiedzi modelu. Dzięki temu "górne nad X i Y", usunięcia,
 * dodania ze zdania i poprawki wymiarów wyglądają w podglądzie tak samo jak po zatwierdzeniu.
 * Szafki ciągu "na całą ścianę" pokazuje osobny wiersz z opisem ciągu, więc tu ich nie ma.
 */
import { detectRun, withoutRunItems } from "./cabinet-run";
import type { LayoutPatch } from "./layout-voice";
import { planVoiceResult } from "./layout-voice-apply";
import type { MeasurementItem, MeasurementProject } from "./measurements";
import { spokenUnknownAdditions } from "./spoken-additions";
import { wordStem } from "./spoken-removal";

export interface VoicePreview {
  /** Meble po zapisie (bez szafek wyliczonego ciągu). */
  items: MeasurementItem[];
  /** Opis wyliczonego ciągu albo powód, dla którego go nie ma. */
  run: string | null;
  /** Zdanie zamawiało ciąg i aplikacja go policzyła. */
  ranRun: boolean;
  /** "Dodaj łóżko …": meble ze zdania, których aplikacja nie zna i których nie dodała. */
  unrecognized: string[];
  /**
   * Ściany mebli po zapisie: nowy mebel ("Regał → ściana B") i mebel, który zmienił ścianę
   * ("Biurko: ściana B → A") — z wyniku, nie z propozycji modelu (test 14: model przenosił biurko,
   * aplikacja je zostawiła, a podgląd i tak pisał "Biurko → ściana A").
   */
  walls: string[];
}

export function previewVoiceResult(
  project: MeasurementProject,
  items: MeasurementItem[] | null,
  layout: LayoutPatch | null,
  spoken: string,
): VoicePreview {
  const plan = planVoiceResult(project, items, layout, spoken);
  const after = plan.project.measurements;
  const ranRun = Boolean(plan.run && detectRun(spoken));
  // Nazwa nieznana, ale mebel i tak trafił do wyniku (np. model nazwał go po swojemu): nie straszymy.
  const known = new Set(project.measurements.map((item) => item.id));
  const stemsOf = (label: string) => (label.match(/\p{L}{3,}/gu) ?? []).map(wordStem);
  const addedStems = new Set(
    after.filter((item) => !known.has(item.id)).flatMap((item) => stemsOf(item.label)),
  );
  const unrecognized = spokenUnknownAdditions(spoken).filter(
    (name) => !stemsOf(name).some((stem) => addedStems.has(stem)),
  );
  const wallName = (id: string) => (id === "island" ? "wyspa" : `ściana ${id}`);
  const old = new Map(project.measurements.map((item) => [item.id, item.placement?.wallId]));
  const walls = after.flatMap((item) => {
    const now = item.placement?.wallId;
    if (!now || !item.dimensions) return [];
    if (!old.has(item.id)) return [`${item.label} → ${wallName(now)}`];
    const was = old.get(item.id);
    return was && was !== now ? [`${item.label}: ${wallName(was)} → ${wallName(now)}`] : [];
  });
  return {
    walls,
    unrecognized,
    items: ranRun ? withoutRunItems(after, project.measurements) : after,
    run: plan.run,
    ranRun,
  };
}
