import type { RoomLayout } from "./layout";
import { wallPoint, wallSegments, type Pt } from "./layout-geometry";
import { isFloorPoint, type InstallationKind } from "./layout-items";
import { islandFrame, runLine, type IslandFrame } from "./layout-island";
import type { LayoutPlacement } from "./layout-placement";
import type { RedFlagWarning } from "./measurements";

/** Przejście przy wyspie: poniżej — błąd, do drugiej wartości — ostrzeżenie (ustalone z warsztatem). */
export const ISLAND_PASSAGE = { criticalMm: 1000, warningMm: 1100 };
/** Przejście między wyspą a gołą ścianą (droga komunikacyjna, bez otwieranych frontów). */
export const WALL_PASSAGE = { criticalMm: 900, warningMm: 1000 };

/** Odległość punktu od prostokąta w układzie wyspy (wewnątrz = 0). */
function distanceToIsland(frame: IslandFrame, p: Pt, lengthMm: number, depthMm: number): number {
  const v: Pt = [p[0] - frame.origin[0], p[1] - frame.origin[1]];
  const l = v[0] * frame.u[0] + v[1] * frame.u[1];
  const k = v[0] * frame.n[0] + v[1] * frame.n[1];
  const dl = Math.max(-l, 0, l - lengthMm);
  const dk = Math.max(-k, 0, k - depthMm);
  return Math.hypot(dl, dk);
}

const SINK = /zlew/i;
const HOB =
  /p[łl]yt\S* (grzew|indukc|gaz|kuchen)|indukc|kuchenk|p[łl]yt\S* pod p[łl]yt|pod p[łl]yt/i;

/** Wyspa: przejścia do ciągów ścian i przyłącza w podłodze pod zlewem i płytą. */
export function islandWarnings(layout: RoomLayout, placement: LayoutPlacement): RedFlagWarning[] {
  const island = placement.island;
  if (!island) return [];
  const walls = wallSegments(layout);
  const frame = islandFrame(layout, placement, island, walls);
  if (!frame) return [];
  const warnings: RedFlagWarning[] = [];
  const base = { elementId: "island", elementLabel: "Wyspa kuchenna" };
  const { lengthMm } = island;
  const counterDepth = island.layers.counterEnd;

  // Najwęższe przejście do każdej ściany (krawędź blatu, fronty albo lico ściany).
  for (const wall of walls) {
    let narrowest = Infinity;
    let bare = true;
    for (let a = 0; a <= wall.lengthMm; a += 50) {
      const line = runLine(placement, wall.id, a, a + 1);
      const distance = distanceToIsland(frame, wallPoint(wall, a, line), lengthMm, counterDepth);
      if (distance < narrowest - 0.5) bare = line === 0;
      narrowest = Math.min(narrowest, distance);
    }
    // Goła ściana (bez zabudowy w najwęższym miejscu): droga komunikacyjna, nie strefa pracy.
    const limits = bare ? WALL_PASSAGE : ISLAND_PASSAGE;
    // Pół milimetra tolerancji na zaokrąglenia (przejście równe progowi jest w porządku).
    if (narrowest > limits.warningMm - 0.5) continue;
    const critical = narrowest < limits.criticalMm - 0.5;
    const value = Math.round(Math.max(0, narrowest));
    const door = layout.openings.some((o) => o.kind === "door" && o.wallId === wall.id);
    warnings.push({
      ...base,
      id: `flag-island-passage-${wall.id}`,
      severity: critical ? "critical" : "warning",
      title: bare
        ? critical
          ? "Za wąskie przejście między wyspą a ścianą"
          : "Wąskie przejście między wyspą a ścianą"
        : critical
          ? "Za wąskie przejście przy wyspie"
          : "Wąskie przejście przy wyspie",
      description: bare
        ? `Między wyspą a ścianą ${wall.id} (bez zabudowy) jest ${value} mm — to droga komunikacyjna${door ? " od drzwi" : ""} (zalecane ${limits.warningMm} mm, minimum ${limits.criticalMm} mm).`
        : `Między wyspą a ciągiem ${wall.id} jest ${value} mm (zalecane ${limits.warningMm} mm, minimum ${limits.criticalMm} mm). Otwarta zmywarka lub piekarnik i szuflady wyspy będą się blokować.`,
      valueMm: value,
    });
  }

  // Przyłącza w podłodze w obrysie korpusów wyspy.
  const inBody = (kind: InstallationKind[]) =>
    layout.installations.some((item) => {
      if (!kind.includes(item.kind) || !isFloorPoint(item)) return false;
      const wall = walls.find((entry) => entry.id === item.wallId);
      if (!wall) return false;
      const p = wallPoint(wall, item.alongMm, item.floorFromWallMm!);
      const v: Pt = [p[0] - frame.origin[0], p[1] - frame.origin[1]];
      const l = v[0] * frame.u[0] + v[1] * frame.u[1];
      const k = v[0] * frame.n[0] + v[1] * frame.n[1];
      return (
        l >= 0 && l <= lengthMm && k >= island.layers.kitchenFront && k <= island.layers.bodyEnd
      );
    });
  const labels = island.units.map((unit) => unit.unit.label);
  if (labels.some((label) => SINK.test(label))) {
    const missing = [
      ...(inBody(["water"]) ? [] : ["wody"]),
      ...(inBody(["waste"]) ? [] : ["kanalizacji"]),
    ];
    if (missing.length) {
      warnings.push({
        ...base,
        id: "flag-island-sink",
        severity: "critical",
        title: "Brak przyłączy pod zlewem na wyspie",
        description: `Na wyspie jest zlew, ale w podłodze pod wyspą nie ma ${missing.join(" ani ")}. Dodaj przyłącze w podłodze (Okna i instalacje → w podłodze).`,
        valueMm: 0,
      });
    }
  }
  if (labels.some((label) => HOB.test(label)) && !inBody(["socket400", "socket", "gas"])) {
    warnings.push({
      ...base,
      id: "flag-island-hob",
      severity: "critical",
      title: "Brak zasilania pod płytą na wyspie",
      description:
        "Na wyspie jest płyta grzewcza, ale w podłodze pod wyspą nie ma gniazda (400 V / 230 V) ani gazu.",
      valueMm: 0,
    });
  }
  return warnings;
}
