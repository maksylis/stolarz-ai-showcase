import { getRoomLayout } from "./layout";
import { DEFAULT_ROOM_HEIGHT_MM } from "./layout-geometry";
import { describeDeviation } from "./layout-items";
import {
  normalizeDimensions,
  withUpdatedLayout,
  withUpdatedMeasurements,
  type MeasurementProject,
} from "./measurements";

export type DimensionAxis = "heightMm" | "widthMm" | "depthMm";

/** Wymiar, który można poprawić dotknięciem etykiety na rysunku. */
export type EditTarget =
  | { kind: "cabinet"; id: string; axis: DimensionAxis }
  | { kind: "wall"; wallId: string }
  | { kind: "room-height" }
  | { kind: "deviation"; id: string }
  | { kind: "item-deviation"; id: string; index: number };

export interface EditField {
  title: string;
  valueMm: number;
  /** Odchyłka ze znakiem (+ / −). */
  signed: boolean;
}

const AXIS_NAMES: Record<DimensionAxis, string> = {
  heightMm: "Wysokość",
  widthMm: "Szerokość",
  depthMm: "Głębokość",
};

const RANGES: Record<EditTarget["kind"], [number, number]> = {
  cabinet: [10, 20000],
  wall: [300, 20000],
  "room-height": [1500, 6000],
  deviation: [-300, 300],
  "item-deviation": [-300, 300],
};

/** Opis i bieżąca wartość wymiaru; null, gdy już nie istnieje. */
export function describeTarget(project: MeasurementProject, target: EditTarget): EditField | null {
  if (target.kind === "cabinet") {
    const item = project.measurements.find((entry) => entry.id === target.id);
    return item?.dimensions
      ? {
          title: `${AXIS_NAMES[target.axis]} — ${item.label}`,
          valueMm: item.dimensions[target.axis],
          signed: false,
        }
      : null;
  }
  if (target.kind === "item-deviation") {
    const item = project.measurements.find((entry) => entry.id === target.id);
    const deviation = item?.deviations?.[target.index];
    return item && deviation
      ? {
          title: describeDeviation(deviation, item.label),
          valueMm: deviation.valueMm,
          signed: true,
        }
      : null;
  }
  const layout = getRoomLayout(project);
  if (!layout) return null;
  if (target.kind === "wall") {
    const wall = layout.walls.find((entry) => entry.id === target.wallId);
    return wall
      ? { title: `Długość ściany ${wall.id}`, valueMm: wall.lengthMm, signed: false }
      : null;
  }
  if (target.kind === "room-height") {
    return {
      title: "Wysokość pomieszczenia",
      valueMm: layout.heightMm ?? DEFAULT_ROOM_HEIGHT_MM,
      signed: false,
    };
  }
  const deviation = layout.deviations.find((entry) => entry.id === target.id);
  return deviation
    ? { title: describeDeviation(deviation), valueMm: deviation.valueMm, signed: true }
    : null;
}

/**
 * Zapisuje poprawiony wymiar jako potwierdzony (znika z "Do zmierzenia"). Zwraca nowy projekt
 * albo komunikat błędu.
 */
export function applyDimensionEdit(
  project: MeasurementProject,
  target: EditTarget,
  valueMm: number,
): MeasurementProject | string {
  const [min, max] = RANGES[target.kind];
  const value = Math.round(valueMm);
  if (!Number.isFinite(value) || value < min || value > max) {
    return `Podaj wartość od ${min} do ${max} mm`;
  }
  if (!describeTarget(project, target)) return "Tego wymiaru już nie ma";

  if (target.kind === "cabinet") {
    const item = project.measurements.find((entry) => entry.id === target.id)!;
    const dimensions = normalizeDimensions({ ...item.dimensions!, [target.axis]: value });
    if (!dimensions) return "Ten wymiar nie pasuje do pozostałych (sprawdź skos)";
    const next = { ...item, dimensions, valueMm: dimensions.heightMm };
    if (target.axis === "depthMm") delete next.assumedDepth;
    else if (next.assumedSize) {
      const confirmed = new Set([...(next.confirmedSize ?? []), target.axis]);
      if (confirmed.size === 2) {
        delete next.assumedSize;
        delete next.confirmedSize;
      } else next.confirmedSize = [...confirmed] as NonNullable<typeof next.confirmedSize>;
    }
    return withUpdatedMeasurements(
      project,
      project.measurements.map((entry) => (entry.id === item.id ? next : entry)),
    );
  }
  if (target.kind === "item-deviation") {
    return withUpdatedMeasurements(
      project,
      project.measurements.map((entry) =>
        entry.id === target.id
          ? {
              ...entry,
              deviations: entry.deviations!.map((deviation, i) =>
                i === target.index ? { ...deviation, valueMm: value } : deviation,
              ),
            }
          : entry,
      ),
    );
  }
  const layout = getRoomLayout(project)!;
  if (target.kind === "wall") {
    return withUpdatedLayout(project, {
      ...layout,
      walls: layout.walls.map((wall) =>
        wall.id === target.wallId ? { ...wall, lengthMm: value } : wall,
      ),
    });
  }
  if (target.kind === "room-height") {
    return withUpdatedLayout(project, { ...layout, heightMm: value });
  }
  return withUpdatedLayout(project, {
    ...layout,
    deviations: layout.deviations.map((deviation) =>
      deviation.id === target.id ? { ...deviation, valueMm: value } : deviation,
    ),
  });
}
