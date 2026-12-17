import { APP_LINE_PREFIX } from "./app-decisions";
import type { LayoutPatch } from "./layout-voice";
import { missingDimensions } from "./layout-checklist";
import { mergeVoiceResult } from "./layout-voice-apply";
import { loadProjects, type MeasurementItem, type MeasurementProject } from "./measurements";
import type { VoiceResult } from "./voice.functions";
import { resolveRecording } from "./voice-recording";

/**
 * Dziennik surowych odpowiedzi modeli: ostatnie nagrania zostają w tym telefonie, żeby prawdziwe
 * nagranie dało się odtworzyć w teście dokładnie tą samą ścieżką co w aplikacji. Użytkownik sam
 * wysyła go twórcy przyciskiem "Wyślij dziennik testu" (po zgodzie); u twórcy dalej działa eksport
 * z konsoli przeglądarki: copy(localStorage.getItem("stolarz_voice_log_v1"))
 */
export const VOICE_LOG_KEY = "stolarz_voice_log_v1";
const MAX_ENTRIES = 20;

export type VoiceLogEntry = {
  at: string;
  /** "pomiar" — ekran nagrania; "dogrywanie" — okno "Dograj / aktualizuj głosem". */
  screen: "pomiar" | "dogrywanie";
  text: string;
  spoken: string;
  isAppended: boolean;
  /** Projekt przed nagraniem (bez zdjęć). */
  before: MeasurementProject;
  parsed: VoiceResult<MeasurementItem[]>;
  layoutPatch: LayoutPatch | null;
  /**
   * Linie "Do zmierzenia" o ustawieniu przyjętym przez aplikację po tym nagraniu — miara
   * zgadywania (im więcej, tym gorzej). Brak pól: nie dało się policzyć.
   */
  appLineCount?: number;
  appLines?: string[];
};

type NewEntry = Omit<VoiceLogEntry, "at" | "appLineCount" | "appLines">;

/** Pomiar po tym nagraniu, tą samą ścieżką co w aplikacji, i jego linie o przyjętym ustawieniu. */
function appLinesAfter(entry: NewEntry): Pick<VoiceLogEntry, "appLineCount" | "appLines"> {
  try {
    let project: MeasurementProject | null = null;
    if (entry.screen === "pomiar") {
      const outcome = resolveRecording({
        ...entry,
        current: entry.before,
        latest: entry.before,
      });
      if (outcome.kind === "save") project = outcome.project;
    } else if (entry.parsed.ok || entry.layoutPatch) {
      const transcript = [entry.before.transcript, entry.spoken].filter(Boolean).join(" ");
      project = mergeVoiceResult(
        { ...entry.before, transcript },
        entry.parsed.ok ? entry.parsed.data : entry.before.measurements,
        entry.layoutPatch,
        entry.spoken,
      );
    }
    if (!project) return {};
    const lines = missingDimensions(project)
      .filter((line) => line.id.startsWith(APP_LINE_PREFIX))
      .map((line) => `${line.where}: ${line.text}`);
    return { appLineCount: lines.length, appLines: lines };
  } catch {
    return {};
  }
}

export function logVoiceResponse(entry: NewEntry): void {
  if (typeof window === "undefined") return;
  try {
    const log = readVoiceLog();
    log.push({
      at: new Date().toISOString(),
      ...entry,
      before: { ...entry.before, photos: [] },
      ...appLinesAfter(entry),
    });
    window.localStorage.setItem(VOICE_LOG_KEY, JSON.stringify(log.slice(-MAX_ENTRIES)));
  } catch (error) {
    // Dziennik jest pomocniczy: pełna pamięć przeglądarki nie może zablokować zapisu projektu.
    console.warn("Nie zapisano odpowiedzi modeli do dziennika", error);
  }
}

/** Zapisane wpisy dziennika (puste, gdy brak albo zapis jest uszkodzony). */
/** "Wyczyść dziennik": po wysłaniu następny plik ma tylko nowe nagrania. */
export function clearVoiceLog(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(VOICE_LOG_KEY);
  } catch {
    // Pamięć przeglądarki niedostępna: nie ma czego czyścić.
  }
}

export function readVoiceLog(): VoiceLogEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(VOICE_LOG_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as VoiceLogEntry[]) : [];
  } catch {
    return [];
  }
}

/** Plik do wysłania twórcy: wpisy dziennika, uwagi użytkownika i krótka informacja o telefonie. */
export interface VoiceLogExport {
  format: "stolarz-ai-dziennik-testu-v1";
  exportedAt: string;
  /** Uwagi użytkownika: co się zgadzało, co nie, co zaskoczyło. */
  note: string;
  device: { userAgent: string; viewport: string };
  entries: VoiceLogEntry[];
  /**
   * Te same pomiary w obecnym stanie (po ręcznych poprawkach, bez zdjęć): różnica względem
   * wyniku dyktowania pokazuje, co było źle, bez opisywania.
   */
  projects: MeasurementProject[];
}

export function buildVoiceLogExport(note: string, now = new Date()): VoiceLogExport {
  const hasWindow = typeof window !== "undefined";
  const entries = readVoiceLog();
  const recorded = new Set(entries.map((entry) => entry.before?.id));
  return {
    format: "stolarz-ai-dziennik-testu-v1",
    exportedAt: now.toISOString(),
    note: note.trim(),
    device: {
      userAgent: hasWindow ? window.navigator.userAgent : "",
      viewport: hasWindow ? `${window.innerWidth}x${window.innerHeight}` : "",
    },
    entries,
    projects: loadProjects()
      .filter((project) => recorded.has(project.id))
      .map((project) => ({ ...project, photos: [] })),
  };
}

/** Nazwa pliku z datą: "stolarz-dziennik-testu-2026-12-07.txt". */
export function voiceLogFileName(now = new Date()): string {
  return `stolarz-dziennik-testu-${now.toISOString().slice(0, 10)}.txt`;
}

export type VoiceLogShare = "shared" | "downloaded" | "cancelled";

/**
 * Wysyła dziennik przez systemowe okno udostępniania (Messenger, WhatsApp, e-mail…). Plik ma
 * rozszerzenie .txt (typ text/plain), bo przeglądarki telefonów nie udostępniają plików .json.
 * Bez udostępniania plików (komputer) zapisuje go w pobranych.
 */
export async function shareVoiceLog(note: string, now = new Date()): Promise<VoiceLogShare> {
  const body = JSON.stringify(buildVoiceLogExport(note, now), null, 1);
  const file = new File([body], voiceLogFileName(now), { type: "text/plain" });
  const nav = window.navigator;
  if (typeof nav.canShare === "function" && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: "Dziennik testu Stolarz AI" });
      return "shared";
    } catch (error) {
      // Zamknięcie okna udostępniania to nie błąd; inny błąd przechodzi do pobrania pliku.
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}

/** Cały plik jako tekst do schowka (gdy telefon nie umie udostępniać plików). */
export async function copyVoiceLog(note: string, now = new Date()): Promise<void> {
  await window.navigator.clipboard.writeText(
    JSON.stringify(buildVoiceLogExport(note, now), null, 1),
  );
}
