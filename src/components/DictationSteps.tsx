import { Check } from "lucide-react";
import { dictationSteps } from "@/lib/dictation-checklist";
import type { MeasurementMode } from "@/lib/measurements";

/** Kolejność dyktowania z odhaczaniem tego, co już padło w tekście. */
export function DictationSteps({ text, mode }: { text: string; mode: MeasurementMode }) {
  const steps = dictationSteps(text, mode);
  return (
    <section aria-label="Co podyktować" className="mt-3 [@media(max-height:620px)]:mt-2">
      <p className="mb-1.5 px-1 text-[13px] font-extrabold uppercase tracking-wider text-muted-foreground">
        Mów po kolei
      </p>
      <ol className="grid grid-cols-4 gap-1.5">
        {steps.map((step, i) => (
          <li
            key={step.label}
            aria-label={`${step.label}${step.done ? " — jest" : ""}`}
            className={`flex min-h-[58px] flex-col items-center justify-center gap-1 rounded-xl border-2 px-1 py-1.5 text-center transition-colors [@media(max-height:620px)]:min-h-0 ${step.done ? "border-status-success/60 bg-status-success/10" : "border-border bg-card"}`}
          >
            <span
              aria-hidden="true"
              className={`flex h-6 w-6 items-center justify-center rounded-full text-[13px] font-extrabold ${step.done ? "bg-status-success text-primary-foreground" : "bg-secondary text-muted-foreground"}`}
            >
              {step.done ? <Check className="h-4 w-4" strokeWidth={3} /> : i + 1}
            </span>
            <span className="text-[13px] font-bold leading-tight text-foreground">
              {step.label}
              {step.detail && (
                <span className="block text-[12px] font-semibold text-muted-foreground">
                  {step.detail}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
