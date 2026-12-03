import { getCabinetSolids, solidOutline, type SolidType } from "./cabinet-geometry";
import { COUNTERTOP_MM, FRONT_MM, PLINTH_SETBACK_MM } from "./construction";
import type { RoomLayout } from "./layout";
import {
  ceilingAlongWall,
  DEFAULT_ROOM_HEIGHT_MM,
  layoutBounds,
  wallPoint,
  wallSegments,
  WALL_DRAW_MM,
  type Pt,
  type WallSegment,
} from "./layout-geometry";
import { formatSigned, GAS_RISER_MM, isFloorPoint, riserBox } from "./layout-items";
import {
  islandFillers,
  islandFrame,
  islandPoint,
  runLine,
  type IslandFrame,
} from "./layout-island";
import type { LayoutPlacement, PlacedUnit } from "./layout-placement";
import type { ItemDeviation } from "./measurements";

/** Wektor sceny 3D w metrach: x w prawo, y w górę, z do patrzącego (rzut: y w głąb = −z). */
export type V3 = [number, number, number];

/** "plinth": cokół — ciemniejszy, żeby cofnięta listwa nie zlewała się z frontami. */
export type SceneMaterial =
  "wall" | "carcass" | "front" | "counter" | "install" | "accent" | "plinth";

/** Lokalny układ elementu: świat = o + x·lx + y·ly + z·lz (lx, ly, lz w mm). */
export interface Frame {
  o: V3;
  x: V3;
  y: V3;
  z: V3;
}

/** Element jako obrys (lokalne x, y w mm) wyciągnięty wzdłuż lokalnego z — jak w cabinet-geometry. */
export interface ScenePrism {
  material: SceneMaterial;
  profile: Pt[];
  z: [number, number];
  frame: Frame;
  /** Ściana (do wygaszania w makiecie) albo mebel. */
  group?: string;
}

export interface SceneCylinder {
  material: SceneMaterial;
  from: V3;
  to: V3;
  radius: number;
}

export interface LayoutScene {
  prisms: ScenePrism[];
  cylinders: SceneCylinder[];
  /** Instalacje (punkt przy ścianie lub w podłodze), widoczne także za szafkami. */
  installationPoints: Array<{ id: string; at: V3 }>;
  /** Pomiary nierówności: trzpień od punktu pomiaru (from) do etykiety (to). */
  markers: Array<{ id: string; from: V3; to: V3; label: string }>;
  /** Drzwi do środka: zawias i łuk skrzydła na podłodze (0–90°, ostatni punkt = skrzydło otwarte). */
  doorSwings: Array<{ id: string; hinge: V3; arc: V3[] }>;
  /** Podłoga i granice chodzenia (metry, płaszczyzna x–z). */
  floor: { minX: number; maxX: number; minZ: number; maxZ: number };
  walls: Array<{ id: string; center: V3; inward: V3 }>;
  /** Cele szybkiego obrotu kamery: ściany i wyspa. */
  targets: Array<{ id: string; label: string; point: V3 }>;
  /** Punkt stania na starcie (oczy 1,7 m). */
  eye: V3;
  /** Środki mebli (etykieta zaznaczonego). */
  units: Map<string, V3>;
  heightMm: number;
}

/** Łuk drzwi tuż nad podłogą (nie migocze z płaszczyzną podłogi). */
const DOOR_SWING_LIFT_MM = 3;

/** Wysokość oczu w trybie "ze środka pokoju". */
export const EYE_HEIGHT_MM = 1700;

const M = 0.001;
const P = ([x, y]: Pt, h = 0): V3 => [x * M, h * M, -y * M];
const V = ([x, y]: Pt): V3 => [x * M, 0, -y * M];
const UP: V3 = [0, M, 0];
const neg = ([x, y]: Pt): Pt => [-x, -y];
const rect = (x0: number, x1: number, y0: number, y1: number): Pt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** Punkt lokalny w świecie. */
export function toWorld(frame: Frame, x: number, y: number, z: number): V3 {
  return add(add(add(frame.o, frame.x, x), frame.y, y), frame.z, z);
}

