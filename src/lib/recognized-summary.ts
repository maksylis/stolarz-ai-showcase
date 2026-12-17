import { getCabinetUnits } from "./furniture";
import { getRoomLayout } from "./layout";
import type { MeasurementProject } from "./measurements";

/** Wiersz podsumowania "Tak zrozumiałem": co odczytano i czy tego brakuje. */
export interface RecognizedLine {
  label: string;
  value: string;
  ok: boolean;
}

const plural = (n: number, one: string, few: string, many: string) =>
  n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many;

/** Krótkie podsumowanie odczytanego pomiaru do potwierdzenia po pierwszym dyktowaniu. */
export function recognizedSummary(project: MeasurementProject): RecognizedLine[] {
  const units = getCabinetUnits(project);
  if (project.measurementMode === "furniture") {
    return units.slice(0, 4).map((unit) => ({
      label: unit.label,
      value: `${unit.dimensions.heightMm} × ${unit.dimensions.widthMm} × ${unit.dimensions.depthMm} mm`,
      ok: true,
    }));
  }
  const layout = getRoomLayout(project);
  const lines: RecognizedLine[] = [];
  lines.push({
    label: "Ściany",
    value: layout?.walls.length
      ? layout.walls.map((wall) => `${wall.id} ${wall.lengthMm}`).join(" · ")
      : "brak — podyktuj długości ścian",
    ok: Boolean(layout?.walls.length),
  });
  lines.push({
    label: "Wysokość",
    value: layout?.heightMm ? `${layout.heightMm} mm` : "brak — podyktuj wysokość",
    ok: Boolean(layout?.heightMm),
  });
  const windows = layout?.openings.filter((o) => o.kind === "window").length ?? 0;
  const doors = layout?.openings.filter((o) => o.kind === "door").length ?? 0;
  if (windows || doors) {
    lines.push({
      label: "Okna i drzwi",
      value: [
        windows ? `${windows} ${plural(windows, "okno", "okna", "okien")}` : "",
        doors ? `${doors} ${plural(doors, "drzwi", "drzwi", "drzwi")}` : "",
      ]
        .filter(Boolean)
        .join(", "),
      ok: true,
    });
  }
  const perWall = new Map<string, number>();
  for (const item of project.measurements) {
    if (!item.dimensions) continue;
    const wall = item.placement?.wallId ?? "?";
    perWall.set(wall, (perWall.get(wall) ?? 0) + 1);
  }
  const where = [...perWall]
    .filter(([wall]) => wall !== "?")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([wall, n]) => (wall === "island" ? `wyspa ${n}` : `${wall}: ${n}`));
  lines.push({
    label: "Meble",
    value: units.length
      ? `${units.length}${where.length ? ` (${where.join(", ")})` : ""}`
      : "brak — podyktuj meble od lewej",
    ok: units.length > 0,
  });
  return lines;
}

const KEY = "stolarz-just-dictated";

/** Po dyktowaniu: wyniki pokażą "Tak zrozumiałem" (tylko w tej karcie przeglądarki). */
export function markJustDictated(projectId: string) {
  try {
    sessionStorage.setItem(KEY, projectId);
  } catch {
    /* brak sessionStorage (tryb prywatny) — karta się nie pokaże */
  }
}

export function isJustDictated(projectId: string): boolean {
  try {
    return sessionStorage.getItem(KEY) === projectId;
  } catch {
    return false;
  }
}

export function clearJustDictated() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* jw. */
  }
}
