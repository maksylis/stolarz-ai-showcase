import { getCabinetSolids, solidOutline, type Solid } from "./cabinet-geometry";
import { BACK_MM } from "./construction";
import {
  getInteriorLayout,
  plinthHeight,
  sectionName,
  unitSlope,
  type CabinetUnit,
} from "./furniture";
import { formatAngle } from "./slope";

export interface SlopeCuts {
  /** Jedna linia: strona, wysokości, kąt i długość skosu. */
  summary: string;
  /** Opis dla klienta, bez danych produkcyjnych. */
  client: string;
  /** Rozkrój elementów, na które wpływa skos. */
  lines: string[];
}

const mm = (value: number) => Math.round(value);

/** Wysokość pionowej krawędzi elementu w punkcie x (od jego dołu). */
function edgeHeight(solid: Solid, x: number): number {
  const ys = solidOutline(solid)
    .filter(([px]) => Math.abs(px - x) < 0.01)
    .map(([, py]) => py);
  return Math.max(...ys) - solid.y[0];
}

/** "2300 / 1890 mm (krawędź lewa / prawa)" albo jedna wysokość dla prostokąta. */
function heights(solid: Solid, faces: string): string {
  const left = mm(edgeHeight(solid, solid.x[0]));
  const right = mm(edgeHeight(solid, solid.x[1]));
  return left === right ? `${left} mm` : `${left} / ${right} mm (${faces})`;
}

/**
 * Elementy docinane pod skos — z tych samych brył co rysunki: boki, wieniec skośny z kątem
 * cięcia, przegrody, plecy HDF, fronty i półki/drążki skrócone pod skosem.
 */
export function getSlopeCuts(unit: CabinetUnit): SlopeCuts | null {
  const line = unitSlope(unit);
  if (!line) return null;
  const { widthMm: w, heightMm: h, depthMm: d } = unit.dimensions;
  const plinth = plinthHeight(unit);
  const depth = mm(d - BACK_MM);
  const angle = formatAngle(line.angleDeg);
  const side = line.side === "right" ? "w prawo" : "w lewo";
  const solids = getCabinetSolids(unit);
  const lines: string[] = [];

  const sides = solids.filter((solid) => solid.type === "side");
  const lowEdge = line.side;
  for (const piece of sides) {
    const low = piece.edge === lowEdge;
    lines.push(
      `Bok ${low ? "niski (ścianka kolankowa)" : "wysoki"}: ${mm(piece.y[1] - piece.y[0])} × ${depth} mm`,
    );
  }
  for (const top of solids.filter((solid) => solid.type === "top")) {
    if (top.sloped) {
      const length = mm((top.x[1] - top.x[0]) / line.cos);
      lines.push(
        `Wieniec skośny: dł. ${length} × ${depth} mm, oba końce cięte pod kątem ${angle} (pochylenie piły ${angle}, końce równoległe)`,
      );
    } else {
      lines.push(`Wieniec prosty: ${mm(top.x[1] - top.x[0])} × ${depth} mm`);
    }
  }
  solids
    .filter((solid) => solid.type === "divider")
    .forEach((divider, index) => {
      const bevel = divider.profile ? `, górna krawędź skośnie (pochylenie piły ${angle})` : "";
      lines.push(
        `Przegroda ${index + 1}: wys. ${heights(divider, "lico lewe / prawe")} × ${depth} mm${bevel}`,
      );
    });

  const back = solids.find((solid) => solid.type === "back");
  if (back) {
    const flat = mm(line.side === "right" ? line.breakXMm : w - line.breakXMm);
    lines.push(
      `Plecy HDF ${BACK_MM} mm: szer. ${mm(w)} mm, wys. ${mm(h - plinth)} mm (wysoka strona) / ${mm(line.lowMm - plinth)} mm (niska strona), skos od ${flat} mm od wysokiej krawędzi`,
    );
  }

  // Wszystkie drzwi (zawiasy mają znaczenie pod skosem) i fronty szuflad docięte pod skos.
  solids
    .filter((solid) => solid.type === "door")
    .forEach((door, index) => {
      const hinge = door.part?.hinge === "right" ? "z prawej" : "z lewej";
      const name =
        door.part?.track !== undefined
          ? `Skrzydło przesuwne ${index + 1}`
          : `Drzwi ${index + 1} (zawiasy ${hinge})`;
      lines.push(
        `${name}: szer. ${mm(door.x[1] - door.x[0])} mm, wys. ${heights(door, "krawędź lewa / prawa")}`,
      );
    });
  solids
    .filter((solid) => solid.type === "drawer-front" && solid.profile)
    .forEach((front) => {
      lines.push(
        `Front szuflady pod skosem: szer. ${mm(front.x[1] - front.x[0])} mm, wys. ${heights(front, "krawędź lewa / prawa")}`,
      );
    });

  const sections = unit.interior.columns.length;
  for (const part of getInteriorLayout(unit)) {
    const piece = part.shelf ?? part.rod;
    if (!piece || part.fullWidthMm === undefined) continue;
    const [name, cut] = part.shelf ? ["Półka", "skrócona"] : ["Drążek", "skrócony"];
    const where = sectionName(piece.column, sections);
    lines.push(
      `${name} ${piece.index + 1}${where ? `, ${where}` : ""}: dł. ${mm(part.widthMm)} mm zamiast ${mm(part.fullWidthMm)} mm (${cut} do styku ze skosem)`,
    );
  }

  return {
    summary: `Skos opada ${side} · W max ${h} · W min ${line.lowMm} · α ${angle} · dł. skosu ${mm(line.lengthMm)} mm`,
    client: `Skos dachu: opada ${side}, niska strona ${line.lowMm} mm, kąt ${angle}`,
    lines,
  };
}