/** Układ ściany: x wzdłuż (od lewego końca), y w górę, z od lica do wnętrza (inward = true). */
const wallFrame = (wall: WallSegment, inward: boolean): Frame => ({
  o: P(wall.start),
  x: V(wall.dir),
  y: UP,
  z: V(inward ? wall.normal : neg(wall.normal)),
});

/** Wysokość sufitu w punkcie ściany (liniowo między punktami profilu). */
function ceilingAt(profile: Array<[number, number]>, along: number): number {
  for (let i = 1; i < profile.length; i += 1) {
    const [a0, h0] = profile[i - 1]!;
    const [a1, h1] = profile[i]!;
    if (along <= a1 + 1e-6) return a1 === a0 ? h1 : h0 + ((h1 - h0) * (along - a0)) / (a1 - a0);
  }
  return profile[profile.length - 1]![1];
}

/**
 * Ściana z prawdziwymi otworami: kawałki między oknami i drzwiami, nad nimi i pod oknami
 * (bez otworów w kształcie — prościej i lżej dla telefonu).
 */
function wallPieces(layout: RoomLayout, wall: WallSegment): ScenePrism[] {
  const profile = ceilingAlongWall(layout, wall.id);
  const openings = layout.openings
    .filter((item) => item.wallId === wall.id)
    .map((item) => {
      const top = item.bottomMm + (item.heightMm ?? (item.kind === "door" ? 2050 : 1300));
      return {
        a: Math.max(0, item.alongMm),
        b: Math.min(wall.lengthMm, item.alongMm + item.widthMm),
        bottom: item.bottomMm,
        top,
      };
    })
    .filter((item) => item.b > item.a)
    .sort((p, q) => p.a - q.a);
  // Nachodzące otwory łączymy w jeden (najniższy dół, najwyższa góra).
  const merged: typeof openings = [];
  for (const item of openings) {
    const last = merged[merged.length - 1];
    if (last && item.a < last.b)
      Object.assign(last, {
        b: Math.max(last.b, item.b),
        bottom: Math.min(last.bottom, item.bottom),
        top: Math.max(last.top, item.top),
      });
    else merged.push({ ...item });
  }
  const frame = wallFrame(wall, false);
  const piece = (x0: number, x1: number, bottom: number): ScenePrism | null => {
    const inner = profile.filter(([a]) => a > x0 + 1e-6 && a < x1 - 1e-6).reverse();
    const top: Pt[] = [[x1, ceilingAt(profile, x1)], ...inner, [x0, ceilingAt(profile, x0)]];
    if (top.every(([, h]) => h <= bottom + 1)) return null;
    return {
      material: "wall",
      profile: [[x0, bottom], [x1, bottom], ...top],
      z: [0, WALL_DRAW_MM],
      frame,
      group: wall.id,
    };
  };
  const pieces: ScenePrism[] = [];
  let cursor = 0;
  for (const item of merged) {
    if (item.a > cursor) pieces.push(piece(cursor, item.a, 0)!);
    if (item.bottom > 0)
      pieces.push({
        material: "wall",
        profile: rect(item.a, item.b, 0, item.bottom),
        z: [0, WALL_DRAW_MM],
        frame,
        group: wall.id,
      });
    const above = piece(item.a, item.b, item.top);
    if (above) pieces.push(above);
    cursor = item.b;
  }
  if (cursor < wall.lengthMm) pieces.push(piece(cursor, wall.lengthMm, 0)!);
  return pieces.filter(Boolean);
}

/** Na zewnątrz widać tylko korpus i fronty (wnętrze zasłonięte) — mniej geometrii na telefonie. */
const OUTSIDE: Partial<Record<SolidType, SceneMaterial>> = {
  plinth: "plinth",
  side: "carcass",
  top: "carcass",
  back: "carcass",
  door: "front",
  "drawer-front": "front",
  countertop: "counter",
};

