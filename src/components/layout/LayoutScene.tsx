import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FRONT_MM } from "@/lib/construction";
import { ReleaseGl } from "@/components/three/ReleaseGl";
import {
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  ExtrudeGeometry,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Plane,
  Quaternion,
  Raycaster,
  Shape,
  SphereGeometry,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  buildLayoutScene,
  clampEye,
  wallHidesView,
  yawTowards,
  eyeFovDeg,
  eyeViewForWall,
  eyeViewOfFurniture,
  type LayoutScene as SceneData,
  type SceneMaterial,
  type ScenePrism,
  type V3,
} from "@/lib/layout-scene";
import type { LayoutData } from "./LayoutViews";

const COLORS: Record<SceneMaterial, string> = {
  // Jak w kuchni na zdjęciu: białe fronty i korpusy, dębowy blat, ciemny cokół, ciepłe ściany.
  wall: "#ebe5dc",
  carcass: "#f4f3f0",
  front: "#fbfaf8",
  counter: "#c49a6c",
  install: "#ea580c",
  accent: "#f59e0b",
  plinth: "#44403c",
  mirror: "#bfdbfe",
  handle: "#57534e",
  hob: "#1c1917",
  sink: "#a8a29e",
  steel: "#c4c8cc",
};

function prismGeometry(prism: ScenePrism): BufferGeometry {
  const shape = new Shape(prism.profile.map(([x, y]) => new Vector2(x, y)));
  const depth = Math.max(0.5, prism.z[1] - prism.z[0]);
  const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  geometry.translate(0, 0, prism.z[0]);
  const { o, x, y, z } = prism.frame;
  geometry.applyMatrix4(
    new Matrix4().set(
      x[0],
      y[0],
      z[0],
      o[0],
      x[1],
      y[1],
      z[1],
      o[1],
      x[2],
      y[2],
      z[2],
      o[2],
      0,
      0,
      0,
      1,
    ),
  );
  // Same współrzędne i normalne — mniej pamięci przy scalaniu.
  geometry.deleteAttribute("uv");
  return geometry;
}

function cylinderGeometry(from: V3, to: V3, radius: number): BufferGeometry {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const length = Math.max(0.001, a.distanceTo(b));
  const geometry = new CylinderGeometry(radius, radius, length, 10);
  geometry.applyQuaternion(
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize()),
  );
  geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  geometry.deleteAttribute("uv");
  return geometry;
}

interface Built {
  /** Jedna scalona siatka na materiał (bez ścian). */
  merged: Array<{ material: SceneMaterial; geometry: BufferGeometry; edges: BufferGeometry }>;
  /** Ściany osobno — w makiecie wygaszane te, które zasłaniają widok. */
  walls: Array<{ id: string; geometry: BufferGeometry; edges: BufferGeometry }>;
}

function build(scene: SceneData): Built {
  const groups = new Map<SceneMaterial, BufferGeometry[]>();
  const walls = new Map<string, BufferGeometry[]>();
  for (const prism of scene.prisms) {
    const geometry = prismGeometry(prism);
    if (prism.material === "wall")
      walls.set(prism.group!, [...(walls.get(prism.group!) ?? []), geometry]);
    else groups.set(prism.material, [...(groups.get(prism.material) ?? []), geometry]);
  }
  for (const cylinder of scene.cylinders) {
    groups.set(cylinder.material, [
      ...(groups.get(cylinder.material) ?? []),
      cylinderGeometry(cylinder.from, cylinder.to, cylinder.radius),
    ]);
  }
  const merge = (list: BufferGeometry[]) => {
    const geometry = mergeGeometries(list, false) ?? list[0]!;
    if (geometry !== list[0]) list.forEach((item) => item.dispose());
    return { geometry, edges: new EdgesGeometry(geometry, 25) };
  };
  return {
    merged: [...groups].map(([material, list]) => ({ material, ...merge(list) })),
    walls: [...walls].map(([id, list]) => ({ id, ...merge(list) })),
  };
}

/** Trzpienie i główki znaczników nierówności w jednej siatce. */
function markerGeometry(markers: SceneData["markers"]): BufferGeometry | null {
  if (!markers.length) return null;
  const parts = markers.flatMap((marker) => {
    const head = new SphereGeometry(0.035, 10, 8);
    head.translate(...marker.from);
    head.deleteAttribute("uv");
    return [head, cylinderGeometry(marker.from, marker.to, 0.012)];
  });
  const geometry = mergeGeometries(parts, false);
  parts.forEach((item) => item.dispose());
  return geometry;
}

