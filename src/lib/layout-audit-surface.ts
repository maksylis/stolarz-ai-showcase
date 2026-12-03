import { FRONT_MM } from "./construction";
import type { RoomLayout } from "./layout";
import { wallPoint, wallSegments, type Pt, type WallSegment } from "./layout-geometry";
import { formatSigned } from "./layout-items";
import { islandFrame } from "./layout-island";
import { neighbourWall, type LayoutPlacement, type PlacedUnit } from "./layout-placement";
import type { MeasurementItem, RedFlagWarning } from "./measurements";

/** Progi ustalone z warsztatem. */
export const LEVELS = {
  /** Cokół trzeba dociąć skośnie / strugać powyżej tej różnicy poziomu. */
  plinthScribeMm: 5,
  /** Nóżki 100 mm regulują −10/+20 mm: 30 mm zakresu; od 25 mm sugestia nóżek 150 mm. */
  legsWarnMm: 25,
  legsMaxMm: 30,
  /** Blenda przyścienna przy odchyłce pionu powyżej tej wartości… */
  plumbMm: 5,
  /** …albo przy kącie narożnika różnym od 90° o więcej niż tyle. */
  angleDeg: 0.5,
};

interface Finding {
  key: string;
  severity: RedFlagWarning["severity"];
  title: string;
  description: string;
  valueMm: number;
  elementId: string;
  elementLabel: string;
  /** Krótki wpis do rozkroju (naddatki). */
  note?: string;
}

/** Strefa podłogi pod ciągiem w układzie ściany (albo wyspy). */
interface Zone {
  name: string;
  /** Punkt rzutu → [wzdłuż, w głąb] w układzie strefy. */
  local: (p: Pt) => [number, number];
  a: [number, number];
  d: [number, number];
}

const band = (height: number) =>
  height <= 700 ? "na dole" : height <= 1700 ? "w środku" : "u góry";

function wallZone(wall: WallSegment, name: string, a: [number, number], d: [number, number]): Zone {
  return {
    name,
    a,
    d,
    local: ([x, y]) => {
      const v: Pt = [x - wall.start[0], y - wall.start[1]];
      return [
        v[0] * wall.dir[0] + v[1] * wall.dir[1],
        v[0] * wall.normal[0] + v[1] * wall.normal[1],
      ];
    },
  };
}

/** Rozpiętość poziomów w strefie względem poziomu bazowego 0 (null, gdy brak pomiarów). */
function spread(values: number[]): number | null {
  if (!values.length) return null;
  const all = [0, ...values];
  return Math.max(...all) - Math.min(...all);
}

function floorFindings(zoneName: string, values: number[], id: string, label: string): Finding[] {
  const range = spread(values);
  if (range === null || range <= LEVELS.plinthScribeMm) return [];
  const where = zoneName;
  const findings: Finding[] = [
    {
      key: `${id}-plinth`,
      severity: "warning",
      title: "Cokół do docięcia pod nierówną podłogę",
      description: `${where}: różnica poziomu ${range} mm (pomiary ${values.map(formatSigned).join(", ")} mm) — cokół trzeba dociąć skośnie lub strugać.`,
      valueMm: range,
      elementId: id,
      elementLabel: label,
      note: `${where}: różnica poziomu podłogi ${range} mm — naddatek ${range} mm na cokół do strugania`,
    },
  ];
  if (range > LEVELS.legsMaxMm) {
    findings.push({
      key: `${id}-legs`,
      severity: "critical",
      title: "Różnica poziomu poza zakresem nóżek",
      description: `${where}: ${range} mm, a nóżki 100 mm regulują tylko −10/+20 mm (30 mm). Użyj nóżek 150 mm albo wyrównaj podłogę.`,
      valueMm: range,
      elementId: id,
      elementLabel: label,
    });
  } else if (range > LEVELS.legsWarnMm) {
    findings.push({
      key: `${id}-legs`,
      severity: "warning",
      title: "Różnica poziomu na granicy regulacji nóżek",
      description: `${where}: ${range} mm przy zakresie nóżek 100 mm −10/+20 mm — rozważ nóżki 150 mm.`,
      valueMm: range,
      elementId: id,
      elementLabel: label,
    });
  }
  return findings;
}

