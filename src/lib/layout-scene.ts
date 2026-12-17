import { getCabinetSolids, getHandles, solidOutline, type SolidType } from "./cabinet-geometry";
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
  | "wall"
  | "carcass"
  | "front"
  | "counter"
  | "install"
  | "accent"
  | "plinth"
  | "mirror"
  /** Uchwyty frontów, płyta grzewcza i komora zlewu — tylko wygląd. */
  | "handle"
  | "steel"
  | "hob"
  | "sink";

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
  /** Ściany: środek, kierunek do wnętrza i połowa długości (m) — do kadru całej ściany. */
  walls: Array<{ id: string; center: V3; inward: V3; halfWidthM: number }>;
  /** Cele szybkiego obrotu kamery: ściany i wyspa. */
  targets: Array<{ id: string; label: string; point: V3 }>;
  /** Punkt stania na starcie (oczy 1,7 m). */
  eye: V3;
  /** Środki mebli (etykieta zaznaczonego). */
  units: Map<string, V3>;
  /**
   * Bryły mebli przy ścianach (m): oko w środku szafy (szafa na całą wnękę) przycina widok;
   * meble innej ściany zasłaniające narożniki kadrowanej ściany przesuwają oko.
   */
  unitBoxes: Array<{ min: V3; max: V3; wallId: string }>;
  heightMm: number;
}

/** Łuk drzwi tuż nad podłogą (nie migocze z płaszczyzną podłogi). */
const DOOR_SWING_LIFT_MM = 3;

/** Układ otwarty: tyle podłogi (mm) przed każdą ścianą, żeby było gdzie stanąć przed zabudową. */
const OPEN_FLOOR_MM = 1600;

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
  rail: "carcass",
  panel: "carcass",
  mirror: "mirror",
  hood: "steel",
};

/** Zabudowa otwarta nie ma frontów: od zewnątrz widać też półki, drążki, przegrody i dno. */
const OPEN_INSIDE: Partial<Record<SolidType, SceneMaterial>> = {
  shelf: "carcass",
  rod: "carcass",
  divider: "carcass",
  bottom: "carcass",
  drawer: "carcass",
};

/** Płyta grzewcza i zlew widoczne na blacie (jak na zdjęciu kuchni), nie tylko nazwa szafki. */
const HOB = /p[łl]yt|indukc|kuchenk|gazow/iu;
const SINK = /zlew/iu;

function countertopFittings(unit: PlacedUnit, frame: Frame): ScenePrism[] {
  // Szafka pod blatem (blat rysuje ciąg, nie sama szafka): dolna, niższa niż słupek.
  if (unit.level !== "floor" || unit.unit.dimensions.heightMm >= 1000) return [];
  const { widthMm: w, heightMm: h, depthMm: d } = unit.unit.dimensions;
  const top = h + COUNTERTOP_MM;
  const plate = (
    material: SceneMaterial,
    x0: number,
    x1: number,
    z0: number,
    z1: number,
  ): ScenePrism => ({
    material,
    profile: [
      [x0, top],
      [x1, top],
      [x1, top + 2],
      [x0, top + 2],
    ],
    z: [z0, z1],
    frame,
    group: unit.unit.id,
  });
  if (HOB.test(unit.unit.label) && w >= 300)
    return [
      plate(
        "hob",
        Math.max(20, (w - 580) / 2),
        Math.min(w - 20, (w + 580) / 2),
        50,
        Math.min(d - 30, 560),
      ),
    ];
  if (SINK.test(unit.unit.label) && w >= 300) {
    const bowl = Math.min(w - 140, 500);
    return [plate("sink", (w - bowl) / 2, (w + bowl) / 2, 90, Math.min(d - 60, 480))];
  }
  return [];
}

