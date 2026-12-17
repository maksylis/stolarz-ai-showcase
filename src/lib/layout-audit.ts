import type { RoomLayout } from "./layout";
import { closureError } from "./layout-geometry";
import { describeOpening, INSTALLATION_NAMES, isFloorPoint, type Opening } from "./layout-items";
import { islandWarnings } from "./layout-audit-island";
import { placementWarnings } from "./layout-audit-runs";
import { placeFurniture } from "./layout-placement";
import { BOARD_MM } from "./construction";
import { getCabinetUnits } from "./furniture";
import type { FurnitureType } from "./furniture-type";
import type { MeasurementItem, MeasurementProject, RedFlagWarning } from "./measurements";

/** Dopuszczalne niedomknięcie obrysu zamkniętego pomieszczenia. */
const CLOSURE_MM = 10;
/** Gniazdko poniżej tej wysokości wchodzi w cokół i szafki dolne (jak w dawnych pomiarach). */
const SOCKET_LOW_MM = 450;
const SOCKET_BASE_ZONE_MM = 850;
/** Połowa wysokości puszki z ramką gniazdka. */
const SOCKET_HALF_MM = 40;
/** Parapet niższy niż typowy blat roboczy z zapasem. */
const SILL_LOW_MM = 880;

/** Co zrobić z gniazdkiem w strefie szafek dolnych (siła: płyta, piekarnik). */
export const LOW_OUTLET_ADVICE = {
  power:
    "Dla płyty lub piekarnika (400 V) to poprawne miejsce — wystarczy wycięcie w plecach korpusu.",
  any: "Dla płyty lub piekarnika (zwłaszcza 400 V) to poprawne miejsce — wystarczy wycięcie w plecach korpusu. Za zmywarką grozi brakiem miejsca za urządzeniem: przenieś gniazdko do sąsiedniej szafki zlewozmywakowej albo w strefę cokołu (poniżej 100 mm).",
};

/** Meble pokojowe (nie kuchenne): gniazdko za nimi to otwór w plecach, nie sprawa płyty i zmywarki. */
const ROOM_FURNITURE = new Set<FurnitureType>(["dresser", "tv", "display", "shelving", "hallway"]);

const layoutBase = { elementId: "layout", elementLabel: "Układ pomieszczenia" };
const openingName = (opening: Opening) => (opening.kind === "window" ? "Okno" : "Drzwi");

/**
 * Ostrzeżenia dotyczące układu (kolejne etapy dokładają reguły). `stored` = układ zapisany;
 * dla układu przeniesionego ze starych pozycji reguły gniazdek i parapetów liczą stare pozycje.
 */