/** Zabudowa otwarta nie ma frontów: od zewnątrz widać też półki, drążki, przegrody i dno. */
const OPEN_INSIDE: Partial<Record<SolidType, SceneMaterial>> = {
  shelf: "carcass",
  rod: "carcass",
  divider: "carcass",
  bottom: "carcass",
  drawer: "carcass",
};

function unitPrisms(unit: PlacedUnit, frame: Frame): ScenePrism[] {
  return getCabinetSolids(unit.unit).flatMap((solid) => {
    const material = OUTSIDE[solid.type] ?? (unit.unit.open ? OPEN_INSIDE[solid.type] : undefined);
    return material
      ? [{ material, profile: solidOutline(solid), z: solid.z, frame, group: unit.unit.id }]
      : [];
  });
}

const center = (frame: Frame, unit: PlacedUnit): V3 =>
  toWorld(frame, unit.widthMm / 2, (unit.topMm - unit.bottomMm) / 2, unit.depthMm / 2);

const SILL_LIFT_MM = 2;

/** Cała zabudowa jako lekka scena: ściany, otwory, parapety, instalacje, ciągi, blaty, wyspa. */
export function buildLayoutScene(
  layout: RoomLayout,
  placement: LayoutPlacement,
  unitDeviations: Array<[string, ItemDeviation[]]> = [],
): LayoutScene {
  const walls = wallSegments(layout);
  const wallOf = (id: string) => walls.find((wall) => wall.id === id)!;
  const prisms: ScenePrism[] = [];
  const cylinders: SceneCylinder[] = [];
  const units = new Map<string, V3>();
  const height = layout.heightMm ?? DEFAULT_ROOM_HEIGHT_MM;

  for (const wall of walls) {
    prisms.push(...wallPieces(layout, wall));
    const inside = wallFrame(wall, true);
    for (const opening of layout.openings.filter((item) => item.wallId === wall.id && item.sill)) {
      const sill = opening.sill!;
      // Parapet przykrywa całe dno wnęki: od płaszczyzny okna (głębokość wnęki, bez niej — cała
      // grubość muru) do wysunięcia przed lico; boki wchodzą w mur, więc za parapetem nie widać
      // szarego muru. Odsadzony o 1–2 mm od krawędzi — bez migotania (z-fighting).
      const niche = Math.min(WALL_DRAW_MM, opening.revealMm ?? WALL_DRAW_MM) - 1;
      prisms.push({
        material: "counter",
        profile: rect(
          opening.alongMm - sill.sideOverhangMm - 1,
          opening.alongMm + opening.widthMm + sill.sideOverhangMm + 1,
          sill.topMm - sill.thicknessMm,
          sill.topMm + SILL_LIFT_MM,
        ),
        z: [-niche, Math.max(SILL_LIFT_MM, sill.projectionMm)],
        frame: inside,
      });
    }
  }

  // Meble na ścianach: przód korpusu na głębokości d od ściany, lokalne z w stronę ściany.
  for (const unit of placement.placed) {
    const wall = wallOf(unit.wallId);
    const frame: Frame = {
      o: P(wallPoint(wall, unit.alongMm, unit.depthMm), unit.bottomMm),
      x: V(wall.dir),
      y: UP,
      z: V(neg(wall.normal)),
    };
    prisms.push(...unitPrisms({ ...unit, unit: { ...unit.unit, countertop: false } }, frame));
    units.set(unit.unit.id, center(frame, unit));
  }
  for (const piece of placement.counters) {
    const frame = wallFrame(wallOf(piece.wallId), true);
    prisms.push({
      material: "counter",
      profile: rect(piece.fromMm, piece.toMm, piece.bottomMm, piece.bottomMm + COUNTERTOP_MM),
      z: [0, piece.depthMm],
      frame,
    });
    for (const niche of piece.niches) {
      prisms.push({
        material: "counter",
        profile: rect(niche.fromMm, niche.toMm, piece.bottomMm, piece.bottomMm + COUNTERTOP_MM),
        z: [-niche.depthMm, 0],
        frame,
      });
    }
  }
  for (const blenda of placement.blendas) {
    const frame = wallFrame(wallOf(blenda.wallId), true);
    prisms.push({
      material: "front",
      profile: rect(blenda.alongMm, blenda.alongMm + blenda.widthMm, blenda.bottomMm, blenda.topMm),
      z: [blenda.distMm, blenda.distMm + FRONT_MM],
      frame,
    });
  }

  // Wyspa.
  const island = placement.island;
  const iframe: IslandFrame | null = island ? islandFrame(layout, placement, island, walls) : null;
  if (island && iframe) {
    const along: Frame = { o: P(iframe.origin), x: V(iframe.u), y: UP, z: V(iframe.n) };
    const L = island.lengthMm;
    const { kitchenBody, bodyEnd, counterEnd } = island.layers;
    prisms.push({
      material: "counter",
      profile: rect(0, L, island.bottomMm, island.bottomMm + COUNTERTOP_MM),
      z: [0, counterEnd],
      frame: along,
    });
    for (const filler of islandFillers(island)) {
      prisms.push({
        material: filler.part === "carcass" ? "carcass" : "front",
        profile: rect(filler.l0, filler.l1, filler.y0, filler.y1),
        z: [filler.k0, filler.k1],
        frame: along,
        group: "island-base",
      });
    }
    prisms.push({
      material: "plinth",
      profile: rect(PLINTH_SETBACK_MM, L - PLINTH_SETBACK_MM, 0, island.plinthMm),
      z: [kitchenBody + PLINTH_SETBACK_MM, bodyEnd - PLINTH_SETBACK_MM],
      frame: along,
    });
    for (const unit of island.units) {
      const kitchen = unit.side === "kitchen";
      const frame: Frame = kitchen
        ? {
            o: P(islandPoint(iframe, unit.alongMm, kitchenBody)),
            x: V(iframe.u),
            y: UP,
            z: V(iframe.n),
          }
        : {
            o: P(islandPoint(iframe, L - unit.alongMm, bodyEnd - FRONT_MM)),
            x: V(neg(iframe.u)),
            y: UP,
            z: V(neg(iframe.n)),
          };
      prisms.push(...unitPrisms(unit, frame));
      units.set(unit.unit.id, center(frame, unit));
    }
  }

  // Znaczniki pomiarów nierówności: od punktu pomiaru w stronę pokoju (ściana) albo w górę.
  const markers: LayoutScene["markers"] = [];
  const mark = (id: string, plan: Pt, h: number, valueMm: number, inward?: Pt) => {
    const from = P(plan, h);
    markers.push({
      id,
      from,
      to: inward ? add(from, V(inward), 220) : add(from, UP, 250),
      label: `${formatSigned(valueMm)} mm`,
    });
  };
  for (const dev of layout.deviations) {
    const wall = wallOf(dev.wallId);
    if (!wall) continue;
    if (dev.surface === "wall") {
      mark(dev.id, wallPoint(wall, dev.alongMm, 0), dev.heightMm ?? 1200, dev.valueMm, wall.normal);
    } else {
      mark(dev.id, wallPoint(wall, dev.alongMm, dev.floorFromWallMm ?? 0), 0, dev.valueMm);
    }
  }
  // Pomiary zapisane przy meblu: na jego szerokości.
  for (const [unitId, list] of unitDeviations) {
    const onWall = placement.placed.find((unit) => unit.unit.id === unitId);
    const onIsland = island?.units.find((unit) => unit.unit.id === unitId);
    list.forEach((dev, i) => {
      const id = `${unitId}-${i}`;
      if (onWall) {
        const wall = wallOf(onWall.wallId);
        const along = onWall.alongMm + dev.alongMm;
        if (dev.surface === "wall") {
          mark(id, wallPoint(wall, along, 0), dev.heightMm ?? 1200, dev.valueMm, wall.normal);
        } else mark(id, wallPoint(wall, along, onWall.depthMm / 2), 0, dev.valueMm);
      } else if (onIsland && island && iframe && dev.surface === "floor") {
        const along =
          onIsland.side === "kitchen"
            ? onIsland.alongMm + dev.alongMm
            : island.lengthMm - onIsland.alongMm - dev.alongMm;
        mark(id, islandPoint(iframe, along, island.layers.bodyEnd / 2), 0, dev.valueMm);
      }
    });
  }

  // Instalacje.
  const installationPoints: LayoutScene["installationPoints"] = [];
  for (const item of layout.installations) {
    const wall = wallOf(item.wallId);
    if (!wall) continue;
    const inside = wallFrame(wall, true);
    const h = item.heightMm ?? 0;
    if (item.kind !== "riser" && item.kind !== "pipe") {
      const sized = item.kind === "radiator" || item.kind === "vent" || item.kind === "hood";
      const along = item.alongMm + (sized ? (item.widthMm ?? 400) / 2 : 0);
      const up = sized ? h + (item.sizeHeightMm ?? (item.kind === "radiator" ? 600 : 150)) / 2 : h;
      installationPoints.push({
        id: item.id,
        at: isFloorPoint(item)
          ? P(wallPoint(wall, item.alongMm, item.floorFromWallMm!), 15)
          : P(wallPoint(wall, along, 15), up),
      });
    }
    if (isFloorPoint(item)) {
      const d = item.floorFromWallMm!;
      prisms.push({
        material: "install",
        profile: rect(item.alongMm - 40, item.alongMm + 40, 0, 30),
        z: [d - 40, d + 40],
        frame: inside,
      });
    } else if (item.kind === "riser" && item.widthMm !== null) {
      // Obudowa pionu (np. 250 × 250 w narożniku) od podłogi do sufitu.
      const box = riserBox(item);
      prisms.push({
        material: "carcass",
        profile: rect(box.from, box.to, 0, height),
        z: [0, box.depth],
        frame: inside,
      });
    } else if (item.kind === "riser") {
      const diameter = item.diameterMm ?? (item.gas ? GAS_RISER_MM : 110);
      const p = wallPoint(
        wall,
        item.alongMm,
        Math.max(diameter / 2, (item.protrudeMm ?? diameter) - diameter / 2),
      );
      cylinders.push({
        material: "accent",
        from: P(p, 0),
        to: P(p, height),
        radius: (diameter / 2) * M,
      });
    } else if (item.kind === "pipe") {
      const dist = item.protrudeMm ?? 30;
      cylinders.push({
        material: "accent",
        from: P(wallPoint(wall, item.alongMm, dist), h),
        to: P(wallPoint(wall, item.toAlongMm ?? item.alongMm, dist), item.toHeightMm ?? h),
        radius: ((item.diameterMm ?? 20) / 2) * M,
      });
    } else if (item.kind === "radiator" || item.kind === "vent" || item.kind === "hood") {
      const width = item.widthMm ?? 400;
      const size = item.sizeHeightMm ?? (item.kind === "radiator" ? 600 : 150);
      const depth = item.kind === "radiator" ? (item.protrudeMm ?? 100) : 10;
      prisms.push({
        material: item.kind === "radiator" ? "carcass" : "install",
        profile: rect(item.alongMm, item.alongMm + width, h, h + size),
        z: [Math.max(0, depth - 90), depth],
        frame: inside,
      });
    } else {
      prisms.push({
        material: "install",
        profile: rect(item.alongMm - 35, item.alongMm + 35, h - 35, h + 35),
        z: [0, Math.max(10, item.protrudeMm ?? 10)],
        frame: inside,
      });
    }
  }

  // Podłoga, cele kamery i punkt stania.
  const extent: Pt[] =
    island && iframe
      ? [islandPoint(iframe, 0, 0), islandPoint(iframe, island.lengthMm, island.layers.counterEnd)]
      : [];
  const bounds = layoutBounds(walls, extent);
  const margin = 400;
  const floor = {
    minX: (bounds.minX - margin) * M,
    maxX: (bounds.maxX + margin) * M,
    minZ: -(bounds.maxY + margin) * M,
    maxZ: -(bounds.minY - margin) * M,
  };
  const targets = walls.map((wall) => ({
    id: wall.id,
    label: `Ściana ${wall.id}`,
    point: P(wallPoint(wall, wall.lengthMm / 2, 0), 1200),
  }));
  let eyePlan: Pt = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
  if (island && iframe) {
    targets.push({
      id: "island",
      label: "Wyspa",
      point: P(islandPoint(iframe, island.lengthMm / 2, island.layers.counterEnd / 2), 900),
    });
    // Między ciągiem ściany a wyspą, na środku wyspy.
    const wall = wallOf(island.island.wallId);
    const span = island.island.rotationDeg === 0 ? island.lengthMm : island.layers.counterEnd;
    const line = runLine(placement, wall.id, island.island.alongMm, island.island.alongMm + span);
    eyePlan = wallPoint(wall, island.island.alongMm + span / 2, line + island.island.gapMm / 2);
  }
  // Drzwi otwierane do środka: skrzydło w pozycji otwartej (90°) i łuk na podłodze — jak na rzucie.
  const doorSwings = layout.openings.flatMap((door) => {
    const wall = walls.find((item) => item.id === door.wallId);
    if (door.kind !== "door" || !door.opensInward || !wall) return [];
    const left = door.hinge === "left";
    const hinge = wallPoint(wall, left ? door.alongMm : door.alongMm + door.widthMm, 0);
    const toFree: Pt = left ? wall.dir : neg(wall.dir);
    const at = (deg: number): V3 => {
      const a = (deg * Math.PI) / 180;
      const r = door.widthMm;
      return P(
        [
          hinge[0] + (toFree[0] * Math.cos(a) + wall.normal[0] * Math.sin(a)) * r,
          hinge[1] + (toFree[1] * Math.cos(a) + wall.normal[1] * Math.sin(a)) * r,
        ],
        DOOR_SWING_LIFT_MM,
      );
    };
    const arc = Array.from({ length: 19 }, (_, i) => at(i * 5));
    return [{ id: door.id, hinge: P(hinge, DOOR_SWING_LIFT_MM), arc }];
  });
  return {
    prisms,
    cylinders,
    installationPoints,
    markers,
    doorSwings,
    floor,
    walls: walls.map((wall) => ({
      id: wall.id,
      center: P(wallPoint(wall, wall.lengthMm / 2, 0), height / 2),
      inward: V(wall.normal).map((v) => v / M) as V3,
    })),
    targets,
    eye: P(eyePlan, EYE_HEIGHT_MM),
    units,
    heightMm: height,
  };
}

