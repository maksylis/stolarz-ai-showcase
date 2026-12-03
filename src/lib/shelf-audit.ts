import { ROD_HANGER_CLEARANCE_MM } from "./construction";
import { getShelfIssues, sectionName, toCabinetUnit, type ShelfIssue } from "./furniture";
import { furnitureSpec } from "./furniture-type";
import type { MeasurementItem, RedFlagWarning } from "./measurements";

type Detail = string | ((issue: ShelfIssue) => string);

const TEXTS: Record<ShelfIssue["type"], { title: string; detail: Detail }> = {
  outside: {
    title: "Półka poza wysokością mebla",
    detail: "Wpisana wysokość nie mieści się między dnem a wieńcem górnym.",
  },
  drawers: {
    title: "Półka koliduje z szufladami",
    detail: "Wpisana wysokość wchodzi w stos szuflad w tej sekcji.",
  },
  rod: {
    title: "Półka koliduje z drążkiem",
    detail: "Wpisana wysokość pokrywa się z przyjętym na rysunku położeniem drążka.",
  },
  rod_outside: {
    title: "Drążek poza wysokością mebla",
    detail: "Wpisana wysokość nie mieści się między dnem a wieńcem górnym.",
  },
  rod_shelf: {
    title: "Drążek koliduje z półką",
    detail: "Oś drążka na tej wysokości wchodzi w półkę.",
  },
  rod_drawers: {
    title: "Drążek koliduje z szufladami",
    detail: "Wpisana wysokość wchodzi w stos szuflad w tej sekcji.",
  },
  compressed: {
    title: "Odstęp półek zmniejszony",
    detail: "Przy podanym odstępie półki nie mieszczą się w sekcji — rysunek ma mniejszy.",
  },
  drawers_overflow: {
    title: "Szuflady nie mieszczą się w sekcji",
    detail: (issue) =>
      `Razem ${issue.valueMm} mm, a w świetle jest ${issue.expectedMm} mm — rysunek je ścisnął. Popraw wysokości lub liczbę szuflad.`,
  },
  section_narrow: {
    title: "Bardzo wąska sekcja",
    detail: (issue) =>
      `W świetle ${issue.valueMm} mm, mniej niż ${issue.expectedMm} mm. Sprawdź szerokość mebla i liczbę przegród.`,
  },
  section_width: {
    title: "Szerokości sekcji nie pasują do mebla",
    detail: (issue) =>
      `Podane sekcje w świetle: razem ${issue.valueMm} mm, a światło mebla po odjęciu boków i przegród to ${issue.expectedMm} mm. Rysunek przeskalował sekcje — popraw wymiary.`,
  },
  slope_shelf_above: {
    title: "Półka powyżej linii skosu",
    detail:
      "Na tej wysokości półka nie mieści się pod skośnym wieńcem w całej sekcji — pominięta na rysunku. Obniż ją.",
  },
  slope_rod_above: {
    title: "Drążek powyżej linii skosu",
    detail: `Nad osią drążka zabraknie ${ROD_HANGER_CLEARANCE_MM} mm na wieszak w całej sekcji — pominięty na rysunku. Obniż go.`,
  },
  slope_shelf_short: {
    title: "Półka skrócona pod skosem",
    detail: (issue) =>
      `Dł. ${issue.valueMm} mm zamiast ${issue.expectedMm} mm — prostokątna, do styku ze skośnym wieńcem.`,
  },
  slope_rod_short: {
    title: "Drążek skrócony pod skosem",
    detail: (issue) =>
      `Dł. ${issue.valueMm} mm zamiast ${issue.expectedMm} mm — dalej brak miejsca na wieszak.`,
  },
  slope_drawers: {
    title: "Szuflady wchodzą w skos",
    detail: (issue) =>
      `Stos szuflad sięga ${issue.valueMm} mm, a pod skosem w tej sekcji jest ${issue.expectedMm} mm. Zmniejsz liczbę lub wysokość szuflad.`,
  },
  rod_section_low: {
    title: "Za niska sekcja na drążek",
    detail: (issue) =>
      `W najniższym punkcie sekcji ${issue.valueMm} mm w świetle — mniej niż ${issue.expectedMm} mm na krótkie ubrania. Rozważ półki zamiast drążka.`,
  },
  rod_no_room: {
    title: "Drążek nie mieści się w sekcji",
    detail:
      "Półki albo szuflady zajmują całą wysokość sekcji (pod skosem brakuje miejsca na wieszak) — drążek pominięty na rysunku. Zmniejsz liczbę półek lub podaj wysokość drążka.",
  },
  plinth_high: {
    title: "Cokół wyższy niż połowa mebla",
    detail: (issue) =>
      `Cokół ${issue.valueMm} mm — rysunek i obliczenia przyjęły ${issue.expectedMm} mm. Sprawdź wymiar.`,
  },
};

const UNIT_LEVEL: ReadonlySet<ShelfIssue["type"]> = new Set(["section_width", "plinth_high"]);
const WARNINGS: ReadonlySet<ShelfIssue["type"]> = new Set([
  "compressed",
  "section_narrow",
  "section_width",
  "slope_shelf_short",
  "slope_rod_short",
  "rod_section_low",
]);

function pieceName(issue: ShelfIssue): string {
  if (issue.type === "rod_section_low") return "drążek";
  if (issue.type.startsWith("rod_") || issue.type.startsWith("slope_rod")) {
    return `drążek ${issue.shelf + 1}`;
  }
  if (issue.type === "compressed") return "półki";
  if (issue.type === "drawers_overflow" || issue.type === "slope_drawers") return "szuflady";
  if (issue.type === "section_narrow" || UNIT_LEVEL.has(issue.type)) return "";
  return `półka ${issue.shelf + 1}`;
}

/** Ostrzeżenia o wyposażeniu i konstrukcji jednego mebla. */
export function shelfWarnings(item: MeasurementItem): RedFlagWarning[] {
  const { dimensions } = item;
  if (!dimensions) return [];
  const unit = toCabinetUnit({ ...item, dimensions });
  const sections = unit.interior.columns.length;
  return getShelfIssues(unit).map((issue) => {
    const section = issue.column < 0 ? "" : sectionName(issue.column, sections);
    const where = [item.label, section, pieceName(issue)].filter(Boolean).join(", ");
    const { title, detail } = TEXTS[issue.type];
    return {
      id: `flag-${item.id}-shelf-${issue.type}-${issue.column}-${issue.shelf}`,
      severity: WARNINGS.has(issue.type) ? "warning" : "critical",
      title,
      description: `${where}: ${typeof detail === "string" ? detail : detail(issue)}`,
      elementId: item.id,
      elementLabel: item.label,
      valueMm: issue.valueMm,
    };
  });
}

/** Mebel nazwany w dyktowaniu, ale bez kompletu wymiarów, nie ma bryły na rysunkach. */
export function missingSolidWarning(item: MeasurementItem): RedFlagWarning | null {
  if (item.dimensions || item.room || furnitureSpec(item.label).type === "other") return null;
  // Pomiary wnęki ("Szerokość wnęki", "Wysokość") to wymiary pomieszczenia, nie mebel.
  if (/^(szeroko|wysoko|g[łl][ęe]boko|odleg)/i.test(item.label)) return null;
  return {
    id: `flag-${item.id}-no-solid`,
    severity: "warning",
    title: "Mebel bez pełnych wymiarów — brak na rysunku",
    description: `${item.label}: podaj wysokość, szerokość i głębokość, żeby powstała bryła.`,
    elementId: item.id,
    elementLabel: item.label,
    valueMm: item.valueMm,
  };
}
