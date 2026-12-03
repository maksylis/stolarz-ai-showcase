import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Camera, ChevronLeft, Loader2, Mic, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ProjectTile } from "@/components/icons/FurnitureIcons";
import { VoiceVisualizer } from "@/components/VoiceVisualizer";
import { useAudioRecorder } from "@/hooks/use-audio-recorder";
import { diffMeasurements } from "@/lib/ai-measurements";
import { CUE_LEAD_MS, delay, playCue } from "@/lib/audio";
import {
  loadProjects,
  parseDictatedMeasurements,
  saveProject,
  withUpdatedMeasurements,
  type MeasurementProject,
} from "@/lib/measurements";
import { detectRun } from "@/lib/cabinet-run";
import { mergeVoiceResult, planVoiceResult } from "@/lib/layout-voice-apply";
import { detectPlinths } from "@/lib/plinth-voice";
import { addPhotos, compressImage } from "@/lib/photos";
import { requestLayoutPatch } from "@/lib/layout-voice-request";
import { parseTranscript, transcribeAudio } from "@/lib/voice.functions";

export const Route = createFileRoute("/pomiar/$projectId")({
  head: () => ({
    meta: [
      { title: "Aktywny Pomiar — Dyktowanie wymiarów" },
      {
        name: "description",
        content: "Dyktuj wymiary w milimetrach głosem i dodawaj zdjęcia pomieszczenia.",
      },
      { property: "og:title", content: "Aktywny Pomiar — Dyktowanie wymiarów" },
      {
        property: "og:description",
        content: "Dyktuj wymiary w milimetrach głosem i dodawaj zdjęcia pomieszczenia.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ActiveMeasurementPage,
});

function ActiveMeasurementPage() {
  const { projectId } = Route.useParams();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ringsRef = useRef<HTMLDivElement | null>(null);
  const isStartingRef = useRef(false);
  // Ekran reaguje od razu, choć mikrofon rusza dopiero po sygnale.
  const [isStarting, setIsStarting] = useState(false);
  // Aktualny projekt dla operacji asynchronicznych (np. zdjęcie dodane w trakcie transkrypcji).
  const projectRef = useRef<MeasurementProject | null>(null);
  const transcriptRef = useRef("");
  const isMountedRef = useRef(true);
  const [project, setProject] = useState<MeasurementProject | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [transcript, setTranscriptState] = useState("");
  const [isEditingText, setIsEditingText] = useState(false);
  const [processing, setProcessing] = useState<"transcribing" | "parsing" | null>(null);

  const setTranscript = (value: string) => {
    transcriptRef.current = value;
    setTranscriptState(value);
  };

  const recorder = useAudioRecorder({
    onLimitReached: () => {
      toast.info("Osiągnięto limit 5 minut nagrania");
      void finishRecording();
    },
  });

  useEffect(() => {
    const found = loadProjects().find((item) => item.id === projectId) ?? null;
    projectRef.current = found;
    setProject(found);
    setTranscript(found?.transcript ?? "");
    setIsLoaded(true);
  }, [projectId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const saveActiveProject = (update: MeasurementProject): boolean => {
    // Przy pierwszej zmianie tekstu zapamiętujemy, co było już ujęte w wymiarach.
    const previous = projectRef.current;
    const nextProject =
      previous?.measurements.length &&
      update.parsedTranscript === undefined &&
      update.transcript !== previous.transcript
        ? { ...update, parsedTranscript: previous.transcript }
        : update;
    if (!saveProject(nextProject)) {
      toast.error(
        "Nie udało się zapisać danych. Zdjęcie może być zbyt duże dla pamięci przeglądarki.",
      );
      return false;
    }
    projectRef.current = nextProject;
    setProject(nextProject);
    return true;
  };

  /** Zatrzymuje nagranie i dopisuje transkrypcję. Zwraca false, gdy się nie udało. */
  const finishRecording = async (): Promise<boolean> => {
    setProcessing("transcribing");
    try {
      const audio = await recorder.stop();
      // Sygnał dopiero po wyłączeniu mikrofonu, żeby nie trafił do nagrania.
      void playCue("stop");
      if (!audio) {
        toast.error("Nagranie jest puste — spróbuj ponownie");
        return false;
      }
      const form = new FormData();
      form.append("audio", audio);
      const result = await transcribeAudio({ data: form });
      if (!result.ok) {
        toast.error(result.error);
        return false;
      }
      if (!result.data) {
        toast.error("Nie rozpoznano mowy — spróbuj ponownie");
        return false;
      }
      const current = projectRef.current;
      if (!current) return false;
      const combined = [transcriptRef.current.trim(), result.data].filter(Boolean).join(" ");
      setTranscript(combined);
      setIsEditingText(true);
      return saveActiveProject({ ...current, transcript: combined });
    } catch (error) {
      console.error(error);
      toast.error("Nie udało się wysłać nagrania. Sprawdź połączenie i spróbuj ponownie.");
      return false;
    } finally {
      setProcessing(null);
    }
  };

  const handleToggleMic = async () => {
    if (!project || processing || isStartingRef.current) return;
    if (recorder.isRecording) {
      if (await finishRecording()) toast.info("Sprawdź rozpoznany tekst");
      return;
    }
    isStartingRef.current = true;
    setIsStarting(true);
    try {
      // Najpierw sygnał (w geście kliknięcia), potem mikrofon: iOS w trybie nagrywania
      // tłumi dźwięki, a sygnał nie może trafić do transkrypcji.
      await playCue("start");
      await delay(CUE_LEAD_MS);
      if (!isMountedRef.current) return;
      const error = await recorder.start();
      if (error) toast.error(error);
    } finally {
      isStartingRef.current = false;
      setIsStarting(false);
    }
  };

  const handleTranscriptBlur = () => {
    if (!project || transcript === project.transcript) return;
    saveActiveProject({ ...project, transcript: transcript.trim() });
  };

  const handlePhotoSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !project) return;
    try {
      // Zmniejszone do 1600 px / JPEG — inaczej kilka zdjęć zapełnia pamięć przeglądarki.
      const dataUrl = await compressImage(file);
      const latest = projectRef.current ?? project;
      if (saveActiveProject(addPhotos(latest, [{ name: file.name, dataUrl }]))) {
        toast.success(`Dodano i zapisano zdjęcie: ${file.name}`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Nie udało się odczytać zdjęcia");
    }
  };

  const handleRemovePhoto = (id: string) => {
    if (!project) return;
    if (
      saveActiveProject({ ...project, photos: project.photos.filter((photo) => photo.id !== id) })
    ) {
      toast.success("Usunięto zdjęcie");
    }
  };

  const openResults = (id: string) =>
    navigate({ to: "/wyniki/$projectId", params: { projectId: id } });

  const applySimpleParser = () => {
    const current = projectRef.current;
    if (!current || !isMountedRef.current) return;
    const text = transcriptRef.current.trim();
    const measurements = parseDictatedMeasurements(text, current.measurements);
    const updated = withUpdatedMeasurements(
      { ...current, transcript: text, parsedTranscript: text },
      measurements,
    );
    if (saveActiveProject(updated)) void openResults(updated.id);
  };

  const handleFinish = async () => {
    if (!project || processing || isStartingRef.current) return;
    // Przy błędzie transkrypcji zostajemy na ekranie, żeby nie zgubić pomiarów po cichu.
    if (recorder.isRecording && !(await finishRecording())) return;
    if (!isMountedRef.current) return;

    const current = projectRef.current;
    if (!current) return;
    const text = transcriptRef.current.trim();

    const hasMeasurements = current.measurements.length > 0;
    const done = hasMeasurements ? (current.parsedTranscript ?? current.transcript).trim() : "";
    const keepMeasurements = () => {
      const kept = { ...current, transcript: text, parsedTranscript: text };
      if (saveActiveProject(kept)) void openResults(current.id);
    };
    // Bez nowego tekstu nie parsujemy ponownie, by nie nadpisać ręcznych poprawek wymiarów.
    if (!text || text === done) return keepMeasurements();

    // Dopisany tekst scalamy z zapisanymi wymiarami; poprawiony wcześniejszy — czytamy od nowa.
    const isAppended = hasMeasurements && text.startsWith(done);
    if (
      hasMeasurements &&
      !isAppended &&
      !window.confirm(
        "Wcześniejszy tekst został zmieniony. Odczytać wymiary od nowa? Zastąpi to całą tabelę, także ręczne poprawki.",
      )
    ) {
      return keepMeasurements();
    }

    setProcessing("parsing");
    // Prosty parser nadpisuje tabelę, więc proponujemy go tylko dla pustego projektu.
    const fallback = hasMeasurements
      ? undefined
      : { label: "Użyj prostego parsera", onClick: applySimpleParser };
    try {
      const spoken = isAppended ? text.slice(done.length).trim() : text;
      const [result, layoutPatch] = await Promise.all([
        parseTranscript({
          data: {
            transcript: spoken,
            mode: current.measurementMode,
            ...(isAppended ? { current: current.measurements } : {}),
          },
        }),
        requestLayoutPatch(spoken, current),
      ]);
      if (!isMountedRef.current) return;
      // Ciąg "na całą ścianę": liczony w aplikacji, razem z resztą nagrania.
      if (detectRun(spoken) || detectPlinths(spoken).length) {
        const latest = projectRef.current ?? current;
        const plan = planVoiceResult(
          { ...latest, transcript: text, parsedTranscript: text },
          result.ok && result.data.length ? result.data : null,
          layoutPatch,
          spoken,
        );
        toast.info(plan.run!, { duration: 8000 });
        if (saveActiveProject(plan.project)) void openResults(plan.project.id);
        return;
      }
      // Sam układ (bez mebli) też jest wynikiem nagrania.
      if (layoutPatch && (!result.ok || result.data.length === 0)) {
        const latest = projectRef.current ?? current;
        const updated = mergeVoiceResult(
          { ...latest, transcript: text, parsedTranscript: text },
          null,
          layoutPatch,
          spoken,
        );
        if (saveActiveProject(updated)) void openResults(updated.id);
        return;
      }
      if (!result.ok) {
        toast.error(result.error, { action: fallback });
        return;
      }
      // Gdy model nic nie zwrócił, próbujemy jeszcze prostego parsera, zanim odrzucimy tekst.
      if (
        result.data.length === 0 &&
        !hasMeasurements &&
        parseDictatedMeasurements(text, []).length
      ) {
        applySimpleParser();
        return;
      }
      if (result.data.length === 0) {
        toast.error("Nie znaleziono wymiarów w tekście — popraw go i spróbuj ponownie");
        setIsEditingText(true);
        return;
      }
      const { removed } = diffMeasurements(current.measurements, result.data);
      if (
        isAppended &&
        removed.length &&
        !window.confirm(`Usunąć z tabeli: ${removed.map((item) => item.label).join(", ")}?`)
      ) {
        return;
      }
      const latest = projectRef.current ?? current;
      const updated = mergeVoiceResult(
        { ...latest, transcript: text, parsedTranscript: text },
        result.data,
        layoutPatch,
        spoken,
      );
      if (saveActiveProject(updated)) void openResults(updated.id);
    } catch (error) {
      console.error(error);
      toast.error("Nie udało się przetworzyć tekstu", { action: fallback });
    } finally {
      setProcessing(null);
    }
  };

  if (!isLoaded) {
    return (
      <div className="flex min-h-full flex-1 items-center justify-center text-sm text-muted-foreground">
        Wczytywanie projektu…
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex min-h-full flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-sm text-muted-foreground">Nie znaleziono tego projektu.</p>
        <Link to="/" className="font-semibold text-primary">
          Wróć do listy pomiarów
        </Link>
      </div>
    );
  }

  const isActive = recorder.isRecording || isStarting;
  const showFallback = !recorder.isSupported || recorder.error !== null;
  const microphoneError = recorder.isSupported
    ? recorder.error
    : "Ta przeglądarka nie obsługuje nagrywania. Wpisz wymiary ręcznie.";

  return (
    <div className="flex h-dvh flex-col sm:h-[calc(100dvh-2.5rem)]">
      <header className="app-header grid grid-cols-[84px_minmax(0,1fr)_84px] items-center px-3 pb-3">
        <Link
          to="/"
          className="inline-flex items-center gap-0.5 text-[16px] font-semibold text-foreground transition-colors hover:text-primary"
        >
          <ChevronLeft className="h-5 w-5" />
          Wróć
        </Link>
        <h1 className="truncate text-center text-[19px] font-extrabold tracking-tight text-foreground">
          Aktywny Pomiar
        </h1>
        <span aria-hidden="true" />
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-3">
        <section className="flex items-center gap-3 rounded-2xl border-2 border-border bg-card p-3.5 shadow-xs [@media(max-height:620px)]:p-2">
          <ProjectTile title={project.title} measurements={project.measurements} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[19px] font-extrabold leading-snug tracking-tight text-foreground">
              {project.title}
            </h2>
            {project.address && (
              <p className="mt-0.5 truncate text-[15px] text-muted-foreground">{project.address}</p>
            )}
          </div>
        </section>

        <section className="flex flex-1 flex-col items-center justify-center gap-3 pb-8 pt-2 [@media(max-height:620px)]:gap-2 [@media(max-height:620px)]:pb-3 [@media(max-height:620px)]:pt-1">
          <VoiceVisualizer
            stream={recorder.stream}
            onLevel={(level) => {
              // Styl ustawiany wprost na elemencie: bez przeliczania całego poddrzewa co klatkę.
              const rings = ringsRef.current;
              if (!rings) return;
              rings.style.transform = recorder.isRecording ? `scale(${1 + level * 0.22})` : "";
              rings.style.opacity = recorder.isRecording ? String(0.55 + level * 0.45) : "";
            }}
            className="-mx-4 h-[clamp(76px,17svh,160px)] [@media(max-height:620px)]:h-14 w-[calc(100%+2rem)] shrink"
          />

          {/* Stała wysokość dwóch wierszy: zmiana treści nie przesuwa reszty ekranu. */}
          <p
            className="flex min-h-8 items-center text-center text-[15px] font-semibold text-muted-foreground"
            role="status"
          >
            {processing === "transcribing"
              ? "Rozpoznawanie mowy…"
              : processing === "parsing"
                ? "Odczytywanie wymiarów…"
                : isStarting
                  ? "Uruchamiam mikrofon…"
                  : recorder.isRecording
                    ? "Nagrywanie…"
                    : "Dotknij mikrofonu, aby rozpocząć dyktowanie."}
          </p>

          <div className="relative w-full max-w-[340px]">
            <div className="rounded-2xl bg-[#1E293B] px-5 py-4 [@media(max-height:620px)]:py-2.5 text-center text-slate-surface-foreground shadow-[0_18px_36px_-18px_rgb(15_23_42/0.7)]">
              {isEditingText || showFallback ? (
                <div className="space-y-2">
                  <textarea
                    value={transcript}
                    onChange={(event) => setTranscript(event.target.value)}
                    onBlur={handleTranscriptBlur}
                    readOnly={processing !== null}
                    rows={4}
                    aria-label="Tekst transkrypcji pomiaru"
                    className="w-full resize-none rounded-lg bg-card/10 p-2 text-center text-[16px] leading-snug text-slate-surface-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  {!showFallback && (
                    <button
                      type="button"
                      onClick={() => setIsEditingText(false)}
                      className="text-[15px] font-semibold text-primary underline underline-offset-2"
                    >
                      Zatwierdź tekst
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsEditingText(true)}
                  className="w-full text-center text-[17px] font-medium leading-relaxed text-slate-surface-foreground"
                  title="Kliknij, aby edytować transkrypcję"
                >
                  {transcript ? `„${transcript}”` : "Tutaj pojawi się podyktowany tekst"}
                </button>
              )}
            </div>
            <div
              className="mx-auto h-0 w-0 border-x-[9px] border-t-[10px] border-x-transparent border-t-[#1E293B]"
              aria-hidden="true"
            />
          </div>

          {microphoneError && (
            <p className="w-full max-w-[340px] text-center text-[15px] leading-relaxed text-muted-foreground">
              {microphoneError}
            </p>
          )}

          <div className="relative mt-1 flex h-44 w-44 shrink-0 items-center justify-center [@media(max-height:620px)]:-my-4 [@media(max-height:620px)]:scale-[0.78]">
            {/* Podczas nagrywania zasięg i jasność pierścieni zależą od głośności. */}
            <div
              ref={ringsRef}
              className="absolute inset-0 will-change-transform"
              aria-hidden="true"
            >
              {[false, true].map((recording) => (
                <div
                  key={String(recording)}
                  className={`absolute inset-0 transition-opacity duration-500 ${isActive === recording ? "opacity-100" : "opacity-0"}`}
                >
                  {[0, 1, 2].map((ring) => (
                    <span
                      key={ring}
                      data-ring
                      className={`absolute rounded-full ${recording ? "inset-3 border-2 border-primary/70 bg-primary/20 animate-mic-wave" : "border border-primary/40 bg-primary/10 animate-mic-ring"}`}
                      style={{
                        animationDelay: `${ring * (recording ? 0.6 : 0.35)}s`,
                        ...(recording ? {} : { inset: `${ring * 14}px` }),
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={handleToggleMic}
              disabled={processing !== null || !recorder.isSupported}
              aria-label={recorder.isRecording ? "Zatrzymaj nagrywanie" : "Rozpocznij nagrywanie"}
              aria-pressed={isActive}
              className="relative z-10 flex h-[88px] w-[88px] items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform active:scale-95 disabled:opacity-60"
            >
              {processing ? (
                <Loader2 className="h-8 w-8 animate-spin" />
              ) : isActive ? (
                <Square className="h-7 w-7 fill-current" />
              ) : (
                <Mic className="h-8 w-8" />
              )}
            </button>
          </div>

          {project.photos.length > 0 && (
            <div className="w-full max-w-[340px] rounded-xl border border-border bg-card p-2.5">
              <p className="mb-2 text-xs font-semibold text-muted-foreground">
                Zapisane zdjęcia ({project.photos.length})
              </p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {project.photos.map((photo) => (
                  <div key={photo.id} className="relative shrink-0">
                    <img
                      src={photo.dataUrl}
                      alt={photo.name}
                      className="h-14 w-14 rounded-lg border border-border object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemovePhoto(photo.id)}
                      aria-label={`Usuń zdjęcie ${photo.name}`}
                      className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-card"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>

      <footer className="app-footer">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhotoSelected}
          className="hidden"
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-14 flex-[1.35] items-center justify-center gap-2 rounded-2xl border-[3px] border-primary bg-card px-4 text-[16px] font-bold tracking-wide text-primary transition-colors hover:bg-primary/5"
          >
            <Camera className="h-4.5 w-4.5" />
            DODAJ ZDJĘCIE
          </button>
          <button
            type="button"
            onClick={handleFinish}
            disabled={processing !== null}
            className="disabled:opacity-50 flex h-14 flex-1 items-center justify-center rounded-2xl px-4 text-[17px] font-extrabold tracking-wide text-foreground transition-colors hover:bg-muted"
          >
            ZAKOŃCZ
          </button>
        </div>
      </footer>
    </div>
  );
}
