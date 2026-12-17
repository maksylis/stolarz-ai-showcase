import { EditTag } from "@/components/EditTag";
import { getWorldSolids, visibleInElevation } from "@/lib/cabinet-geometry";
import { COUNTERTOP_MM, FRONT_MM } from "@/lib/construction";
import { wallPoint, type Pt, type WallSegment } from "@/lib/layout-geometry";
import { unitNumberDrop, type Installation } from "@/lib/layout-items";
import { hoodStyle, unitSlope } from "@/lib/furniture";
import { counterTop, type LayoutPlacement, type PlacedUnit } from "@/lib/layout-placement";
import { SolidShape, UnitDeviation } from "../furniture/FurniturePlan";
import type { ElevationTools } from "./WallElevation";

/** Szerokość znaku opisu blatu (tekst 7 px) — do dopasowania opisu do długości odcinka. */
const COUNTER_CHAR_PX = 4.1;

/** Góra szafki w punkcie wzdłuż ściany: pod skosem niższa niż jej W max. */
const topAlong = (unit: PlacedUnit, alongMm: number) => {
  const line = unitSlope(unit.unit);
  return line ? unit.bottomMm + line.topAt(alongMm - unit.alongMm) : unit.topMm;
};

/** Obrys szafki na widoku ściany (od lewego dołu): pod skosem z ukośną górą. */
const elevationOutline = (unit: PlacedUnit): Array<[number, number]> => {
  const line = unitSlope(unit.unit);
  const [a, b] = [unit.alongMm, unit.alongMm + unit.widthMm];
  if (!line)
    return [
      [a, unit.bottomMm],
      [b, unit.bottomMm],
      [b, unit.topMm],
      [a, unit.topMm],
    ];
  const knee = unit.alongMm + line.breakXMm;
  return [
    [a, unit.bottomMm],
    [b, unit.bottomMm],
    [b, topAlong(unit, b)],
    ...(knee > a + 1 && knee < b - 1 ? [[knee, topAlong(unit, knee)] as [number, number]] : []),
    [a, topAlong(unit, a)],
  ];
};

const points = (list: Pt[]) => list.map(([x, y]) => `${x},${y}`).join(" ");

/** Numery modułów jak na liście mebli ("01", "02"…). */
export type UnitNumbers = Map<string, string>;

/** Meble z uwagą audytu: id → waga (czerwona lub bursztynowa obwódka na rysunku). */
export type UnitFlags = Map<string, "critical" | "warning">;
const flagColor = (level: "critical" | "warning") =>
  level === "critical" ? "var(--status-danger)" : "var(--status-amber)";