function plumbFindings(
  where: string,
  values: Array<{ valueMm: number; heightMm: number }>,
  id: string,
  label: string,
): Finding[] {
  if (!values.length) return [];
  const worst = values.reduce((a, b) => (Math.abs(b.valueMm) > Math.abs(a.valueMm) ? b : a));
  if (Math.abs(worst.valueMm) <= LEVELS.plumbMm) return [];
  const blenda = Math.abs(worst.valueMm) + 10;
  return [
    {
      key: `${id}-plumb`,
      severity: "warning",
      title: "Ściana nie trzyma pionu — blenda przyścienna",
      description: `${where}: odchyłka ${formatSigned(worst.valueMm)} mm ${band(worst.heightMm)} (wys. ${worst.heightMm} mm) — zaplanuj blendę przyścienną do strugania min. ${blenda} mm.`,
      valueMm: Math.abs(worst.valueMm),
      elementId: id,
      elementLabel: label,
      note: `${where}: odchyłka pionu do ${Math.abs(worst.valueMm)} mm — blenda przyścienna min. ${blenda} mm`,
    },
  ];
}

/**
 * Nierówności podłogi i ścian: pod ciągami, pod wyspą i pod pojedynczym meblem; pion każdej
 * zmierzonej ściany, kąty narożników i wnęka węższa niż zabudowa. Wynik dla audytu i dla rozkroju.
 */
