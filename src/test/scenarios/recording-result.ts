import { placeFurniture } from "@/lib/layout-placement";
import type { MeasurementProject } from "@/lib/measurements";

/**
 * Wynik nagrania w postaci do porównania z tym, co ma wyjść ("expect" w pliku nagrania): ściany,
 * wysokość pokoju, skos i szafki ("A:floor 600+800" — ściana:poziom od+szerokość).
 */
export function recordingResult(project: MeasurementProject) {
  const layout = project.layout ?? null;
  const placed = layout ? [...placeFurniture(project, layout).placed] : [];
  return {
    walls: Object.fromEntries((layout?.walls ?? []).map((w) => [w.id, w.lengthMm])),
    roomHeightMm: layout?.heightMm ?? null,
    ceilingSlope: layout?.ceilingSlope ?? null,
    unassigned: layout ? placeFurniture(project, layout).unassigned.length : 0,
    units: placed
      .sort((a, b) =>
        a.wallId === b.wallId
          ? a.level === b.level
            ? a.alongMm - b.alongMm
            : a.level.localeCompare(b.level)
          : a.wallId.localeCompare(b.wallId),
      )
      .map((u) => `${u.wallId}:${u.level} ${u.alongMm}+${u.widthMm}`),
    uppers: placed
      .filter((u) => u.level === "upper")
      .map((u) => `${u.wallId} ${u.alongMm}+${u.widthMm} na ${u.bottomMm}`),
  };
}

/** Pola "co ma wyjść" w pliku nagrania (spisane z użytkownikiem 2026-12-05). */
export type ExpectedResult = {
  walls?: Record<string, number>;
  roomHeightMm?: number | null;
  ceilingSlope?: Record<string, unknown> | null;
  units?: string[];
  /** Meble z listy bez ściany (zwykle 0): pomyłka nazwy zostawia szafki "bez przypisania". */
  unassigned?: number;
  /** Suma szuflad we wszystkich meblach (szuflady ze zdania nie mogą zginąć ani się podwoić). */
  drawers?: number;
  /** Suma półek we wnętrzach mebli (półki wiszące to osobne meble, nie półki biurka). */
  shelves?: number;
  /** Wymiary W×S×G mebli po kolei z listy ("Półka wisząca 250x1800x250"), tylko wskazane nazwy. */
  sizes?: string[];
  /** Meble wiszące z wysokością spodu ("A 400+800 na 1300"): każdy wpis musi być w wyniku. */
  uppers?: string[];
};

/**
 * Pola, w których wynik różni się od tego, co ma wyjść (puste — zgodny). Instalacje i okna:
 * każdy oczekiwany wpis musi mieć odpowiednik o tych samych polach.
 */
export function resultMismatches(
  project: MeasurementProject,
  wanted: ExpectedResult & {
    installations?: Record<string, unknown>[];
    openings?: Record<string, unknown>[];
    island?: Record<string, unknown>;
  },
): string[] {
  const result = recordingResult(project);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const has = (list: Array<Record<string, unknown>>, want: Record<string, unknown>) =>
    list.some((item) => Object.entries(want).every(([key, value]) => same(item[key], value)));
  const out: string[] = [];
  if (wanted.walls && !same(result.walls, wanted.walls))
    out.push(`ściany ${JSON.stringify(result.walls)}`);
  if (wanted.roomHeightMm !== undefined && result.roomHeightMm !== wanted.roomHeightMm)
    out.push(`wysokość pokoju ${result.roomHeightMm}`);
  if (wanted.ceilingSlope !== undefined && !same(result.ceilingSlope, wanted.ceilingSlope))
    out.push(`skos ${JSON.stringify(result.ceilingSlope)}`);
  if (wanted.unassigned !== undefined && result.unassigned !== wanted.unassigned)
    out.push(`bez przypisania ${result.unassigned}`);
  if (wanted.drawers !== undefined) {
    const drawers = project.measurements.reduce(
      (sum, item) =>
        sum + (item.interior?.columns ?? []).reduce((n, column) => n + (column.drawers ?? 0), 0),
      0,
    );
    if (drawers !== wanted.drawers) out.push(`szuflady ${drawers}`);
  }
  if (wanted.shelves !== undefined) {
    const shelves = project.measurements.reduce(
      (sum, item) =>
        sum + (item.interior?.columns ?? []).reduce((n, column) => n + (column.shelves ?? 0), 0),
      0,
    );
    if (shelves !== wanted.shelves) out.push(`półki ${shelves}`);
  }
  for (const want of wanted.sizes ?? []) {
    const found = project.measurements.some((item) => {
      const d = item.dimensions;
      return d && `${item.label} ${d.heightMm}x${d.widthMm}x${d.depthMm}`.startsWith(want);
    });
    if (!found) out.push(`wymiary ${want}`);
  }
  if (wanted.units && !same(result.units, wanted.units))
    out.push(`szafki ${result.units.join(", ")}`);
  for (const want of wanted.uppers ?? [])
    if (!result.uppers.includes(want)) out.push(`wiszące ${result.uppers.join(", ")}`);
  const layout = project.layout;
  for (const want of wanted.installations ?? [])
    if (!has((layout?.installations ?? []) as never, want))
      out.push(`instalacja ${want["kind"]} ${want["wallId"]} ${want["alongMm"]}`);
  if (wanted.island && !has(layout?.island ? [layout.island as never] : [], wanted.island))
    out.push(`wyspa ${JSON.stringify(layout?.island ?? null)}`);
  for (const want of wanted.openings ?? [])
    if (!has((layout?.openings ?? []) as never, want))
      out.push(`okno ${want["wallId"]} ${want["alongMm"]}`);
  return out;
}
