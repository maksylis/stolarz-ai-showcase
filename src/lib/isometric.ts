import {
  cabinetBounds,
  FRONT_TYPES,
  getWorldSolids,
  solidOutline,
  type Range,
  type SolidType,
  type WorldSolid,
} from "./cabinet-geometry";
import { plinthHeight, unitSlope, type CabinetUnit } from "./furniture";
import { formatAngle } from "./slope";

export type Rgb = [number, number, number];
export type Point = [number, number];

/** Kształty rzutu w układzie 380×310; wspólne dla SVG i wektorowego PDF. */
export type IsoShape =
  | {
      type: "polygon";
      points: Point[];
      fill: Rgb;
      opacity: number;
      stroke: Rgb;
      /** Element bryły, którego ścianą jest wielokąt. */
      solid?: SolidType;
    }
  | { type: "line"; from: Point; to: Point; color: Rgb; width: number; dash?: boolean }
  | { type: "circle"; at: Point; radius: number; color: Rgb; width: number }
  | {
      type: "text";
      at: Point;
      text: string;
      angle: number;
      size: number;
      color: Rgb;
      anchor: "middle" | "end";
    };

export const ISO_VIEW = { width: 380, height: 310 };
/** Kreska i przerwa linii drążka, w jednostkach widoku. */
export const ISO_DASH: [number, number] = [5, 4];
/** Najmniejsza grubość półki na rysunku, żeby były widać obie krawędzie płyty. */
const MIN_SHELF = 2.6;
const INK: Rgb = [30, 41, 59];
const ACCENT: Rgb = [234, 88, 12];
const COS = Math.cos(Math.PI / 6);
const FILL: Record<"back" | "side" | "board" | "front" | "plinth", Rgb> = {
  back: [241, 245, 249],
  side: [203, 213, 225],
  board: [226, 232, 240],
  front: [248, 250, 252],
  plinth: [176, 186, 200],
};
const MARGIN = { left: 78, right: 34, top: 12, bottom: 34 };

/** Kolejność rysowania w obrębie mebla: dalsze elementy wcześniej, zasłaniane przez bliższe. */
const LAYER: Partial<Record<SolidType, number>> = {
  back: 0,
  plinth: 1,
  side: 2,
  bottom: 3,
  divider: 4,
  shelf: 4,
  drawer: 4,
  rod: 4,
  top: 6,
  countertop: 7,
};
/**
 * Krawędzie obrysu (przeciwnie do wskazówek zegara), których ściana boczna jest widoczna
 * z kierunku rzutu (1, 1, −1): normalna zewnętrzna (dy, −dx) ma nx + ny > 0.
 */
export function visibleEdges(outline: [number, number][]): [number, number, number, number][] {
  return outline.flatMap(([x0, y0], i) => {
    const [x1, y1] = outline[(i + 1) % outline.length]!;
    return y1 - y0 - (x1 - x0) > 1e-9 ? [[x0, y0, x1, y1] as [number, number, number, number]] : [];
  });
}

const layer = (solid: WorldSolid) =>
  solid.type === "side" && solid.edge === "right" ? 8 : (LAYER[solid.type] ?? 5);

/** Wieniec, prawy bok i blat są półprzezroczyste, żeby było widać wnętrze. */
const OPACITY: Partial<Record<SolidType, number>> = { top: 0.25, countertop: 0.25 };

/**
 * Izometryczny szkic 3/4 (widok od frontu z prawej i z góry) z tych samych brył co 2D i 3D.
 * X = szerokość, Y = wysokość, Z = głębokość od lica do ściany. Bez frontów — widać wnętrze.
 */