export function layoutWarnings(
  layout: RoomLayout | null,
  measurements: MeasurementItem[],
  stored = false,
): RedFlagWarning[] {
  if (!layout) return [];
  const warnings: RedFlagWarning[] = [];
  const closure = closureError(layout);
  if (closure && (closure.gapMm > CLOSURE_MM || Math.abs(closure.angleDeg) > 0.5)) {
    warnings.push({
      ...layoutBase,
      id: "flag-layout-closure",
      severity: "warning",
      title: "Obrys pomieszczenia się nie domyka",
      description: `Ściany i kąty nie zamykają obrysu: brakuje ${Math.round(closure.gapMm)} mm${
        Math.abs(closure.angleDeg) > 0.05
          ? `, suma kątów różni się o ${closure.angleDeg.toFixed(1).replace(".", ",")}°`
          : ""
      }. Sprawdź długości ścian i kąty narożników.`,
      valueMm: Math.round(closure.gapMm),
    });
  }

  const wallLength = (id: string) => layout.walls.find((wall) => wall.id === id)?.lengthMm ?? 0;
  const placement =
    measurements.some((item) => item.placement) || layout.island || layout.installations.length
      ? placeFurniture({ measurements }, layout)
      : null;
  // Reguły "strefy szafek dolnych" i "parapetu nad blatem" mają sens, gdy tam stoi zabudowa.
  // Bez mebli na ścianach (sam pomiar pomieszczenia) zostają jako ostrzeżenie na zapas; gdy meble
  // stoją, a w tym miejscu nic nie ma (sypialnia: gniazdko obok komody) — nie ma czego zgłaszać.
  const furnished = (placement?.placed.length ?? 0) > 0;
  const floorUnitsAt = (wallId: string, from: number, to: number) =>
    (placement?.placed ?? []).filter(
      (unit) =>
        unit.wallId === wallId &&
        unit.level === "floor" &&
        unit.alongMm < to &&
        unit.alongMm + unit.widthMm > from,
    );
  const floorUnitAt = (wallId: string, from: number, to: number) =>
    !furnished || floorUnitsAt(wallId, from, to).length > 0;
  const counterAt = (wallId: string, from: number, to: number) =>
    !furnished ||
    placement!.counters.some(
      (piece) => piece.wallId === wallId && piece.fromMm < to && piece.toMm > from,
    );
  // Mebel węższy niż 150 mm to prawie na pewno centymetry wpisane jak milimetry.
  for (const unit of placement?.placed ?? []) {
    if (unit.armOf || unit.widthMm >= 150) continue;
    warnings.push({
      elementId: unit.unit.id,
      elementLabel: unit.unit.label,
      id: `flag-${unit.unit.id}-tiny`,
      severity: "warning",
      title: `${unit.unit.label} o szerokości ${unit.widthMm} mm`,
      description: `${unit.unit.label} na ścianie ${unit.wallId}: szerokość ${unit.widthMm} mm wygląda na pomyłkę jednostki (centymetry zamiast milimetrów?). Sprawdź i popraw wymiar.`,
      valueMm: unit.widthMm,
    });
  }
  layout.openings.forEach((opening, index) => {
    const base = { elementId: opening.id, elementLabel: describeOpening(opening) };
    const name = `${openingName(opening)} na ścianie ${opening.wallId}`;
    const end = opening.alongMm + opening.widthMm;
    // Okno albo drzwi węższe niż 300 mm nie istnieją: to prawie na pewno centymetry wpisane jak milimetry.
    if (opening.widthMm < 300) {
      warnings.push({
        ...base,
        id: `flag-${opening.id}-tiny`,
        severity: "warning",
        title: `${openingName(opening)} o szerokości ${opening.widthMm} mm`,
        description: `${name}: szerokość ${opening.widthMm} mm wygląda na pomyłkę jednostki (centymetry zamiast milimetrów?). Sprawdź i popraw wymiar.`,
        valueMm: opening.widthMm,
      });
    }
    // Szafka górna wisząca przed oknem zasłania je (nie otworzysz skrzydła, nie ma światła).
    if (opening.kind === "window" && opening.bottomMm !== null && opening.heightMm !== null) {
      const bottom = opening.bottomMm;
      const top = bottom + opening.heightMm;
      for (const unit of placement?.placed ?? []) {
        if (
          unit.level !== "upper" ||
          unit.armOf ||
          unit.wallId !== opening.wallId ||
          /okap/iu.test(unit.unit.label) ||
          unit.alongMm >= end ||
          unit.alongMm + unit.widthMm <= opening.alongMm ||
          unit.bottomMm >= top ||
          unit.topMm <= bottom
        )
          continue;
        // Uwaga przy szafce (czerwona kropka na liście mebli), okno jako powiązany element.
        warnings.push({
          elementId: unit.unit.id,
          elementLabel: unit.unit.label,
          relatedIds: [opening.id],
          id: `flag-${unit.unit.id}-covers-${opening.id}`,
          severity: "critical",
          title: "Szafka górna zasłania okno",
          description: `${unit.unit.label} (${unit.alongMm}–${unit.alongMm + unit.widthMm} mm, wisi na ${unit.bottomMm}–${unit.topMm} mm) wchodzi w ${name} (${opening.alongMm}–${end} mm, ${bottom}–${top} mm od podłogi). Przesuń szafkę poza okno albo ją skróć.`,
          valueMm: unit.alongMm,
        });
      }
    }
    if (end > wallLength(opening.wallId) + 1) {
      warnings.push({
        ...base,
        id: `flag-${opening.id}-outside`,
        severity: "critical",
        title: `${openingName(opening)} poza ścianą`,
        description: `${name}: kończy się na ${end} mm, a ściana ma ${wallLength(opening.wallId)} mm. Sprawdź odległość od narożnika i szerokość.`,
        valueMm: end,
      });
    }
    const other = layout.openings.find(
      (item, j) =>
        j > index &&
        item.wallId === opening.wallId &&
        item.alongMm < end &&
        item.alongMm + item.widthMm > opening.alongMm,
    );
    if (other) {
      warnings.push({
        ...base,
        id: `flag-${opening.id}-overlap`,
        severity: "warning",
        title: "Otwory nachodzą na siebie",
        description: `${name} i ${openingName(other).toLowerCase()} zajmują to samo miejsce na ścianie. Sprawdź odległości od narożnika.`,
        valueMm: opening.alongMm,
      });
    }
    const top = opening.bottomMm + (opening.heightMm ?? 0);
    if (layout.heightMm !== null && opening.heightMm !== null && top > layout.heightMm) {
      warnings.push({
        ...base,
        id: `flag-${opening.id}-height`,
        severity: "warning",
        title: `${openingName(opening)} wyższe niż pomieszczenie`,
        description: `${name}: górna krawędź ${top} mm, wysokość pomieszczenia ${layout.heightMm} mm.`,
        valueMm: top,
      });
    }
    const sill = opening.sill?.topMm;
    if (
      stored &&
      sill !== undefined &&
      sill < SILL_LOW_MM &&
      counterAt(opening.wallId, opening.alongMm, end)
    ) {
      warnings.push({
        ...base,
        id: `flag-${opening.id}-sill`,
        severity: "warning",
        title: "Niski parapet względem blatu roboczego",
        description: `Parapet na wysokości ${sill} mm może kolidować z blatem kuchennym (860–900 mm) oraz otwieraniem skrzydła okna.`,
        valueMm: sill,
      });
    }
  });

  // Gniazdko za szafą (garderoba, zabudowa wnękowa) ma własną uwagę "Gniazdko za szafą".
  const wardrobes = getCabinetUnits({
    measurements,
    floorPlanType: "kitchen",
  } as MeasurementProject)
    .filter((unit) => ["wardrobe", "built-in", "slope-wardrobe"].includes(unit.type))
    .flatMap((unit) => {
      const spot = measurements.find((item) => item.id === unit.id)?.placement;
      return spot
        ? [{ wallId: spot.wallId, from: spot.alongMm ?? 0, width: unit.dimensions.widthMm }]
        : [];
    });
  const behindWardrobe = (item: { wallId: string; alongMm: number }) =>
    wardrobes.some(
      (w) => w.wallId === item.wallId && item.alongMm >= w.from && item.alongMm <= w.from + w.width,
    );

  for (const item of layout.installations) {
    const base = { elementId: item.id, elementLabel: INSTALLATION_NAMES[item.kind] };
    if (item.alongMm > wallLength(item.wallId) + 1) {
      warnings.push({
        ...base,
        id: `flag-${item.id}-outside`,
        severity: "warning",
        title: `${INSTALLATION_NAMES[item.kind]} poza ścianą`,
        description: `Odległość ${item.alongMm} mm od lewego końca ściany ${item.wallId}, a ściana ma ${wallLength(item.wallId)} mm.`,
        valueMm: item.alongMm,
      });
    }
    const socket = item.kind === "socket" || item.kind === "socket400";
    if (!stored || !socket || isFloorPoint(item) || item.heightMm === null) continue;
    if (!floorUnitAt(item.wallId, item.alongMm - 50, item.alongMm + 50)) continue;
    // Za meblem niekuchennym (szafka RTV, komoda, regał) porady o płycie i zmywarce nie pasują.
    const [cover] = floorUnitsAt(item.wallId, item.alongMm - 50, item.alongMm + 50);
    // Biurko jest otwarte pod blatem (bez pleców): gniazdko pod nim i nad nim jest dostępne.
    // Uwaga tylko wtedy, gdy puszka (ok. 80 mm) trafia w krawędź blatu.
    if (cover?.unit.type === "desk") {
      const top = cover.topMm;
      if (item.heightMm + SOCKET_HALF_MM > top - BOARD_MM && item.heightMm - SOCKET_HALF_MM < top) {
        warnings.push({
          ...base,
          id: `flag-${item.id}-desk-top`,
          severity: "warning",
          title: "Gniazdko na wysokości blatu biurka",
          description: `${INSTALLATION_NAMES[item.kind]} na ścianie ${item.wallId} na wysokości ${item.heightMm} mm trafia w blat biurka (${top - BOARD_MM}–${top} mm). Przenieś gniazdko nad blat (min. ${top + SOCKET_HALF_MM + 50} mm) albo wytnij w blacie przepust.`,
          valueMm: item.heightMm,
        });
      }
      continue;
    }
    // Gniazdko nad meblem (np. 1100 nad komodą 800) nie jest za nim: puszka mija wierzch mebla.
    if (
      cover &&
      ROOM_FURNITURE.has(cover.unit.type) &&
      item.heightMm - SOCKET_HALF_MM >= cover.topMm
    )
      continue;
    if (cover && ROOM_FURNITURE.has(cover.unit.type) && !behindWardrobe(item)) {
      warnings.push({
        ...base,
        id: `flag-${item.id}-behind-unit`,
        severity: "warning",
        title: "Gniazdko za meblem",
        description: `${INSTALLATION_NAMES[item.kind]} na ścianie ${item.wallId} (${item.alongMm} mm od lewej, wysokość ${item.heightMm} mm) wypada za meblem ${cover.unit.label}. Wytnij otwór w plecach w miejscu gniazdka (i przepust na kable) albo przenieś gniazdko nad mebel.`,
        valueMm: item.heightMm,
      });
      continue;
    }
    // Za szafą (przedpokój, garderoba) porady kuchenne nie pasują — jest "Gniazdko za szafą".
    if (item.heightMm < SOCKET_LOW_MM && !behindWardrobe(item)) {
      warnings.push({
        ...base,
        id: `flag-${item.id}-low-outlet`,
        // Ostrzeżenie, nie błąd: pod płytę i piekarnik to normalne miejsce gniazdka.
        severity: "warning",
        title: "Gniazdko poniżej 450 mm",
        description: `${INSTALLATION_NAMES[item.kind]} na ścianie ${item.wallId} na wysokości ${item.heightMm} mm wypada w strefie szafek dolnych. ${LOW_OUTLET_ADVICE[item.kind === "socket400" ? "power" : "any"]}`,
        valueMm: item.heightMm,
      });
    } else if (item.heightMm <= SOCKET_BASE_ZONE_MM && !behindWardrobe(item)) {
      warnings.push({
        ...base,
        id: `flag-${item.id}-outlet-zone`,
        severity: "warning",
        title: "Gniazdko w strefie zabudowy dolnej",
        description: `Gniazdko na ścianie ${item.wallId}, wysokość ${item.heightMm} mm, wypada w strefie pleców szafek dolnych. Sprawdź korpus oraz dostęp do gniazdka przed produkcją.`,
        valueMm: item.heightMm,
      });
    }
  }
  if (placement) {
    // Numery jak na rysunkach (kolejność szafek w projekcie).
    const numbers = new Map(
      getCabinetUnits({ measurements, floorPlanType: "kitchen" } as MeasurementProject).map(
        (unit, i) => [unit.id, String(i + 1).padStart(2, "0")],
      ),
    );
    warnings.push(
      ...placementWarnings(layout, placement, numbers),
      ...islandWarnings(layout, placement),
    );
  }
  return warnings;
}
