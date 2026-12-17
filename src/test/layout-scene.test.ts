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
  eyeViewOfFurniture,
  furniturePoints,
  wallFraming,
  toWorld,
  wallHidesView,
  yawTowards,
} from "@/lib/layout-scene";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";
import { resolveRecording } from "@/lib/voice-recording";
import { PerspectiveCamera, Vector3 } from "three";
import garderoba from "./recordings/garderoba-l-pawlacz.json";
import przedpokoj from "./recordings/przedpokoj-wieszak-z-lawka.json";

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
  const room = (shape: "L" | "U" | "closed", lengths: number[], heightMm: number) =>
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
      expect(view.fovDeg).toBeGreaterThanOrEqual(EYE_FOV_MIN_DEG);
      const framing = wallFraming(small, view.eye, wall.id)!;
      expect(framing.neededFovDeg).toBeLessThanOrEqual(view.fovDeg + 0.5);
      // Oko stoi na prostej prostopadłej do ściany, na wysokości oczu.
      expect(view.eye[1]).toBeCloseTo(EYE_HEIGHT_MM / 1000, 6);
    }
  });

  it("pokój otwarty z jednej strony: oko cofa się przez otwartą stronę do zwykłego kąta (test 3.1)", () => {
    // Sypialnia 3800 × 3200 (dwie ściany): ściana A 3,8 m na ekranie telefonu z 2 m potrzebowała 105°.
    const bedroom = room("L", [3800, 3200], 2600);
    const aspect = 1.15;
    const view = eyeViewForWall(bedroom, bedroom.eye, "A", 0.618, aspect)!;
    expect(view.fovDeg).toBeLessThanOrEqual(85);
    expect(wallFraming(bedroom, view.eye, "A", 0.618, aspect)!.neededFovDeg).toBeLessThanOrEqual(
      view.fovDeg + 0.5,
    );
    // Oko na podłodze pokoju, na wprost środka ściany.
    const { floor } = bedroom;
    expect(view.eye[0]).toBeGreaterThan(floor.minX);
    expect(view.eye[0]).toBeLessThan(floor.maxX);
    expect(view.eye[2]).toBeGreaterThan(floor.minZ);
    expect(view.eye[2]).toBeLessThan(floor.maxZ);
  });

  it("przycisk A po widoku startowym (oko już stoi tam, skąd ściana mieści się w 105°) też się cofa", () => {
    const bedroom = room("L", [3800, 3200], 2600);
    const start = eyeViewForWall(bedroom, bedroom.eye, "B", 0.618)!;
    for (const from of [start.eye, bedroom.eye]) {
      const view = eyeViewForWall(bedroom, from, "A", 0.618, 1.15)!;
      expect(view.fovDeg).toBeLessThanOrEqual(85);
      expect(wallFraming(bedroom, view.eye, "A", 0.618, 1.15)!.neededFovDeg).toBeLessThanOrEqual(
        view.fovDeg + 0.5,
      );
    }
  });

  it("ciasny pokój zamknięty: dalej tylko w obrębie pokoju, poza nim najszerszy kąt jak dotąd", () => {
    const tight = room("closed", [2000, 1600, 2000, 1600], 2600);
    for (const wall of tight.walls) {
      const view = eyeViewForWall(tight, tight.eye, wall.id, 0, 1.15)!;
      const framing = wallFraming(tight, view.eye, wall.id, 0, 1.15)!;
      expect(framing.neededFovDeg).toBeLessThanOrEqual(view.fovDeg + 0.5);
      // Cofnięte dalej niż najbliżej, jak trzeba, tylko w obrębie pokoju; poza nim — kąt jak dotąd.
      const inside =
        view.eye[0] > tight.floor.minX &&
        view.eye[0] < tight.floor.maxX &&
        view.eye[2] > tight.floor.minZ &&
        view.eye[2] < tight.floor.maxZ;
      if (!inside) expect(view.fovDeg).toBe(EYE_FOV_MAX_DEG);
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

  it("'Całość' from the far corner of a tight wardrobe frames the whole fit-out", () => {
    // Garderoba z nagrania (2026-12-03): zabudowa 2100 × 550 na A, regał 1150 na B, sufit 2650.
    const entry = garderoba as unknown as {
      before: Parameters<typeof resolveRecording>[0]["current"];
    } & Omit<Parameters<typeof resolveRecording>[0], "current" | "latest">;
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    if (outcome.kind !== "save") throw new Error("nagranie nie zapisało projektu");
    const project = outcome.project;
    const scene = buildLayoutScene(project.layout!, placeFurniture(project, project.layout!));
    const aspect = 1.15;
    // Najdalszy punkt podłogi od zabudowy (dotknięcie "na końcu" pokoju).
    const points = furniturePoints(scene);
    const corners = [scene.floor.minX, scene.floor.maxX].flatMap((x) =>
      [scene.floor.minZ, scene.floor.maxZ].map((z) => clampEye(scene, x, z)),
    );
    const far = corners.sort(
      (a, b) =>
        Math.min(...points.map((p) => Math.hypot(p[0] - b[0], p[2] - b[2]))) -
        Math.min(...points.map((p) => Math.hypot(p[0] - a[0], p[2] - a[2]))),
    )[0]!;
    const view = eyeViewOfFurniture(scene, far, aspect, ["A", "B"])!;
    expect(view.fovDeg).toBeLessThanOrEqual(EYE_FOV_MAX_DEG);
    // Oko przed obiema ścianami z zabudową: widać fronty, nie plecy.
    for (const wall of scene.walls) expect(wallHidesView(wall, view.eye)).toBe(false);
    const camera = new PerspectiveCamera(view.fovDeg, aspect, 0.05, 60);
    camera.position.set(...view.eye);
    camera.rotation.set(view.pitch, view.yaw, 0, "YXZ");
    camera.updateMatrixWorld();
    for (const point of points) {
      const p = new Vector3(...point).project(camera);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1.001);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1.001);
      expect(p.z).toBeLessThan(1);
    }
  });

  it("where everything already fits, 'Całość' only turns the camera", () => {
    const project = createMeasurementProject("Kuchnia", "Test", "k", "room");
    const layout = { ...createLayout("L", [4200, 3600]), heightMm: 2600 };
    project.measurements = [0, 1, 2].map((i) => ({
      id: `c${i}`,
      label: "Szafka dolna",
      valueMm: 820,
      dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
      placement: { wallId: "A", alongMm: i * 600 },
    }));
    const scene = buildLayoutScene(layout, placeFurniture(project, layout));
    const view = eyeViewOfFurniture(scene, scene.eye, 1.15)!;
    expect(view.eye).toEqual(scene.eye);
  });

  it("tilts the camera to centre the wall between floor and ceiling", () => {
    const small = room("L", [2100, 1700], 2650);
    const framing = wallFraming(small, small.eye, "A")!;
    // Oczy 1,7 m przy suficie 2,65 m: więcej podłogi niż sufitu, więc kamera patrzy lekko w dół.
    expect(framing.pitch).toBeLessThan(0);
    expect(wallFraming(small, small.eye, "Z")).toBeNull();
  });
});

