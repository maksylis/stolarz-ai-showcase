import { getWorldSolids, visibleInElevation } from "@/lib/cabinet-geometry";
import { BOARD_MM, COUNTERTOP_MM, FRONT_MM, PLINTH_SETBACK_MM } from "@/lib/construction";
import { ISLAND_EDGE_OVERHANG_MM, type RoomLayout } from "@/lib/layout";
import { wallPoint, type Pt, type WallSegment } from "@/lib/layout-geometry";
import {
  islandCounterTop,
  islandFillers,
  islandFrame,
  islandPoint,
  islandRect,
  islandUnitRect,
  runLine,
  type IslandPlacement,
} from "@/lib/layout-island";
import type { LayoutPlacement } from "@/lib/layout-placement";
import { SolidShape } from "../furniture/FurniturePlan";
import type { UnitNumbers } from "./LayoutFurniture";

const points = (list: Pt[]) => list.map(([x, y]) => `${x},${y}`).join(" ");

/** Wyspa na rzucie: blat z występem barowym, korpusy, fronty, plecy, cokół i przejście do ciągu. */
export function PlanIsland({
  layout,
  placement,
  walls,
  toSvg,
  numbers,
}: {
  layout: RoomLayout;
  placement: LayoutPlacement;
  walls: WallSegment[];
  toSvg: (p: Pt) => Pt;
  numbers: UnitNumbers;
}) {
  const island = placement.island;
  const frame = island && islandFrame(layout, placement, island, walls);
  if (!island || !frame) return null;
  const { kitchenFront, kitchenBody, bodyEnd, counterEnd } = island.layers;
  const L = island.lengthMm;
  const poly = (list: Pt[]) => points(list.map(toSvg));
  const wall = walls.find((item) => item.id === island.island.wallId)!;
  const { alongMm, gapMm, rotationDeg } = island.island;
  const span = rotationDeg === 0 ? L : counterEnd;
  const line = runLine(placement, wall.id, alongMm, alongMm + span);
  // Wymiar przejścia nie na linii odnośnika instalacji tej ściany (np. gniazdko na środku wyspy).
  const marks = layout.installations
    .filter((item) => item.wallId === wall.id)
    .map((item) => item.alongMm);
  const middle =
    [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]
      .map((f) => alongMm + span * f)
      .find((at) => marks.every((p) => Math.abs(p - at) >= 150)) ?? alongMm + span / 2;
  const [g0, g1] = [
    toSvg(wallPoint(wall, middle, line)),
    toSvg(wallPoint(wall, middle, line + gapMm)),
  ];
  // Opis wyspy wzdłuż jej dłuższego boku: w środku blatu (bez szafek), w strefie nawisu barowego
  // albo tuż za blatem — nie wystaje poza wyspę i nie wchodzi na napisy rzutu.
  const lengthwise = L >= counterEnd;
  const unit = toSvg([1000, 0]);
  const origin = toSvg([0, 0]);
  const mmPerPx = 1000 / (Math.hypot(unit[0] - origin[0], unit[1] - origin[1]) || 1);
  const k = !island.units.length
    ? counterEnd / 2
    : counterEnd - bodyEnd >= 120
      ? (bodyEnd + counterEnd) / 2
      : counterEnd + 10 * mmPerPx;
  const labelAt = toSvg(islandPoint(frame, L / 2, k));
  const axisA = toSvg(islandPoint(frame, lengthwise ? 0 : L / 2, lengthwise ? k : 0));
  const axisB = toSvg(islandPoint(frame, lengthwise ? L : L / 2, lengthwise ? k : counterEnd));
  let labelAngle = (Math.atan2(axisB[1] - axisA[1], axisB[0] - axisA[0]) * 180) / Math.PI;
  if (labelAngle >= 90) labelAngle -= 180;
  if (labelAngle < -90) labelAngle += 180;
  return (
    <g data-island="true">
      <polygon
        data-island-counter="true"
        points={poly(islandRect(frame, 0, L, 0, counterEnd))}
        fill="var(--secondary)"
        fillOpacity="0.55"
        stroke="currentColor"
        strokeWidth="0.7"
      />
      <polygon
        points={poly(islandRect(frame, 0, L, kitchenFront, bodyEnd))}
        fill="var(--card)"
        stroke="currentColor"
        strokeWidth="0.8"
      />
      <polygon
        points={poly(islandRect(frame, 0, L, kitchenFront, kitchenBody))}
        fill="currentColor"
      />
      <polygon
        data-island-back={island.island.twoSided ? "fronts" : "board"}
        points={poly(
          islandRect(
            frame,
            0,
            L,
            bodyEnd - (island.island.twoSided ? FRONT_MM : BOARD_MM),
            bodyEnd,
          ),
        )}
        fill={island.island.twoSided ? "currentColor" : "var(--muted-foreground)"}
      />
      <polygon
        points={poly(
          islandRect(
            frame,
            PLINTH_SETBACK_MM,
            L - PLINTH_SETBACK_MM,
            kitchenBody + PLINTH_SETBACK_MM,
            bodyEnd - PLINTH_SETBACK_MM,
          ),
        )}
        fill="none"
        stroke="var(--muted-foreground)"
        strokeWidth="0.5"
        strokeDasharray="2 2"
      />
      {island.units.map((unit) => {
        const rect = islandUnitRect(frame, island, unit);
        const mid = toSvg(
          rect.reduce<Pt>((sum, p) => [sum[0] + p[0] / 4, sum[1] + p[1] / 4], [0, 0]),
        );
        return (
          <g key={unit.unit.id} data-island-unit={unit.side}>
            <polygon points={poly(rect)} fill="none" stroke="currentColor" strokeWidth="0.7" />
            <text
              x={mid[0]}
              y={mid[1]}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize="8"
              fontWeight="700"
              fill="currentColor"
            >
              {numbers.get(unit.unit.id)}
            </text>
          </g>
        );
      })}
      <g data-island-gap={gapMm} stroke="var(--primary)" strokeWidth="0.8">
        <line x1={g0[0]} y1={g0[1]} x2={g1[0]} y2={g1[1]} />
        <circle cx={g0[0]} cy={g0[1]} r="1.5" fill="var(--primary)" />
        <circle cx={g1[0]} cy={g1[1]} r="1.5" fill="var(--primary)" />
      </g>
      <text
        x={(g0[0] + g1[0]) / 2 + 4}
        y={(g0[1] + g1[1]) / 2}
        dominantBaseline="middle"
        fontSize="8"
        fontWeight="700"
        fill="var(--primary)"
      >
        {gapMm}
      </text>
      <text
        data-island-label="true"
        x={labelAt[0]}
        y={labelAt[1]}
        textAnchor="middle"
        dominantBaseline="middle"
        fontSize="8"
        fill="var(--muted-foreground)"
        stroke="var(--card)"
        strokeWidth="2"
        paintOrder="stroke"
        strokeLinejoin="round"
        transform={`rotate(${labelAngle} ${labelAt[0]} ${labelAt[1]})`}
      >
        Wyspa {L} × {Math.round(counterEnd)}
      </text>
    </g>
  );
}

