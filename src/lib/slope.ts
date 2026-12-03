import { BOARD_MM } from "./construction";

/**
 * Szafa pod skosem: skos opada w poprzek szerokości, w lewo albo w prawo.
 *
 * Konwencja pomiaru (ustalona z warsztatem):
 * - heightMm mebla to W_max — wysokość korpusu po wysokiej stronie,
 * - lowHeightMm to W_min — całkowita wysokość korpusu na zewnętrznym licu niskiego boku,
 * - boki mają proste górne krawędzie (W_max i W_min), skośny wieniec leży między nimi
 *   i ma kąt cięcia α na obu końcach,
 * - linia skosu przechodzi przez wewnętrzny górny narożnik wysokiego boku (albo koniec odcinka
 *   prostego) i zewnętrzny górny narożnik niskiego boku, więc cały korpus mieści się pod nią,
 * - kąt α liczony od poziomu (nachylenie dachu).
 */
export type SlopeSide = "left" | "right";

export interface FurnitureSlope {
  /** W_min: wysokość korpusu na zewnętrznym licu niskiego boku. */
  lowHeightMm: number;
  /** Strona, w którą opada skos (tam stoi niski bok przy ściance kolankowej). */
  side: SlopeSide;
  /** Odcinek prosty sufitu po wysokiej stronie, od zewnętrznego lica wysokiego boku. */
  flatWidthMm: number;
  /** Jak zmierzono skos — edytor pokazuje ten sam tryb. */
  input: "heights" | "angle";
  /** Kąt podany przy pomiarze (tylko input = "angle"), w stopniach od poziomu. */
  angleDeg?: number;
  /** Strony nie podano w dyktowaniu — przyjęto "right"; audyt prosi o potwierdzenie. */
  sideAssumed?: boolean;
  /** Drzwi w parach otwieranych na zewnątrz; domyślnie wszystkie zawiasy od wysokiej strony. */
  doorPairs?: boolean;
}

export const SLOPE_LIMITS = { minAngleDeg: 10, maxAngleDeg: 70, maxHeightMm: 3500 };

const DEG = Math.PI / 180;
const round = (value: number, step = 1) => Math.round(value / step) / (1 / step);

/** Poziomy odcinek skosu: od wewnętrznego lica wysokiego boku (lub końca odcinka prostego) do zewnętrznego lica niskiego. */
export function slopeRunMm(widthMm: number, flatWidthMm = 0): number {
  return widthMm - Math.max(flatWidthMm, BOARD_MM);
}

export interface SlopeInput {
  widthMm: number;
  heightMm: number | null;
  lowHeightMm: number | null;
  angleDeg: number | null;
  flatWidthMm?: number;
}

export interface SlopeSolution {
  heightMm: number;
  lowHeightMm: number;
  angleDeg: number;
}

/**
 * Przelicznik w obie strony: dwie wysokości → kąt, albo jedna wysokość i kąt → druga wysokość
 * (różnica = odcinek skosu · tan α). Gdy podano obie wysokości, kąt wynika z nich.
 */
export function solveSlope(input: SlopeInput): SlopeSolution | { error: string } {
  const run = slopeRunMm(input.widthMm, input.flatWidthMm);
  if (run <= 0) return { error: "Odcinek prosty jest szerszy niż mebel" };
  const { heightMm: high, lowHeightMm: low, angleDeg: angle } = input;
  if (high !== null && low !== null) {
    if (low >= high) return { error: "Wysokość niska musi być mniejsza od wysokiej" };
    return {
      heightMm: high,
      lowHeightMm: low,
      angleDeg: round(Math.atan((high - low) / run) / DEG, 0.1),
    };
  }
  if (angle === null || (high === null && low === null)) {
    return { error: "Podaj obie wysokości albo jedną wysokość i kąt skosu" };
  }
  if (angle <= 0 || angle >= 90) return { error: "Kąt skosu: od 1 do 89°" };
  const rise = run * Math.tan(angle * DEG);
  const solved =
    high !== null
      ? { heightMm: high, lowHeightMm: round(high - rise) }
      : { heightMm: round(low! + rise), lowHeightMm: low! };
  if (solved.lowHeightMm <= 0) {
    return { error: `Przy kącie ${angle}° wysokość niska wychodzi ${solved.lowHeightMm} mm` };
  }
  return { ...solved, angleDeg: angle };
}

/** Linia skosu w układzie mebla (x od lewego boku, y od podłogi). */
export interface SlopeLine {
  side: SlopeSide;
  highMm: number;
  lowMm: number;
  /** x, od którego sufit zaczyna opadać. */
  breakXMm: number;
  runMm: number;
  angleDeg: number;
  tan: number;
  cos: number;
  /** Długość skośnej linii sufitu nad korpusem. */
  lengthMm: number;
  /** Górna krawędź korpusu (zewnętrzny obrys) w punkcie x. */
  topAt(x: number): number;
  /** Spód wieńca (prostego lub skośnego) w punkcie x — granica wnętrza. */
  innerTopAt(x: number): number;
  /** Półpłaszczyzna y ≤ a·x + b dla zewnętrznej linii skosu (obcinanie elementów). */
  outer: HalfPlane;
  /** To samo dla spodu skośnego wieńca. */
  inner: HalfPlane;
}

export interface HalfPlane {
  a: number;
  b: number;
}