/** Punkt stania ograniczony do podłogi (z zapasem od krawędzi). */
export function clampEye(scene: LayoutScene, x: number, z: number): V3 {
  const pad = 0.2;
  return [
    Math.min(scene.floor.maxX - pad - 0.4, Math.max(scene.floor.minX + pad + 0.4, x)),
    EYE_HEIGHT_MM * M,
    Math.min(scene.floor.maxZ - pad - 0.4, Math.max(scene.floor.minZ + pad + 0.4, z)),
  ];
}

/** Zakres pionowego pola widzenia "Ze środka" (stopnie): od zwykłego do szerokiego kąta. */
export const EYE_FOV_MIN_DEG = 80;
export const EYE_FOV_MAX_DEG = 105;
const EYE_FOV_MARGIN_DEG = 8;

/**
 * Kadr ściany z miejsca stania: pochylenie kamery tak, by podłoga i sufit mieściły się
 * symetrycznie, oraz pionowy kąt (stopnie), jakiego trzeba na całą wysokość ściany.
 */
export function wallFraming(
  scene: LayoutScene,
  eye: V3,
  wallId: string,
  clearanceM = 0,
): { pitch: number; neededFovDeg: number } | null {
  const wall = scene.walls.find((item) => item.id === wallId);
  if (!wall) return null;
  const distance = Math.max(
    0.3,
    (eye[0] - wall.center[0]) * wall.inward[0] +
      (eye[1] - wall.center[1]) * wall.inward[1] +
      (eye[2] - wall.center[2]) * wall.inward[2] -
      clearanceM,
  );
  const up = Math.atan2(Math.max(0.1, scene.heightMm * M - eye[1]), distance);
  const down = Math.atan2(eye[1], distance);
  return {
    pitch: (up - down) / 2,
    neededFovDeg: ((up + down) * 180) / Math.PI + EYE_FOV_MARGIN_DEG,
  };
}

