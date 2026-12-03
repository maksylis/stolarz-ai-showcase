import { describe, expect, it } from "vitest";
import { createLayout, ISLAND_DEFAULTS, type RoomLayout } from "@/lib/layout";
import { wallPoint, wallSegments } from "@/lib/layout-geometry";
import type { Installation, Opening } from "@/lib/layout-items";
import { placeFurniture } from "@/lib/layout-placement";
import {
  buildLayoutScene,
  clampEye,
  EYE_FOV_MAX_DEG,
  EYE_FOV_MIN_DEG,
  EYE_HEIGHT_MM,
  eyeFovDeg,
  eyeViewForWall,
  wallFraming,
  toWorld,
  wallHidesView,
  yawTowards,
} from "@/lib/layout-scene";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";

const opening = (patch: Partial<Opening>): Opening => ({
  id: "o",
  kind: "window",
  wallId: "B",
  alongMm: 1300,
  widthMm: 1000,
  heightMm: 1400,
  bottomMm: 900,
  hinge: "left",
  opensInward: true,
  frameMm: 0,
  sill: { topMm: 920, thicknessMm: 30, projectionMm: 60, sideOverhangMm: 40 },
  revealMm: null,
  counterInNiche: false,
  ...patch,
});
const point = (patch: Partial<Installation>): Installation => ({
  id: "i",
  kind: "socket",
  wallId: "B",
  alongMm: 500,
  heightMm: 1100,
  floorFromWallMm: null,
  protrudeMm: null,
  widthMm: null,
  sizeHeightMm: null,
  diameterMm: null,
  toAlongMm: null,
  toHeightMm: null,
  ...patch,
});
const cabinet = (
  id: string,
  w: number,
  placement: NonNullable<MeasurementItem["placement"]>,
): MeasurementItem => ({
  id,
  label: "Szafka dolna",
  valueMm: 820,
  dimensions: { heightMm: 820, widthMm: w, depthMm: 560 },
  interior: { plinthMm: 100, columns: [{ widthMm: null, shelves: 0, rods: 0, drawers: 3 }] },
  placement,
});

function sceneOf(patch: Partial<RoomLayout> = {}, items: MeasurementItem[] = []) {
  const layout: RoomLayout = { ...createLayout("U", [3000, 3600, 3000]), heightMm: 2600, ...patch };
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  project.measurements = items;
  return { layout, scene: buildLayoutScene(layout, placeFurniture(project, layout)) };
}
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));

describe("3D scene of the whole kitchen", () => {
  it("cuts real openings into the walls and adds sills", () => {
    const { scene } = sceneOf({
      openings: [
        opening({}),
        opening({
          id: "d",
          kind: "door",
          wallId: "A",
          alongMm: 300,
          widthMm: 900,
          heightMm: 2050,
          bottomMm: 0,
          sill: null,
        }),
      ],
    });
    const pieces = (id: string) =>
      scene.prisms.filter((p) => p.material === "wall" && p.group === id);
    // Drzwi: lewo, nad drzwiami, prawo. Okno: lewo, pod, nad, prawo. Ściana C bez otworów.
    expect([pieces("A").length, pieces("B").length, pieces("C").length]).toEqual([3, 4, 1]);
    const above = pieces("A").find((p) => p.profile[0]![0] === 300)!;
    expect(above.profile[0]![1]).toBe(2050);
    expect(scene.prisms.filter((p) => p.material === "counter")).toHaveLength(1);
  });

  it("follows a sloped ceiling with the wall top", () => {
    const { scene } = sceneOf({ ceilingSlope: { wallId: "B", lowHeightMm: 1300, widthMm: 900 } });
    const b = scene.prisms.find((p) => p.group === "B")!;
    expect(Math.max(...b.profile.map(([, y]) => y))).toBe(1300);
    const a = scene.prisms.find((p) => p.group === "A")!;
    expect(a.profile.map(([, y]) => y)).toContain(1300);
  });

  it("puts cabinets against the wall with the front facing the room", () => {
    const { layout, scene } = sceneOf({}, [cabinet("b1", 900, { wallId: "B", alongMm: 600 })]);
    const b = wallSegments(layout)[1]!;
    const front = scene.prisms.find((p) => p.group === "b1" && p.material === "front")!;
    // Lewy dolny róg korpusu przy licu frontu: 600 mm od lewego końca ściany B, 560 mm od ściany.
    const corner = wallPoint(b, 600, 560);
    near(toWorld(front.frame, 0, 0, 0), [corner[0] / 1000, 0, -corner[1] / 1000]);
    // Lokalne z (w głąb korpusu) prowadzi do ściany.
    const back = wallPoint(b, 600, 0);
    near(toWorld(front.frame, 0, 0, 560), [back[0] / 1000, 0, -back[1] / 1000]);
    expect(scene.units.has("b1")).toBe(true);
    // Wnętrze korpusu (półki, szuflady) pominięte — zasłonięte frontami.
    expect(scene.prisms.some((p) => p.group === "b1" && p.material === "front")).toBe(true);
    expect(
      scene.prisms.filter((p) => p.group === "b1").every((p) => p.material !== "install"),
    ).toBe(true);
  });

  it("builds the island, installations and the standing point between the run and the island", () => {
    const island = { ...ISLAND_DEFAULTS, wallId: "B", alongMm: 700 };
    const { scene } = sceneOf(
      {
        island,
        installations: [
          point({}),
          point({ id: "r", kind: "riser", alongMm: 3550, diameterMm: 110 }),
          point({ id: "f", kind: "water", heightMm: null, floorFromWallMm: 1500 }),
        ],
      },
      [
        cabinet("b1", 1800, { wallId: "B", alongMm: null }),
        cabinet("i1", 900, { wallId: "island", alongMm: null, side: "kitchen" }),
      ],
    );
    expect(scene.cylinders).toHaveLength(1);
    expect(scene.cylinders[0]!.to[1]).toBeCloseTo(2.6, 6);
    expect(scene.prisms.filter((p) => p.material === "install")).toHaveLength(2);
    expect(scene.targets.map((t) => t.id)).toEqual(["A", "B", "C", "island"]);
    expect(scene.units.has("i1")).toBe(true);
    // Oczy 1,7 m, między ciągiem ściany B (blat 598) a wyspą (przejście 1100).
    expect(scene.eye[1]).toBeCloseTo(EYE_HEIGHT_MM / 1000, 6);
    expect(-scene.eye[2]).toBeCloseTo((3000 - 598 - 550) / 1000, 6);
  });

  it("turns towards a target, keeps the eye on the floor and hides walls in front of the model", () => {
    const { scene } = sceneOf();
    const eye = scene.eye;
    const target = scene.targets.find((t) => t.id === "B")!.point;
    const yaw = yawTowards(eye, target);
    const forward = [-Math.sin(yaw), -Math.cos(yaw)];
    const direction = [target[0] - eye[0], target[2] - eye[2]];
    const length = Math.hypot(direction[0]!, direction[1]!);
    near(forward, [direction[0]! / length, direction[1]! / length]);

    const clamped = clampEye(scene, 100, -100);
    expect(clamped[0]).toBeLessThan(scene.floor.maxX);
    expect(clamped[2]).toBeGreaterThan(scene.floor.minZ);

    const wallB = scene.walls.find((w) => w.id === "B")!;
    expect(wallHidesView(wallB, [1.8, 2, -6])).toBe(true);
    expect(wallHidesView(wallB, [1.8, 2, 4])).toBe(false);
  });
});

