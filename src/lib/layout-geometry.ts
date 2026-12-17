import type { WallSide } from "./measurements";
import type { RoomLayout } from "./layout";

/** Punkt na rzucie w mm: x w prawo, y w głąb (do tyłu pomieszczenia), jak na kartce od góry. */
export type Pt = [number, number];

export interface WallSegment {
  id: string;
  index: number;
  start: Pt;
  end: Pt;
  /** Jednostkowy kierunek od lewego do prawego końca ściany (patrząc ze środka). */
  dir: Pt;
  /** Jednostkowa normalna do wnętrza pomieszczenia. */
  normal: Pt;
  lengthMm: number;
}

/** Grubość ściany na rysunku (tylko wygląd — pomiary dotyczą lica wewnętrznego). */
export const WALL_DRAW_MM = 120;

const START_DIR: Record<WallSide, Pt> = {
  lewa: [0, 1],
  tylna: [1, 0],
  prawa: [0, -1],
  przednia: [-1, 0],
};

const rotate = ([x, y]: Pt, deg: number): Pt => {
  const rad = (deg * Math.PI) / 180;
  return [x * Math.cos(rad) - y * Math.sin(rad), x * Math.sin(rad) + y * Math.cos(rad)];
};

/**
 * Ściany jako łamana. Idziemy wzdłuż ścian zgodnie z ruchem wskazówek zegara (wnętrze po
 * prawej); w narożniku o kącie wewnętrznym α skręcamy w prawo o 180° − α.
 */
export function wallSegments(layout: RoomLayout): WallSegment[] {
  let point: Pt = [0, 0];
  let dir = START_DIR[layout.firstWall];
  return layout.walls.map((wall, index) => {
    if (index > 0) dir = rotate(dir, -(180 - (layout.cornersDeg[index - 1] ?? 90)));
    const start = point;
    const end: Pt = [start[0] + dir[0] * wall.lengthMm, start[1] + dir[1] * wall.lengthMm];
    point = end;
    return {
      id: wall.id,
      index,
      start,
      end,
      dir,
      normal: [dir[1], -dir[0]],
      lengthMm: wall.lengthMm,
    };
  });
}

/** Punkt na ścianie: odległość od lewego końca i odsunięcie od lica do wnętrza. */
export function wallPoint(wall: WallSegment, alongMm: number, fromWallMm = 0): Pt {
  return [
    wall.start[0] + wall.dir[0] * alongMm + wall.normal[0] * fromWallMm,
    wall.start[1] + wall.dir[1] * alongMm + wall.normal[1] * fromWallMm,
  ];
}

/**
 * Niedomknięcie zamkniętego obrysu: odległość końca ostatniej ściany od początku pierwszej
 * oraz różnica kąta ostatniego narożnika. null dla układu otwartego.
 */
export function closureError(layout: RoomLayout): { gapMm: number; angleDeg: number } | null {
  if (!layout.closed) return null;
  const segments = wallSegments(layout);
  const last = segments[segments.length - 1]!;
  const gapMm = Math.hypot(last.end[0], last.end[1]);
  const total = layout.cornersDeg.reduce((sum, angle) => sum + angle, 0);
  return { gapMm, angleDeg: total - (layout.walls.length - 2) * 180 };
}

