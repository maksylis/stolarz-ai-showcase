import { EditTag } from "@/components/EditTag";
import { memo, type ReactNode } from "react";
import type { RoomLayout } from "@/lib/layout";
import { PlanItems } from "./PlanItems";
import {
  layoutBounds,
  openBoundary,
  WALL_DRAW_MM,
  wallPoint,
  wallSegments,
  type Pt,
  type WallSegment,
} from "@/lib/layout-geometry";

export const PLAN_VIEW = { width: 380, height: 310 };
const MARGIN = 46;

const formatDeg = (deg: number) => `${(Math.round(deg * 10) / 10).toString().replace(".", ",")}°`;

/** Przeliczenie mm rzutu na współrzędne rysunku (y w głąb pomieszczenia = w górę kartki). */
export function planTransform(
  layout: RoomLayout,
  segments = wallSegments(layout),
  extra: Pt[] = [],
) {
  const { minX, maxX, minY, maxY } = layoutBounds(segments, extra);
  const pad = WALL_DRAW_MM;
  const spanX = Math.max(1, maxX - minX + 2 * pad);
  const spanY = Math.max(1, maxY - minY + 2 * pad);
  const scale = Math.min(
    (PLAN_VIEW.width - 2 * MARGIN) / spanX,
    (PLAN_VIEW.height - 2 * MARGIN) / spanY,
  );
  const ox = (PLAN_VIEW.width - spanX * scale) / 2 + pad * scale;
  const oy = (PLAN_VIEW.height - spanY * scale) / 2 + pad * scale;
  const toSvg = ([x, y]: Pt): Pt => [ox + (x - minX) * scale, oy + (maxY - y) * scale];
  return { scale, toSvg };
}

/** Kąt napisu wzdłuż odcinka, zawsze czytelny (bez napisów do góry nogami). */
function textAngle(a: Pt, b: Pt): number {
  let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  // Dokładnie ±90° (pionowa ściana): Chrome na zwykłym ekranie dosuwa każdą literę do pikseli
  // i napis się rozjeżdża ("4200 m m"); o włos mniej rysuje go jak napis poziomy.
  if (Math.abs(Math.abs(angle) - 90) < 0.01) angle = Math.sign(angle) * 89.9;
  return angle;
}

const points = (list: Pt[]) => list.map(([x, y]) => `${x},${y}`).join(" ");

