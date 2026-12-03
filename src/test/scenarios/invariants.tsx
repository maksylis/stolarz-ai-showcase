import { cleanup, render } from "@testing-library/react";
import { layoutData, LayoutPlanView, WallView } from "@/components/layout/LayoutViews";
import { bomToText, buildBom } from "@/lib/bom";
import { describeUnitDetails } from "@/lib/furniture";
import {
  getCabinetUnits,
  getDrawerGroups,
  getFronts,
  getInteriorLayout,
  getShelfClearances,
  getShelfIssues,
  type InteriorRect,
} from "@/lib/furniture";
import { getCabinetParts } from "@/lib/cabinet-parts";
import { getIsometricShapes } from "@/lib/isometric";
import { getMarkingGroups } from "@/lib/workshop";
import { missingDimensions } from "@/lib/layout-checklist";
import { placeFurniture, plinthRuns } from "@/lib/layout-placement";
import { buildLayoutScene } from "@/lib/layout-scene";
import { isSpoken, spokenNumbers } from "@/lib/layout-voice";
import { buildReport } from "@/lib/report";
import { analyzeRedFlags, type MeasurementProject } from "@/lib/measurements";

/**
 * Niezmienniki, które muszą zachodzić dla KAŻDEGO układu (z nagrania albo wygenerowanego):
 * nic się nie wywala, liczby są skończone, dane 2D / 3D / raportu są spójne, audyt nie zwraca
 * śmieci, a opisy na rysunkach ściany się nie nakładają. Zwraca listę naruszeń (pusta = OK).
 */