describe("wall buttons in a narrow hallway (wardrobe 600 deep in a 1200 room)", () => {
  const entry = przedpokoj as unknown as Parameters<typeof resolveRecording>[0] & {
    before: Parameters<typeof resolveRecording>[0]["current"];
  };
  const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
  if (outcome.kind !== "save") throw new Error("not saved");
  const layout = outcome.project.layout!;
  const placement = placeFurniture(outcome.project, layout);
  const scene = buildLayoutScene(layout, placement);

  it("wall B: the wardrobe of wall A does not hide the corner (the eye steps aside)", () => {
    const view = eyeViewForWall(scene, scene.eye, "B", 0, 1.15)!;
    const wardrobe = scene.unitBoxes.find((box) => box.wallId === "A" && box.max[1] > 2)!;
    // Promień do narożnika A/B pod sufitem mija szafę: oko dalej od ściany A niż prosta
    // przez narożnik i krawędź szafy.
    const corner = [0.01, 2.59, -2.39] as const;
    const t = (wardrobe.min[2] - view.eye[2]) / (corner[2] - view.eye[2]);
    const x = view.eye[0] + (corner[0] - view.eye[0]) * t;
    expect(x).toBeGreaterThan(wardrobe.max[0]);
  });

  it("wall A: room for the button bar above the wardrobe top", () => {
    const clearance = 0.618;
    const view = eyeViewForWall(scene, scene.eye, "A", clearance, 1.15)!;
    const distance = view.eye[0] - clearance;
    const up = Math.atan2(2.6 - view.eye[1], distance);
    const topOfFrame = view.pitch + (view.fovDeg * Math.PI) / 360;
    expect(topOfFrame - up).toBeGreaterThan((6 * Math.PI) / 180);
  });
});
