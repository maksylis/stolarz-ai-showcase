import { EditTag } from "@/components/EditTag";
import type { RoomLayout } from "@/lib/layout";
import { WALL_DRAW_MM, wallPoint, type Pt, type WallSegment } from "@/lib/layout-geometry";
import {
  formatSigned,
  GAS_RISER_MM,
  INSTALLATION_CODES,
  isFloorPoint,
  labelRows,
  POINT_KINDS,
  riserBox,
  type Installation,
  type Opening,
} from "@/lib/layout-items";

const points = (list: Pt[]) => list.map(([x, y]) => `${x},${y}`).join(" ");

/** Okna i drzwi na rzucie: przerwa w ścianie, szyba, parapet, skrzydło drzwi z łukiem. */
function OpeningShape({
  opening,
  wall,
  toSvg,
  scale,
  row = 0,
  shiftMm = 0,
  behind = 0,
}: {
  opening: Opening;
  wall: WallSegment;
  toSvg: (p: Pt) => Pt;
  scale: number;
  /** Rząd opisu wśród opisów instalacji tej ściany (ściana pozioma). */
  row?: number;
  /** Przesunięcie opisu wzdłuż ściany (kolumna opisów przy ścianie pionowej). */
  shiftMm?: number;
  /** Głębokość zabudowy przy środku okna: opis stoi przed nią. */
  behind?: number;
}) {
  const at = (along: number, dist: number) => toSvg(wallPoint(wall, along, dist));
  const a0 = opening.alongMm;
  const a1 = opening.alongMm + opening.widthMm;
  const gap = [at(a0, 1), at(a1, 1), at(a1, -WALL_DRAW_MM - 1), at(a0, -WALL_DRAW_MM - 1)];
  // Opis okna w tym samym układzie rzędów co opisy instalacji (przed zabudową i parapetem),
  // żeby "O 1200" nie wchodziło na "Wd 550" w osi okna.
  const label =
    opening.kind === "door"
      ? at((a0 + a1) / 2, opening.widthMm * 0.55)
      : at(
          (a0 + a1) / 2 + shiftMm,
          Math.max(opening.sill?.projectionMm ?? 0, behind) + (14 + row * LABEL_STEP) / scale,
        );
  const code = `${opening.kind === "window" ? "O" : "D"} ${opening.widthMm}`;
  return (
    <g data-opening={opening.kind}>
      <polygon points={points(gap)} fill="var(--card)" />
      {opening.kind === "window" ? (
        <>
          {[-WALL_DRAW_MM * 0.35, -WALL_DRAW_MM * 0.65].map((dist) => (
            <line
              key={dist}
              {...line(at(a0, dist), at(a1, dist))}
              stroke="currentColor"
              strokeWidth="0.7"
            />
          ))}
          {opening.sill && (
            <polygon
              data-sill="true"
              points={points([
                at(a0 - opening.sill.sideOverhangMm, 0),
                at(a1 + opening.sill.sideOverhangMm, 0),
                at(a1 + opening.sill.sideOverhangMm, opening.sill.projectionMm),
                at(a0 - opening.sill.sideOverhangMm, opening.sill.projectionMm),
              ])}
              fill="var(--secondary)"
              stroke="currentColor"
              strokeWidth="0.6"
            />
          )}
        </>
      ) : (
        <DoorSwing opening={opening} wall={wall} toSvg={toSvg} />
      )}
      <text
        x={label[0]}
        y={label[1]}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize="8"
        fontWeight="700"
        fill="var(--primary)"
      >
        {code}
        {opening.estimated ? "?" : ""}
      </text>
    </g>
  );
}

