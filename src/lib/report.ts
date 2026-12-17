import { bomSections, buildBom } from "./bom";
import { counted, getCabinetParts } from "./cabinet-parts";
import { getCabinetUnits, getShelfClearances, sectionName, type CabinetUnit } from "./furniture";
import {
  flagValue,
  formatMeasurementWithUnit,
  type MeasurementProject,
  type RedFlagWarning,
} from "./measurements";
import { buildRoomPlan } from "./room-plan";
import { getSlopeCuts } from "./slope-cuts";
import { getRoomLayout } from "./layout";
import { surfaceNotes } from "./layout-audit-surface";
import { missingDimensions } from "./layout-checklist";
import { placeFurniture } from "./layout-placement";
import { describeDeviation } from "./layout-items";
import { bareWalls } from "./report-walls";
import { getMarkingGroups } from "./workshop";

export type ReportMode = "workshop" | "client";

export interface ReportLine {
  text: string;
  indent: 0 | 1 | 2;
  bold?: boolean;
}

export interface Report {
  title: string;
  subtitle: string;
  blocks: Array<{ heading: string; lines: ReportLine[] }>;
}

const line = (text: string, indent: ReportLine["indent"] = 0, bold = false): ReportLine => ({
  text,
  indent,
  ...(bold ? { bold } : {}),
});

function workshopCabinet(unit: CabinetUnit): ReportLine[] {
  const markings = getMarkingGroups(unit);
  const slope = getSlopeCuts(unit);
  const slopeLines = slope
    ? [
        line(slope.summary, 1),
        line("Rozkrój pod skosem", 1, true),
        ...slope.lines.map((text) => line(text, 2)),
      ]
    : [];
  const parts = getCabinetParts(unit).flatMap((part) => [
    line(`↳ ${part.label}: ${part.value}`, 1),
    // Półki i drążki są rozpisane niżej, przy trasowaniu.
    ...(part.kind === "shelves" || part.kind === "rods"
      ? []
      : (part.lines ?? []).map((text) => line(text, 2))),
  ]);
  const clearances = getShelfClearances(unit, true);
  const sections = unit.interior.columns.length;
  const clear = unit.interior.columns.flatMap((_, index) => {
    const values = clearances.filter((gap) => gap.column === index).map((gap) => gap.clearMm);
    if (!values.length) return [];
    const name = sectionName(index, sections);
    const label = ["Prześwity w świetle (od dołu)", name].filter(Boolean).join(", ");
    return [line(`${label}: ${values.join(" / ")} mm`, 1)];
  });
  return [
    ...slopeLines,
    ...parts,
    ...markings.flatMap((group) => [
      line(`Trasowanie — ${group.label}`, 1, true),
      ...group.lines.map((text) => line(text, 2)),
    ]),
    ...clear,
  ];
}

/** Opis dla klienta: gabaryty i wyposażenie słownie, bez danych produkcyjnych. */
function clientCabinet(unit: CabinetUnit): ReportLine[] {
  const { columns, plinthMm, details = [] } = unit.interior;
  const total = (kind: "shelves" | "drawers" | "rods") =>
    columns.reduce((sum, column) => sum + column[kind], 0);
  const equipment = [
    ...(["shelves", "drawers", "rods"] as const).flatMap((kind) =>
      total(kind) ? [counted(total(kind), kind)] : [],
    ),
    ...(plinthMm ? ["cokół"] : []),
    // Kody płyt i okuć ("płyta PF 8031 SG") zostają wielkimi literami — tylko pierwsza litera mała.
    ...details.map((detail) => detail.name.charAt(0).toLowerCase() + detail.name.slice(1)),
  ];
  const slope = getSlopeCuts(unit);
  return [
    ...(slope ? [line(slope.client, 1)] : []),
    ...(equipment.length ? [line(`Wyposażenie: ${equipment.join(", ")}`, 1)] : []),
  ];
}