function unitPrisms(unit: PlacedUnit, frame: Frame): ScenePrism[] {
  const solids = getCabinetSolids(unit.unit).flatMap((solid) => {
    const material = OUTSIDE[solid.type] ?? (unit.unit.open ? OPEN_INSIDE[solid.type] : undefined);
    return material
      ? [{ material, profile: solidOutline(solid), z: solid.z, frame, group: unit.unit.id }]
      : [];
  });
  const handles = getHandles(unit.unit).map((solid): ScenePrism => ({
    material: "handle",
    profile: solidOutline(solid),
    z: solid.z,
    frame,
    group: unit.unit.id,
  }));
  return [...solids, ...handles, ...countertopFittings(unit, frame)];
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
  const unitBoxes: LayoutScene["unitBoxes"] = [];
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
    const corners = [0, unit.widthMm].flatMap((x) =>
      [0, unit.topMm - unit.bottomMm].flatMap((y) =>
        [0, unit.depthMm].map((z) => toWorld(frame, x, y, z)),
      ),
    );
    unitBoxes.push({
      min: [0, 1, 2].map((i) => Math.min(...corners.map((c) => c[i]!))) as V3,
      max: [0, 1, 2].map((i) => Math.max(...corners.map((c) => c[i]!))) as V3,
      wallId: unit.wallId,
    });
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
  // Układ otwarty (jedna ściana, przedpokój, aneks): przed każdą ścianą co najmniej pas podłogi,
  // na którym się stoi — inaczej podłoga kończy się tuż za frontami szafy.
  if (!layout.closed)
    for (const wall of walls)
      extent.push(wallPoint(wall, 0, OPEN_FLOOR_MM), wallPoint(wall, wall.lengthMm, OPEN_FLOOR_MM));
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
      halfWidthM: (wall.lengthMm / 2) * M,
    })),
    targets,
    eye: P(eyePlan, EYE_HEIGHT_MM),
    units,
    unitBoxes,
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
/** Pasek przycisków (Ze środka, Makieta, A, B, Całość) zasłania górę kadru: tyle zapasu u góry. */
const TOP_BAR_RAD = (7 * Math.PI) / 180;

/**
 * Kadr ściany z miejsca stania: pochylenie kamery tak, by podłoga i sufit mieściły się
 * symetrycznie, oraz pionowy kąt (stopnie), jakiego trzeba na całą wysokość ściany.
 */
export function wallFraming(
  scene: LayoutScene,
  eye: V3,
  wallId: string,
  clearanceM = 0,
  aspect?: number,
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
  const up = Math.atan2(Math.max(0.1, scene.heightMm * M - eye[1]), distance) + TOP_BAR_RAD;
  const down = Math.atan2(eye[1], distance);
  // Z proporcją kadru: ściana ma się zmieścić też w szerokości (długa ściana na wąskim ekranie
  // telefonu traciła oba narożniki). Kamera patrzy na środek ściany.
  let fromWidth = 0;
  if (aspect !== undefined) {
    const along: V3 = [-wall.inward[2], 0, wall.inward[0]];
    const lateral = (eye[0] - wall.center[0]) * along[0] + (eye[2] - wall.center[2]) * along[2];
    const toCenter = Math.atan2(-lateral, distance);
    const half = Math.max(
      Math.abs(Math.atan2(-wall.halfWidthM - lateral, distance) - toCenter),
      Math.abs(Math.atan2(wall.halfWidthM - lateral, distance) - toCenter),
    );
    fromWidth = 2 * Math.atan(Math.tan(Math.min(half, 1.5)) / Math.max(0.2, aspect));
  }
  return {
    pitch: (up - down) / 2,
    neededFovDeg: (Math.max(up + down, fromWidth) * 180) / Math.PI + EYE_FOV_MARGIN_DEG,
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
  aspect?: number,
): { eye: V3; pitch: number; fovDeg: number; nearM?: number } | null {
  const framed = frameWall(scene, eye, wallId, clearanceM, aspect);
  const wall = scene.walls.find((item) => item.id === wallId);
  if (!framed || !wall) return framed;
  const view = unblockedView(scene, framed, wall, clearanceM, aspect);
  // Oko w środku szafy (szafa wypełnia całą wnękę, ściana boczna jest za jej bokiem): bez
  // przycięcia kamera pokazywałaby wnętrze korpusu od środka. Rysujemy dopiero tuż przed ścianą,
  // więc widać bok szafy na całej ścianie i ślady półek na nim.
  const inside = scene.unitBoxes.some((box) =>
    [0, 1, 2].every(
      (i) => view.eye[i]! > box.min[i]! + 0.001 && view.eye[i]! < box.max[i]! - 0.001,
    ),
  );
  if (!inside) return view;
  // Kamera patrzy na ścianę z pochyleniem: płaszczyzna przycięcia przed najbliższym narożnikiem.
  const forward: V3 = [
    -wall.inward[0] * Math.cos(view.pitch),
    Math.sin(view.pitch),
    -wall.inward[2] * Math.cos(view.pitch),
  ];
  const along: V3 = [-wall.inward[2], 0, wall.inward[0]];
  const depths = [-1, 1].flatMap((side) =>
    [0, scene.heightMm * M].map((y) => {
      const corner: V3 = [
        wall.center[0] + along[0] * wall.halfWidthM * side,
        y,
        wall.center[2] + along[2] * wall.halfWidthM * side,
      ];
      return [0, 1, 2].reduce((sum, i) => sum + (corner[i]! - view.eye[i]!) * forward[i]!, 0);
    }),
  );
  return { ...view, nearM: Math.max(0.05, Math.min(...depths) - EYE_NEAR_BEFORE_WALL_M) };
}

const dist2 = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[2] - b[2]);