/** Pionowy kąt widzenia: tyle, by w tym pokoju z tego miejsca zmieściła się każda ściana (80–105°). */
export function eyeFovDeg(scene: LayoutScene, eye: V3): number {
  const needed = Math.max(
    0,
    ...scene.walls.map((wall) => wallFraming(scene, eye, wall.id)?.neededFovDeg ?? 0),
  );
  return Math.round(Math.min(EYE_FOV_MAX_DEG, Math.max(EYE_FOV_MIN_DEG, needed)));
}

/**
 * Widok ściany z miejsca stania. Gdy ściana nie mieści się od podłogi do sufitu nawet przy
 * największym kącie (ciasny pokój), oko cofa się na prostej prostopadłej do ściany — także za
 * przeciwległą ścianę, którą wtedy ukrywamy jak w makiecie ("przekrój").
 */
export function eyeViewForWall(
  scene: LayoutScene,
  eye: V3,
  wallId: string,
  clearanceM = 0,
): { eye: V3; pitch: number; fovDeg: number } | null {
  const here = wallFraming(scene, eye, wallId, clearanceM);
  const wall = scene.walls.find((item) => item.id === wallId);
  if (!here || !wall) return null;
  if (here.neededFovDeg <= EYE_FOV_MAX_DEG) {
    return {
      eye,
      pitch: here.pitch,
      fovDeg: Math.max(eyeFovDeg(scene, eye), Math.ceil(here.neededFovDeg)),
    };
  }
  // Najbliższa odległość, z której ściana mieści się w największym kącie (z zapasem).
  const e = eye[1];
  const rest = Math.max(0.1, scene.heightMm * M - e);
  const budget = ((EYE_FOV_MAX_DEG - EYE_FOV_MARGIN_DEG) * Math.PI) / 180;
  let near = 0.3;
  let far = 12;
  for (let i = 0; i < 40; i++) {
    const mid = (near + far) / 2;
    if (Math.atan2(e, mid) + Math.atan2(rest, mid) > budget) near = mid;
    else far = mid;
  }
  const moved: V3 = [
    wall.center[0] + wall.inward[0] * (far + clearanceM),
    e,
    wall.center[2] + wall.inward[2] * (far + clearanceM),
  ];
  const framing = wallFraming(scene, moved, wallId, clearanceM)!;
  return { eye: moved, pitch: framing.pitch, fovDeg: EYE_FOV_MAX_DEG };
}

/** Ściana zasłania makietę, gdy kamera stoi po jej zewnętrznej stronie. */
export function wallHidesView(wall: LayoutScene["walls"][number], camera: V3): boolean {
  const v: V3 = [
    camera[0] - wall.center[0],
    camera[1] - wall.center[1],
    camera[2] - wall.center[2],
  ];
  return v[0] * wall.inward[0] + v[1] * wall.inward[1] + v[2] * wall.inward[2] < 0;
}

/** Obrót kamery (yaw) tak, by patrzyła z punktu na cel. */
export function yawTowards(from: V3, to: V3): number {
  return Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));
}