/** null, gdy skos jest niemożliwy (np. W_min ≥ W_max) — audyt to zgłasza, rysunek jest prosty. */
export function slopeLine(
  widthMm: number,
  heightMm: number,
  slope: FurnitureSlope | undefined,
): SlopeLine | null {
  if (!slope) return null;
  const run = slopeRunMm(widthMm, slope.flatWidthMm);
  const drop = heightMm - slope.lowHeightMm;
  if (run <= 0 || drop <= 0 || slope.lowHeightMm <= 0) return null;
  const tan = drop / run;
  const angle = Math.atan(tan);
  const cos = Math.cos(angle);
  const flat = Math.max(slope.flatWidthMm, BOARD_MM);
  const right = slope.side === "right";
  const breakXMm = right ? flat : widthMm - flat;
  // y = high − tan · (odległość od załamania w stronę niskiego boku)
  const a = right ? -tan : tan;
  const outer = { a, b: heightMm - a * breakXMm };
  const inner = { a, b: outer.b - BOARD_MM / cos };
  return {
    side: slope.side,
    highMm: heightMm,
    lowMm: slope.lowHeightMm,
    breakXMm,
    runMm: run,
    angleDeg: angle / DEG,
    tan,
    cos,
    lengthMm: run / cos,
    topAt: (x) => Math.min(heightMm, outer.a * x + outer.b),
    innerTopAt: (x) => Math.min(heightMm - BOARD_MM, inner.a * x + inner.b),
    outer,
    inner,
  };
}

/** Kąt cięcia piły na końcach skośnego wieńca: odchylenie od cięcia pod 90°. */
export function sawAngleDeg(line: SlopeLine): number {
  return line.angleDeg;
}

export function formatAngle(deg: number): string {
  return `${round(deg, 0.1).toFixed(1).replace(".", ",")}°`;
}

function positiveMm(value: unknown): number | null {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number > 0
    ? Math.round(number)
    : null;
}

/** Odczyt skosu z zapisu/odpowiedzi; null, gdy brak lub uszkodzony. */
export function normalizeSlope(value: unknown): FurnitureSlope | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const lowHeightMm = positiveMm(raw["lowHeightMm"]);
  if (lowHeightMm === null) return null;
  const angle = typeof raw["angleDeg"] === "number" ? raw["angleDeg"] : null;
  const input = raw["input"] === "angle" && angle !== null ? "angle" : "heights";
  return {
    lowHeightMm,
    side: raw["side"] === "left" ? "left" : "right",
    flatWidthMm: positiveMm(raw["flatWidthMm"]) ?? 0,
    input,
    ...(input === "angle" ? { angleDeg: angle! } : {}),
    ...(raw["sideAssumed"] === true ? { sideAssumed: true } : {}),
    ...(raw["doorPairs"] === true ? { doorPairs: true } : {}),
  };
}

export interface SlopeProblem {
  type: "impossible" | "angle" | "too_high" | "side_assumed";
  title: string;
  description: string;
  valueMm: number;
}

/** Nierealne lub niepewne parametry skosu. Wysokość pomieszczenia, gdy zmierzona, zastępuje limit 3500 mm. */
export function slopeProblems(
  dimensions: { heightMm: number; widthMm: number; slope?: FurnitureSlope },
  plinthMm = 0,
  roomHeightMm: number | null = null,
): SlopeProblem[] {
  const { slope, heightMm, widthMm } = dimensions;
  if (!slope) return [];
  const problems: SlopeProblem[] = [];
  const minLow = plinthMm + 2 * BOARD_MM;
  const line = slopeLine(widthMm, heightMm, slope);
  if (!line || slope.lowHeightMm <= minLow) {
    problems.push({
      type: "impossible",
      title: "Nierealny skos",
      description:
        slope.lowHeightMm >= heightMm
          ? `W_min ${slope.lowHeightMm} mm nie jest mniejsza od W_max ${heightMm} mm.`
          : slope.lowHeightMm <= minLow
            ? `W_min ${slope.lowHeightMm} mm nie mieści cokołu, dna i wieńca (min. ${minLow + 1} mm).`
            : "Odcinek prosty jest szerszy niż mebel.",
      valueMm: slope.lowHeightMm,
    });
  } else if (line.angleDeg < SLOPE_LIMITS.minAngleDeg || line.angleDeg > SLOPE_LIMITS.maxAngleDeg) {
    problems.push({
      type: "angle",
      title: "Nietypowy kąt skosu",
      description: `Kąt ${formatAngle(line.angleDeg)} jest poza zakresem ${SLOPE_LIMITS.minAngleDeg}–${SLOPE_LIMITS.maxAngleDeg}°. Sprawdź wysokości i szerokość.`,
      valueMm: heightMm,
    });
  }
  const ceiling = roomHeightMm ?? SLOPE_LIMITS.maxHeightMm;
  if (heightMm > ceiling) {
    problems.push({
      type: "too_high",
      title: roomHeightMm ? "Szafa wyższa niż pomieszczenie" : "Nierealna wysokość szafy",
      description: `W_max ${heightMm} mm, a ${roomHeightMm ? "wysokość pomieszczenia" : "rozsądny limit"} to ${ceiling} mm.`,
      valueMm: heightMm,
    });
  }
  if (slope.sideAssumed) {
    problems.push({
      type: "side_assumed",
      title: "Przyjęto skos opadający w prawo",
      description: "Strona skosu nie padła w dyktowaniu — potwierdź ją w edytorze.",
      valueMm: slope.lowHeightMm,
    });
  }
  return problems;
}