/** Obwiednia ścian (i dodatkowych punktów, np. wyspy wystającej w otwartą strefę). */
export function layoutBounds(segments: WallSegment[], extra: Pt[] = []) {
  const points = [...segments.flatMap((segment) => [segment.start, segment.end]), ...extra];
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

/**
 * Otwarta granica aneksu (strefa na salon): od wolnego końca ostatniej ściany do początku
 * pierwszej, po obrysie prostokąta otaczającego ściany. Pusta dla zamkniętego obrysu i jednej ściany.
 */
export function openBoundary(layout: RoomLayout, segments = wallSegments(layout)): Pt[] {
  if (layout.closed || segments.length < 2) return [];
  const { minX, maxX, minY, maxY } = layoutBounds(segments);
  const end = segments[segments.length - 1]!.end;
  const start = segments[0]!.start;
  // Narożniki prostokąta w kolejności zgodnej z ruchem wskazówek zegara (y w głąb = w górę).
  const corners: Pt[] = [
    [minX, minY],
    [minX, maxY],
    [maxX, maxY],
    [maxX, minY],
  ];
  const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;
  const onEdge = (p: Pt, i: number) => {
    const a = corners[i]!;
    const b = corners[(i + 1) % 4]!;
    const cross = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const within =
      p[0] >= Math.min(a[0], b[0]) - 1 &&
      p[0] <= Math.max(a[0], b[0]) + 1 &&
      p[1] >= Math.min(a[1], b[1]) - 1 &&
      p[1] <= Math.max(a[1], b[1]) + 1;
    return Math.abs(cross) < 1e-3 * Math.hypot(b[0] - a[0], b[1] - a[1]) + 1 && within;
  };
  const edgeOf = (p: Pt) => [0, 1, 2, 3].find((i) => onEdge(p, i)) ?? 0;
  const path: Pt[] = [end];
  let edge = edgeOf(end);
  const target = edgeOf(start);
  for (let guard = 0; guard < 4 && edge !== target; guard += 1) {
    const corner = corners[(edge + 1) % 4]!;
    if (!near(corner, path[path.length - 1]!)) path.push(corner);
    edge = (edge + 1) % 4;
  }
  if (!near(start, path[path.length - 1]!)) path.push(start);
  return path.length > 1 && !near(path[0]!, path[path.length - 1]!) ? path : [];
}

/** Wysokość rysunku ściany, gdy wysokości pomieszczenia nie podano. */
export const DEFAULT_ROOM_HEIGHT_MM = 2600;

/**
 * Linia sufitu wzdłuż ściany: [odległość od lewego końca, wysokość]. Skos sufitu opadający ku
 * ścianie X: na X stała niska wysokość, na ścianach sąsiednich opada na szerokości skosu.
 */
export function ceilingAlongWall(layout: RoomLayout, wallId: string): Array<[number, number]> {
  const index = layout.walls.findIndex((wall) => wall.id === wallId);
  const wall = layout.walls[index]!;
  const room = layout.heightMm ?? DEFAULT_ROOM_HEIGHT_MM;
  const flat: Array<[number, number]> = [
    [0, room],
    [wall.lengthMm, room],
  ];
  const slope = layout.ceilingSlope;
  if (!slope) return flat;
  const count = layout.walls.length;
  const slopeIndex = layout.walls.findIndex((item) => item.id === slope.wallId);
  // Skos wzdłuż ściany: sufit opada ku jednemu jej końcowi (pozostałe ściany płasko).
  if (slope.side) {
    if (slopeIndex !== index) return flat;
    const reach = Math.min(wall.lengthMm, slope.widthMm);
    const at = room - (room - slope.lowHeightMm) * (reach / slope.widthMm);
    return slope.side === "right"
      ? [
          [0, room],
          [wall.lengthMm - reach, room],
          [wall.lengthMm, at],
        ]
      : [
          [0, at],
          [reach, room],
          [wall.lengthMm, room],
        ];
  }
  if (slopeIndex === index) {
    return [
      [0, slope.lowHeightMm],
      [wall.lengthMm, slope.lowHeightMm],
    ];
  }
  const reach = Math.min(wall.lengthMm, slope.widthMm);
  const next = slopeIndex + 1 < count ? slopeIndex + 1 : layout.closed ? 0 : -1;
  const previous = slopeIndex > 0 ? slopeIndex - 1 : layout.closed ? count - 1 : -1;
  // Ściana zaczyna się przy ścianie ze skosem: sufit wznosi się od jej lewego końca.
  if (index === next) {
    return [
      [0, slope.lowHeightMm],
      [reach, room - (room - slope.lowHeightMm) * (1 - reach / slope.widthMm)],
      [wall.lengthMm, room],
    ];
  }
  // Ściana kończy się przy ścianie ze skosem: sufit opada przy jej prawym końcu.
  if (index === previous) {
    return [
      [0, room],
      [wall.lengthMm - reach, room - (room - slope.lowHeightMm) * (1 - reach / slope.widthMm)],
      [wall.lengthMm, slope.lowHeightMm],
    ];
  }
  return flat;
}
