import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { MeasurementProject } from "@/lib/measurements";

/** Rozwijana lista mebli na karcie zlecenia (tylko gdy jest ich więcej niż jeden). */
export function ModuleList({
  project,
  onOpen,
}: {
  project: MeasurementProject;
  onOpen: (moduleId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const modules = project.measurements.filter((item) => item.dimensions);
  if (modules.length < 2) return null;

  return (
    // Dotknięcia listy nie otwierają całego projektu (karta pod spodem też reaguje).
    <div
      className="mt-2"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-10 w-full items-center justify-center gap-1 rounded-lg bg-secondary text-[12px] font-bold text-muted-foreground"
      >
        Moduły ({modules.length})
        <ChevronDown className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul className="mt-1 divide-y divide-border rounded-lg border border-border">
          {modules.map((item, index) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onOpen(item.id)}
                className="flex min-h-11 w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px] text-foreground"
              >
                <span className="font-bold tabular-nums text-muted-foreground">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0 flex-1 break-words font-semibold">{item.label}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                  {item.dimensions!.heightMm}×{item.dimensions!.widthMm}×{item.dimensions!.depthMm}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
