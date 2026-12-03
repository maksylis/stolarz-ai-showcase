import { AlertTriangle, CheckCircle2 } from "lucide-react";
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
}

export function RedFlagsDrawer({
  open,
  onOpenChange,
  warnings,
  projectName,
  checklist = [],
}: RedFlagsDrawerProps) {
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

        <div className="max-h-[55dvh] space-y-3 overflow-y-auto px-4 pb-2">
          {checklist.length > 0 && (
            <section
              aria-label="Do zmierzenia"
              className="rounded-xl border border-dashed border-primary/50 bg-background p-3.5"
            >
              <p className="text-sm font-semibold text-foreground">
                Do zmierzenia ({checklist.length})
              </p>
              <ul className="mt-1.5 space-y-1 text-xs text-muted-foreground">
                {checklist.map((item) => (
                  <li key={item.id} className="flex gap-1.5">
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
          {warnings.length === 0 ? (
            <div className="flex items-start gap-3 rounded-xl border border-border bg-background p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-foreground" />
              <div>
                <p className="text-sm font-semibold text-foreground">Brak krytycznych kolizji</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {checklist.length
                    ? "Nie wykryto kolizji. Przed cięciem uzupełnij pozycje z listy „Do zmierzenia”."
                    : "Wszystkie wprowadzone wymiary mieszczą się w standardach zabudowy meblowej."}
                </p>
              </div>
            </div>
          ) : (
            warnings.map((flag) => (
              <div key={flag.id} className="rounded-xl border border-border bg-background p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <span
                      className={
                        flag.severity === "critical"
                          ? "h-2.5 w-2.5 shrink-0 rounded-full bg-status-danger"
                          : "h-2.5 w-2.5 shrink-0 rounded-full bg-status-amber"
                      }
                    />
                    {flag.title}
                  </span>
                  <span className="shrink-0 rounded-md bg-card px-2 py-0.5 text-xs font-semibold text-foreground">
                    {flagValue(flag)}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {flag.description}
                </p>
              </div>
            ))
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
