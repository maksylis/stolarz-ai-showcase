import { Loader2, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAudioRecorder } from "@/hooks/use-audio-recorder";
import { describeChanges } from "@/lib/changes";
import { detectRun, withoutRunPlacements } from "@/lib/cabinet-run";
import { describeLayoutPatch, type LayoutPatch } from "@/lib/layout-voice";
import { withSpokenAdditions } from "@/lib/spoken-additions";
import { previewVoiceResult } from "@/lib/voice-preview";
import { requestLayoutPatch } from "@/lib/layout-voice-request";
import type { MeasurementItem, MeasurementProject } from "@/lib/measurements";
import { accessCode, handleAccessError } from "@/lib/access-code";
import { logVoiceResponse } from "@/lib/voice-log";
import { parseTranscript, readSketch, transcribeAudio } from "@/lib/voice.functions";

interface VoiceUpdateDialogProps {
  project: MeasurementProject;
  onClose: () => void;
  /** Zwraca false, gdy zapis się nie powiódł. */
  onApply: (
    measurements: MeasurementItem[],
    transcript: string,
    layout: LayoutPatch | null,
    /** Tylko przy odczycie zdjęcia: zapisać je też w dokumentacji. */
    keepPhoto?: boolean,
  ) => boolean;
  /** Zdjęcie szkicu lub rzutu (data:) — zamiast nagrania odczyt wymiarów z obrazu. */
  sketch?: string;
}

