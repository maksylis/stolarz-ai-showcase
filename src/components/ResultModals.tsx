import { AlertTriangle, CheckCircle2, Mic, Pencil } from "lucide-react";
import type { ChecklistItem } from "@/lib/layout-checklist";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { flagValue, type RedFlagWarning } from "@/lib/measurements";

interface RedFlagsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  warnings: RedFlagWarning[];
  projectName: string;
  /** Wymiary do zmierzenia (checklista). */
  checklist?: ChecklistItem[];
  /** Edycja mebla z uwagą; z `check` tylko sprawdza, czy ten element da się edytować. */
  onEdit?: (elementId: string, check?: boolean) => boolean;
  /** Otwiera "Dograj / aktualizuj głosem". */
  onVoice?: () => void;
}

export function RedFlagsDrawer({
  open,
  onOpenChange,
  warnings,
  projectName,
  checklist = [],
  onEdit,
  onVoice,
}: RedFlagsDrawerProps) {
  const critical = warnings.filter((flag) => flag.severity === "critical");
  const minor = warnings.filter((flag) => flag.severity !== "critical");
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="mx-auto max-w-[430px] border-border bg-card">
        <DrawerHeader className="text-left">
          <DrawerTitle className="flex items-center gap-2 text-lg font-bold text-foreground">
            <AlertTriangle className="h-5 w-5 text-primary" />
            Audyt Red Flags
          </DrawerTitle>
          <DrawerDescription className="text-muted-foreground">
            Analiza kolizji stolarskich dla projektu: {projectName}
          </DrawerDescription>
        </DrawerHeader>

        <div className="max-h-[60dvh] space-y-3 overflow-y-auto px-4 pb-2">
          <div className="grid grid-cols-3 gap-2" aria-label="Podsumowanie audytu">
            {[
              { label: "Krytyczne", count: critical.length, tone: "text-status-danger" },
              { label: "Do sprawdzenia", count: minor.length, tone: "text-amber-600" },
              { label: "Do zmierzenia", count: checklist.length, tone: "text-foreground" },
            ].map((tile) => (
              <div key={tile.label} className="rounded-xl border-2 border-border bg-background px-2 py-2 text-center">
                <p className={`text-[22px] font-extrabold tabular-nums leading-none ${tile.count ? tile.tone : "text-muted-foreground"}`}>
                  {tile.count}
                </p>
                <p className="mt-1 text-[12px] font-bold leading-tight text-muted-foreground">{tile.label}</p>
              </div>
            ))}
          </div>
          {warnings.length === 0 ? (
            <div className="flex items-start gap-3 rounded-xl border border-border bg-background p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-status-success" />
              <div>
                <p className="text-[15px] font-semibold text-foreground">Brak kolizji</p>
                <p className="mt-1 text-[14px] text-muted-foreground">
                  {checklist.length
                    ? "Nie wykryto kolizji. Przed cięciem uzupełnij pozycje z listy „Do zmierzenia”."
                    : "Wszystkie wprowadzone wymiary mieszczą się w standardach zabudowy meblowej."}
                </p>
              </div>
            </div>
          ) : (
            [...critical, ...minor].map((flag) => (
              <div
                key={flag.id}
                className={`rounded-xl border-2 bg-background p-3.5 ${flag.severity === "critical" ? "border-status-danger/50" : "border-status-amber/60"}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-start gap-2 text-[15px] font-bold leading-snug text-foreground">
                    <span
                      className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${flag.severity === "critical" ? "bg-status-danger" : "bg-status-amber"}`}
                    />
                    {flag.title}
                  </span>
                  <span className="shrink-0 rounded-md bg-secondary px-2 py-0.5 text-[13px] font-bold tabular-nums text-foreground">
                    {flagValue(flag)}
                  </span>
                </div>
                {flag.elementLabel && (
                  <p className="ml-[18px] mt-0.5 text-[13px] font-semibold text-muted-foreground">{flag.elementLabel}</p>
                )}
                <p className="ml-[18px] mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{flag.description}</p>
                {(onEdit?.(flag.elementId, true) || onVoice) && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {onEdit?.(flag.elementId, true) && (
                      <Button
                        variant="outline"
                        onClick={() => onEdit(flag.elementId)}
                        className="h-11 rounded-xl border-2 border-input px-2 text-[14px] font-bold"
                      >
                        <Pencil className="mr-1 h-4 w-4" />
                        Popraw wymiar
                      </Button>
                    )}
                    {onVoice && (
                      <Button
                        variant="outline"
                        onClick={onVoice}
                        className="h-11 rounded-xl border-2 border-primary/60 px-2 text-[14px] font-bold text-primary"
                      >
                        <Mic className="mr-1 h-4 w-4" />
                        Popraw głosem
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          {checklist.length > 0 && (
            <section
              aria-label="Do zmierzenia"
              className="rounded-xl border-2 border-dashed border-primary/50 bg-background p-3.5"
            >
              <p className="text-[15px] font-bold text-foreground">
                Do zmierzenia ({checklist.length})
              </p>
              <p className="mt-0.5 text-[13px] text-muted-foreground">Przyjęte z typowych wymiarów — zmierz na miejscu.</p>
              <ul className="mt-2 space-y-1.5 text-[14px] text-muted-foreground">
                {checklist.map((item) => (
                  <li key={item.id} className="flex gap-2">
                    <span aria-hidden="true">☐</span>
                    <span>
                      <span className="font-semibold text-foreground">{item.text}</span> ·{" "}
                      {item.where}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <DrawerFooter>
          <DrawerClose asChild>
            <Button className="h-11 w-full rounded-xl bg-slate-surface font-semibold text-slate-surface-foreground hover:bg-slate-surface/90">
              Zrozumiałem
            </Button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