/** Rzut z góry: obrysy szafek (wiszące przerywaną linią), wspólne blaty i blendy narożne. */
export function PlanFurniture({
  placement,
  walls,
  toSvg,
  numbers,
  flagged,
}: {
  placement: LayoutPlacement;
  walls: WallSegment[];
  toSvg: (p: Pt) => Pt;
  numbers: UnitNumbers;
  flagged?: UnitFlags | undefined;
}) {
  const wallOf = (id: string) => walls.find((wall) => wall.id === id)!;
  const box = (wallId: string, from: number, to: number, d0: number, d1: number) => {
    const wall = wallOf(wallId);
    return points(
      [
        wallPoint(wall, from, d0),
        wallPoint(wall, to, d0),
        wallPoint(wall, to, d1),
        wallPoint(wall, from, d1),
      ].map(toSvg),
    );
  };
  const floor = placement.placed.filter((unit) => unit.level === "floor");
  const upper = placement.placed.filter((unit) => unit.level === "upper");
  return (
    <g data-plan-furniture="true">
      {floor.map((unit) => (
        <g key={unit.unit.id} data-placed={unit.unit.id}>
          <polygon
            points={box(unit.wallId, unit.alongMm, unit.alongMm + unit.widthMm, 0, unit.depthMm)}
            fill="var(--card)"
            stroke="currentColor"
            strokeWidth="0.8"
          />
          <polygon
            points={box(
              unit.wallId,
              unit.alongMm,
              unit.alongMm + unit.widthMm,
              unit.depthMm,
              unit.depthMm + FRONT_MM,
            )}
            fill="currentColor"
          />
        </g>
      ))}
      {placement.counters.map((piece, i) => (
        <g key={i} data-counter={piece.wallId}>
          <polygon
            points={box(piece.wallId, piece.fromMm, piece.toMm, 0, piece.depthMm)}
            fill="var(--secondary)"
            fillOpacity="0.55"
            stroke="currentColor"
            strokeWidth="0.6"
          />
          {piece.niches.map((niche, j) => (
            <polygon
              key={j}
              data-counter-niche="true"
              points={box(piece.wallId, niche.fromMm, niche.toMm, -niche.depthMm, 0)}
              fill="var(--secondary)"
              stroke="currentColor"
              strokeWidth="0.6"
            />
          ))}
        </g>
      ))}
      {placement.blendas.map((blenda, i) => (
        <polygon
          key={i}
          data-blenda={blenda.wallId}
          points={box(
            blenda.wallId,
            blenda.alongMm,
            blenda.alongMm + blenda.widthMm,
            blenda.distMm,
            blenda.distMm + FRONT_MM,
          )}
          fill="var(--primary)"
        />
      ))}
      {upper.map((unit) => (
        <polygon
          key={unit.unit.id}
          data-placed={unit.unit.id}
          data-upper="true"
          points={box(unit.wallId, unit.alongMm, unit.alongMm + unit.widthMm, 0, unit.depthMm)}
          fill="none"
          stroke="currentColor"
          strokeWidth="0.8"
          strokeDasharray="4 3"
        />
      ))}
      {placement.placed.map((unit) => {
        const level = flagged?.get(unit.unit.id);
        return level ? (
          <polygon
            key={`f-${unit.unit.id}`}
            data-flagged={level}
            points={box(unit.wallId, unit.alongMm, unit.alongMm + unit.widthMm, 0, unit.depthMm)}
            fill={flagColor(level)}
            fillOpacity="0.16"
            stroke={flagColor(level)}
            strokeWidth="1.6"
          />
        ) : null;
      })}
      {placement.placed.map((unit) => {
        // Wiszące jedna nad drugą (dwie półki nad biurkiem) mają w rzucie to samo miejsce: numery
        // jeden pod drugim przy pierwszej (w połowie głębokości) zamiast dwóch napisów na sobie.
        const stack = placement.placed.filter(
          (other) =>
            other.level === "upper" &&
            unit.level === "upper" &&
            other.wallId === unit.wallId &&
            other.alongMm === unit.alongMm &&
            other.widthMm === unit.widthMm,
        );
        if (stack.length > 1 && stack[0] !== unit) return null;
        const labels = stack.length > 1 ? stack.map((other) => numbers.get(other.unit.id)) : null;
        const wall = wallOf(unit.wallId);
        // Numer wiszącej przy ścianie, numer dolnej bliżej frontu — rozdzielone w głąb, więc nie
        // nachodzą na siebie także wtedy, gdy moduły wiszące mają inne szerokości niż dolne.
        const upper = unit.level === "upper";
        const [x, y] = toSvg(
          wallPoint(
            wall,
            unit.alongMm + unit.widthMm / 2,
            labels
              ? unit.depthMm / 2
              : upper
                ? // Cienki panel (lustro 22 mm): numer przed nim, w pokoju — nie na linii ściany.
                  unit.depthMm < 150
                  ? unit.depthMm + 110
                  : Math.min(unit.depthMm * 0.3, 100)
                : unit.depthMm * 0.72,
          ),
        );
        return (
          <text
            key={`n-${unit.unit.id}`}
            x={x}
            y={y}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="8"
            fontWeight="700"
            fill={unit.level === "upper" ? "var(--muted-foreground)" : "currentColor"}
          >
            {labels
              ? labels.map((number, i) => (
                  <tspan key={number} x={x} dy={i === 0 ? -4.5 * (labels.length - 1) : 9}>
                    {number}
                  </tspan>
                ))
              : numbers.get(unit.unit.id)}
          </text>
        );
      })}
    </g>
  );
}