export function checkInvariants(
  project: MeasurementProject,
  /** labels: true = wszystkie opisy, "counters" = tylko pary z opisem blatu, false = wcale. */
  options: { spoken?: string; labels?: boolean | "counters" } = {},
): string[] {
  const out: string[] = [];
  const layout = project.layout;
  if (!layout) return ["brak układu"];
  const guard = (name: string, fn: () => void) => {
    try {
      fn();
    } catch (error) {
      out.push(`${name}: wyjątek ${(error as Error).message}`);
    }
  };

  const ids = [
    ...layout.openings.map((item) => item.id),
    ...layout.installations.map((item) => item.id),
  ];
  if (new Set(ids).size !== ids.length) out.push("powtórzone id okien / instalacji");
  for (const item of layout.openings)
    if (!layout.walls.some((wall) => wall.id === item.wallId))
      out.push(`otwór ${item.id} na nieistniejącej ścianie ${item.wallId}`);
  for (const item of layout.installations)
    if (!layout.walls.some((wall) => wall.id === item.wallId))
      out.push(`instalacja ${item.id} na nieistniejącej ścianie ${item.wallId}`);

  guard("rozmieszczenie", () => {
    const placement = placeFurniture(project, layout);
    for (const unit of placement.placed) {
      const values = [unit.alongMm, unit.widthMm, unit.depthMm, unit.bottomMm, unit.topMm];
      if (!values.every(Number.isFinite))
        out.push(`szafka ${unit.unit.label}: liczby nieskończone`);
      if (unit.topMm <= unit.bottomMm) out.push(`szafka ${unit.unit.label}: góra <= dół`);
      if (unit.alongMm < -0.5) out.push(`szafka ${unit.unit.label}: odległość ujemna`);
    }
    // Obrys pomieszczenia: szafka, blat, blenda ani cokół nie wychodzą za koniec swojej ściany.
    const length = (id: string) => layout.walls.find((wall) => wall.id === id)?.lengthMm ?? 0;
    const outside = (what: string, wallId: string, from: number, to: number) => {
      if (from < -0.5 || to > length(wallId) + 1)
        out.push(`${what} poza obrysem ściany ${wallId}: ${Math.round(from)}–${Math.round(to)}`);
    };
    for (const unit of placement.placed)
      outside(`szafka ${unit.unit.label}`, unit.wallId, unit.alongMm, unit.alongMm + unit.widthMm);
    for (const piece of placement.counters) outside("blat", piece.wallId, piece.fromMm, piece.toMm);
    for (const blenda of placement.blendas)
      outside("blenda", blenda.wallId, blenda.alongMm, blenda.alongMm + blenda.widthMm);
    for (const run of plinthRuns(placement)) outside("cokół", run.wallId, run.fromMm, run.toMm);
    const scene = buildLayoutScene(layout, placement);
    for (const unit of placement.placed)
      if (!scene.units.has(unit.unit.id)) out.push(`3D bez szafki ${unit.unit.label}`);
    for (const prism of scene.prisms)
      if (!prism.profile.every((p) => p.every(Number.isFinite)))
        out.push("3D: profil z liczbą nieskończoną");
    if (!Object.values(scene.floor).every(Number.isFinite)) out.push("3D: podłoga nieskończona");
    if (!scene.eye.every(Number.isFinite)) out.push("3D: oczy kamery nieskończone");
  });

  guard("audyt", () => {
    const flags = analyzeRedFlags(project.measurements, layout);
    const known = new Set([...ids, ...project.measurements.map((item) => item.id)]);
    const seen = new Set<string>();
    for (const flag of flags) {
      if (seen.has(flag.id)) out.push(`audyt: powtórzone id ${flag.id}`);
      seen.add(flag.id);
      if (!flag.title.trim() || !flag.description.trim()) out.push(`audyt: pusty tekst ${flag.id}`);
      if (!Number.isFinite(flag.valueMm)) out.push(`audyt: wartość nieskończona ${flag.id}`);
      if (/undefined|NaN|\bnull\b|\[object/.test(`${flag.title} ${flag.description}`))
        out.push(`audyt: śmieci w tekście "${flag.title}"`);
      for (const id of flag.relatedIds ?? [])
        if (!known.has(id)) out.push(`audyt: relatedIds wskazuje nieistniejące ${id}`);
    }
  });

  guard("lista do zmierzenia", () => {
    const todo = missingDimensions(project);
    const seen = new Set<string>();
    for (const item of todo) {
      if (seen.has(item.id)) out.push(`do zmierzenia: powtórzone id ${item.id}`);
      seen.add(item.id);
      if (/undefined|NaN|\bnull\b/.test(`${item.text} ${item.where}`))
        out.push(`do zmierzenia: śmieci "${item.text}"`);
    }
  });

  guard("raport", () => {
    const flags = analyzeRedFlags(project.measurements, layout);
    for (const mode of ["workshop", "client"] as const) {
      const report = buildReport(project, flags, mode);
      const text = report.blocks
        .flatMap((block) => block.lines.map((line) => line.text))
        .join("\n");
      if (/undefined|NaN|\[object/.test(text)) out.push(`raport ${mode}: śmieci w tekście`);
    }
  });

  guard("rysunki 2D", () => {
    const data = layoutData(project);
    if (!data) {
      out.push("brak danych rysunku");
      return;
    }
    render(<LayoutPlanView data={data} />);
    cleanup();
    for (const wall of layout.walls) {
      const { container } = render(<WallView data={data} wallId={wall.id} />);
      if (options.labels !== false)
        out.push(...labelOverlaps(container, wall.id, options.labels === "counters"));
      cleanup();
    }
  });

  const { spoken } = options;
  if (spoken) {
    const numbers = spokenNumbers(spoken);
    const said = (value: number | null) => value === null || isSpoken(value, numbers);
    for (const item of layout.installations) {
      if (!item.estimated && !said(item.alongMm))
        out.push(`${item.kind}: odległość ${item.alongMm} nie padła w nagraniu`);
      if (!item.assumedHeight && !said(item.heightMm))
        out.push(`${item.kind}: wysokość ${item.heightMm} nie padła w nagraniu`);
      for (const [name, value] of [
        ["szerokość", item.widthMm],
        ["wysokość elementu", item.sizeHeightMm],
        ["wystawanie", item.protrudeMm],
      ] as const)
        // Elementy z przyjętym położeniem (np. grzejnik pod oknem) mają też wyliczone wymiary.
        if (!item.estimated && !said(value))
          out.push(`${item.kind}: ${name} ${value} nie padła w nagraniu`);
    }
    for (const item of layout.openings) {
      if (!item.estimated && !said(item.alongMm))
        out.push(`${item.kind}: odległość ${item.alongMm} nie padła w nagraniu`);
      if (!said(item.widthMm)) out.push(`${item.kind}: szerokość ${item.widthMm} nie padła`);
      if (!item.assumedHeights && !said(item.heightMm))
        out.push(`${item.kind}: wysokość ${item.heightMm} nie padła w nagraniu`);
    }
  }
  return out;
}

/**
 * Niezmienniki szafek i szaf z kombinacjami szuflad, półek i drążków: wnętrze mieści się w
 * korpusie, liczby sztuk się zgadzają, rozkrój (BOM), części, raport i izometria bez śmieci.
 */
export function checkCabinetInvariants(project: MeasurementProject): string[] {
  const out: string[] = [];
  const guard = (name: string, fn: () => void) => {
    try {
      fn();
    } catch (error) {
      out.push(`${name}: wyjątek ${(error as Error).message}`);
    }
  };
  // Liczby nieskończone (JSON zamienia NaN na null, więc przeglądamy obiekt) i teksty ze śmieciami.
  const bad = (value: unknown, path = ""): string | null => {
    if (typeof value === "number") return Number.isFinite(value) ? null : path || "wartość";
    if (typeof value === "string")
      return /undefined|NaN|\[object/.test(value) ? `${path} = "${value}"` : null;
    if (value && typeof value === "object")
      for (const [key, item] of Object.entries(value)) {
        const found = bad(item, `${path}.${key}`);
        if (found) return found;
      }
    return null;
  };
  const junk = (name: string, value: unknown) => {
    const found = bad(value);
    if (found) out.push(`${name}: śmieci w danych (${found})`);
  };
  guard("jednostki", () => {
    const units = getCabinetUnits(project);
    for (const unit of units) {
      const name = unit.label;
      guard(`${name}: wnętrze`, () => {
        const rects = getInteriorLayout(unit);
        const { widthMm: w, heightMm: h } = unit.dimensions;
        for (const rect of rects) {
          if (![rect.xMm, rect.yMm, rect.widthMm, rect.heightMm].every(Number.isFinite))
            out.push(`${name}: ${rect.type} z liczbą nieskończoną`);
          else if (rect.widthMm < -0.5 || rect.heightMm < -0.5)
            out.push(`${name}: ${rect.type} o ujemnym wymiarze`);
          else if (rect.xMm < -1 || rect.xMm + rect.widthMm > w + 1)
            out.push(`${name}: ${rect.type} poza szerokością korpusu`);
          else if (
            (rect.yMm < -1 || rect.yMm + rect.heightMm > h + 1) &&
            // Przepełnione wnętrze (np. trzy szuflady i drążek w szafce 720 mm) aplikacja zgłasza
            // w uwagach do półek — błędem jest dopiero milczenie.
            getShelfIssues(unit).length === 0
          )
            out.push(`${name}: ${rect.type} poza wysokością korpusu bez ostrzeżenia`);
        }
        const declared = (key: "shelves" | "rods") =>
          unit.interior.columns.reduce((sum, column) => sum + column[key], 0);
        const count = (type: InteriorRect["type"]) => rects.filter((r) => r.type === type).length;
        if (count("shelf") !== declared("shelves"))
          out.push(`${name}: półek ${count("shelf")} zamiast ${declared("shelves")}`);
        // Brakujący drążek musi być zgłoszony (ostrzeżenie "Drążek nie mieści się w sekcji").
        if (
          count("rod") !== declared("rods") &&
          !getShelfIssues(unit).some((i) => i.type === "rod_no_room")
        )
          out.push(`${name}: drążków ${count("rod")} zamiast ${declared("rods")} bez ostrzeżenia`);
      });
      guard(`${name}: zakres półek`, () => {
        junk(`${name}: luzy półek`, getShelfClearances(unit, true));
        junk(`${name}: uwagi do półek`, getShelfIssues(unit));
      });
      guard(`${name}: szuflady i fronty`, () => {
        junk(`${name}: szuflady`, getDrawerGroups(unit));
        junk(`${name}: fronty`, getFronts(unit));
      });
      guard(`${name}: części`, () => {
        junk(`${name}: części`, getCabinetParts(unit));
        junk(`${name}: opis`, describeUnitDetails(unit));
        junk(`${name}: trasowanie`, getMarkingGroups(unit));
      });
    }
    guard("izometria", () => junk("izometria", getIsometricShapes(units)));
  });
  guard("BOM", () => {
    const bom = buildBom(project);
    for (const panel of [...bom.boards, ...bom.backs, ...bom.fronts.panels]) {
      if (![panel.lengthMm, panel.widthMm, panel.count].every(Number.isFinite))
        out.push(`BOM: ${panel.name} z liczbą nieskończoną`);
      else if (panel.lengthMm <= 0 || panel.widthMm <= 0 || panel.count <= 0)
        out.push(`BOM: ${panel.name} ${panel.lengthMm}×${panel.widthMm} ×${panel.count}`);
    }
    junk("BOM: okucia", bom.hardware);
    junk("BOM: tekst", bomToText(bom, "Test"));
  });
  return out;
}

type Box = { text: string; x0: number; x1: number; y0: number; y1: number };

/** Opisy na rysunku ściany, które nachodzą na siebie (szerokość tekstu szacowana z liczby znaków). */
function labelOverlaps(container: HTMLElement, wallId: string, countersOnly: boolean): string[] {
  const boxes: Box[] = [];
  for (const el of container.querySelectorAll("svg text")) {
    if (el.closest("[transform]") || el.getAttribute("transform")) continue;
    const text = (el.textContent ?? "").trim();
    if (!text) continue;
    const size = Number(el.getAttribute("font-size") ?? 8);
    const x = Number(el.getAttribute("x"));
    const y = Number(el.getAttribute("y"));
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const width = text.length * size * 0.58;
    const anchor = el.getAttribute("text-anchor");
    const x0 = anchor === "end" ? x - width : anchor === "middle" ? x - width / 2 : x;
    boxes.push({ text, x0, x1: x0 + width, y0: y - size * 0.8, y1: y + size * 0.2 });
  }
  const out: string[] = [];
  // Okna i drzwi nachodzące na siebie to błąd danych (audyt je zgłasza) — ich opisy pomijamy.
  const opening = (text: string) => /^(Okno|Drzwi|parapet|dół)\b/.test(text);
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1)) {
      if (opening(a.text) && opening(b.text)) continue;
      if (countersOnly) {
        // Tryb losowy: tylko opis blatu kontra opisy punktów (parapet tuż nad blatem to granica tolerancji).
        const counter = (t: string) => t.startsWith("blat");
        if (!counter(a.text) && !counter(b.text)) continue;
        if (opening(a.text) || opening(b.text)) continue;
      }
      const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      // Tolerancja: szacunek szerokości bywa o kilka procent za duży.
      if (w > 3 && h > 2.5)
        out.push(`ściana ${wallId}: opisy "${a.text}" i "${b.text}" nachodzą na siebie`);
    }
  });
  return out;
}