const VIEW = { width: 380, height: 310 };

/** Wyspa z przodu: od kuchni (szafki kuchenne) albo od salonu (szafki lub plecy z płyty 18 mm). */
export function IslandElevation({
  placement,
  side,
  numbers,
  client = false,
}: {
  placement: IslandPlacement;
  side: "kitchen" | "salon";
  numbers: UnitNumbers;
  client?: boolean;
}) {
  const L = placement.lengthMm;
  const top = islandCounterTop(placement);
  const scale = Math.min((VIEW.width - 60) / L, (VIEW.height - 90) / (top + 150));
  const left = (VIEW.width - L * scale) / 2;
  const floor = VIEW.height - 50;
  const x = (along: number) => left + along * scale;
  const y = (height: number) => floor - height * scale;
  const units = placement.units.filter((unit) => unit.side === side);
  const solids = getWorldSolids(units.map((unit) => unit.unit)).filter(visibleInElevation);
  const finishedBack = side === "salon" && !placement.island.twoSided;
  // Dopełnienia bazy obok szafek — te same, co w bryle 3D.
  const fillers = islandFillers(placement).filter(
    (filler) => filler.side === side && filler.part === "front",
  );
  return (
    <svg
      viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
      className="block h-full w-full text-foreground"
      role="img"
      aria-label={`Wyspa od ${side === "kitchen" ? "kuchni" : "salonu"}`}
    >
      <line
        x1="10"
        x2={VIEW.width - 10}
        y1={floor}
        y2={floor}
        stroke="var(--muted-foreground)"
        strokeWidth="0.6"
      />
      {finishedBack ? (
        <g data-island-back="board">
          <rect
            x={x(0)}
            y={y(placement.bottomMm)}
            width={L * scale}
            height={(placement.bottomMm - placement.plinthMm) * scale}
            fill="var(--secondary)"
            stroke="currentColor"
            strokeWidth="1"
          />
          <rect
            x={x(PLINTH_SETBACK_MM)}
            y={y(placement.plinthMm)}
            width={(L - 2 * PLINTH_SETBACK_MM) * scale}
            height={placement.plinthMm * scale}
            fill="var(--muted-foreground)"
            fillOpacity="0.45"
          />
          <text
            x={x(L / 2)}
            y={y(placement.bottomMm / 2)}
            textAnchor="middle"
            fontSize="9"
            fill="var(--muted-foreground)"
          >
            plecy z płyty {BOARD_MM} mm
          </text>
        </g>
      ) : (
        <>
          <rect
            x={x(PLINTH_SETBACK_MM)}
            y={y(placement.plinthMm)}
            width={(L - 2 * PLINTH_SETBACK_MM) * scale}
            height={placement.plinthMm * scale}
            fill="var(--muted-foreground)"
            fillOpacity="0.45"
          />
          {fillers.map((filler) => (
            <rect
              key={filler.l0}
              data-island-filler={side}
              x={x(side === "kitchen" ? filler.l0 : L - filler.l1)}
              y={y(filler.y1)}
              width={(filler.l1 - filler.l0) * scale}
              height={(filler.y1 - filler.y0) * scale}
              fill="var(--secondary)"
              stroke="currentColor"
              strokeWidth="0.8"
            />
          ))}
          {solids.map((solid, i) => (
            <SolidShape key={i} solid={solid} originX={x(0)} floorY={y(0)} scale={scale} />
          ))}
          {units.map((unit) => (
            <g key={unit.unit.id}>
              <rect
                data-island-unit={side}
                x={x(unit.alongMm)}
                y={y(unit.topMm)}
                width={unit.widthMm * scale}
                height={unit.topMm * scale}
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
              <text
                x={x(unit.alongMm + unit.widthMm / 2)}
                y={y(unit.topMm) + 10}
                textAnchor="middle"
                fontSize="8"
                fontWeight="700"
                fill="var(--muted-foreground)"
              >
                {numbers.get(unit.unit.id)}
              </text>
            </g>
          ))}
        </>
      )}
      <rect
        data-island-counter="true"
        x={x(0)}
        y={y(top)}
        width={L * scale}
        height={COUNTERTOP_MM * scale}
        fill="var(--muted-foreground)"
        stroke="currentColor"
        strokeWidth="0.8"
      />
      <text
        x={x(L / 2)}
        y={y(top) - 4}
        textAnchor="middle"
        fontSize="7"
        fill="var(--muted-foreground)"
      >
        blat {L} × {Math.round(placement.layers.counterEnd)} · góra {top}
        {!client && placement.island.overhangMm
          ? placement.island.overhangMm > ISLAND_EDGE_OVERHANG_MM
            ? ` · występ barowy ${placement.island.overhangMm}`
            : ` · nawis ${placement.island.overhangMm}`
          : ""}
      </text>
      <path
        d={`M${x(0)} ${floor + 12}H${x(L)}M${x(0)} ${floor + 8}v8M${x(L)} ${floor + 8}v8`}
        stroke="var(--primary)"
        fill="none"
        strokeWidth="0.8"
      />
      <text x={x(L / 2)} y={floor + 26} textAnchor="middle" fontSize="10" fill="var(--primary)">
        Wyspa od {side === "kitchen" ? "kuchni" : "salonu"} · {L} mm
      </text>
    </svg>
  );
}
