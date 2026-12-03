import { ISO_DASH, type IsoShape, type Point, type Rgb } from "./isometric";

/** Rysunek wektorowy na stronie: pozycja i skala w pikselach strony-obrazu. */
export interface PdfVector {
  shapes: IsoShape[];
  x: number;
  y: number;
  scale: number;
}

// Szerokości Helvetica Bold (na 1000 jednostek) dla znaków z podpisów; reszta 611.
const WIDTHS: Record<string, number> = {
  " ": 278,
  C: 722,
  G: 778,
  S: 667,
  W: 944,
  k: 556,
  m: 889,
  ł: 278,
};
const DIGIT = 556;

/** Bajty WinAnsi; "ł" jest dodane w tabeli kodowania fontu pod numerem 129. */
function pdfString(text: string): string {
  const bytes = [...text].map((char) => {
    if (char === "ł") return 129;
    const code = char.charCodeAt(0);
    return code < 256 ? code : 63;
  });
  return bytes.map((byte) => `\\${byte.toString(8).padStart(3, "0")}`).join("");
}

const textWidth = (text: string, size: number) =>
  ([...text].reduce((sum, char) => sum + (/\d/.test(char) ? DIGIT : (WIDTHS[char] ?? 611)), 0) *
    size) /
  1000;

const number = (value: number) => Number(value.toFixed(2)).toString();
const color = (rgb: Rgb) => rgb.map((channel) => number(channel / 255)).join(" ");

/** Nazwa stanu graficznego dla przezroczystości, np. 0.25 -> "A25". */
export const alphaName = (opacity: number) => `A${Math.round(opacity * 100)}`;

/**
 * Operatory PDF dla rysunku. `toPage` przelicza piksele strony na punkty (oś Y w górę).
 */
export function vectorOperators(
  vector: PdfVector,
  toPage: (point: Point) => Point,
  pointsPerPixel: number,
): string {
  const k = vector.scale * pointsPerPixel;
  const at = ([x, y]: Point) => toPage([vector.x + x * vector.scale, vector.y + y * vector.scale]);
  const xy = (point: Point) => at(point).map(number).join(" ");

  return vector.shapes
    .map((shape) => {
      if (shape.type === "polygon") {
        const [first, ...rest] = shape.points;
        const path = [`${xy(first!)} m`, ...rest.map((point) => `${xy(point)} l`), "h"].join(" ");
        return (
          `q /${alphaName(shape.opacity)} gs ${color(shape.fill)} rg ${color(shape.stroke)} RG ` +
          `${number(0.6 * k)} w 1 j ${path} B Q`
        );
      }
      if (shape.type === "line") {
        const dash = shape.dash
          ? `0 J [${ISO_DASH.map((part) => number(part * k)).join(" ")}] 0 d`
          : "1 J";
        return (
          `q ${color(shape.color)} RG ${number(shape.width * k)} w ${dash} ` +
          `${xy(shape.from)} m ${xy(shape.to)} l S Q`
        );
      }
      if (shape.type === "circle") {
        // Okrąg z czterech krzywych Béziera, wypełniony na biało.
        const [x, y] = shape.at;
        const r = shape.radius;
        const c = r * 0.5523;
        const curve = (...points: Point[]) => `${points.map(xy).join(" ")} c`;
        const path = [
          `${xy([x + r, y])} m`,
          curve([x + r, y + c], [x + c, y + r], [x, y + r]),
          curve([x - c, y + r], [x - r, y + c], [x - r, y]),
          curve([x - r, y - c], [x - c, y - r], [x, y - r]),
          curve([x + c, y - r], [x + r, y - c], [x + r, y]),
          "h",
        ].join(" ");
        return `q 1 1 1 rg ${color(shape.color)} RG ${number(shape.width * k)} w ${path} B Q`;
      }
      const size = shape.size * k;
      // SVG obraca w prawo (oś Y w dół), PDF w lewo — stąd minus.
      const angle = (-shape.angle * Math.PI) / 180;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const width = textWidth(shape.text, size);
      const back = shape.anchor === "middle" ? width / 2 : width;
      const [x, y] = at(shape.at);
      const drop = size * 0.35;
      const origin = [x - back * cos + drop * sin, y - back * sin - drop * cos];
      return (
        `BT /F1 ${number(size)} Tf ${color(shape.color)} rg ` +
        `${[cos, sin, -sin, cos, ...origin].map(number).join(" ")} Tm (${pdfString(shape.text)}) Tj ET`
      );
    })
    .join("\n");
}