/** Wspólna treść podglądu, wydruku i pliku PDF. */
export function buildReport(
  project: MeasurementProject,
  warnings: RedFlagWarning[],
  mode: ReportMode,
): Report {
  const units = getCabinetUnits(project);
  const client = mode === "client";
  const items = project.measurements.flatMap((item) => {
    const unit = units.find((entry) => entry.id === item.id);
    if (unit && item.dimensions) {
      const { heightMm, widthMm, depthMm } = item.dimensions;
      const size = client
        ? `wys. ${heightMm} × szer. ${widthMm} × gł. ${depthMm} mm`
        : `${formatMeasurementWithUnit(item)} (W×S×G)`;
      const assumed = item.assumedDepth ? " — głębokość przyjęta, do zmierzenia" : "";
      return [
        line(`${item.label}: ${size}${assumed}`, 0, true),
        ...(client ? clientCabinet(unit) : workshopCabinet(unit)),
      ];
    }
    // W rozpisie mebli luźne pozycje to dane produkcyjne — klient widzi tylko nazwę.
    if (client && project.measurementMode === "furniture") return [line(item.label)];
    return [line(`${item.label}: ${formatMeasurementWithUnit(item)}`)];
  });

  // Naddatki na nierówności (cokół do strugania, blendy przyścienne) — tylko na warsztat.
  const layout = getRoomLayout(project);
  const placement = layout ? placeFurniture(project, layout) : null;
  const surface = client ? [] : surfaceNotes(layout, placement, project.measurements);
  const checklist = client ? [] : missingDimensions(project);
  // Puste ściany nie dostają rysunku — wystarczy wiersz (z odchyłkami na warsztat).
  const bare =
    layout && placement
      ? bareWalls(layout, placement).map((wall) => {
          const deviations = client
            ? []
            : layout.deviations.filter((dev) => dev.wallId === wall.id);
          const measured = deviations.length
            ? ` ${deviations.map((dev) => describeDeviation(dev)).join("; ")}.`
            : "";
          return `Ściana ${wall.id} (${wall.lengthMm} mm): bez zabudowy, okien i instalacji.${measured}`;
        })
      : [];
  const materials = !client && units.length ? buildBom(project) : null;
  const bom = materials
    ? [
        ...bomSections(materials).flatMap((section) => [
          { text: section.heading, indent: 0 as const, bold: true },
          ...section.lines.map((text) => ({ text, indent: 1 as const, bold: false })),
        ]),
        ...materials.notes.map((text) => ({ text: `! ${text}`, indent: 0 as const, bold: false })),
      ]
    : [];
  const unplaced =
    project.measurementMode === "room" ? buildRoomPlan(project.measurements).unplaced : [];
  return {
    title: project.title,
    subtitle: [project.address, client ? "Zestawienie dla klienta" : "Karta warsztatowa"]
      .filter(Boolean)
      .join(" • "),
    blocks: [
      { heading: client ? "Zakres" : "Wymiary i wyposażenie", lines: items },
      ...(checklist.length
        ? [
            {
              heading: `Do zmierzenia (${checklist.length})`,
              lines: checklist.map((item) => line(`☐ ${item.text} — ${item.where}`)),
            },
          ]
        : []),
      ...(surface.length || bare.length
        ? [
            {
              heading: surface.length ? "Nierówności i naddatki" : "Ściany bez zabudowy",
              lines: [...surface, ...bare].map((text) => line(text)),
            },
          ]
        : []),
      ...(bom.length
        ? [
            {
              heading: "Zestawienie materiałów (BOM)",
              lines: bom.map((entry) => line(entry.text, entry.indent, entry.bold)),
            },
          ]
        : []),
      ...(!client && unplaced.length
        ? [{ heading: "Poza rzutem", lines: unplaced.map((text) => line(text)) }]
        : []),
      ...(!client && warnings.length
        ? [
            {
              heading: `Uwagi techniczne (${warnings.length})`,
              lines: warnings.map((w) => line(`• ${w.title} (${flagValue(w)})`)),
            },
          ]
        : []),
    ],
  };
}