const insideBox = (point: V3, box: { min: V3; max: V3 }, pad = 0.001) =>
  [0, 1, 2].every((i) => point[i]! > box.min[i]! + pad && point[i]! < box.max[i]! - pad);

/** Odcinek od a do b przechodzi przez bryłę (metoda płyt). */
function segmentHitsBox(a: V3, b: V3, box: { min: V3; max: V3 }): boolean {
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i]! - a[i]!;
    const lo = box.min[i]! + 0.002;
    const hi = box.max[i]! - 0.002;
    if (Math.abs(d) < 1e-9) {
      if (a[i]! <= lo || a[i]! >= hi) return false;
      continue;
    }
    const ta = (lo - a[i]!) / d;
    const tb = (hi - a[i]!) / d;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
    if (t0 >= t1) return false;
  }
  return true;
}

/**
 * Meble innej ściany (szafa wystająca obok oka w wąskim przedpokoju) zasłaniają narożniki
 * kadrowanej ściany: oko przesuwa się wzdłuż niej (w tej samej odległości), aż widać jej oba
 * końce od podłogi do sufitu — najmniej, jak trzeba, najchętniej bez wychodzenia z podłogi.
 * Narożnik schowany w meblu (szafka w samym narożniku) nie wymaga przesunięcia.
 */
function unblockedView(
  scene: LayoutScene,
  view: { eye: V3; pitch: number; fovDeg: number },
  wall: LayoutScene["walls"][number],
  clearanceM: number,
  aspect: number | undefined,
): { eye: V3; pitch: number; fovDeg: number } {
  const others = scene.unitBoxes.filter((box) => box.wallId !== wall.id);
  if (!others.length || others.some((box) => insideBox(view.eye, box))) return view;
  const along: V3 = [-wall.inward[2], 0, wall.inward[0]];
  const inset = 0.01;
  const targets = [-1, 1].flatMap((side) =>
    [inset, scene.heightMm * M - inset].map((y): V3 => [
      wall.center[0] + along[0] * (wall.halfWidthM - inset) * side + wall.inward[0] * inset,
      y,
      wall.center[2] + along[2] * (wall.halfWidthM - inset) * side + wall.inward[2] * inset,
    ]),
  );
  const blocked = (eye: V3) =>
    others.some((box) => insideBox(eye, box, -0.05)) ||
    targets.some((target) =>
      others.some((box) => !insideBox(target, box, 0) && segmentHitsBox(eye, target, box)),
    );
  if (!blocked(view.eye)) return view;
  // Po tej stronie ścian co środek pokoju (podłoga sceny wystaje poza ściany, a oko za ścianą B
  // pokazywało ścianę A z daleka — kuchnia U, 2026-12-17). Otwarta strona pokoju jest dozwolona.
  const inRoom = (eye: V3) => scene.walls.every((other) => !crossesWall(scene.eye, eye, other));
  const onFloor = (eye: V3) =>
    eye[0] >= scene.floor.minX + 0.2 &&
    eye[0] <= scene.floor.maxX - 0.2 &&
    eye[2] >= scene.floor.minZ + 0.2 &&
    eye[2] <= scene.floor.maxZ - 0.2 &&
    inRoom(eye);
  const candidates: V3[] = [];
  for (let step = 1; step <= 60; step++)
    for (const side of [-1, 1]) {
      const shift = step * 0.05 * side;
      candidates.push([
        view.eye[0] + along[0] * shift,
        view.eye[1],
        view.eye[2] + along[2] * shift,
      ]);
    }
  const clear = candidates.filter((eye) => !blocked(eye));
  // Tylko na podłodze: w kuchni U dolne narożniki ściany zawsze chowają się za szafkami ścian obok,
  // a przesunięte poza pokój oko pokazywało kuchnię z daleka, zza ściany (2026-12-17).
  const first = clear.find(onFloor) ?? clear.find(inRoom);
  if (!first) return view;
  // Nie na styk z krawędzią mebla: jeszcze 0,25 m dalej w tę samą stronę, jeśli tam też czysto.
  const extra: V3 = [
    first[0] + (first[0] - view.eye[0]) * (0.25 / Math.max(0.05, dist2(first, view.eye))),
    first[1],
    first[2] + (first[2] - view.eye[2]) * (0.25 / Math.max(0.05, dist2(first, view.eye))),
  ];
  const best = !blocked(extra) && (onFloor(extra) || !onFloor(first)) ? extra : first;
  const framing = wallFraming(scene, best, wall.id, clearanceM, aspect)!;
  return {
    eye: best,
    pitch: framing.pitch,
    fovDeg: Math.min(
      EYE_FOV_MAX_DEG,
      Math.max(eyeFovDeg(scene, best), Math.ceil(framing.neededFovDeg)),
    ),
  };
}

