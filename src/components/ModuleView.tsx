import { Link, useNavigate } from "@tanstack/react-router";
import {
  ChevronLeft,
  FileText,
  Layers,
  Mic,
  Pencil,
  ShieldAlert,
  Table2,
  Trash2,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { AuditBadge } from "@/components/AuditBadge";
import { BomDialog } from "@/components/BomDialog";
import { CabinetPartRows } from "@/components/furniture/CabinetPartRows";
import { MeasurementEditor } from "@/components/furniture/MeasurementEditor";
import { ProjectDrawing } from "@/components/furniture/ProjectDrawing";
import { ProjectTile } from "@/components/icons/FurnitureIcons";
import { PdfSummaryModal } from "@/components/PdfSummaryModal";
import { RedFlagsDrawer } from "@/components/ResultModals";
import { Button } from "@/components/ui/button";
import { VoiceUpdateDialog } from "@/components/VoiceUpdateDialog";
import { applyDimensionEdit, type EditTarget } from "@/lib/dimension-edit";
import { getCabinetUnits } from "@/lib/furniture";
import { missingDimensions } from "@/lib/layout-checklist";
import {
  formatMeasurement,
  loadProjects,
  saveProject,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";
import { mergeModule, moduleProject } from "@/lib/module-project";

const stored = (id: string) => loadProjects().find((project) => project.id === id) ?? null;

/**
 * Warsztatowy widok jednego mebla ze zlecenia: bryła, wyposażenie, wymiary, audyt i karta PDF,
 * bez ścian. Zapisy trafiają wprost do projektu głównego.
 */
export function ModuleView({ projectId, moduleId }: { projectId: string; moduleId: string }) {
  const navigate = useNavigate();
  const [main, setMain] = useState<MeasurementProject | null>(() => stored(projectId));
  const [editing, setEditing] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [bomOpen, setBomOpen] = useState(false);
  const view = useMemo(() => (main ? moduleProject(main, moduleId) : null), [main, moduleId]);

  // Zawsze na najnowszym zapisie, żeby nie nadpisać zmian z innego miejsca.
  const save = useCallback(
    (change: (items: MeasurementItem[]) => MeasurementItem[]) => {
      const current = stored(projectId);
      const alone = current && moduleProject(current, moduleId);
      if (!current || !alone) return false;
      const next = mergeModule(current, moduleId, change(alone.measurements));
      if (!saveProject(next)) {
        toast.error("Nie udało się zapisać zmian w pamięci przeglądarki.");
        return false;
      }
      setMain(next);
      return true;
    },
    [projectId, moduleId],
  );

  const applyEdit = useCallback(
    (target: EditTarget, valueMm: number) => {
      const current = stored(projectId);
      const alone = current && moduleProject(current, moduleId);
      if (!alone) return "Tego mebla już nie ma";
      const next = applyDimensionEdit(alone, target, valueMm);
      if (typeof next === "string") return next;
      if (!save(() => next.measurements)) return "Nie udało się zapisać";
      toast.success("Zapisano wymiar");
      return null;
    },
    [projectId, moduleId, save],
  );

  if (!main || !view) {
    return (
      <div className="p-6 text-center">
        <p>Nie znaleziono tego mebla.</p>
        <Link to="/" className="text-primary">
          Wróć do listy pomiarów
        </Link>
      </div>
    );
  }
  const item = view.measurements[0]!;
  const checklist = missingDimensions(view);

  const remove = () => {
    if (!window.confirm(`Usunąć „${item.label}” z projektu ${main.title}?`)) return;
    if (!save(() => [])) return;
    toast.success(`Usunięto: ${item.label}`);
    void navigate({ to: "/" });
  };

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="app-header flex items-center gap-2 px-3 pb-3">
        <Link
          to="/"
          aria-label="Wróć"
          className="-ml-1 inline-flex shrink-0 items-center text-[14px] font-semibold text-foreground hover:text-primary"
        >
          <ChevronLeft className="h-5 w-5" />
          Wróć
        </Link>
        <ProjectTile title={view.title} measurements={view.measurements} size="sm" />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-[15px] font-extrabold leading-tight tracking-tight text-foreground">
            {view.title}
          </h1>
          <Link
            to="/wyniki/$projectId"
            params={{ projectId }}
            className="flex min-h-9 items-center gap-1 text-[12px] font-semibold text-primary"
          >
            <Layers className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Cały projekt: {main.title}</span>
          </Link>
        </div>
        <button
          type="button"
          aria-label="Status audytu"
          onClick={() => setAuditOpen(true)}
          className="shrink-0 rounded-full"
        >
          <AuditBadge warnings={view.redFlags} hasMeasurements toMeasure={checklist.length} />
        </button>
      </header>
      <main className="flex-1 pb-4">
        <ProjectDrawing
          project={view}
          initialView="3d"
          suspend3d={voiceOpen}
          onApplyEdit={applyEdit}
        />
        <div className="mx-3 mt-2 space-y-2">
          <Button
            onClick={() => setVoiceOpen(true)}
            className="h-13 w-full rounded-2xl text-[14px] font-extrabold"
          >
            <Mic className="mr-1.5 h-5 w-5" />
            Dograj / aktualizuj głosem
          </Button>
          <Button
            variant="outline"
            onClick={() => setBomOpen(true)}
            className="h-11 w-full rounded-2xl border-border bg-card font-semibold text-foreground"
          >
            <Table2 className="mr-1.5 h-4 w-4" />
            Zestawienie materiałów (BOM)
          </Button>
        </div>
        <section className="px-3 pt-4" aria-label="Tabela wymiarów">
          <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
            <div className="flex items-center gap-2 px-3 py-2.5">
              <span className="min-w-0 flex-1 text-[12px] font-semibold tabular-nums text-foreground">
                W×S×G: {formatMeasurement(item)}
              </span>
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 text-muted-foreground"
                aria-label={`Edytuj ${item.label}`}
                onClick={() => setEditing(true)}
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10 text-muted-foreground hover:text-destructive"
                aria-label={`Usuń ${item.label}`}
                onClick={remove}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            {getCabinetUnits(view).map((unit) => (
              <CabinetPartRows
                key={unit.id}
                unit={unit}
                onChange={(interior) =>
                  save((items) =>
                    items.map((entry) => (entry.id === item.id ? { ...entry, interior } : entry)),
                  )
                }
                onRestore={(update) => {
                  const current = stored(projectId)?.measurements.find((e) => e.id === item.id);
                  if (!current) return void toast.error("Ten mebel został już usunięty");
                  const result = update(current.interior);
                  if ("error" in result) return void toast.error(result.error);
                  save((items) =>
                    items.map((entry) =>
                      entry.id === item.id ? { ...entry, interior: result.interior } : entry,
                    ),
                  );
                }}
              />
            ))}
          </div>
        </section>
      </main>
      <footer className="app-footer">
        <div className="grid grid-cols-2 gap-3">
          <Button
            onClick={() => setPdfOpen(true)}
            className="h-12 rounded-2xl bg-slate-surface text-[13px] font-extrabold text-slate-surface-foreground hover:bg-slate-surface/90"
          >
            <FileText className="mr-1.5 h-4 w-4" />
            GENERUJ PDF
          </Button>
          <Button
            variant="outline"
            onClick={() => setAuditOpen(true)}
            className="h-12 rounded-2xl border-primary bg-card text-[13px] font-extrabold text-primary"
          >
            <ShieldAlert className="mr-1.5 h-4 w-4" />
            AUDYT RED FLAGS
          </Button>
        </div>
      </footer>
      {editing && (
        <MeasurementEditor
          item={item}
          furnitureDefault
          onClose={() => setEditing(false)}
          onSave={(next) => {
            if (!save((items) => items.map((entry) => (entry.id === next.id ? next : entry)))) {
              return false;
            }
            toast.success("Zapisano wymiar i zaktualizowano rysunki");
            return true;
          }}
        />
      )}
      {voiceOpen && (
        <VoiceUpdateDialog
          project={view}
          onClose={() => setVoiceOpen(false)}
          onApply={(items) => save(() => items)}
        />
      )}
      {bomOpen && <BomDialog project={view} onClose={() => setBomOpen(false)} />}
      <RedFlagsDrawer
        open={auditOpen}
        onOpenChange={setAuditOpen}
        warnings={view.redFlags}
        projectName={view.title}
        checklist={checklist}
      />
      <PdfSummaryModal
        open={pdfOpen}
        onOpenChange={setPdfOpen}
        project={view}
        warnings={view.redFlags}
      />
    </div>
  );
}