export function surfaceFindings(
  layout: RoomLayout | null,
  placement: LayoutPlacement | null,
  measurements: MeasurementItem[],
): Finding[] {
  const findings: Finding[] = [];
  const placedIds = new Set([
    ...(placement?.placed.map((unit) => unit.unit.id) ?? []),
    ...(placement?.island?.units.map((unit) => unit.unit.id) ?? []),
  ]);
  const itemOf = (id: string) => measurements.find((item) => item.id === id);

  // Meble bez układu (albo bez przypisania): pomiary na ich szerokości.
  for (const item of measurements) {
    if (!item.dimensions || placedIds.has(item.id) || !item.deviations?.length) continue;
    const floor = item.deviations
      .filter((dev) => dev.surface === "floor")
      .map((dev) => dev.valueMm);
    findings.push(...floorFindings(`Pod meblem ${item.label}`, floor, item.id, item.label));
    const wall = item.deviations
      .filter((dev) => dev.surface === "wall")
      .map((dev) => ({ valueMm: dev.valueMm, heightMm: dev.heightMm ?? 1200 }));
    findings.push(...plumbFindings(`Ściana za meblem ${item.label}`, wall, item.id, item.label));
  }
  if (!layout || !placement) return findings;

  const walls = wallSegments(layout);
  const floorPoints = layout.deviations.flatMap((dev) => {
    if (dev.surface !== "floor") return [];
    const wall = walls.find((item) => item.id === dev.wallId);
    return wall
      ? [
          {
            point: wallPoint(wall, dev.alongMm, dev.floorFromWallMm ?? 0),
            valueMm: dev.valueMm,
            wallId: wall.id,
          },
        ]
      : [];
  });
  const built = new Set<(typeof floorPoints)[number]>();
  const inZone = (zone: Zone) => {
    const found = floorPoints.filter(({ point }) => {
      const [a, d] = zone.local(point);
      return a >= zone.a[0] - 1 && a <= zone.a[1] + 1 && d >= zone.d[0] - 1 && d <= zone.d[1] + 1;
    });
    found.forEach((point) => built.add(point));
    return found;
  };
  // Pomiary na szerokości przypisanych mebli trafiają do strefy ich ciągu.
  const unitFloor = (units: PlacedUnit[]) =>
    units.flatMap((unit) =>
      (itemOf(unit.unit.id)?.deviations ?? [])
        .filter((dev) => dev.surface === "floor")
        .map((dev) => dev.valueMm),
    );

  for (const wall of walls) {
    const units = placement.placed.filter((unit) => unit.wallId === wall.id);
    const floor = units.filter((unit) => unit.level === "floor");
    if (floor.length) {
      const a: [number, number] = [
        Math.min(...floor.map((u) => u.alongMm)),
        Math.max(...floor.map((u) => u.alongMm + u.widthMm)),
      ];
      const d: [number, number] = [0, Math.max(...floor.map((u) => u.depthMm)) + FRONT_MM];
      const zone = wallZone(wall, `Ciąg ściany ${wall.id}`, a, d);
      const values = [...inZone(zone).map((p) => p.valueMm), ...unitFloor(floor)];
      findings.push(
        ...floorFindings(zone.name, values, `run-${wall.id}`, `Ciąg ściany ${wall.id}`),
      );
    }
    // Pion ściany sprawdzamy zawsze — także zanim stanie przy niej zabudowa.
    const plumb = [
      ...layout.deviations.filter((dev) => dev.surface === "wall" && dev.wallId === wall.id),
      ...units.flatMap((unit) =>
        (itemOf(unit.unit.id)?.deviations ?? []).filter((dev) => dev.surface === "wall"),
      ),
    ].map((dev) => ({ valueMm: dev.valueMm, heightMm: dev.heightMm ?? 1200 }));
    const found = plumbFindings(
      units.length ? `Ściana ${wall.id} za zabudową` : `Ściana ${wall.id}`,
      plumb,
      `wall-${wall.id}`,
      `Ściana ${wall.id}`,
    );
    // Bez zabudowy to uwaga do audytu, ale jeszcze nie naddatek do rozkroju.
    findings.push(...(units.length ? found : found.map(({ note: _note, ...rest }) => rest)));
  }

  // Wyspa: podłoga pod korpusami.
  const island = placement.island;
  const frame = island && islandFrame(layout, placement, island, walls);
  if (island && frame) {
    const zone: Zone = {
      name: "Pod wyspą",
      a: [0, island.lengthMm],
      d: [island.layers.kitchenFront, island.layers.bodyEnd],
      local: ([x, y]) => {
        const v: Pt = [x - frame.origin[0], y - frame.origin[1]];
        return [v[0] * frame.u[0] + v[1] * frame.u[1], v[0] * frame.n[0] + v[1] * frame.n[1]];
      },
    };
    const values = [...inZone(zone).map((p) => p.valueMm), ...unitFloor(island.units)];
    findings.push(...floorFindings(zone.name, values, "island", "Wyspa kuchenna"));
  }

  // Spadek tam, gdzie nie ma jeszcze szafek ani wyspy — uwaga do audytu, bez naddatku w rozkroju.
  for (const wall of walls) {
    const loose = floorPoints.filter(
      (point) =>
        point.wallId === wall.id &&
        !built.has(point) &&
        Math.abs(point.valueMm) > LEVELS.plinthScribeMm,
    );
    if (!loose.length) continue;
    const worst = loose.reduce((a, b) => (Math.abs(b.valueMm) > Math.abs(a.valueMm) ? b : a));
    findings.push({
      key: `floor-${wall.id}`,
      severity: "warning",
      title: worst.valueMm < 0 ? "Spadek podłogi" : "Wzniesienie podłogi",
      description: `Podłoga przy ścianie ${wall.id}: odchyłka ${formatSigned(worst.valueMm)} mm — uwzględnij ją, planując zabudowę (cokół, nóżki).`,
      valueMm: Math.abs(worst.valueMm),
      elementId: `floor-${wall.id}`,
      elementLabel: `Podłoga przy ścianie ${wall.id}`,
    });
  }

  // Narożniki z zabudową: kąt różny od 90° wymaga blendy przyściennej.
  layout.cornersDeg.forEach((angle, index) => {
    const first = layout.walls[index]!;
    const second = layout.walls[(index + 1) % layout.walls.length]!;
    const off = Math.abs(angle - 90);
    if (off <= LEVELS.angleDeg) return;
    const units = placement.placed.filter(
      (unit) => unit.wallId === first.id || unit.wallId === second.id,
    );
    if (!units.length) return;
    const depth = Math.max(...units.map((unit) => unit.depthMm)) + FRONT_MM;
    const gap = Math.round(depth * Math.tan((off * Math.PI) / 180));
    const label = `Narożnik ${first.id}/${second.id}`;
    findings.push({
      key: `corner-${first.id}-${second.id}`,
      severity: "warning",
      title: "Kąt narożnika różny od 90° — blenda przyścienna",
      description: `${label}: ${String(Math.round(angle * 10) / 10).replace(".", ",")}° — na głębokości ${depth} mm szafki rozjadą się o ok. ${gap} mm. Zaplanuj blendę przyścienną do strugania.`,
      valueMm: gap,
      elementId: "layout",
      elementLabel: label,
      note: `${label} (${String(Math.round(angle * 10) / 10).replace(".", ",")}°): blenda przyścienna min. ${gap + 10} mm`,
    });
  });

  // Wnęka: zabudowa od narożnika do narożnika a wybrzuszenia sąsiednich ścian przy narożnikach.
  for (const wall of layout.walls) {
    const units = placement.placed.filter((unit) => unit.wallId === wall.id);
    const previous = neighbourWall(layout, wall.id, "start");
    const next = neighbourWall(layout, wall.id, "end");
    if (!units.length || !previous || !next) continue;
    const start = Math.min(...units.map((u) => u.alongMm));
    const end = Math.max(...units.map((u) => u.alongMm + u.widthMm));
    if (start > 5 || end < wall.lengthMm - 5) continue;
    const previousLength = layout.walls.find((item) => item.id === previous)!.lengthMm;
    const bulges = layout.deviations.filter(
      (dev) =>
        dev.surface === "wall" &&
        dev.valueMm > 0 &&
        ((dev.wallId === previous && dev.alongMm >= previousLength - 700) ||
          (dev.wallId === next && dev.alongMm <= 700)),
    );
    for (const zone of ["na dole", "w środku", "u góry"]) {
      const inBand = bulges.filter((dev) => band(dev.heightMm ?? 1200) === zone);
      const left = Math.max(
        0,
        ...inBand.filter((dev) => dev.wallId === previous).map((dev) => dev.valueMm),
      );
      const right = Math.max(
        0,
        ...inBand.filter((dev) => dev.wallId === next).map((dev) => dev.valueMm),
      );
      const width = wall.lengthMm - left - right;
      if (left + right > 0 && end - start > width) {
        findings.push({
          key: `niche-${wall.id}-${zone}`,
          severity: "critical",
          title: `Wnęka węższa ${zone} niż zabudowa`,
          description: `Ściana ${wall.id}: ${zone} między ścianami ${previous} i ${next} jest ${width} mm (wybrzuszenia ${left} + ${right} mm), a zabudowa ma ${end - start} mm. Zmniejsz szerokość zabudowy lub zaplanuj blendy do strugania.`,
          valueMm: width,
          elementId: "layout",
          elementLabel: `Ściana ${wall.id}`,
        });
      }
    }
  }
  return findings;
}

export function surfaceWarnings(...args: Parameters<typeof surfaceFindings>): RedFlagWarning[] {
  return surfaceFindings(...args).map(({ key, note: _note, ...rest }) => ({
    id: `flag-surface-${key}`,
    ...rest,
  }));
}

/** Wpisy do rozkroju: naddatki na cokół, blendy przyścienne. */
export function surfaceNotes(...args: Parameters<typeof surfaceFindings>): string[] {
  return [
    ...new Set(surfaceFindings(...args).flatMap((finding) => (finding.note ? [finding.note] : []))),
  ];
}