/** Przesunięcia oka wzdłuż ściany, gdy na wprost jej środka stoi mebel (m). */
const SIDE_STEPS_M = [0.4, -0.4, 0.8, -0.8, 1.2, -1.2];

/** Najbliżej mebla (w rzucie), gdzie oko może stanąć przy cofaniu kadru ściany. */
const EYE_FROM_FURNITURE_M = 0.25;

/** Przycięcie widoku z wnętrza szafy: płaszczyzna tuż przed ścianą (za bokiem 18 mm). */
const EYE_NEAR_BEFORE_WALL_M = 0.03;

function frameWall(
  scene: LayoutScene,
  eye: V3,
  wallId: string,
  clearanceM: number,
  aspect: number | undefined,
): { eye: V3; pitch: number; fovDeg: number } | null {
  const here = wallFraming(scene, eye, wallId, clearanceM, aspect);
  const wall = scene.walls.find((item) => item.id === wallId);
  if (!here || !wall) return null;
  const stay = () => ({
    eye,
    pitch: here.pitch,
    fovDeg: Math.max(eyeFovDeg(scene, eye), Math.ceil(here.neededFovDeg)),
  });
  if (here.neededFovDeg <= EYE_FOV_MIN_DEG) return stay();
  // Najbliższa odległość, z której ściana mieści się w danym kącie (z zapasem).
  const e = eye[1];
  const rest = Math.max(0.1, scene.heightMm * M - e);
  const distanceFor = (fovDeg: number) => {
    const budget = ((fovDeg - EYE_FOV_MARGIN_DEG) * Math.PI) / 180;
    let near = 0.3;
    let far = 12;
    for (let i = 0; i < 40; i++) {
      const mid = (near + far) / 2;
      const wide =
        aspect !== undefined &&
        2 * Math.atan(wall.halfWidthM / (mid * Math.max(0.2, aspect))) > budget;
      if (wide || Math.atan2(e, mid) + Math.atan2(rest, mid) + TOP_BAR_RAD > budget) near = mid;
      else far = mid;
    }
    return far;
  };
  // side: przesunięcie wzdłuż ściany (oko obok wyspy, gdy prostopadła do środka ściany przez nią przechodzi).
  const at = (t: number, side = 0): V3 => [
    wall.center[0] + wall.inward[0] * (t + clearanceM) - wall.inward[2] * side,
    e,
    wall.center[2] + wall.inward[2] * (t + clearanceM) + wall.inward[0] * side,
  ];
  // Ściana potrzebuje kąta szerszego niż zwykły (80°): oko cofa się na wprost niej do zwykłego
  // kąta, jeśli za plecami jest miejsce (np. otwarta strona pokoju) — przy 105° z bliska długa
  // ściana i meble na niej są mocno wykrzywione. Oko zostaje na podłodze, nie przechodzi przez
  // inną ścianę i nie podchodzi bliżej, niż stało; bez miejsca — jak dotąd.
  // Z zapasem: ściana potrzebuje ~70°, a kadr ma zwykłe 80° — narożniki nie dotykają krawędzi.
  const comfortable = distanceFor(EYE_FOV_MIN_DEG - 10);
  const free = (t: number, side = 0) => {
    const point = at(t, side);
    return (
      point[0] >= scene.floor.minX + 0.2 &&
      point[0] <= scene.floor.maxX - 0.2 &&
      point[2] >= scene.floor.minZ + 0.2 &&
      point[2] <= scene.floor.maxZ - 0.2 &&
      scene.walls.every(
        (other) => other.id === wall.id || !crossesWall(wall.center, point, other),
      ) &&
      // Nie nad meblem ani tuż przy nim: na wysokości oczu nad szafką dolną mebla nie ma, ale tam
      // się nie stoi (U z wyspą: oko lądowało nad blatem przeciwległej ściany).
      !scene.unitBoxes.some(
        (box) =>
          point[0] > box.min[0] - EYE_FROM_FURNITURE_M &&
          point[0] < box.max[0] + EYE_FROM_FURNITURE_M &&
          point[2] > box.min[2] - EYE_FROM_FURNITURE_M &&
          point[2] < box.max[2] + EYE_FROM_FURNITURE_M,
      )
    );
  };
  const view = (t: number, fovDeg?: number, side = 0) => {
    const point = at(t, side);
    const framing = wallFraming(scene, point, wallId, clearanceM, aspect)!;
    return {
      eye: point,
      pitch: framing.pitch,
      fovDeg:
        fovDeg ??
        Math.min(EYE_FOV_MAX_DEG, Math.max(EYE_FOV_MIN_DEG, Math.ceil(framing.neededFovDeg))),
    };
  };
  if (here.neededFovDeg <= EYE_FOV_MAX_DEG) {
    const standing =
      (eye[0] - wall.center[0]) * wall.inward[0] +
      (eye[2] - wall.center[2]) * wall.inward[2] -
      clearanceM;
    for (let t = comfortable; t > standing + 0.05; t -= 0.05) if (free(t)) return view(t);
    // Na wprost ściany przeszkadza mebel (wyspa): to samo z boku, w połowie ściany najwyżej.
    for (let t = comfortable; t > standing + 0.05; t -= 0.05)
      for (const side of SIDE_STEPS_M)
        if (Math.abs(side) < wall.halfWidthM && free(t, side)) return view(t, undefined, side);
    return stay();
  }
  const tightest = distanceFor(EYE_FOV_MAX_DEG);
  let chosen = tightest;
  // Na wprost ściany nie ma miejsca (wyspa): z boku, w tej samej odległości albo bliżej.
  if (!free(tightest))
    for (let t = tightest; t > 0.3; t -= 0.05)
      for (const side of SIDE_STEPS_M)
        if (Math.abs(side) < wall.halfWidthM && free(t, side)) return view(t, EYE_FOV_MAX_DEG, side);
  if (free(tightest))
    for (let t = comfortable; t > tightest; t -= 0.05)
      if (free(t)) {
        chosen = t;
        break;
      }
  return chosen === tightest ? view(chosen, EYE_FOV_MAX_DEG) : view(chosen);
}

