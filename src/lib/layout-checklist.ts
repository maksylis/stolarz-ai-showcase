import { appDecisions } from "./app-decisions";
import { getCabinetUnits } from "./furniture";
import { getRoomLayout, ISLAND_EDGE_OVERHANG_MM, unplacedRoomItems } from "./layout";
import { installationName, INSTALLATION_NAMES, isFloorPoint, POINT_KINDS } from "./layout-items";
import { placeFurniture } from "./layout-placement";
import type { MeasurementItem, MeasurementProject } from "./measurements";

export interface ChecklistItem {
  id: string;
  /** Co zmierzyć. */
  text: string;
  /** Gdzie (ściana, element). */
  where: string;
}

/**
 * Checklista "do zmierzenia": wymiary krytyczne, których brakuje albo które przyjęto domyślnie.
 * Osobno od Red Flags — to nie błędy, tylko luki w pomiarze.
 */
/**
 * Numer z rysunku (01, 02 … jak na rzucie i w audycie) dla wpisów o meblu, którego nazwa powtarza
 * się w projekcie: dwa "Regał" bez numeru — nie wiadomo, o który chodzi (test 5.1).
 */
function numbered(list: ChecklistItem[], measurements: MeasurementItem[]) {
  const units = getCabinetUnits({ measurements, floorPlanType: "kitchen" } as MeasurementProject);
  const count = new Map<string, number>();
  for (const unit of units) count.set(unit.label, (count.get(unit.label) ?? 0) + 1);
  const repeated = units
    .map((unit, i) => ({ unit, number: String(i + 1).padStart(2, "0") }))
    .filter(({ unit }) => count.get(unit.label)! > 1)
    // Najdłuższe id pierwsze: "regal-2" przed "regal", który jest jego początkiem.
    .sort((a, b) => b.unit.id.length - a.unit.id.length);
  return list.map((entry) => {
    const hit = repeated.find(
      ({ unit }) => unit.label === entry.where && entry.id.includes(unit.id),
    );
    return { ...entry, number: hit?.number };
  });
}

/**
 * Jednakowe wpisy (np. przyjęta głębokość czterech szafek z ciągu) w jednej linii: z numerami
 * z rysunku ("Szafka dolna 01, 02"), a gdy ich nie ma — z liczbą ("(×4)").
 */
function grouped(list: Array<ChecklistItem & { number?: string | undefined }>): ChecklistItem[] {
  const groups = new Map<string, Array<ChecklistItem & { number?: string | undefined }>>();
  for (const item of list) {
    const key = item.text + "\u0000" + item.where;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()].map((group) => {
    const { number: _number, ...first } = group[0]!;
    const numbers = group.map((item) => item.number);
    if (numbers.every(Boolean)) return { ...first, where: `${first.where} ${numbers.join(", ")}` };
    return group.length > 1 ? { ...first, where: `${first.where} (×${group.length})` } : first;
  });
}

