import { Copy, FileDown } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { bomSections, bomToCsv, bomToText, buildBom } from "@/lib/bom";
import type { MeasurementProject } from "@/lib/measurements";
import { shareOrDownload } from "@/lib/report-file";

/** Schowek; bez HTTPS (podgląd po adresie w sieci lokalnej) działa starsza metoda. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    // W otwartym oknie dialogowym fokus jest uwięziony — pole musi być w nim.
    (document.querySelector('[role="dialog"]') ?? document.body).append(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  }
}

export function BomDialog({
  project,
  onClose,
}: {
  project: MeasurementProject;
  onClose: () => void;
}) {
  const bom = useMemo(() => buildBom(project), [project]);
  const sections = bomSections(bom);
  const copy = async () => {
    if (await copyText(bomToText(bom, project.title))) toast.success("Skopiowano zestawienie");
    else toast.error("Nie udało się skopiować — użyj eksportu CSV");
  };
  const exportCsv = async () => {
    const name = project.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "zestawienie";
    const file = new File([bomToCsv(bom)], `${name} - BOM.csv`, { type: "text/csv" });
    if ((await shareOrDownload(file)) === "downloaded") toast.success(`Pobrano: ${file.name}`);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-[400px] overflow-y-auto rounded-lg p-4">
        <DialogHeader className="text-left">
          <DialogTitle>Zestawienie materiałów (BOM)</DialogTitle>
          <DialogDescription className="text-xs">
            {project.title} · wstępne, liczone z wymiarów na rysunkach
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            className="h-11"
            disabled={!sections.length}
            onClick={() => void copy()}
          >
            <Copy className="mr-1.5 h-4 w-4" />
            Kopiuj
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={!sections.length}
            onClick={() => void exportCsv()}
          >
            <FileDown className="mr-1.5 h-4 w-4" />
            Eksport CSV
          </Button>
        </div>
        {!sections.length && (
          <p className="text-sm text-muted-foreground">Brak mebli z wymiarami.</p>
        )}
        {sections.map((section) => (
          <section key={section.heading} className="rounded-xl border border-border p-3">
            <h3 className="mb-1 text-xs font-bold text-foreground">{section.heading}</h3>
            <ul className="space-y-0.5 text-xs tabular-nums text-muted-foreground">
              {section.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        ))}
        <ul className="space-y-1 text-[11px] text-muted-foreground">
          {bom.notes.map((note) => (
            <li key={note}>! {note}</li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