/** Rozwinięcie ściany: meble z tych samych brył co rysunek 2D, wspólny blat i blendy. */
export function WallFurniture({
  placement,
  wallId,
  tools,
  numbers,
  client = false,
  editable = false,
  windows = [],
  points = [],
  flagged,
}: {
  placement: LayoutPlacement;
  wallId: string;
  tools: ElevationTools;
  numbers: UnitNumbers;
  client?: boolean;
  editable?: boolean;
  /** Okna tej ściany: opis blatu nie może trafić pod okno, które schodzi nisko nad blat. */
  windows?: Array<{ fromMm: number; toMm: number; bottomMm: number }>;
  /** Punkty instalacji tej ściany: numer szafki schodzi pod znacznik, który by go zasłonił. */
  points?: Installation[];
  flagged?: UnitFlags | undefined;
}) {
  const { x, y, scale } = tools;
  const units = placement.placed.filter((unit) => unit.wallId === wallId);
  /** Najszerszy fragment blatu, nad którym opis nie wchodzi pod okno. */
  const labelSpan = (fromMm: number, toMm: number, topMm: number): [number, number] => {
    const reach = topMm + 14 / scale;
    let spans: Array<[number, number]> = [[fromMm, toMm]];
    for (const win of windows) {
      if (win.bottomMm >= reach) continue;
      spans = spans.flatMap(([a, b]): Array<[number, number]> =>
        win.toMm <= a || win.fromMm >= b
          ? [[a, b]]
          : [
              ...(win.fromMm > a ? [[a, win.fromMm] as [number, number]] : []),
              ...(win.toMm < b ? [[win.toMm, b] as [number, number]] : []),
            ],
      );
    }
    return spans.reduce<[number, number]>(
      (best, s) => (s[1] - s[0] > best[1] - best[0] ? s : best),
      [0, 0],
    );
  };
  // Blat rysowany raz dla całego ciągu, nie przy każdej szafce.
  const solids = getWorldSolids(units.map((unit) => ({ ...unit.unit, countertop: false }))).filter(
    visibleInElevation,
  );
  return (
    <g data-wall-furniture={wallId}>
      {solids.map((solid, i) => (
        <SolidShape key={i} solid={solid} originX={x(0)} floorY={y(0)} scale={scale} />
      ))}
      {units.map((unit) =>
        // Biurko bez obrysu skrzynki: pod blatem jest pusto (widać boki, blat i trawers).
        // Okap kominowy: sam okap (daszek i komin), bez prostokąta szafki wokół.
        unit.unit.type === "desk" || hoodStyle(unit.unit) === "chimney" ? null : unitSlope(unit.unit) ? (
          <polygon
            key={`o-${unit.unit.id}`}
            data-placed={unit.unit.id}
            points={elevationOutline(unit)
              .map(([along, height]) => `${x(along)},${y(height)}`)
              .join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
          />
        ) : (
          <rect
            key={`o-${unit.unit.id}`}
            data-placed={unit.unit.id}
            x={x(unit.alongMm)}
            y={y(unit.topMm)}
            width={unit.widthMm * scale}
            height={(unit.topMm - unit.bottomMm) * scale}
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
          />
        ),
      )}
      {placement.counters
        .filter((piece) => piece.wallId === wallId)
        .map((piece, i) => {
          const length = Math.round(piece.toMm - piece.fromMm);
          const widthPx = length * scale;
          const [spanFrom, spanTo] = labelSpan(piece.fromMm, piece.toMm, counterTop(piece));
          const spanPx = (spanTo - spanFrom) * scale;
          // Pełny opis tylko tam, gdzie się mieści (krótkie odcinki blatu, np. przy oknie, dostają
          // krótszy albo żaden) — opisy sąsiednich odcinków nie nachodzą na siebie.
          const label = [
            `blat ${length} × ${piece.depthMm} · góra ${counterTop(piece)}`,
            `blat ${length} × ${piece.depthMm}`,
            `blat ${length}`,
          ].find((text) => text.length * COUNTER_CHAR_PX <= spanPx - 3);
          return (
            <g key={`c-${i}`} data-counter={wallId}>
              <rect
                x={x(piece.fromMm)}
                y={y(counterTop(piece))}
                width={widthPx}
                height={COUNTERTOP_MM * scale}
                fill="var(--muted-foreground)"
                stroke="currentColor"
                strokeWidth="0.8"
              />
              {label && (
                <text
                  x={x((spanFrom + spanTo) / 2)}
                  y={y(counterTop(piece)) - 3}
                  textAnchor="middle"
                  fontSize="7"
                  fill="var(--muted-foreground)"
                >
                  {label}
                </text>
              )}
            </g>
          );
        })}
      {placement.blendas
        .filter((blenda) => blenda.wallId === wallId)
        .map((blenda, i) => (
          <rect
            key={`b-${i}`}
            data-blenda={wallId}
            x={x(blenda.alongMm)}
            y={y(blenda.topMm)}
            width={blenda.widthMm * scale}
            height={(blenda.topMm - blenda.bottomMm) * scale}
            fill="var(--primary)"
            fillOpacity="0.5"
            stroke="var(--primary)"
            strokeWidth="0.6"
          />
        ))}
      {!client &&
        units.flatMap((unit) =>
          (unit.unit.deviations ?? []).map((dev, i) => {
            const px = x(unit.alongMm + dev.alongMm);
            const py = y(dev.surface === "wall" ? unit.bottomMm + (dev.heightMm ?? 1200) : 0);
            return (
              <EditTag
                key={`d-${unit.unit.id}-${i}`}
                target={{ kind: "item-deviation", id: unit.unit.id, index: i }}
                editable={editable}
                x={px + 16}
                y={py - 6}
                width={34}
              >
                <UnitDeviation x={px} y={py} dev={dev} />
              </EditTag>
            );
          }),
        )}
      {units.map((unit) => {
        const level = flagged?.get(unit.unit.id);
        return level ? (
          <rect
            key={`f-${unit.unit.id}`}
            data-flagged={level}
            x={x(unit.alongMm)}
            y={y(unit.topMm)}
            width={unit.widthMm * scale}
            height={(unit.topMm - unit.bottomMm) * scale}
            fill={flagColor(level)}
            fillOpacity="0.12"
            stroke={flagColor(level)}
            strokeWidth="2"
          />
        ) : null;
      })}
      {units.map((unit) => (
        <text
          key={`n-${unit.unit.id}`}
          x={x(unit.alongMm + unit.widthMm / 2)}
          y={
            // Pod skosem: od niższego brzegu napisu (ok. 12 px w każdą stronę), by nie dotykał linii.
            y(
              Math.min(
                topAlong(unit, unit.alongMm + unit.widthMm / 2 - 12 / scale),
                topAlong(unit, unit.alongMm + unit.widthMm / 2 + 12 / scale),
              ),
            ) +
            unitNumberDrop(
              {
                fromMm: unit.alongMm,
                toMm: unit.alongMm + unit.widthMm,
                topMm: topAlong(unit, unit.alongMm + unit.widthMm / 2),
                bottomMm: unit.bottomMm,
              },
              points,
              scale,
            )
          }
          textAnchor="middle"
          fontSize="8"
          fontWeight="700"
          fill="var(--muted-foreground)"
        >
          {numbers.get(unit.unit.id)}
        </text>
      ))}
    </g>
  );
}