export function missingDimensions(
  project: Pick<MeasurementProject, "layout" | "measurements"> & { transcript?: string },
): ChecklistItem[] {
  const list: ChecklistItem[] = [];
  const add = (id: string, text: string, where: string) => list.push({ id, text, where });

  for (const item of project.measurements) {
    if (item.assumedSize && item.dimensions)
      add(
        `size-${item.id}`,
        item.confirmedSize?.length
          ? item.confirmedSize.includes("widthMm")
            ? `Wysokość przyjęta domyślnie (${item.dimensions.heightMm}) — potwierdź`
            : `Szerokość przyjęta domyślnie (${item.dimensions.widthMm}) — potwierdź`
          : `Wymiary przyjęte domyślnie (${item.dimensions.widthMm} × ${item.dimensions.heightMm}) — potwierdź`,
        item.label,
      );
    if (item.assumedDepth) add(`depth-${item.id}`, "Głębokość (przyjęta domyślna)", item.label);
    if (item.dimensions?.slope?.sideAssumed)
      add(`slope-${item.id}`, "Strona opadania skosu (przyjęta)", item.label);
  }

  const layout = getRoomLayout(project);
  for (const text of unplacedRoomItems(project))
    add(`unplaced-${text}`, "Ściana i odległość od narożnika", text);
  if (!layout) return grouped(numbered(list, project.measurements));

  if (layout.heightMm === null) add("room-height", "Wysokość pomieszczenia", "Układ");
  if (layout.walls.length > 1 && layout.cornersDeg.every((angle) => angle === 90)) {
    add("corners", "Kąty narożników (przyjęto 90°)", "Układ");
  }

  for (const opening of layout.openings) {
    const name = `${opening.kind === "window" ? "Okno" : "Drzwi"} ${opening.widthMm}, ściana ${opening.wallId}`;
    if (opening.estimated) add(`${opening.id}-along`, "Odległość od narożnika", name);
    if (opening.assumedWidth)
      add(`${opening.id}-width`, `Szerokość okna (przyjęto ${opening.widthMm})`, name);
    if (opening.assumedHeights) {
      // Dół i wysokość przyjęte razem albo tylko jedno z nich (drugie padło w zdaniu).
      const bottom = opening.assumedBottom ?? !opening.assumedHeight;
      const height = opening.assumedHeight ?? !opening.assumedBottom;
      add(
        `${opening.id}-assumed`,
        bottom && height
          ? `Dół i wysokość okna (przyjęto ${opening.bottomMm} / ${opening.heightMm})`
          : bottom
            ? `Dół okna (przyjęto ${opening.bottomMm})`
            : `Wysokość okna (przyjęto ${opening.heightMm})`,
        name,
      );
    } else if (opening.heightMm === null)
      add(
        `${opening.id}-height`,
        opening.kind === "window" ? "Wysokość okna" : "Wysokość drzwi",
        name,
      );
    if (opening.kind === "window" && !opening.sill && !opening.counterInNiche)
      add(`${opening.id}-sill`, "Parapet: górna krawędź, grubość, wysunięcie", name);
    if (opening.kind === "window" && opening.counterInNiche && opening.revealMm === null)
      add(`${opening.id}-reveal`, "Głębokość wnęki okiennej (blat we wnęce)", name);
    if (opening.kind === "door" && !opening.frameMm)
      add(`${opening.id}-frame`, "Szerokość opaski / ościeżnicy", name);
    if (opening.kind === "door" && opening.assumedSwing)
      add(
        `${opening.id}-swing`,
        `Strona zawiasów i kierunek otwierania (przyjęto: zawiasy z ${opening.hinge === "left" ? "lewej" : "prawej"}, ${opening.opensInward ? "do środka" : "na zewnątrz"})`,
        name,
      );
  }

  // Gaz i siła 400 V na jednej ścianie: płyta gazowa czy indukcyjna — od tego zależy szafka.
  const hobNamed = project.measurements.some((item) => /indukc|gazow|kuchenk/i.test(item.label));
  for (const wall of layout.walls) {
    const kinds = new Set(
      layout.installations.filter((item) => item.wallId === wall.id).map((item) => item.kind),
    );
    if (!hobNamed && kinds.has("gas") && kinds.has("socket400"))
      add(
        `hob-${wall.id}`,
        "Rodzaj płyty: gaz czy indukcja (jest zawór gazu i gniazdo 400 V)",
        `Ściana ${wall.id}`,
      );
  }

  for (const item of layout.installations) {
    const name = `${installationName(item)}, ściana ${item.wallId}`;
    const need = (key: string, text: string, missing: boolean) =>
      missing && add(`${item.id}-${key}`, text, name);
    need("along", `Położenie od lewej (przyjęto ${item.alongMm})`, Boolean(item.estimated));
    need(
      "assumed-height",
      `Wysokość od podłogi (przyjęto ${item.heightMm})`,
      Boolean(item.assumedHeight),
    );
    if (POINT_KINDS.has(item.kind) && !isFloorPoint(item))
      need("height", "Wysokość od podłogi", item.heightMm === null);
    if (item.kind === "water" || item.kind === "waste" || item.kind === "gas")
      need("protrude", "Ile wystaje ze ściany / podłogi", item.protrudeMm === null);
    if (item.kind === "radiator") {
      // "Pod oknem grzejnik na 400": szerokość przyjęta z okna, a okno bez położenia stoi w osi
      // grzejnika — prawdziwa szerokość przesuwa też okno.
      const windowOnAxis = layout.openings.some(
        (o) => o.kind === "window" && o.wallId === item.wallId && o.estimated,
      );
      need(
        "assumed-width",
        `Szerokość grzejnika (przyjęto ${item.widthMm})${windowOnAxis ? " — od niej zależy położenie okna" : ""}`,
        Boolean(item.assumedWidth),
      );
      need(
        "size",
        "Szerokość i wysokość grzejnika",
        item.widthMm === null || item.sizeHeightMm === null,
      );
      need("height", "Dolna krawędź od podłogi", item.heightMm === null);
      need("protrude", "Odstanie od ściany", item.protrudeMm === null);
    }
    if (item.kind === "riser")
      need(
        "diameter",
        "Średnica i odstanie pionu",
        item.widthMm === null && (item.diameterMm === null || item.protrudeMm === null),
      );
    if (item.kind === "pipe")
      need(
        "route",
        "Trasa rury (koniec) i średnica",
        item.toAlongMm === null || item.diameterMm === null,
      );
    if (item.kind === "vent" || item.kind === "hood")
      need(
        "size",
        "Wymiary i wysokość kratki",
        item.widthMm === null ||
          item.sizeHeightMm === null ||
          item.heightMm === null ||
          Boolean(item.assumedHeight),
      );
  }

  const placement = placeFurniture(project, layout);
  const tooLong = new Map(placement.overflow.map((unit) => [unit.unit.id, unit.wallId]));
  for (const unit of placement.unassigned)
    add(
      `assign-${unit.id}`,
      tooLong.has(unit.id)
        ? `Nie mieści się na ścianie ${tooLong.get(unit.id)} — skróć ciąg lub przenieś`
        : "Przypisz do ściany lub wyspy",
      unit.label,
    );

  // Wyspa z nagrania: przyjęta konstrukcja, odstęp i punkt bazowy — do potwierdzenia na pomiarze.
  const island = layout.island;
  const islandPlan = placement.island;
  if (island?.toConfirm && islandPlan) {
    const confirm = new Set(island.toConfirm);
    const depth = islandPlan.layers.counterEnd;
    const body = islandPlan.kitchenDepthMm + islandPlan.salonDepthMm;
    if (confirm.has("build"))
      add(
        "island-build",
        island.overhangMm > ISLAND_EDGE_OVERHANG_MM
          ? `Konstrukcja wyspy (przyjęto: korpus ${body} mm + nawis barowy ${island.overhangMm} mm na hokery, blat ${depth} mm) — potwierdź`
          : `Konstrukcja wyspy (przyjęto: pełna zabudowa — korpusy ${body} mm pod całym blatem ${depth} mm, nawis ${island.overhangMm} mm) — potwierdź`,
        "Wyspa",
      );
    const hasRun = placement.placed.some(
      (unit) => unit.wallId === island.wallId && unit.level === "floor",
    );
    if (confirm.has("gap") && hasRun)
      add(
        "island-gap",
        `Odstęp wyspy ${island.gapMm} mm — potwierdzić, czy mierzone od frontów szafek, czy od gołej ściany`,
        `Wyspa, ściana ${island.wallId}`,
      );
    const index = layout.walls.findIndex((wall) => wall.id === island.wallId);
    const openStart = index === 0 && !layout.closed;
    if (confirm.has("side") && openStart) {
      const other = layout.walls[index + 1]?.id;
      add(
        "island-side",
        `Odniesienie boczne wyspy (${island.alongMm} mm) — potwierdzić punkt bazowy (otwarty koniec ściany ${island.wallId}${other ? ` vs ściana ${other}` : ""})`,
        "Wyspa",
      );
    }
  }
  // Ustawienie przyjęte przez aplikację, choć nie padło w zdaniu.
  list.push(...appDecisions(project.measurements, layout, placement, project.transcript ?? ""));

  const floorRuns =
    placement.placed.some((unit) => unit.level === "floor") || Boolean(placement.island);
  if (
    floorRuns &&
    !layout.deviations.some((dev) => dev.surface === "floor") &&
    !project.measurements.some((item) => item.deviations?.some((dev) => dev.surface === "floor"))
  ) {
    add("floor-level", "Poziom podłogi pod zabudową (brak pomiaru)", "Podłoga");
  }
  if (
    placement.placed.length &&
    !layout.deviations.some((dev) => dev.surface === "wall") &&
    !project.measurements.some((item) => item.deviations?.some((dev) => dev.surface === "wall"))
  ) {
    add("wall-plumb", "Pion ścian za zabudową (brak pomiaru)", "Ściany");
  }
  return grouped(numbered(list, project.measurements));
}