/** Rzut z góry układu ścian: grubość ścian, długości, kąty ≠ 90°, otwarta strefa i skos sufitu. */
export const LayoutPlanSvg = memo(function LayoutPlanSvg({
  layout,
  children,
  client = false,
  extent = [],
  editable = false,
  behind,
}: {
  layout: RoomLayout;
  editable?: boolean;
  /** Głębokość zabudowy przy ścianie (opisy instalacji przed nią). */
  behind?: ((wallId: string, alongMm: number) => number) | undefined;
  /** Punkty poza ścianami, które muszą się zmieścić na rysunku (np. wyspa). */
  extent?: Pt[];
  /** Wersja dla klienta: bez instalacji. */
  client?: boolean;
  /** Kolejne warstwy rzutu (otwory, instalacje, meble) w tym samym układzie współrzędnych. */
  children?: (tools: { toSvg: (p: Pt) => Pt; scale: number; walls: WallSegment[] }) => ReactNode;
}) {
  const walls = wallSegments(layout);
  const { scale, toSvg } = planTransform(layout, walls, extent);
  const open = openBoundary(layout, walls);
  const slope = layout.ceilingSlope;
  const slopeWall = slope && walls.find((wall) => wall.id === slope.wallId);

  return (
    <svg
      viewBox={`0 0 ${PLAN_VIEW.width} ${PLAN_VIEW.height}`}
      className="block h-full w-full text-foreground"
      // Obrócone napisy (ściana A pionowo): bez dopasowania liter do pikseli rozjeżdżają się
      // na zwykłym ekranie ("4200 m m"); rysowane precyzyjnie wyglądają jak poziome.
      textRendering="geometricPrecision"
      role="img"
      aria-label="Rzut układu z góry"
    >
      {open.length > 1 && (
        <g data-open="true">
          <polyline
            points={points(open.map(toSvg))}
            fill="none"
            stroke="var(--muted-foreground)"
            strokeWidth="1"
            strokeDasharray="5 4"
          />
          {(() => {
            // Napis na najdłuższym odcinku otwartej granicy, po stronie pomieszczenia.
            const pairs = open.slice(1).map((end, i) => [open[i]!, end] as const);
            const [a, b] = pairs.reduce((best, pair) =>
              Math.hypot(pair[1][0] - pair[0][0], pair[1][1] - pair[0][1]) >
              Math.hypot(best[1][0] - best[0][0], best[1][1] - best[0][1])
                ? pair
                : best,
            );
            const [sa, sb] = [toSvg(a), toSvg(b)];
            const mid: Pt = [(sa[0] + sb[0]) / 2, (sa[1] + sb[1]) / 2];
            const center = toSvg([
              walls.reduce((sum, wall) => sum + wall.start[0] + wall.end[0], 0) /
                (2 * walls.length),
              walls.reduce((sum, wall) => sum + wall.start[1] + wall.end[1], 0) /
                (2 * walls.length),
            ]);
            // Po zewnętrznej stronie linii: w środku pomieszczenia stoją wyspa i jej opisy.
            const toward = Math.hypot(center[0] - mid[0], center[1] - mid[1]) || 1;
            const at: Pt = [
              mid[0] - ((center[0] - mid[0]) / toward) * 8,
              mid[1] - ((center[1] - mid[1]) / toward) * 8,
            ];
            // Kąt na ekranie; pionowy napis czytany od dołu, jak opis ściany A.
            let angle = (Math.atan2(sb[1] - sa[1], sb[0] - sa[0]) * 180) / Math.PI;
            if (angle >= 90) angle -= 180;
            if (angle < -90) angle += 180;
            return (
              <text
                x={at[0]}
                y={at[1]}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize="8"
                fill="var(--muted-foreground)"
                transform={`rotate(${angle} ${at[0]} ${at[1]})`}
              >
                strefa otwarta
              </text>
            );
          })()}
        </g>
      )}

      {slopeWall && slope?.side && (
        // Skos wzdłuż ściany: kreska w poprzek pokoju tam, gdzie sufit zaczyna opadać, i opis
        // nad pasem skosu przy końcu ściany.
        <g data-ceiling-slope="side">
          {(() => {
            const reach = Math.min(slopeWall.lengthMm, slope.widthMm);
            const start = slope.side === "right" ? slopeWall.lengthMm - reach : reach;
            const depth = 1000;
            const [x1, y1] = toSvg(wallPoint(slopeWall, start, 0));
            const [x2, y2] = toSvg(wallPoint(slopeWall, start, depth));
            const middle = slope.side === "right" ? start + reach / 2 : reach / 2;
            const at = toSvg(wallPoint(slopeWall, middle, depth - 120));
            const angle = -textAngle(slopeWall.start, slopeWall.end);
            return (
              <>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="var(--primary)"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <text
                  x={at[0]}
                  y={at[1]}
                  textAnchor="middle"
                  fontSize="8"
                  fill="var(--primary)"
                  transform={`rotate(${angle} ${at[0]} ${at[1]})`}
                >
                  skos · do {slope.lowHeightMm}
                </text>
              </>
            );
          })()}
        </g>
      )}

      {slopeWall && slope && !slope.side && (
        <g data-ceiling-slope="true">
          <line
            {...(() => {
              const [x1, y1] = toSvg(wallPoint(slopeWall, 0, slope.widthMm));
              const [x2, y2] = toSvg(wallPoint(slopeWall, slopeWall.lengthMm, slope.widthMm));
              return { x1, y1, x2, y2 };
            })()}
            stroke="var(--primary)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          {(() => {
            // Krótka ściana skosu (wnęka 600 mm): napis wzdłuż niej przeciąłby rzut i schował się
            // pod szafą — stoi wtedy poprzecznie, za końcem ściany (za "strefą otwartą").
            const short = slopeWall.lengthMm * scale < 140;
            const at = toSvg(
              short
                ? wallPoint(slopeWall, slopeWall.lengthMm + 26 / scale, slope.widthMm / 2)
                : wallPoint(slopeWall, slopeWall.lengthMm / 2, slope.widthMm / 2),
            );
            const angle = short
              ? -textAngle(wallPoint(slopeWall, 0, 0), wallPoint(slopeWall, 0, slope.widthMm))
              : -textAngle(slopeWall.start, slopeWall.end);
            return (
              <text
                x={at[0]}
                y={at[1]}
                textAnchor="middle"
                fontSize="8"
                fill="var(--primary)"
                transform={`rotate(${angle} ${at[0]} ${at[1]})`}
              >
                skos sufitu · przy ścianie {slope.lowHeightMm}
              </text>
            );
          })()}
        </g>
      )}

      {children?.({ toSvg, scale, walls })}

      {walls.map((wall) => {
        // Ściana od lica w stronę zewnętrzną (przeciwnie do normalnej).
        const outer = (p: Pt): Pt => [
          p[0] - wall.normal[0] * WALL_DRAW_MM,
          p[1] - wall.normal[1] * WALL_DRAW_MM,
        ];
        const body = [wall.start, wall.end, outer(wall.end), outer(wall.start)].map(toSvg);
        const mid = wallPoint(wall, wall.lengthMm / 2, -WALL_DRAW_MM - 14 / scale);
        const [lx, ly] = toSvg(mid);
        return (
          <g key={wall.id} data-wall={wall.id}>
            <polygon
              points={points(body)}
              fill="var(--muted-foreground)"
              stroke="currentColor"
              strokeWidth="0.8"
            />
            <EditTag
              target={{ kind: "wall", wallId: wall.id }}
              editable={editable}
              x={lx}
              y={ly}
              width={88}
              transform={`rotate(${-textAngle(wall.start, wall.end)} ${lx} ${ly})`}
            >
              <text
                x={lx}
                y={ly}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize="10"
                fontWeight="700"
                fill={editable ? "var(--primary)" : "currentColor"}
                transform={`rotate(${-textAngle(wall.start, wall.end)} ${lx} ${ly})`}
              >
                {wall.id} · {wall.lengthMm} mm
              </text>
            </EditTag>
          </g>
        );
      })}

      <PlanItems
        layout={layout}
        walls={walls}
        toSvg={toSvg}
        scale={scale}
        client={client}
        editable={editable}
        behind={behind}
      />

      {layout.cornersDeg.map((angle, index) => {
        if (Math.abs(angle - 90) < 0.05) return null;
        const wall = walls[(index + 1) % walls.length]!;
        const previous = walls[index]!;
        // Napis w narożniku, odsunięty do wnętrza wzdłuż dwusiecznej.
        const inward: Pt = [
          previous.normal[0] + wall.normal[0],
          previous.normal[1] + wall.normal[1],
        ];
        const length = Math.hypot(inward[0], inward[1]) || 1;
        const corner = wall.start;
        const at = toSvg([
          corner[0] + (inward[0] / length) * (26 / scale),
          corner[1] + (inward[1] / length) * (26 / scale),
        ]);
        return (
          <text
            key={index}
            data-corner={`${previous.id}/${wall.id}`}
            x={at[0]}
            y={at[1]}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize="9"
            fontWeight="700"
            fill="var(--primary)"
          >
            {formatDeg(angle)}
          </text>
        );
      })}

      {(layout.heightMm !== null || editable) && (
        <EditTag
          target={{ kind: "room-height" }}
          editable={editable}
          x={PLAN_VIEW.width / 2}
          y={PLAN_VIEW.height - 11}
          width={170}
        >
          <text
            x={PLAN_VIEW.width / 2}
            y={PLAN_VIEW.height - 8}
            textAnchor="middle"
            fontSize="9"
            fill={editable ? "var(--primary)" : "var(--muted-foreground)"}
          >
            {layout.heightMm !== null
              ? `Wysokość pomieszczenia ${layout.heightMm} mm`
              : "Wysokość pomieszczenia — podaj"}
          </text>
        </EditTag>
      )}
    </svg>
  );
});