describe("eye view framing", () => {
  const room = (shape: "L" | "U", lengths: number[], heightMm: number) =>
    buildLayoutScene(
      { ...createLayout(shape, lengths), heightMm },
      placeFurniture(createMeasurementProject("Pokój", "Test", "k", "furniture"), {
        ...createLayout(shape, lengths),
        heightMm,
      }),
    );

  it("backs the eye off in a tight room so every wall fits floor to ceiling", () => {
    const small = room("L", [2100, 1700], 2650);
    for (const wall of small.walls) {
      const view = eyeViewForWall(small, small.eye, wall.id)!;
      expect(view.fovDeg).toBeLessThanOrEqual(EYE_FOV_MAX_DEG);
      expect(view.fovDeg).toBeGreaterThan(EYE_FOV_MIN_DEG);
      const framing = wallFraming(small, view.eye, wall.id)!;
      expect(framing.neededFovDeg).toBeLessThanOrEqual(view.fovDeg + 0.5);
      // Oko stoi na prostej prostopadłej do ściany, na wysokości oczu.
      expect(view.eye[1]).toBeCloseTo(EYE_HEIGHT_MM / 1000, 6);
    }
  });

  it("a roomy room keeps the eye where it is", () => {
    const large = room("U", [6000, 6000, 6000], 2600);
    const view = eyeViewForWall(large, large.eye, "A")!;
    expect(view.eye).toEqual(large.eye);
    expect(view.fovDeg).toBeLessThanOrEqual(EYE_FOV_MAX_DEG);
  });

  it("a roomy room needs a narrower view than a tight one, never below the minimum", () => {
    const small = room("L", [2100, 1700], 2650);
    const large = room("U", [3000, 3600, 3000], 2600);
    expect(eyeFovDeg(large, large.eye)).toBeLessThanOrEqual(eyeFovDeg(small, small.eye));
    expect(eyeFovDeg(large, large.eye)).toBeGreaterThanOrEqual(EYE_FOV_MIN_DEG);
  });

  it("tilts the camera to centre the wall between floor and ceiling", () => {
    const small = room("L", [2100, 1700], 2650);
    const framing = wallFraming(small, small.eye, "A")!;
    // Oczy 1,7 m przy suficie 2,65 m: więcej podłogi niż sufitu, więc kamera patrzy lekko w dół.
    expect(framing.pitch).toBeLessThan(0);
    expect(wallFraming(small, small.eye, "Z")).toBeNull();
  });
});