/** Odcinek od a do b (na podłodze) przecina ścianę. */
function crossesWall(a: V3, b: V3, wall: LayoutScene["walls"][number]): boolean {
  const along: V3 = [-wall.inward[2], 0, wall.inward[0]];
  const p: [number, number] = [
    wall.center[0] - along[0] * wall.halfWidthM,
    wall.center[2] - along[2] * wall.halfWidthM,
  ];
  const q: [number, number] = [
    wall.center[0] + along[0] * wall.halfWidthM,
    wall.center[2] + along[2] * wall.halfWidthM,
  ];
  const side = (o: [number, number], x: [number, number], y: [number, number]) =>
    (x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0]);
  const a2: [number, number] = [a[0], a[2]];
  const b2: [number, number] = [b[0], b[2]];
  return side(a2, b2, p) * side(a2, b2, q) < 0 && side(p, q, a2) * side(p, q, b2) < 0;
}

const FURNITURE_MATERIALS = new Set<SceneMaterial>(["carcass", "front", "counter", "plinth"]);

/** Narożniki brył zabudowy (korpusy, fronty, blaty, cokoły) — do kadru całej zabudowy. */
export function furniturePoints(scene: LayoutScene): V3[] {
  const points: V3[] = [];
  for (const prism of scene.prisms) {
    if (!FURNITURE_MATERIALS.has(prism.material)) continue;
    for (const [x, y] of prism.profile)
      for (const z of prism.z) points.push(toWorld(prism.frame, x, y, z));
  }
  return points;
}

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * Kierunek i kąt, w jakim z miejsca stania widać wszystkie punkty: obrót (yaw) i pochylenie
 * (pitch) na środek zakresu, pionowy kąt widzenia (stopnie) z uwzględnieniem proporcji kadru.
 */
