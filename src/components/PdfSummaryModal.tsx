import { Printer, Share2 } from "lucide-react";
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
import { getCabinetUnits } from "@/lib/furniture";
import { getIsometricShapes } from "@/lib/isometric";
import { photoCaption } from "@/lib/photos";
import { wallRowUnits } from "@/lib/layout-placement";
import { bareWalls, hasCabinets } from "@/lib/report-walls";
import type { MeasurementProject, RedFlagWarning } from "@/lib/measurements";
import { buildReport, type ReportLine, type ReportMode } from "@/lib/report";
import { createReportPdf, shareOrDownload, type ReportDrawing } from "@/lib/report-file";
import { FurniturePlan } from "./furniture/FurniturePlan";
import { IsometricView } from "./furniture/IsometricView";
import { RoomPlanSvg } from "./RoomPlanSvg";
import { planLegend } from "@/lib/layout-items";
import { IslandView, layoutData, LayoutPlanView, WallView } from "./layout/LayoutViews";

interface PdfSummaryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: MeasurementProject;
  warnings: RedFlagWarning[];
}

const MODES: Array<{ value: ReportMode; label: string }> = [
  { value: "workshop", label: "Na warsztat" },
  { value: "client", label: "Dla klienta" },
];
const INDENT = ["", "pl-3 text-muted-foreground", "pl-6 text-[11px] text-muted-foreground"];

/** Nowa grupa przy każdej pozycji głównej i każdym nagłówku trasowania. */
function groupLines(lines: ReportLine[]): ReportLine[][] {
  const groups: ReportLine[][] = [];
  for (const entry of lines) {
    if (!groups.length || entry.indent === 0 || entry.bold) groups.push([]);
    groups[groups.length - 1]!.push(entry);
  }
  return groups;
}

/** Zamknięte okno nic nie liczy — raport i rysunki powstają dopiero po otwarciu. */
/** Legenda skrótów pod rzutem (pusta, gdy na rysunku nie ma oznaczeń). */
function legendText(...args: Parameters<typeof planLegend>): string | undefined {
  const legend = planLegend(...args);
  return legend.length ? `Oznaczenia: ${legend.join(", ")}` : undefined;
}

export function PdfSummaryModal(props: PdfSummaryModalProps) {
  const [mode, setMode] = useState<ReportMode>("workshop");
  return props.open ? <ReportDialog {...props} mode={mode} setMode={setMode} /> : null;
}

