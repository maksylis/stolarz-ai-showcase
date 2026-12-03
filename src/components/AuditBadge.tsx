import { AlertTriangle, CheckCircle2, CircleDashed } from "lucide-react";
import type { RedFlagWarning } from "@/lib/measurements";
import { plural } from "@/lib/project-icon";

/** Status audytu: brak pomiarów, czysto albo liczba uwag (czerwony przy krytycznych). */
export function AuditBadge({
  warnings,
  hasMeasurements,
  toMeasure = 0,
}: {
  warnings: RedFlagWarning[];
  hasMeasurements: boolean;
  /** Liczba pozycji na liście "Do zmierzenia". */
  toMeasure?: number;
}) {
  const critical = warnings.some((warning) => warning.severity === "critical");
  const [Icon, label, tone] = warnings.length
    ? [
        AlertTriangle,
        plural(warnings.length, "uwaga", "uwagi", "uwag"),
        critical
          ? "bg-red-50 text-red-800 ring-red-400"
          : "bg-orange-50 text-orange-800 ring-orange-400",
      ]
    : hasMeasurements
      ? [CheckCircle2, "Czysto", "bg-emerald-50 text-emerald-800 ring-emerald-400"]
      : [CircleDashed, "Brak pomiarów", "bg-secondary text-muted-foreground ring-border"];

  // Bez kolizji krytycznych, ale z brakami w pomiarze: projekt nie jest jeszcze zweryfikowany.
  const incomplete = !critical && hasMeasurements && toMeasure > 0;
  const pill =
    "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[14px] font-bold tabular-nums ring-2 ring-inset";

  return (
    <span className="inline-flex shrink-0 flex-col items-end gap-1">
      {(warnings.length > 0 || !incomplete) && (
        <span className={`${pill} ${tone}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
          {label}
        </span>
      )}
      {incomplete && (
        <span className={`${pill} bg-secondary text-foreground ring-border`}>
          <CircleDashed className="h-4 w-4" aria-hidden="true" />
          Do uzupełnienia: {toMeasure}
        </span>
      )}
    </span>
  );
}