function framePoints(
  eye: V3,
  points: V3[],
  aspect: number,
): { yaw: number; pitch: number; neededFovDeg: number } | null {
  const cx = points.reduce((sum, p) => sum + p[0], 0) / points.length;
  const cz = points.reduce((sum, p) => sum + p[2], 0) / points.length;
  let yaw = yawTowards(eye, [cx, eye[1], cz]);
  let spanH = 0;
  for (let i = 0; i < 3; i++) {
    const angles = points.map((p) => wrap(yawTowards(eye, p) - yaw));
    const lo = Math.min(...angles);
    const hi = Math.max(...angles);
    yaw = wrap(yaw + (lo + hi) / 2);
    spanH = hi - lo;
  }
  // Zabudowa wokół oka (np. środek kuchni U): jednym ujęciem się nie da.
  if (spanH > (150 * Math.PI) / 180) return null;
  const elevations = points.map((p) => {
    const ahead = (p[0] - eye[0]) * -Math.sin(yaw) + (p[2] - eye[2]) * -Math.cos(yaw);
    return Math.atan2(p[1] - eye[1], Math.max(0.05, ahead));
  });
  const lo = Math.min(...elevations);
  const hi = Math.max(...elevations) + TOP_BAR_RAD;
  const fromWidth = 2 * Math.atan(Math.tan(spanH / 2) / Math.max(0.2, aspect));
  return {
    yaw,
    pitch: (lo + hi) / 2,
    neededFovDeg: (Math.max(hi - lo, fromWidth) * 180) / Math.PI + EYE_FOV_MARGIN_DEG,
  };
}

/**
 * Widok całej zabudowy (przycisk "Całość"). Z miejsca stania, jeśli się mieści; inaczej oko
 * cofa się od środka zabudowy w kierunku, z którego całość mieści się najbliżej (zwykle przez
 * otwartą stronę pokoju) — także za ścianę, którą wtedy ukrywamy jak przy przyciskach ścian.
 */
export function eyeViewOfFurniture(
  scene: LayoutScene,
  eye: V3,
  aspect: number,
  /** Ściany z meblami: oko zostaje przed nimi, żeby widać było fronty, a nie plecy szafek. */
  frontWalls: string[] = [],
): { eye: V3; yaw: number; pitch: number; fovDeg: number } | null {
  const points = furniturePoints(scene);
  if (!points.length) return null;
  const view = (at: V3, framed: NonNullable<ReturnType<typeof framePoints>>) => ({
    eye: at,
    yaw: framed.yaw,
    pitch: framed.pitch,
    fovDeg: Math.round(
      Math.min(EYE_FOV_MAX_DEG, Math.max(eyeFovDeg(scene, at), framed.neededFovDeg)),
    ),
  });
  const fitsAt = (at: V3) => {
    const framed = framePoints(at, points, aspect);
    return framed !== null && framed.neededFovDeg <= EYE_FOV_MAX_DEG ? framed : null;
  };
  const fronts = scene.walls.filter((wall) => frontWalls.includes(wall.id));
  const inFront = (at: V3) => fronts.every((wall) => !wallHidesView(wall, at));
  const here = fitsAt(eye);
  if (here) return view(eye, here);
  const cx = points.reduce((sum, p) => sum + p[0], 0) / points.length;
  const cz = points.reduce((sum, p) => sum + p[2], 0) / points.length;
  const toEye = Math.atan2(eye[2] - cz, eye[0] - cx);
  let best: { at: V3; distance: number; turn: number } | null = null;
  for (let k = 0; k < 36; k++) {
    const angle = (k * Math.PI) / 18;
    const at = (t: number): V3 => [cx + Math.cos(angle) * t, eye[1], cz + Math.sin(angle) * t];
    let near = 0.3;
    let far = 12;
    if (!fitsAt(at(far)) || !inFront(at(far))) continue;
    for (let i = 0; i < 25; i++) {
      const mid = (near + far) / 2;
      if (fitsAt(at(mid)) && inFront(at(mid))) far = mid;
      else near = mid;
    }
    // Najbliższe ujęcie; przy podobnej odległości to od strony, gdzie stoi oko.
    const turn = Math.abs(wrap(angle - toEye));
    if (!best || far < best.distance - 0.1 || (far < best.distance + 0.1 && turn < best.turn))
      best = { at: at(far), distance: far, turn };
  }
  return best ? view(best.at, fitsAt(best.at)!) : null;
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