/** Łuki drzwi i otwarte skrzydła na podłodze — odcinki w jednej geometrii. */
function doorSwingGeometry(swings: SceneData["doorSwings"]): BufferGeometry | null {
  if (!swings.length) return null;
  const points = swings.flatMap(({ hinge, arc }) => [
    new Vector3(...hinge),
    new Vector3(...arc[arc.length - 1]!),
    ...arc.slice(1).flatMap((p, i) => [new Vector3(...arc[i]!), new Vector3(...p)]),
  ]);
  return new BufferGeometry().setFromPoints(points);
}

/** Kropki instalacji w jednej siatce (rysowane na wierzchu, jak znaczniki nierówności). */
function installationGeometry(points: SceneData["installationPoints"]): BufferGeometry | null {
  if (!points.length) return null;
  const parts = points.map(({ at }) => {
    const dot = new SphereGeometry(0.03, 10, 8);
    dot.translate(...at);
    dot.deleteAttribute("uv");
    return dot;
  });
  const geometry = mergeGeometries(parts, false);
  parts.forEach((item) => item.dispose());
  return geometry;
}

/** Wartości przy znacznikach (np. −8 mm), rzutowane na ekran po każdej klatce. */
function MarkerLabels({
  markers,
  labels,
}: {
  markers: SceneData["markers"];
  labels: React.RefObject<Array<HTMLSpanElement | null>>;
}) {
  const vector = useMemo(() => new Vector3(), []);
  useFrame(({ camera, size }) => {
    // Etykiety liczymy przed rysowaniem klatki, więc macierze kamery trzeba odświeżyć.
    camera.updateMatrixWorld();
    markers.forEach((marker, i) => {
      const element = labels.current?.[i];
      if (!element) return;
      const inFront = vector.set(...marker.to).applyMatrix4(camera.matrixWorldInverse).z < 0;
      vector.set(...marker.to).project(camera);
      element.style.display = inFront ? "block" : "none";
      element.style.left = `${((vector.x + 1) / 2) * size.width}px`;
      element.style.top = `${((1 - vector.y) / 2) * size.height}px`;
    });
  });
  return null;
}

/** "Ze środka pokoju": przeciąganie = rozglądanie, dotknięcie podłogi = przejście, przyciski = obrót. */
/** Bliska płaszczyzna kamery "Ze środka" (m). */
const EYE_NEAR_M = 0.05;

