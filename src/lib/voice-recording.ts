import { diffMeasurements } from "./ai-measurements";
import { parseLayoutFallback } from "./layout-voice";
import { detectRun } from "./cabinet-run";
import { reconcileInstallations } from "./installation-speech";
import { guardLayoutPatch, spokenNumbers, type LayoutPatch } from "./layout-voice";
import { mergeVoiceResult, nicheWardrobeFromText, planVoiceResult } from "./layout-voice-apply";
import {
  parseDictatedMeasurements,
  type MeasurementItem,
  type MeasurementProject,
} from "./measurements";
import { withDigits } from "./number-words";
import { detectPlinths } from "./plinth-voice";
import type { VoiceResult } from "./voice.functions";

/** Co ekran nagrania dostał od modeli: dane wejściowe do odtworzenia wyniku bez zgadywania. */
export type RecordingInput = {
  /** Projekt z chwili kliknięcia "Zakończ" (z niego liczona jest różnica w tabeli). */
  current: MeasurementProject;
  /** Projekt w chwili odpowiedzi modeli (mógł dostać np. zdjęcie w trakcie). */
  latest: MeasurementProject;
  /** Cały tekst wypowiedzi zapisany w projekcie. */
  text: string;
  /** Część tekstu wysłana do modeli (przy dograniu tylko nowy fragment). */
  spoken: string;
  isAppended: boolean;
  /** Lista mebli od modelu. */
  parsed: VoiceResult<MeasurementItem[]>;
  /** Zmiany układu (po kontroli na serwerze) albo prosty parser przy błędzie usługi. */
  layoutPatch: LayoutPatch | null;
};

export type RecordingOutcome =
  /** Zapisać projekt i przejść do wyników; `info` to komunikat o ciągu, `confirmRemove` wymaga potwierdzenia. */
  | { kind: "save"; project: MeasurementProject; info?: string; confirmRemove?: string[] }
  /** Błąd usługi; `offerSimple` gdy można zaproponować prosty parser. */
  | { kind: "error"; message: string; offerSimple: boolean }
  /** Model nic nie zwrócił, ale prosty parser coś znajduje. */
  | { kind: "simple" }
  /** Nic do zapisania: użytkownik poprawia tekst. */
  | { kind: "empty" };

/**
 * Decyzja ekranu nagrania po odpowiedzi modeli, bez interfejsu: ta sama funkcja działa w aplikacji
 * i w testach odtwarzających zapisane nagrania.
 */
export function resolveRecording(input: RecordingInput): RecordingOutcome {
  const { current, latest, text, isAppended, parsed } = input;
  // Liczby słownie ("trzy tysiące sto"): wpisany tekst albo transkrypcja bez cyfr. Kontrola układu
  // na serwerze porównuje cyfry, więc przy takim tekście nic nie sprawdziła — powtarzamy ją tu.
  // Tekst zmieniony inaczej ("na metr" → "na 1 m"): instalacje odczytane na nowo — pozostałe
  // liczby kontrola już widziała.
  const spoken = withDigits(input.spoken);
  const layoutPatch = !input.layoutPatch
    ? parseLayoutFallback(spoken)
    : !spokenNumbers(input.spoken).length && spokenNumbers(spoken).length
      ? guardLayoutPatch(input.layoutPatch, spoken)
      : spoken !== input.spoken
        ? {
            ...input.layoutPatch,
            installations: reconcileInstallations(input.layoutPatch.installations, spoken),
          }
        : input.layoutPatch;
  const hasMeasurements = current.measurements.length > 0;
  const base = { ...latest, transcript: text, parsedTranscript: text };

  // Ciąg "na całą ścianę": liczony w aplikacji, razem z resztą nagrania.
  if (detectRun(spoken) || detectPlinths(spoken).length) {
    const plan = planVoiceResult(
      base,
      parsed.ok && parsed.data.length ? parsed.data : null,
      layoutPatch,
      spoken,
    );
    return { kind: "save", project: plan.project, ...(plan.run ? { info: plan.run } : {}) };
  }
  // Szafa we wnęce, której model nie zwrócił: z liczb wnęki, przed prostym parserem (ten tnie
  // zdanie na "Wnęka szerokość" i "Szafa z trzech modułów po"). Układ bez ścian ("Szafa na A")
  // nie zbuduje pomieszczenia — wtedy wnęka z liczb zdania.
  const niche =
    parsed.ok && parsed.data.length === 0 && !hasMeasurements && !layoutPatch?.walls.length
      ? nicheWardrobeFromText(spoken)
      : null;
  if (niche) return { kind: "save", project: mergeVoiceResult(base, [niche], null, spoken) };
  // Sam układ (bez mebli) też jest wynikiem nagrania.
  if (layoutPatch && (!parsed.ok || parsed.data.length === 0)) {
    return { kind: "save", project: mergeVoiceResult(base, null, layoutPatch, spoken) };
  }
  if (!parsed.ok) return { kind: "error", message: parsed.error, offerSimple: !hasMeasurements };
  if (parsed.data.length === 0) {
    // Gdy model nic nie zwrócił, próbujemy jeszcze prostego parsera, zanim odrzucimy tekst.
    // Prosty parser liczy tylko w mm: tekst w cm albo z przecinkami ("komoda 178,9", zapiski
    // stolarza) pociąłby na bezsensowne pozycje — wtedy lepiej poprosić o powtórzenie.
    const centimetres = /\d,\d|\bcm\b|centymetr/iu.test(text);
    return !hasMeasurements && !centimetres && parseDictatedMeasurements(text, []).length
      ? { kind: "simple" }
      : { kind: "empty" };
  }
  const { removed } = diffMeasurements(current.measurements, parsed.data);
  const project = mergeVoiceResult(base, parsed.data, layoutPatch, spoken);
  return isAppended && removed.length
    ? { kind: "save", project, confirmRemove: removed.map((item) => item.label) }
    : { kind: "save", project };
}
