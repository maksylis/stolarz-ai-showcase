import { getCabinetSolids, solidOutline } from "./cabinet-geometry";
import { plinthHeight, toCabinetUnit, unitSlope } from "./furniture";
import type { MeasurementItem, RedFlagWarning } from "./measurements";
import { slopeProblems } from "./slope";

const SEVERITY = {
  impossible: "critical",
  angle: "warning",
  too_high: "critical",
  side_assumed: "warning",
} as const;

/** Wysokość pomieszczenia, jeśli ją zmierzono ("Wysokość pomieszczenia", "do sufitu"). */
export function roomHeightMm(measurements: MeasurementItem[]): number | null {
  const item = measurements.find(
    (entry) =>
      !entry.dimensions &&
      entry.valueMm > 0 &&
      /wysoko\S*\s+(pomieszcz|pokoju|sufitu|do sufitu)|do sufitu/i.test(entry.label),
  );
  return item?.valueMm ?? null;
}

/**
 * Szafa pod skosem: nierealne wartości, niepotwierdzona strona i drzwi, które przy otwieraniu
 * uderzą w skos (otwarte skrzydło stoi przy zawiasie, gdzie sufit jest niższy).
 */
export function slopeWarnings(
  item: MeasurementItem,
  roomHeight: number | null = null,
): RedFlagWarning[] {
  const { dimensions } = item;
  if (!dimensions?.slope) return [];
  const unit = toCabinetUnit({ ...item, dimensions });
  const base = { elementId: item.id, elementLabel: item.label };
  const warnings: RedFlagWarning[] = slopeProblems(dimensions, plinthHeight(unit), roomHeight).map(
    (problem) => ({
      ...base,
      id: `flag-${item.id}-slope-${problem.type}`,
      severity: SEVERITY[problem.type],
      title: problem.title,
      description: `${item.label}: ${problem.description}`,
      valueMm: problem.valueMm,
    }),
  );

  const line = unitSlope(unit);
  if (!line) return warnings;
  const doors = getCabinetSolids(unit).filter((solid) => solid.type === "door");
  // Drzwi przesuwne nie mają zawiasów — nie uderzą w skos przy otwieraniu. Skrzydło docięte pod
  // skos jedzie tylko w stronę wysokiej części (tam sufit rośnie). Skrzydło przy samym wysokim
  // końcu nie ma już dokąd jechać, więc musi mieć prostą górę — inaczej stoi w miejscu.
  const highEnd = line.side === "left" ? unit.dimensions.widthMm : 0;
  const stuck = doors.find((door) => {
    if (door.part?.track === undefined || door.profile === undefined) return false;
    const far = line.side === "left" ? door.x[1] : door.x[0];
    const near = line.side === "left" ? door.x[0] : door.x[1];
    const outline = solidOutline(door).map(([, y]) => y);
    // Pomijamy ścięty róg kilku mm (zakładka skrzydeł tuż za załamaniem skosu).
    return Math.abs(far - highEnd) <= 1 && Math.max(...outline) - line.topAt(near) > 20;
  });
  if (stuck)
    warnings.push({
      ...base,
      id: `flag-${item.id}-slope-sliding`,
      severity: "warning",
      title: "Skrzydło przesuwne nie ruszy się pod skosem",
      description: `${item.label}: skrzydło przy wyższym końcu jest docięte pod skos — w stronę niższej części oprze się o skos, a w drugą stronę nie ma miejsca, więc wnętrze za nim będzie niedostępne. Rozwiązania: pozioma belka pod skosem z prostokątnymi drzwiami przesuwnymi pod nią (trójkąt nad belką zaślepiony albo z drzwiczkami uchylnymi), przy wyższym końcu część szafy z prostą górą, albo drzwi uchylne pod skosem.`,
      valueMm: Math.round(Math.max(...solidOutline(stuck).map(([, y]) => y))),
    });
  doors
    .filter((door) => door.part?.track === undefined)
    .forEach((door, index) => {
      const hingeX = door.part?.hinge === "right" ? door.x[1] : door.x[0];
      const doorTop = Math.max(...solidOutline(door).map(([, y]) => y));
      const ceiling = line.topAt(hingeX);
      if (doorTop <= ceiling + 1) return;
      warnings.push({
        ...base,
        id: `flag-${item.id}-slope-door-${index}`,
        severity: "critical",
        title: "Drzwi uderzą w skos przy otwieraniu",
        description: `${item.label}, drzwi ${index + 1}: skrzydło ma ${Math.round(doorTop)} mm, a przy zawiasie sufit jest na ${Math.round(ceiling)} mm. Wyłącz drzwi w parach w edytorze, podziel front albo zastosuj drzwi przesuwne.`,
        valueMm: Math.round(doorTop),
      });
    });
  return warnings;
}