export function getIsometricShapes(units: CabinetUnit[]): IsoShape[] {
  if (!units.length) return [];
  const bounds = cabinetBounds(units);
  const total = { w: bounds.widthMm, h: bounds.heightMm, d: bounds.depthMm };
  const spanU = (total.w + total.d) * COS;
  const spanV = total.h + (total.w + total.d) / 2;
  const free = {
    width: ISO_VIEW.width - MARGIN.left - MARGIN.right,
    height: ISO_VIEW.height - MARGIN.top - MARGIN.bottom,
  };
  const scale = Math.min(free.width / spanU, free.height / spanV);
  const originX = MARGIN.left + (free.width - spanU * scale) / 2;
  const originY = MARGIN.top + (free.height - spanV * scale) / 2 + (total.h + total.d / 2) * scale;
  const project = (x: number, y: number, z: number): Point => [
    originX + (x + z) * COS * scale,
    originY + ((x - z) / 2 - y) * scale,
  ];

  const shapes: IsoShape[] = [];
  const face = (points: Point[], fill: Rgb, opacity: number, solid: SolidType) =>
    shapes.push({ type: "polygon", points, fill, opacity, stroke: INK, solid });
  /**
   * Widoczne ściany graniastosłupa z obrysu elementu: boczne zwrócone w górę lub w prawo
   * (dla prostopadłościanu: górna i prawa) i przednia.
   */
  const box = (solid: WorldSolid, fill: Rgb, opacity: number) => {
    const thin =
      solid.type === "shelf" && !solid.profile && (solid.y[1] - solid.y[0]) * scale < MIN_SHELF;
    const outline = solidOutline(
      thin ? { ...solid, y: [solid.y[1] - MIN_SHELF / scale, solid.y[1]] } : solid,
    );
    const [z0, z1] = solid.z;
    for (const [x0, y0, x1, y1] of visibleEdges(outline)) {
      face(
        [project(x0, y0, z0), project(x1, y1, z0), project(x1, y1, z1), project(x0, y0, z1)],
        fill,
        opacity,
        solid.type,
      );
    }
    face(
      outline.map(([x, y]) => project(x, y, z0)),
      fill,
      opacity,
      solid.type,
    );
  };
  const middle = (range: Range) => (range[0] + range[1]) / 2;

  // Dolne przed wiszącymi, od lewej do prawej; w meblu warstwami, w warstwie sekcjami
  // (przegroda zasłania to, co po jej lewej), drążki na końcu sekcji.
  const order = units
    .map((unit, index) => ({ unit, index }))
    .sort((a, b) => a.unit.yMm - b.unit.yMm || a.unit.xMm - b.unit.xMm);
  const solids = getWorldSolids(units).filter((solid) => !FRONT_TYPES.includes(solid.type));
  for (const { index } of order) {
    const own = solids
      .filter((solid) => solid.unitIndex === index)
      .sort(
        (a, b) =>
          layer(a) - layer(b) ||
          a.x[0] - b.x[0] ||
          Number(a.type === "rod") - Number(b.type === "rod") ||
          a.y[0] - b.y[0],
      );
    for (const solid of own) {
      if (solid.type === "rod") {
        const axis = middle(solid.y);
        shapes.push({
          type: "line",
          from: project(solid.x[0], axis, middle(solid.z)),
          to: project(solid.x[1], axis, middle(solid.z)),
          color: ACCENT,
          width: 1.8,
          dash: true,
        });
        shapes.push({
          type: "circle",
          at: project(middle(solid.x), axis, middle(solid.z)),
          radius: 3.2,
          color: ACCENT,
          width: 1.2,
        });
        continue;
      }
      const right = solid.type === "side" && solid.edge === "right";
      const fill =
        solid.type === "back"
          ? FILL.back
          : solid.type === "plinth"
            ? FILL.plinth
            : solid.type === "drawer"
              ? FILL.front
              : right || solid.type === "top" || solid.type === "countertop"
                ? FILL.side
                : FILL.board;
      box(solid, fill, right ? 0.22 : (OPACITY[solid.type] ?? 1));
      if (solid.type === "drawer") {
        const width = solid.x[1] - solid.x[0];
        shapes.push({
          type: "line",
          from: project(solid.x[0] + width * 0.38, middle(solid.y), solid.z[0]),
          to: project(solid.x[0] + width * 0.62, middle(solid.y), solid.z[0]),
          color: INK,
          width: 1.4,
        });
      }
    }
  }

  const dimension = (a: Point, b: Point, shift: Point, label: string, angle: number) => {
    const from: Point = [a[0] + shift[0], a[1] + shift[1]];
    const to: Point = [b[0] + shift[0], b[1] + shift[1]];
    shapes.push({ type: "line", from, to, color: ACCENT, width: 0.8 });
    for (const [start, end] of [
      [a, from],
      [b, to],
    ] as const) {
      shapes.push({ type: "line", from: start, to: end, color: ACCENT, width: 0.4 });
    }
    // Napis po zewnętrznej stronie linii wymiarowej.
    shapes.push({
      type: "text",
      at: [(from[0] + to[0]) / 2 + shift[0] * 0.7, (from[1] + to[1]) / 2 + shift[1] * 0.7],
      text: label,
      angle,
      size: 10,
      color: ACCENT,
      anchor: "middle",
    });
  };
  dimension(project(0, 0, 0), project(total.w, 0, 0), [-6, 10.4], `S ${total.w} mm`, 30);
  dimension(
    project(total.w, 0, 0),
    project(total.w, 0, total.d),
    [6, 10.4],
    `G ${total.d} mm`,
    -30,
  );
  dimension(project(0, 0, 0), project(0, total.h, 0), [-12, 0], `W ${total.h} mm`, -90);

  // Skos: kąt, W_min i długość skośnego odcinka nad linią skosu, równolegle do niej.
  for (const unit of units) {
    const line = unitSlope(unit);
    if (!line) continue;
    const lowX = line.side === "right" ? unit.dimensions.widthMm : 0;
    // Tylna krawędź skosu (przy ścianie): napis nad nią nie zasłania wieńca.
    const from = project(unit.xMm + line.breakXMm, unit.yMm + line.highMm, total.d);
    const to = project(unit.xMm + lowX, unit.yMm + line.lowMm, total.d);
    let angle = (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
    if (Math.abs(angle) > 90) angle -= Math.sign(angle) * 180;
    // Odsunięcie prostopadle do napisu, zawsze w górę ekranu.
    let normal = (angle - 90) * (Math.PI / 180);
    if (Math.sin(normal) > 0) normal += Math.PI;
    shapes.push({
      type: "text",
      at: [
        (from[0] + to[0]) / 2 + Math.cos(normal) * 7,
        (from[1] + to[1]) / 2 + Math.sin(normal) * 7,
      ],
      // Bez "α": czcionka PDF (Helvetica, WinAnsi) nie ma greckich liter.
      text: `skos ${formatAngle(line.angleDeg)} · W min ${line.lowMm} · dł. ${Math.round(line.lengthMm)}`,
      angle,
      size: 8,
      color: ACCENT,
      anchor: "middle",
    });
  }

  const withPlinth = units.find((unit) => unit.yMm === 0 && plinthHeight(unit) > 0);
  const plinth = withPlinth && plinthHeight(withPlinth);
  if (plinth) {
    const anchor = project(0, plinth / 2, 0);
    shapes.push({
      type: "line",
      from: anchor,
      to: [anchor[0] - 16, anchor[1] + 12],
      color: INK,
      width: 0.6,
    });
    shapes.push({
      type: "text",
      at: [anchor[0] - 18, anchor[1] + 15],
      text: `Cokół ${plinth} mm`,
      angle: 0,
      size: 9,
      color: INK,
      anchor: "end",
    });
  }
  return shapes;
}