/** Dogrywanie pomiaru: nagranie → tekst → lista zmian → zatwierdzenie. */
export function VoiceUpdateDialog({ project, onClose, onApply, sketch }: VoiceUpdateDialogProps) {
  const [keepPhoto, setKeepPhoto] = useState(true);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"transcribing" | "parsing" | null>(sketch ? "parsing" : null);
  const [proposal, setProposal] = useState<{
    items: MeasurementItem[];
    layout: LayoutPatch | null;
  } | null>(null);
  const isOpenRef = useRef(true);

  useEffect(() => {
    isOpenRef.current = true;
    return () => {
      isOpenRef.current = false;
    };
  }, []);

  // Zdjęcie: odczyt od razu po otwarciu okna.
  useEffect(() => {
    if (!sketch) return;
    let active = true;
    readSketch({
      data: {
        image: sketch,
        mode: project.measurementMode,
        current: project.measurements,
        ...(project.layout ? { layout: project.layout } : {}),
        access: accessCode(),
      },
    })
      .then((result) => {
        if (!active) return;
        if (result.ok) setProposal(result.data);
        else {
          handleAccessError(result.error);
          toast.error(result.error);
        }
      })
      .catch((error) => {
        console.error(error);
        if (active) toast.error("Nie udało się wysłać zdjęcia. Sprawdź połączenie.");
      })
      .finally(() => active && setBusy(null));
    return () => {
      active = false;
    };
    // Odczyt raz na zdjęcie.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sketch]);

  const finishRecording = async () => {
    setBusy("transcribing");
    try {
      const audio = await recorder.stop();
      if (!audio) {
        toast.error("Nagranie jest puste — spróbuj ponownie");
        return;
      }
      const form = new FormData();
      form.append("audio", audio);
      form.append("access", accessCode());
      const result = await transcribeAudio({ data: form });
      if (!isOpenRef.current) return;
      if (!result.ok) {
        handleAccessError(result.error);
        toast.error(result.error);
      } else if (!result.data) toast.error("Nie rozpoznano mowy — spróbuj ponownie");
      else {
        setText((current) => [current.trim(), result.data].filter(Boolean).join(" "));
        setProposal(null);
      }
    } catch (error) {
      console.error(error);
      toast.error("Nie udało się wysłać nagrania. Sprawdź połączenie i spróbuj ponownie.");
    } finally {
      setBusy(null);
    }
  };

  const recorder = useAudioRecorder({ onLimitReached: () => void finishRecording() });

  const toggleMic = async () => {
    if (recorder.isRecording) return finishRecording();
    const error = await recorder.start();
    if (error) toast.error(error);
  };

  const prepareChanges = async () => {
    setBusy("parsing");
    try {
      const [result, layout] = await Promise.all([
        parseTranscript({
          data: {
            transcript: text.trim(),
            mode: project.measurementMode,
            current: project.measurements,
            access: accessCode(),
          },
        }),
        requestLayoutPatch(text.trim(), project),
      ]);
      if (!isOpenRef.current) return;
      logVoiceResponse({
        screen: "dogrywanie",
        text: text.trim(),
        spoken: text.trim(),
        isAppended: true,
        before: project,
        parsed: result,
        layoutPatch: layout,
      });
      if (!result.ok) handleAccessError(result.error);
      if (result.ok) setProposal({ items: result.data, layout });
      // Ciąg na całą ścianę liczy aplikacja — działa także, gdy model nic nie zwrócił.
      else if (layout || detectRun(text)) setProposal({ items: project.measurements, layout });
      else {
        handleAccessError(result.error);
        toast.error(result.error);
      }
    } catch (error) {
      console.error(error);
      toast.error("Nie udało się przetworzyć tekstu");
    } finally {
      setBusy(null);
    }
  };

  // Podgląd z tego samego wyniku co zapis: górne "nad X i Y", usunięcia, dodania ze zdania.
  const preview = proposal
    ? previewVoiceResult(project, proposal.items, proposal.layout, text.trim())
    : null;
  const run = preview?.run ?? null;
  const ranRun = preview?.ranRun ?? false;
  const shown = preview?.items;
  const unrecognized = preview?.unrecognized ?? [];
  const changes = shown ? describeChanges(project.measurements, shown) : null;
  // "Dodaj wieszak 400 na B", którego model nie oddał: w podglądzie, bo trafi do projektu.
  const added = proposal
    ? withSpokenAdditions(proposal.layout, proposal.items, project.measurements, text.trim())
    : null;
  const shownLayout = added && ranRun ? withoutRunPlacements(added) : (added ?? undefined);
  // Ściany mebli z wyniku (preview.walls), nie z propozycji modelu — model potrafi przenosić
  // meble, których aplikacja nie ruszy.
  const layoutLines = [
    ...(shownLayout ? describeLayoutPatch({ ...shownLayout, placements: [] }) : []),
    ...(preview?.walls ?? []),
    ...(run ? [run] : []),
  ];
  const hasChanges = Boolean(changes?.length || layoutLines.length);
  // Nazwę mebla pokazujemy tylko wtedy, gdy mebli jest więcej niż jeden.
  const manyCabinets = project.measurements.filter((item) => item.dimensions).length > 1;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[88dvh] max-w-[380px] overflow-y-auto rounded-lg">
        <DialogHeader className="text-left">
          <DialogTitle>
            {sketch ? "Wymiary ze zdjęcia szkicu" : "Dograj / aktualizuj głosem"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {sketch
              ? `${project.title}. Sprawdź każdą liczbę z rysunkiem, zanim ją zastosujesz — przy odręcznych szkicach odczyt bywa niepełny lub błędny.`
              : `${project.title}. Powiedz, co dodać, poprawić lub usunąć. Reszta zostaje bez zmian.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {sketch ? (
            <>
              <img
                src={sketch}
                alt="Odczytywany szkic"
                className="max-h-48 w-full rounded-md border border-border object-contain"
              />
              {busy === "parsing" && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Odczytuję wymiary ze zdjęcia…
                </p>
              )}
              <label className="flex min-h-10 items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={keepPhoto}
                  onChange={(event) => setKeepPhoto(event.target.checked)}
                />
                Zapisz zdjęcie w dokumentacji projektu
              </label>
            </>
          ) : (
            <>
              <Button
                type="button"
                onClick={() => void toggleMic()}
                disabled={busy !== null || !recorder.isSupported}
                aria-pressed={recorder.isRecording}
                className="h-12 w-full"
              >
                {busy === "transcribing" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : recorder.isRecording ? (
                  <Square className="mr-2 h-4 w-4 fill-current" />
                ) : (
                  <Mic className="mr-2 h-4 w-4" />
                )}
                {busy === "transcribing"
                  ? "Rozpoznawanie mowy…"
                  : recorder.isRecording
                    ? "Zatrzymaj nagrywanie"
                    : "Nagraj"}
              </Button>
              {recorder.error && <p className="text-xs text-muted-foreground">{recorder.error}</p>}
              <textarea
                aria-label="Tekst zmian"
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setProposal(null);
                }}
                readOnly={busy !== null}
                maxLength={5000}
                rows={3}
                className="w-full resize-none rounded-md border border-border bg-card p-2 text-sm text-foreground"
              />
            </>
          )}

          {changes && (
            <div className="rounded-md border border-border p-2 text-xs" role="status">
              {!hasChanges && !unrecognized.length && (
                <p>
                  {sketch
                    ? "Nie odczytano wymiarów — zrób wyraźniejsze zdjęcie albo wpisz je ręcznie."
                    : "Nie rozpoznano żadnych zmian — popraw tekst."}
                </p>
              )}
              <ul className="space-y-1 text-foreground" aria-label="Lista zmian">
                {changes.map((line, index) => (
                  <li
                    key={index}
                    className={line.sign === "-" ? "flex gap-2 text-destructive" : "flex gap-2"}
                  >
                    <span className="w-2 shrink-0 font-bold">{line.sign}</span>
                    <span>
                      {manyCabinets && line.subject ? <strong>{line.subject}: </strong> : null}
                      {line.text}
                    </span>
                  </li>
                ))}
              </ul>
              {unrecognized.length > 0 && (
                <p className="mt-2 flex gap-2 text-amber-700" aria-label="Nie rozpoznano">
                  <span className="w-2 shrink-0 font-bold">!</span>
                  <span>
                    <strong>Nie rozpoznano: {unrecognized.join(", ")}</strong> — nie dodano. Nazwij
                    mebel inaczej (np. szafka, regał, komoda) albo dodaj go ręcznie.
                  </span>
                </p>
              )}
              {layoutLines.length > 0 && (
                <ul
                  className="mt-2 space-y-1 border-t border-border pt-2"
                  aria-label="Zmiany układu"
                >
                  {layoutLines.map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="flex-row gap-2">
          <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
            Anuluj
          </Button>
          {sketch && !hasChanges ? (
            <Button
              type="button"
              className="flex-1"
              disabled={busy !== null || !keepPhoto}
              onClick={() => {
                if (onApply(project.measurements, "", null, true)) onClose();
              }}
            >
              Zapisz samo zdjęcie
            </Button>
          ) : proposal && hasChanges ? (
            <Button
              type="button"
              className="flex-1"
              onClick={() => {
                const done = sketch
                  ? onApply(proposal.items, "", proposal.layout, keepPhoto)
                  : onApply(proposal.items, text.trim(), proposal.layout);
                if (done) onClose();
              }}
            >
              Zastosuj zmiany
            </Button>
          ) : (
            <Button
              type="button"
              className="flex-1"
              disabled={!text.trim() || busy !== null || recorder.isRecording}
              onClick={() => void prepareChanges()}
            >
              {busy === "parsing" ? "Analizuję…" : "Pokaż zmiany"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