function line(a: Pt, b: Pt) {
  return { x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
}

/** Skrzydło drzwi otwarte o 90° i łuk otwierania (do pomieszczenia lub na zewnątrz). */
function DoorSwing({
  opening,
  wall,
  toSvg,
}: {
  opening: Opening;
  wall: WallSegment;
  toSvg: (p: Pt) => Pt;
}) {
  const hingeAlong = opening.hinge === "left" ? opening.alongMm : opening.alongMm + opening.widthMm;
  const freeAlong = opening.hinge === "left" ? opening.alongMm + opening.widthMm : opening.alongMm;
  const side = opening.opensInward ? 1 : -1;
  const leaf = opening.widthMm;
  const arc = Array.from({ length: 13 }, (_, i) => {
    const t = (i / 12) * (Math.PI / 2);
    const along = hingeAlong + (freeAlong - hingeAlong) * Math.cos(t);
    const dist = side * leaf * Math.sin(t) + (side < 0 ? -WALL_DRAW_MM : 0);
    return toSvg(wallPoint(wall, along, dist));
  });
  const base = side < 0 ? -WALL_DRAW_MM : 0;
  const hinge = toSvg(wallPoint(wall, hingeAlong, base));
  const open = toSvg(wallPoint(wall, hingeAlong, base + side * leaf));
  return (
    <g data-door-swing={opening.opensInward ? "in" : "out"}>
      <line {...line(hinge, open)} stroke="currentColor" strokeWidth="1.2" />
      <polyline
        points={points(arc)}
        fill="none"
        stroke="currentColor"
        strokeWidth="0.6"
        strokeDasharray="3 2"
      />
      {opening.frameMm > 0 &&
        [opening.alongMm - opening.frameMm, opening.alongMm + opening.widthMm].map((along) => (
          <polygon
            key={along}
            points={points([
              toSvg(wallPoint(wall, along, 0)),
              toSvg(wallPoint(wall, along + opening.frameMm, 0)),
              toSvg(wallPoint(wall, along + opening.frameMm, 20)),
              toSvg(wallPoint(wall, along, 20)),
            ])}
            fill="currentColor"
          />
        ))}
    </g>
  );
}

/** Odstęp między rzędami opisów instalacji. */
const LABEL_STEP = 12;
/** Minimalny odstęp opisów w kolumnie przy ścianie pionowej (jednostki rysunku). */
const LABEL_COLUMN_GAP = 16;
/** Opisy instalacji bliższe niż tyle (w osi ściany) trafiają do osobnych rzędów. */
export const LABEL_GAP_MM = 250;

/** Gdzie wzdłuż ściany stoi opis instalacji (null: opis leży wewnątrz obudowy pionu). */
const labelAlong = (item: Installation): number | null => {
  if (item.kind === "radiator" || item.kind === "vent" || item.kind === "hood")
    return item.alongMm + (item.widthMm ?? 400) / 2;
  if (item.kind === "riser") return item.widthMm !== null ? null : item.alongMm;
  if (item.kind === "pipe") return (item.alongMm + (item.toAlongMm ?? item.alongMm)) / 2;
  return item.alongMm;
};

/** Instalacje na rzucie: punkty na ścianie, w podłodze, grzejniki, piony, rury i kratki. */
function InstallationShape({
  item,
  wall,
  toSvg,
  scale,
  row = 0,
  shiftMm = 0,
  behind = 0,
}: {
  item: Installation;
  wall: WallSegment;
  toSvg: (p: Pt) => Pt;
  scale: number;
  row?: number;
  /** Ściana pionowa na rysunku: opis przesunięty wzdłuż ściany (kolumna opisów). */
  shiftMm?: number;
  /** Głębokość zabudowy w tym miejscu ściany: opis stoi przed nią. */
  behind?: number;
}) {
  const code = item.kind === "riser" && item.gas ? "Pion gaz" : INSTALLATION_CODES[item.kind];
  const at = (along: number, dist: number) => toSvg(wallPoint(wall, along, dist));
  // Kolejne rzędy opisów bliskich instalacji: co 12 jednostek rysunku.
  const step = row * LABEL_STEP;
  if (item.kind === "radiator" || item.kind === "vent" || item.kind === "hood") {
    const width = item.widthMm ?? 400;
    const depth = item.kind === "radiator" ? (item.protrudeMm ?? 100) : 40;
    const label = at(
      item.alongMm + width / 2 + shiftMm,
      Math.max(depth, behind) + (10 + step) / scale,
    );
    return (
      <g data-installation={item.kind}>
        <polygon
          points={points([
            at(item.alongMm, 0),
            at(item.alongMm + width, 0),
            at(item.alongMm + width, depth),
            at(item.alongMm, depth),
          ])}
          fill={item.kind === "radiator" ? "var(--secondary)" : "none"}
          stroke="currentColor"
          strokeWidth="0.7"
          strokeDasharray={item.kind === "radiator" ? undefined : "2 2"}
        />
        <text
          x={label[0]}
          y={label[1]}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="7"
          fill="currentColor"
        >
          {code}
        </text>
      </g>
    );
  }
  if (item.kind === "riser" && item.widthMm !== null) {
    const box = riserBox(item);
    const corners = [
      at(box.from, 0),
      at(box.to, 0),
      at(box.to, box.depth),
      at(box.from, box.depth),
    ];
    const middle = at((box.from + box.to) / 2, box.depth / 2);
    return (
      <g data-installation="riser">
        <polygon
          points={corners.map((p) => p.join(",")).join(" ")}
          fill="var(--secondary)"
          stroke="currentColor"
          strokeWidth="0.8"
        />
        <text
          x={middle[0]}
          y={middle[1]}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="7"
          fill="currentColor"
        >
          {code}
        </text>
      </g>
    );
  }
  if (item.kind === "riser") {
    const diameter = item.diameterMm ?? (item.gas ? GAS_RISER_MM : 110);
    const center = at(
      item.alongMm,
      Math.max(diameter / 2, (item.protrudeMm ?? diameter) - diameter / 2),
    );
    return (
      <g data-installation="riser">
        <circle
          cx={center[0]}
          cy={center[1]}
          r={Math.max(2.5, (diameter / 2) * scale)}
          fill="var(--secondary)"
          stroke="currentColor"
          strokeWidth="0.8"
        />
        <text
          x={center[0]}
          y={center[1] - Math.max(2.5, (diameter / 2) * scale) - 3 - step}
          textAnchor="middle"
          fontSize="7"
          fill="currentColor"
        >
          {/* Krótko ("Gaz Ø40", jak "Pion Ø110"): dłuższy opis wchodził na numer szafki obok. */}
          {item.gas ? "Gaz" : code} Ø{diameter}
        </text>
      </g>
    );
  }
  if (item.kind === "pipe") {
    const dist = item.protrudeMm ?? 30;
    const end = item.toAlongMm ?? item.alongMm;
    const [a, b] = [at(item.alongMm, dist), at(end, dist)];
    const pipeLabel = at((item.alongMm + end) / 2 + shiftMm, dist);
    return (
      <g data-installation="pipe">
        {end === item.alongMm ? (
          <circle cx={a[0]} cy={a[1]} r="2.5" fill="none" stroke="var(--primary)" strokeWidth="1" />
        ) : (
          <line {...line(a, b)} stroke="var(--primary)" strokeWidth="1.6" />
        )}
        <text
          x={pipeLabel[0]}
          y={pipeLabel[1] - 4 - step}
          textAnchor="middle"
          fontSize="7"
          fill="var(--primary)"
        >
          {code}
          {item.diameterMm ? ` Ø${item.diameterMm}` : ""}
        </text>
      </g>
    );
  }
  // Punkty: gniazdka, włączniki, przyłącza — na ścianie albo w podłodze.
  const floor = isFloorPoint(item);
  const p = at(item.alongMm, floor ? item.floorFromWallMm! : 0);
  // Kolejne rzędy opisów dalej od ściany, gdy punkty leżą blisko siebie.
  const start = floor ? item.floorFromWallMm! : 0;
  // Za szafkami: opis przed frontem, z cienką linią do punktu (nie na numerze szafki).
  const hidden = !floor && behind > 0;
  const text = `${code}${!floor && item.heightMm !== null && POINT_KINDS.has(item.kind) ? ` ${item.heightMm}` : ""}${item.estimated ? "?" : ""}`;
  // Ściana pozioma na rysunku: opis przy końcu ściany przesunięty do środka, żeby nie wchodził
  // na ścianę obok ani na linię strefy otwartej ("Wł 1100" 200 mm od narożnika).
  const [s0, s1] = [at(0, 0), at(1000, 0)];
  const horizontal = Math.abs(s1[0] - s0[0]) > Math.abs(s1[1] - s0[1]);
  const halfMm = (text.length * 4.3) / 2 / scale + 30;
  // Ściana pionowa: opis jest poziomy, więc przy końcu ściany wchodziłby na belkę ściany obok
  // (gniazdko w narożniku A-B): odsuwamy go o wysokość tekstu i grubość belki.
  const verticalMm = 16 / scale;
  const labelAlong =
    horizontal && shiftMm === 0 && wall.lengthMm > 2 * halfMm
      ? Math.min(Math.max(item.alongMm, halfMm), wall.lengthMm - halfMm)
      : !horizontal && shiftMm === 0 && wall.lengthMm > 2 * verticalMm
        ? Math.min(Math.max(item.alongMm, verticalMm), wall.lengthMm - verticalMm)
        : item.alongMm + shiftMm;
  const label = at(labelAlong, (hidden ? behind : start) + (14 + step) / scale);
  const leaderEnd = at(item.alongMm, behind + (8 + step) / scale);
  return (
    <g
      data-installation={item.kind}
      data-floor={floor ? "true" : undefined}
      data-behind={hidden ? "true" : undefined}
    >
      {shiftMm !== 0 && !hidden && (
        <line
          {...line(p, label)}
          stroke="var(--primary)"
          strokeWidth="0.5"
          strokeDasharray="2 1.5"
        />
      )}
      {hidden && (
        <line
          {...line(p, leaderEnd)}
          stroke="var(--primary)"
          strokeWidth="0.6"
          strokeDasharray="2 1.5"
        />
      )}
      <circle
        cx={p[0]}
        cy={p[1]}
        r="3"
        fill={floor ? "var(--card)" : "var(--primary)"}
        stroke="var(--primary)"
        strokeWidth="1"
      />
      <text
        x={label[0]}
        y={label[1]}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize="7"
        fontWeight="700"
        fill="var(--primary)"
      >
        {text}
      </text>
    </g>
  );
}

/** Warstwa rzutu z otworami i instalacjami. */
export function PlanItems({
  layout,
  walls,
  toSvg,
  scale,
  client = false,
  editable = false,
  behind,
}: {
  layout: RoomLayout;
  walls: WallSegment[];
  toSvg: (p: Pt) => Pt;
  scale: number;
  client?: boolean;
  editable?: boolean;
  /** Głębokość zabudowy przy ścianie w danym miejscu (opisy instalacji przed nią). */
  behind?: ((wallId: string, alongMm: number) => number) | undefined;
}) {
  const wallOf = (id: string) => walls.find((wall) => wall.id === id);
  // Rzędy opisów punktów na każdej ścianie (punkty w podłodze mają własne miejsce).
  const rows = new Map<string, number>();
  const shifts = new Map<string, number>();
  for (const wall of walls) {
    // Opisy przy ścianie: okna (O 1200) i instalacje — jeden układ rzędów, nic na siebie nie wchodzi.
    const labelled = [
      ...layout.openings
        .filter((item) => item.wallId === wall.id && item.kind === "window")
        .map((item) => ({ id: item.id, along: item.alongMm + item.widthMm / 2 })),
      ...(client ? [] : layout.installations)
        .filter(
          (item) => item.wallId === wall.id && !isFloorPoint(item) && labelAlong(item) !== null,
        )
        .map((item) => ({ id: item.id, along: labelAlong(item)! })),
    ];
    const from = toSvg(wallPoint(wall, 0, 0));
    const to = toSvg(wallPoint(wall, 1000, 0));
    if (Math.abs(to[1] - from[1]) > Math.abs(to[0] - from[0])) {
      // Ściana pionowa na rysunku (np. A po lewej, C po prawej): oś ściany to Y rysunku, a opisy
      // są poziome — układamy je w kolumnę, jeden pod drugim, co najmniej 16 jednostek od siebie.
      let last = -Infinity;
      for (const item of [...labelled].sort((a, b) => a.along - b.along)) {
        const wanted = item.along * scale;
        const placed = Math.max(wanted, last + LABEL_COLUMN_GAP);
        shifts.set(item.id, (placed - wanted) / scale);
        last = placed;
      }
      continue;
    }
    // Ściana pozioma: bliżej niż 250 mm w osi ściany — kolejny rząd (12 jednostek dalej od ściany).
    labelRows(
      labelled.map((item) => item.along * scale),
      Math.max(30, LABEL_GAP_MM * scale),
    ).forEach((row, i) => rows.set(labelled[i]!.id, row));
  }
  return (
    <g>
      {!client &&
        layout.installations.map((item) => {
          const wall = wallOf(item.wallId);
          return wall ? (
            <InstallationShape
              key={item.id}
              item={item}
              wall={wall}
              toSvg={toSvg}
              scale={scale}
              row={rows.get(item.id) ?? 0}
              shiftMm={shifts.get(item.id) ?? 0}
              behind={
                // Szeroki element (grzejnik): zabudowa przed nim gdziekolwiek na jego szerokości.
                behind
                  ? Math.max(
                      ...[0, 0.5, 1].map((t) =>
                        behind(item.wallId, item.alongMm + t * (item.widthMm ?? 0)),
                      ),
                    )
                  : 0
              }
            />
          ) : null;
        })}
      {!client &&
        layout.deviations.map((dev) => {
          const wall = wallOf(dev.wallId);
          if (!wall) return null;
          const p = toSvg(
            wallPoint(wall, dev.alongMm, dev.surface === "floor" ? (dev.floorFromWallMm ?? 0) : 0),
          );
          const label = toSvg(
            wallPoint(
              wall,
              dev.alongMm,
              (dev.surface === "floor" ? (dev.floorFromWallMm ?? 0) : 0) + 34 / scale,
            ),
          );
          return (
            <g key={dev.id} data-deviation={dev.surface}>
              {dev.surface === "floor" ? (
                <path
                  d={`M${p[0]} ${p[1] - 4}l4 4l-4 4l-4 -4z`}
                  fill="var(--card)"
                  stroke="var(--primary)"
                  strokeWidth="1"
                />
              ) : (
                <path
                  d={`M${p[0] - 3} ${p[1] - 3}l6 6M${p[0] + 3} ${p[1] - 3}l-6 6`}
                  stroke="var(--primary)"
                  strokeWidth="1.2"
                />
              )}
              <EditTag
                target={{ kind: "deviation", id: dev.id }}
                editable={editable}
                x={label[0]}
                y={label[1]}
                width={46}
              >
                <text
                  x={label[0]}
                  y={label[1]}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize="7"
                  fontWeight="700"
                  fill="var(--primary)"
                >
                  {formatSigned(dev.valueMm)}
                  {dev.surface === "wall" ? ` ↕${dev.heightMm}` : ""}
                </text>
              </EditTag>
            </g>
          );
        })}
      {layout.openings.map((opening) => {
        const wall = wallOf(opening.wallId);
        return wall ? (
          <OpeningShape
            key={opening.id}
            opening={opening}
            wall={wall}
            toSvg={toSvg}
            scale={scale}
            row={rows.get(opening.id) ?? 0}
            shiftMm={shifts.get(opening.id) ?? 0}
            behind={behind?.(opening.wallId, opening.alongMm + opening.widthMm / 2) ?? 0}
          />
        ) : null;
      })}
    </g>
  );
}