function ReportDialog({
  open,
  onOpenChange,
  project,
  warnings,
  mode,
  setMode,
}: PdfSummaryModalProps & { mode: ReportMode; setMode: (mode: ReportMode) => void }) {
  // undefined = przygotowywanie, null = nie udało się.
  const [file, setFile] = useState<File | null | undefined>(undefined);
  const drawings = useRef<HTMLDivElement>(null);
  const units = getCabinetUnits(project);
  const data = layoutData(project);
  const report = buildReport(project, warnings, mode);
  const client = mode === "client";
  const roomPlan =
    project.measurementMode === "room" &&
    (!units.length || project.measurements.some((item) => !item.dimensions));

  // Plik powstaje z wyprzedzeniem: udostępnianie na telefonie musi ruszyć od razu po dotknięciu.
  useEffect(() => {
    setFile(undefined);
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      // Kolejność jak na ekranie; izometria trafia do pliku jako wektory.
      const iso = getIsometricShapes(getCabinetUnits(project));
      const data = layoutData(project);
      const sources = [
        ...(drawings.current?.querySelectorAll<HTMLElement>("[data-report-drawing]") ?? []),
      ].flatMap((container): ReportDrawing[] => {
        if (container.dataset["reportDrawing"] === "iso") {
          // Izometria ciągu jednej ściany albo (bez układu) wszystkich mebli.
          const wall = container.dataset["isoWall"];
          const shapes =
            wall && data ? getIsometricShapes(wallRowUnits(data.placement, wall)) : iso;
          return [
            { shapes, main: mode === "client", ...(wall ? { title: `Ściana ${wall}` } : {}) },
          ];
        }
        const svg = container.querySelector<SVGSVGElement>("svg");
        return svg ? [svg] : [];
      });
      createReportPdf(
        buildReport(project, warnings, mode),
        sources,
        project.photos.map((photo) => ({ dataUrl: photo.dataUrl, caption: photoCaption(photo) })),
      )
        .then((next) => !cancelled && setFile(next))
        .catch((error) => {
          console.error(error);
          if (!cancelled) setFile(null);
        });
    }, 100);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, mode, project, warnings]);

  const share = async () => {
    if (!file) {
      toast.error("Nie udało się przygotować pliku — użyj „Drukuj / PDF”");
      return;
    }
    if ((await shareOrDownload(file)) === "downloaded") toast.success(`Pobrano: ${file.name}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="measurement-report max-h-[88dvh] max-w-[400px] overflow-y-auto rounded-2xl border-border bg-card p-5">
        <DialogHeader className="text-left">
          <DialogTitle className="text-lg font-bold text-foreground">
            Raport pomiarowy PDF
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {report.title} • {report.subtitle}
          </DialogDescription>
        </DialogHeader>

        <div
          className="grid grid-cols-2 gap-1 rounded-md bg-secondary p-1 print:hidden"
          role="group"
          aria-label="Tryb raportu"
        >
          {MODES.map((option) => (
            <Button
              key={option.value}
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={mode === option.value}
              className={mode === option.value ? "bg-card shadow-xs" : "text-muted-foreground"}
              onClick={() => setMode(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>

        <div className="space-y-4">
          <div ref={drawings} className="space-y-3">
            {/* Układ pomieszczenia: rzut z meblami, każda ściana z przodu i izometria ciągów. */}
            {data && (
              <>
                <div
                  data-report-drawing="layout-plan"
                  data-report-caption={legendText(data.layout, client)}
                  className="h-[300px] overflow-hidden rounded-xl border border-border"
                >
                  <LayoutPlanView data={data} client={client} />
                </div>
                {legendText(data.layout, client) && (
                  <p className="px-1 text-[12px] leading-snug text-muted-foreground">
                    {legendText(data.layout, client)}
                  </p>
                )}
                {data.layout.walls
                  .filter((wall) => !bareWalls(data.layout, data.placement).includes(wall))
                  .map((wall) => {
                    // Ściana bez mebli (same okna, gniazdka) — mniejszy rysunek.
                    const small = !hasCabinets(data.placement, wall.id);
                    return (
                      <div
                        key={wall.id}
                        data-report-drawing={`wall-${wall.id}`}
                        data-report-small={small || undefined}
                        className={small ? "h-[170px]" : "h-[270px]"}
                      >
                        <WallView data={data} wallId={wall.id} client={client} />
                      </div>
                    );
                  })}
                {data.placement.island &&
                  (data.placement.island.island.twoSided || !client
                    ? (["kitchen", "salon"] as const)
                    : (["kitchen"] as const)
                  ).map((side) => (
                    <div key={side} data-report-drawing={`island-${side}`} className="h-[240px]">
                      <IslandView data={data} side={side} client={client} />
                    </div>
                  ))}
                {data.layout.walls
                  .filter((wall) => hasCabinets(data.placement, wall.id))
                  .map((wall) => (
                    <div key={`iso-${wall.id}`} data-report-drawing="iso" data-iso-wall={wall.id}>
                      <p
                        data-report-title
                        className="text-[10px] font-semibold text-muted-foreground"
                      >
                        Ściana {wall.id}
                      </p>
                      <IsometricView
                        shapes={getIsometricShapes(wallRowUnits(data.placement, wall.id))}
                      />
                    </div>
                  ))}
              </>
            )}
            {/* Klient: izometria jako główny rysunek; warsztat: rzut, widok 2D i izometria. */}
            {!data && client && units.length > 0 && (
              <div data-report-drawing="iso">
                <IsometricView shapes={getIsometricShapes(units)} />
              </div>
            )}
            {!data && (roomPlan || !client) && (
              <div
                data-report-drawing="plan"
                className="overflow-hidden rounded-xl border border-border"
              >
                {roomPlan ? (
                  <RoomPlanSvg measurements={project.measurements} />
                ) : (
                  <FurniturePlan units={units} top />
                )}
              </div>
            )}
            {(data ? data.placement.unassigned.length > 0 : units.length > 0) && (
              <div data-report-drawing="front" className="h-[270px]">
                <FurniturePlan
                  units={data ? data.placement.unassigned : units}
                  client={client}
                  numbers={data?.numbers}
                />
              </div>
            )}
            {!data && !client && units.length > 0 && (
              <div data-report-drawing="iso">
                <IsometricView shapes={getIsometricShapes(units)} />
              </div>
            )}
          </div>

          {report.blocks.map((block) => (
            <section key={block.heading} className="rounded-xl border border-border p-3">
              {groupLines(block.lines).map((group, g) => (
                // Pozycja i jej wiersze podrzędne trzymają się razem na wydruku, a nagłówek
                // sekcji razem z pierwszą pozycją.
                <div key={g} data-report-group>
                  {g === 0 && (
                    <h3 className="mb-1 text-xs font-bold text-foreground">{block.heading}</h3>
                  )}
                  {group.map((entry, index) => (
                    <p
                      key={index}
                      className={`break-words text-xs ${INDENT[entry.indent]} ${entry.bold ? "font-bold" : ""}`}
                    >
                      {entry.text}
                    </p>
                  ))}
                </div>
              ))}
            </section>
          ))}

          {project.photos.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-semibold text-foreground">
                Dokumentacja zdjęciowa ({project.photos.length})
              </p>
              <div className="grid grid-cols-2 gap-2">
                {project.photos.map((photo) => (
                  <figure key={photo.id} data-report-group>
                    <img
                      src={photo.dataUrl}
                      alt={photoCaption(photo) || photo.name}
                      className="h-24 w-full rounded-lg border border-border object-cover"
                    />
                    {photoCaption(photo) && (
                      <figcaption className="mt-0.5 text-[11px] text-muted-foreground">
                        {photoCaption(photo)}
                      </figcaption>
                    )}
                  </figure>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="mt-2 flex-row gap-2">
          <Button
            variant="outline"
            className="flex-1 rounded-xl px-2 text-xs"
            onClick={() => onOpenChange(false)}
          >
            Zamknij
          </Button>
          <Button
            variant="outline"
            className="flex-1 rounded-xl px-2 text-xs"
            onClick={() => window.print()}
          >
            <Printer className="mr-1 h-4 w-4" />
            Drukuj / PDF
          </Button>
          <Button
            className="flex-1 rounded-xl bg-primary px-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            disabled={file === undefined}
            onClick={() => void share()}
          >
            <Share2 className="mr-1 h-4 w-4" />
            {file === undefined ? "Szykuję…" : "Udostępnij"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