function EyeControls({
  scene,
  look,
}: {
  scene: SceneData;
  look: { yaw: number; pitch: number; eye: V3; fov: number; tick: number; near?: number };
}) {
  const { camera, gl, invalidate, size } = useThree();
  const state = useRef({ ...look });
  // Kąt widzenia dobrany do pokoju: w ciasnym pomieszczeniu ściana musi się zmieścić od podłogi do sufitu.
  const setFov = useCallback(
    (fov: number) => {
      const perspective = camera as PerspectiveCamera;
      if (perspective.fov === fov) return;
      perspective.fov = fov;
      perspective.updateProjectionMatrix();
    },
    [camera],
  );
  // Oko w środku szafy (przycisk ściany za jej bokiem): rysujemy dopiero tuż przed ścianą.
  const setNear = useCallback(
    (near: number) => {
      const perspective = camera as PerspectiveCamera;
      if (perspective.near === near) return;
      perspective.near = near;
      perspective.updateProjectionMatrix();
    },
    [camera],
  );
  useEffect(() => {
    state.current = { ...look };
    camera.position.set(...look.eye);
    camera.rotation.set(look.pitch, look.yaw, 0, "YXZ");
    setFov(look.fov);
    setNear(look.near ?? EYE_NEAR_M);
    invalidate();
  }, [look, camera, invalidate, setFov, setNear]);
  useEffect(() => {
    const element = gl.domElement;
    let start: { x: number; y: number; moved: boolean } | null = null;
    const down = (event: PointerEvent) => {
      start = { x: event.clientX, y: event.clientY, moved: false };
      element.setPointerCapture(event.pointerId);
    };
    const move = (event: PointerEvent) => {
      if (!start) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) start.moved = true;
      if (!start.moved) return;
      state.current.yaw += dx * 0.005;
      state.current.pitch = Math.max(-1.2, Math.min(1.2, state.current.pitch + dy * 0.004));
      start.x = event.clientX;
      start.y = event.clientY;
      camera.rotation.set(state.current.pitch, state.current.yaw, 0, "YXZ");
      invalidate();
    };
    const up = (event: PointerEvent) => {
      if (start && !start.moved) {
        // Dotknięcie podłogi: przejście w to miejsce.
        const rect = element.getBoundingClientRect();
        const ndc = new Vector2(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          -((event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        const ray = new Raycaster();
        ray.setFromCamera(ndc, camera);
        const hit = ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3());
        if (hit) {
          const eye = clampEye(scene, hit.x, hit.z);
          camera.position.set(...eye);
          setFov(eyeFovDeg(scene, eye));
          setNear(EYE_NEAR_M);
          invalidate();
        }
      }
      start = null;
    };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    return () => {
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
    };
  }, [gl, camera, invalidate, scene, size, setNear]);
  return null;
}

/** Makieta: ściany po stronie kamery są wygaszane, żeby nie zasłaniały zabudowy. */
function HideWalls({
  scene,
  meshes,
}: {
  scene: SceneData;
  meshes: React.MutableRefObject<Map<string, Mesh>>;
}) {
  useFrame(({ camera }) => {
    for (const wall of scene.walls) {
      const mesh = meshes.current.get(wall.id);
      if (mesh)
        mesh.visible = !wallHidesView(wall, [
          camera.position.x,
          camera.position.y,
          camera.position.z,
        ]);
    }
  });
  return null;
}

/** Etykieta wyłącznie zaznaczonego mebla (rzutowana na ekran po każdej klatce). */
function SelectedLabel({
  point,
  label,
}: {
  point: V3 | undefined;
  label: React.RefObject<HTMLSpanElement | null>;
}) {
  const vector = useMemo(() => new Vector3(), []);
  const invalidate = useThree((state) => state.invalidate);
  // Scena rysuje na żądanie: bez tego etykieta przeskoczyłaby dopiero po dotknięciu widoku.
  useEffect(() => invalidate(), [point, invalidate]);
  useFrame(({ camera, size }) => {
    const element = label.current;
    if (!element) return;
    if (!point) {
      element.style.display = "none";
      return;
    }
    camera.updateMatrixWorld();
    // Za plecami kamery (w układzie kamery z > 0) etykiety nie pokazujemy.
    const inFront = vector.set(...point).applyMatrix4(camera.matrixWorldInverse).z < 0;
    vector.set(...point).project(camera);
    element.style.display = inFront ? "block" : "none";
    element.style.left = `${((vector.x + 1) / 2) * size.width}px`;
    element.style.top = `${((1 - vector.y) / 2) * size.height}px`;
  });
  return null;
}

/** Widok 3D całej kuchni: "ze środka pokoju" (oczy 1,7 m) albo makieta z zewnątrz. */
export default function LayoutScene({
  data,
  selectedId,
  selectedLabel,
}: {
  data: LayoutData;
  selectedId: string;
  selectedLabel: string;
}) {
  const scene = useMemo(
    () => buildLayoutScene(data.layout, data.placement, data.unitDeviations),
    [data],
  );
  const built = useMemo(() => build(scene), [scene]);
  useEffect(
    () => () => {
      for (const item of [...built.merged, ...built.walls]) {
        item.geometry.dispose();
        item.edges.dispose();
      }
    },
    [built],
  );
  const [mode, setMode] = useState<"eye" | "model">("eye");
  // Na start patrzymy na główny ciąg: ścianę odniesienia wyspy albo ścianę z największą liczbą mebli.
  const counts = new Map<string, number>();
  for (const unit of data.placement.placed)
    counts.set(unit.wallId, (counts.get(unit.wallId) ?? 0) + 1);
  const mainWall = data.layout.island?.wallId ?? [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const firstTarget =
    scene.targets.find((target) => target.id === mainWall) ??
    scene.targets[Math.min(1, scene.targets.length - 1)];
  // Meble wystające przed ścianę: ściana jest dalej niż zabudowa, a kadr liczymy od lica mebli.
  const clearance = (wallId: string) =>
    Math.max(
      0,
      ...data.placement.placed
        .filter((unit) => unit.wallId === wallId)
        .map((unit) => (unit.depthMm + FRONT_MM) / 1000),
    );
  const [look, setLook] = useState(() => {
    const view = firstTarget
      ? eyeViewForWall(scene, scene.eye, firstTarget.id, clearance(firstTarget.id))
      : null;
    const eye = view?.eye ?? scene.eye;
    return {
      eye,
      yaw: firstTarget ? yawTowards(eye, firstTarget.point) : 0,
      pitch: view?.pitch ?? -0.15,
      fov: view?.fovDeg ?? eyeFovDeg(scene, eye),
      tick: 0,
    };
  });
  const wallMeshes = useRef(new Map<string, Mesh>());
  const label = useRef<HTMLSpanElement>(null);
  const markers = useMemo(() => markerGeometry(scene.markers), [scene]);
  useEffect(() => () => markers?.dispose(), [markers]);
  const installations = useMemo(() => installationGeometry(scene.installationPoints), [scene]);
  useEffect(() => () => installations?.dispose(), [installations]);
  const swings = useMemo(() => doorSwingGeometry(scene.doorSwings), [scene]);
  useEffect(() => () => swings?.dispose(), [swings]);
  const markerLabels = useRef<Array<HTMLSpanElement | null>>([]);
  // Makieta: odległość i punkt patrzenia liczone też z wysokości (szafa do sufitu przy jednej
  // ścianie nie może uciec górą z kadru).
  const roomM = scene.heightMm / 1000;
  const center: V3 = [
    (scene.floor.minX + scene.floor.maxX) / 2,
    Math.max(0.9, roomM * 0.4),
    (scene.floor.minZ + scene.floor.maxZ) / 2,
  ];
  const span = Math.max(
    scene.floor.maxX - scene.floor.minX,
    scene.floor.maxZ - scene.floor.minZ,
    roomM * 1.4,
  );
  // Proporcje kadru (wąski ekran telefonu): długa ściana ma się zmieścić także w szerokości.
  const frameAspect = () => {
    const box = container.current;
    return box ? box.clientWidth / Math.max(1, box.clientHeight) : undefined;
  };
  const turnTo = (target: { id: string; point: V3 }) =>
    setLook((old) => {
      const view = eyeViewForWall(scene, old.eye, target.id, clearance(target.id), frameAspect());
      const eye = view?.eye ?? old.eye;
      return {
        eye,
        yaw: yawTowards(eye, target.point),
        pitch: view?.pitch ?? -0.15,
        fov: view?.fovDeg ?? old.fov,
        ...(view?.nearM !== undefined ? { near: view.nearM } : {}),
        tick: old.tick + 1,
      };
    });
  // "Całość": cała zabudowa w jednym ujęciu (w ciasnej garderobie oko cofa się przez otwartą stronę).
  const container = useRef<HTMLDivElement>(null);
  const hasFurniture = data.placement.placed.length > 0;
  const showAll = () =>
    setLook((old) => {
      const box = container.current;
      const aspect = box ? box.clientWidth / Math.max(1, box.clientHeight) : 1;
      const furnished = [...new Set(data.placement.placed.map((unit) => unit.wallId))];
      const view = eyeViewOfFurniture(scene, old.eye, aspect, furnished);
      if (!view) return old;
      return {
        eye: view.eye,
        yaw: view.yaw,
        pitch: view.pitch,
        fov: view.fovDeg,
        tick: old.tick + 1,
      };
    });

  // Pierwszy kadr liczony był bez proporcji ekranu (kontenera jeszcze nie było): po zamontowaniu
  // kadrujemy główną ścianę jeszcze raz, żeby długa ściana zmieściła się na wąskim telefonie.
  useEffect(() => {
    if (firstTarget) turnTo(firstTarget);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={container} className="relative h-full w-full touch-none">
      <Canvas
        key={mode}
        frameloop="demand"
        dpr={[1, 1.5]}
        camera={
          mode === "eye"
            ? { position: look.eye, fov: look.fov, near: EYE_NEAR_M, far: 60 }
            : {
                position: [center[0] + span * 0.66, span * 1.05, center[2] + span * 1.08],
                fov: 45,
                near: 0.05,
                far: 80,
              }
        }
      >
        <ReleaseGl />
        <hemisphereLight args={["#ffffff", "#b8a48c", 1.1]} />
        <ambientLight intensity={0.55} />
        <directionalLight position={[3, 6, 4]} intensity={1.5} />
        <directionalLight position={[-4, 3, -2]} intensity={0.35} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[center[0], 0, center[2]]}>
          <planeGeometry
            args={[scene.floor.maxX - scene.floor.minX, scene.floor.maxZ - scene.floor.minZ]}
          />
          <meshStandardMaterial color="#c8a982" roughness={0.85} />
        </mesh>
        {built.walls.map((wall) => (
          <group key={wall.id}>
            <mesh
              ref={(mesh) => {
                if (mesh) wallMeshes.current.set(wall.id, mesh);
              }}
              geometry={wall.geometry}
            >
              <meshStandardMaterial color={COLORS.wall} side={DoubleSide} roughness={0.95} />
            </mesh>
          </group>
        ))}
        {built.merged.map((item) => (
          <group key={item.material}>
            <mesh geometry={item.geometry}>
              <meshStandardMaterial
                color={COLORS[item.material]}
                side={DoubleSide}
                roughness={0.7}
              />
            </mesh>
            <lineSegments geometry={item.edges}>
              <lineBasicMaterial color="#3f3a36" transparent opacity={0.75} />
            </lineSegments>
          </group>
        ))}
        {mode === "eye" ? (
          <>
            <EyeControls scene={scene} look={look} />
            <HideWalls scene={scene} meshes={wallMeshes} />
          </>
        ) : (
          <>
            <OrbitControls
              makeDefault
              target={center}
              enablePan={false}
              maxPolarAngle={Math.PI / 2.05}
            />
            <HideWalls scene={scene} meshes={wallMeshes} />
          </>
        )}
        {swings && (
          <lineSegments geometry={swings}>
            <lineBasicMaterial color="#ea580c" />
          </lineSegments>
        )}
        {installations && (
          <mesh geometry={installations} renderOrder={9}>
            <meshBasicMaterial color="#ea580c" depthTest={false} />
          </mesh>
        )}
        {markers && (
          <mesh geometry={markers} renderOrder={10}>
            <meshBasicMaterial color="#dc2626" depthTest={false} />
          </mesh>
        )}
        <MarkerLabels markers={scene.markers} labels={markerLabels} />
        <SelectedLabel point={scene.units.get(selectedId)} label={label} />
      </Canvas>
      {scene.markers.map((marker, i) => (
        <span
          key={marker.id}
          ref={(element) => {
            markerLabels.current[i] = element;
          }}
          data-deviation-label
          className="pointer-events-none absolute z-[1] hidden -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-red-600 px-1 text-[10px] font-bold text-white shadow-xs"
        >
          {marker.label}
        </span>
      ))}
      {selectedLabel && (
        <span
          ref={label}
          className="pointer-events-none absolute z-[1] hidden -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-sm bg-card/85 px-1 text-[8px] font-semibold leading-[13px] text-primary shadow-xs"
          data-selected-label
        >
          {selectedLabel}
        </span>
      )}
      <div
        className="absolute inset-x-2 top-2 z-[2] flex flex-wrap gap-1"
        role="group"
        aria-label="Kamera 3D"
      >
        {(["eye", "model"] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => setMode(key)}
            className={`rounded-md border px-2 py-1 text-[11px] font-bold ${mode === key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card/90 text-foreground"}`}
          >
            {key === "eye" ? "Ze środka" : "Makieta"}
          </button>
        ))}
        {mode === "eye" &&
          scene.targets.map((target) => (
            <button
              key={target.id}
              type="button"
              onClick={() => turnTo(target)}
              className="rounded-md border border-border bg-card/90 px-2 py-1 text-[11px] font-semibold text-foreground"
            >
              {target.id === "island" ? "Wyspa" : target.id}
            </button>
          ))}
        {mode === "eye" && hasFurniture && (
          <button
            type="button"
            onClick={showAll}
            className="rounded-md border border-border bg-card/90 px-2 py-1 text-[11px] font-semibold text-foreground"
          >
            Całość
          </button>
        )}
      </div>
      {mode === "eye" && (
        <p className="pointer-events-none absolute inset-x-2 bottom-1 z-[2] text-center text-[10px] text-muted-foreground">
          Przeciągnij, by się rozejrzeć · dotknij podłogi, by tam przejść
        </p>
      )}
    </div>
  );
}
