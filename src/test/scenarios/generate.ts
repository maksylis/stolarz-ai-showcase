import { createLayout, ISLAND_DEFAULTS, type LayoutShape, type RoomLayout } from "@/lib/layout";
import { INSTALLATION_KINDS, type Installation, type Opening } from "@/lib/layout-items";
import {
  createMeasurementProject,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";

/** Deterministyczny generator liczb losowych: ten sam seed daje ten sam układ. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number, step = 1) =>
    min + Math.floor(next() * (Math.floor((max - min) / step) + 1)) * step;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const chance = (p: number) => next() < p;
  return { next, int, pick, chance };
}

const SHAPES: LayoutShape[] = ["line", "L", "U", "closed"];
const LOWER = [
  "Szafka dolna",
  "Szafka dolna z szufladami",
  "Szafka pod zlewozmywak",
  "Zmywarka",
  "Szafka pod płytę",
  "Szafka dolna narożna",
];

type Rng = ReturnType<typeof rng>;

/**
 * Wnętrze mebla: 1–4 kolumn z kombinacjami szuflad, półek i drążków (tak, jak je dyktuje stolarz:
 * "po lewej trzy szuflady, obok drążek z półką nad nim, po prawej sześć półek").
 */
export function randomInterior(
  r: Rng,
  widthMm: number,
  heightMm: number,
  plinth: boolean,
): NonNullable<MeasurementItem["interior"]> {
  const count = r.int(1, widthMm >= 1000 ? 4 : widthMm >= 600 ? 2 : 1);
  const each = Math.floor(widthMm / count / 50) * 50 - 50;
  const columns = Array.from({ length: count }, () => {
    const rods = r.chance(0.35) ? r.int(1, heightMm > 1500 ? 2 : 1) : 0;
    const drawers = r.chance(0.4) ? r.int(1, heightMm > 1500 ? 6 : 3) : 0;
    const shelves = r.chance(0.7) ? r.int(1, heightMm > 1500 ? 8 : 3) : 0;
    return {
      widthMm: r.chance(0.4) ? Math.max(150, each) : null,
      shelves,
      rods,
      drawers,
      ...(shelves && r.chance(0.3)
        ? {
            shelvesLayout: r.pick(["from_bottom", "from_top"] as const),
            shelvesSpacingMm: r.int(250, 400, 50),
          }
        : {}),
      ...(shelves && rods && r.chance(0.5)
        ? { shelvesZone: r.pick(["above_rod", "below_rod"] as const) }
        : {}),
      ...(shelves && drawers && r.chance(0.3) ? { shelvesZone: "above_drawers" as const } : {}),
      ...(drawers && r.chance(0.3) ? { drawerHeightMm: r.int(120, 300, 20) } : {}),
    };
  });
  return { plinthMm: plinth && r.chance(0.7) ? 100 : null, columns };
}

/** Szafa we wnęce: wymiary wnęki + jedna duża szafa z kolumnami szuflad, półek i drążków. */
export function generateWardrobe(seed: number): MeasurementProject {
  const r = rng(seed + 100_000);
  const width = r.int(900, 3200, 50);
  const height = r.int(2000, 2700, 50);
  const depth = r.int(400, 650, 10);
  const slope = r.chance(0.25);
  const project = createMeasurementProject(`Szafa ${seed}`, "Test", `w-${seed}`, "furniture");
  project.floorPlanType = "wardrobe";
  project.measurements = [
    { id: "wnx", label: "Szerokość wnęki", valueMm: width },
    { id: "wny", label: "Wysokość", valueMm: height },
    { id: "wnd", label: "Głębokość", valueMm: depth },
    {
      id: "szafa",
      label: "Szafa",
      valueMm: height,
      dimensions: {
        heightMm: height,
        widthMm: width,
        depthMm: depth,
        ...(slope
          ? {
              slope: {
                lowHeightMm: Math.max(1200, height - r.int(300, 800, 50)),
                side: r.pick(["left", "right"] as const),
                // Po normalizacji skos zawsze ma odcinek prosty (0 = brak) i tryb pomiaru.
                flatWidthMm: r.chance(0.5) ? r.int(300, 800, 50) : 0,
                input: "heights" as const,
              },
            }
          : {}),
      },
      interior: randomInterior(r, width, height, true),
    } as MeasurementItem,
  ];
  return project;
}

/**
 * Losowy, ale realistyczny pomiar: kształt, ściany, otwory, instalacje, wyspa i szafki
 * (z odległością albo bez). Służy do sprawdzania niezmienników na setkach układów.
 */
export function generateProject(seed: number): MeasurementProject {
  const r = rng(seed);
  const shape = r.pick(SHAPES);
  const lengths = Array.from({ length: 4 }, () => r.int(1800, 5200, 50));
  const base = createLayout(shape, lengths);
  const wallIds = base.walls.map((wall) => wall.id);
  const length = (id: string) => base.walls.find((wall) => wall.id === id)!.lengthMm;
  const room = r.chance(0.15) ? null : r.int(2400, 3000, 50);

  const openings: Opening[] = Array.from({ length: r.int(0, 3) }, (_, i) => {
    const wallId = r.pick(wallIds);
    const door = r.chance(0.4);
    const widthMm = door ? r.int(700, 1000, 50) : r.int(600, 1800, 50);
    const noSill = door || r.chance(0.3);
    return {
      id: `${door ? "door" : "window"}-${i}`,
      kind: door ? "door" : "window",
      wallId,
      alongMm: r.int(0, Math.max(0, length(wallId) - widthMm), 50),
      widthMm,
      heightMm: door ? 2050 : r.int(900, 1500, 50),
      bottomMm: door ? 0 : r.int(700, 1000, 50),
      hinge: r.pick(["left", "right"] as const),
      opensInward: r.chance(0.7),
      frameMm: r.chance(0.3) ? 30 : 0,
      sill: noSill
        ? null
        : {
            topMm: r.int(800, 1000, 50),
            thicknessMm: 20,
            projectionMm: r.int(0, 150, 10),
            sideOverhangMm: r.int(0, 50, 5),
          },
      revealMm: null,
      counterInNiche: false,
      ...(r.chance(0.1) ? { estimated: true } : {}),
    };
  });

  const installations: Installation[] = Array.from({ length: r.int(0, 9) }, (_, i) => {
    const kind = r.pick(INSTALLATION_KINDS);
    const wallId = r.pick(wallIds);
    const point = ["socket", "socket400", "switch", "water", "waste", "gas"].includes(kind);
    return {
      id: `${kind}-${i}`,
      kind,
      wallId,
      alongMm: r.int(0, length(wallId), 50),
      heightMm: kind === "hood" || kind === "vent" ? r.int(1800, 2400, 50) : r.int(100, 1500, 50),
      floorFromWallMm: point && r.chance(0.1) ? r.int(0, 1500, 50) : null,
      protrudeMm: r.chance(0.5) ? r.int(20, 250, 10) : null,
      widthMm: ["radiator", "vent", "hood", "riser"].includes(kind) ? r.int(100, 1200, 50) : null,
      sizeHeightMm: ["radiator", "vent", "hood"].includes(kind) ? r.int(100, 900, 50) : null,
      diameterMm: kind === "pipe" || kind === "riser" ? r.int(20, 160, 10) : null,
      toAlongMm: kind === "pipe" ? r.int(0, length(wallId), 50) : null,
      toHeightMm: kind === "pipe" ? r.int(100, 2000, 50) : null,
      ...(r.chance(0.15) ? { assumedHeight: true } : {}),
    };
  });

  const island = r.chance(0.25)
    ? {
        ...ISLAND_DEFAULTS,
        wallId: r.pick(wallIds),
        alongMm: r.int(0, 1500, 50),
        gapMm: r.int(800, 1400, 50),
        lengthMm: r.int(1200, 2800, 100),
        rotationDeg: r.pick([0, 90] as const),
        twoSided: r.chance(0.3),
        overhangMm: r.pick([20, 300]),
      }
    : null;

  const layout: RoomLayout = { ...base, heightMm: room, openings, installations, island };

  const cabinets: MeasurementItem[] = Array.from({ length: r.int(2, 12) }, (_, i) => {
    const label = r.chance(0.2) ? "Słupek" : r.chance(0.25) ? "Szafka wisząca" : r.pick(LOWER);
    const [h, d] =
      label === "Słupek" ? [2100, 560] : label === "Szafka wisząca" ? [720, 320] : [820, 560];
    const w = r.pick([300, 400, 450, 500, 600, 800, 900]);
    const interior = r.chance(0.6)
      ? randomInterior(r, w, h, label !== "Szafka wisząca")
      : undefined;
    const onIsland = island && r.chance(0.2) && label !== "Szafka wisząca" && label !== "Słupek";
    const wallId = r.pick(wallIds);
    const placed = r.chance(0.9);
    const along = r.chance(0.5) ? null : r.int(0, Math.max(0, length(wallId) - w), 50);
    return {
      id: `m-${i}`,
      label,
      valueMm: h,
      dimensions: { heightMm: h, widthMm: w, depthMm: d },
      ...(interior ? { interior } : {}),
      ...(placed
        ? {
            placement: onIsland
              ? { wallId: "island", alongMm: null, side: "kitchen" as const }
              : { wallId, alongMm: along },
          }
        : {}),
    };
  });

  const project = createMeasurementProject(`Losowy ${seed}`, "Test", `g-${seed}`, "furniture");
  project.layout = layout;
  project.measurements = cabinets;
  return project;
}
