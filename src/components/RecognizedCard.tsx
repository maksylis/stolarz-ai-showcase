import { Check, CircleAlert, Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MeasurementProject } from "@/lib/measurements";
import { recognizedSummary } from "@/lib/recognized-summary";

/** Po dyktowaniu: co aplikacja zrozumiała, z potwierdzeniem albo poprawką głosem. */
export function RecognizedCard({
  project,
  onConfirm,
  onVoice,
}: {
  project: MeasurementProject;
  onConfirm: () => void;
  onVoice: () => void;
}) {
  const lines = recognizedSummary(project);
  const missing = lines.some((line) => !line.ok);
  return (
    <section
      aria-label="Tak zrozumiałem"
      className="mx-3 mt-2 rounded-2xl border-2 border-primary/40 bg-card p-3.5 shadow-sm"
    >
      <h2 className="text-[17px] font-extrabold tracking-tight text-foreground">Tak zrozumiałem</h2>
      <p className="text-[14px] text-muted-foreground">
        {missing ? "Czegoś brakuje — dopowiedz to głosem." : "Sprawdź, czy wszystko się zgadza."}
      </p>
      <ul className="mt-2.5 divide-y divide-border rounded-xl border border-border bg-background">
        {lines.map((line) => (
          <li key={line.label} className="flex items-start gap-2.5 px-3 py-2">
            {line.ok ? (
              <Check className="mt-0.5 h-5 w-5 shrink-0 text-status-success" strokeWidth={3} />
            ) : (
              <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-status-danger" />
            )}
            <span className="min-w-0 text-[15px] leading-snug">
              <span className="font-bold text-foreground">{line.label}: </span>
              <span className={line.ok ? "text-foreground" : "font-semibold text-status-danger"}>
                {line.value}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          onClick={onVoice}
          className="h-12 rounded-xl border-2 border-input text-[15px] font-bold"
        >
          <Mic className="mr-1 h-4 w-4" />
          Popraw głosem
        </Button>
        <Button onClick={onConfirm} className="h-12 rounded-xl text-[15px] font-extrabold">
          <Check className="mr-1 h-4 w-4" strokeWidth={3} />
          Zgadza się
        </Button>
      </div>
    </section>
  );
}
