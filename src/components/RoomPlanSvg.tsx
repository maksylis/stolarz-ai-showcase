import type { MeasurementItem, WallSide } from "@/lib/measurements";
import { buildRoomPlan, type RoomFeature, type RoomPlan } from "@/lib/room-plan";

const NAMES: Record<RoomFeature["kind"], string> = {
  drzwi: "Drzwi",
  okno: "Okno",
  grzejnik: "Grzejnik",
  pion: "Pion",
  skos: "Skos",
  gniazdko: "Gniazdko",
};

function PlanDrawing({ plan }: { plan: RoomPlan }) {
  const length = (side: WallSide) => plan.walls.find((wall) => wall.side === side)?.lengthMm;
  const spanX = Math.max(length("tylna") ?? 0, length("przednia") ?? 0);
  const spanY = Math.max(length("lewa") ?? 0, length("prawa") ?? 0);
  // Dwie równoległe ściany bez wymiaru poprzecznego: odstęp jest tylko umowny.
  const gapX = spanX || (length("lewa") && length("prawa") ? spanY * 0.6 : 0);
  const gapY = spanY || (length("tylna") && length("przednia") ? spanX * 0.6 : 0);
  const scale = Math.min(250 / Math.max(1, gapX), 190 / Math.max(1, gapY));
  const left = 180 - (gapX * scale) / 2;
  const top = 140 - (gapY * scale) / 2;
  const right = left + gapX * scale;
  const bottom = top + gapY * scale;

  // Początek ściany, kierunek wzdłuż niej i kierunek do wnętrza.
  const frame = (side: WallSide) =>
    ({
      tylna: { x: left, y: top, ax: 1, ay: 0, ix: 0, iy: 1 },
      przednia: { x: left, y: bottom, ax: 1, ay: 0, ix: 0, iy: -1 },
      lewa: { x: left, y: top, ax: 0, ay: 1, ix: 1, iy: 0 },
      prawa: { x: right, y: top, ax: 0, ay: 1, ix: -1, iy: 0 },
    })[side];

  return (
    <svg
      viewBox="0 0 360 280"
      className="mx-auto block h-auto w-full max-w-[344px] text-foreground"
      role="img"
      aria-label={plan.isNiche ? "Rzut wnęki z góry" : "Rzut pomieszczenia z góry"}
    >
      {plan.walls.map(({ side, lengthMm }) => {
        const f = frame(side);
        const size = lengthMm * scale;
        const endX = f.x + f.ax * size;
        const endY = f.y + f.ay * size;
        const midX = (f.x + endX) / 2 - f.ix * 18;
        const midY = (f.y + endY) / 2 - f.iy * 18;
        const prefix = plan.isNiche ? (side === "tylna" ? "S " : "G ") : "";
        return (
          <g key={side} data-wall={side}>
            <line
              x1={f.x}
              y1={f.y}
              x2={endX}
              y2={endY}
              stroke="currentColor"
              strokeWidth="7"
              strokeLinecap="square"
            />
            <text
              x={midX}
              y={midY}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize="11"
              fontWeight="700"
              fill="currentColor"
              transform={f.ay ? `rotate(-89.9 ${midX} ${midY})` : undefined}
            >
              {prefix}
              {lengthMm} mm
            </text>
          </g>
        );
      })}

      {plan.features.map((feature, index) => {
        const f = frame(feature.wall);
        const wallSize = (length(feature.wall) ?? 0) * scale;
        const known = feature.widthMm !== null;
        const size = known ? Math.min(feature.widthMm! * scale, wallSize) : 12;
        // Bez podanej odległości obiekt trafia na środek ściany (położenie orientacyjne).
        const start =
          feature.offsetMm !== null
            ? Math.min(feature.offsetMm * scale, Math.max(0, wallSize - size))
            : (wallSize - size) / 2;
        const x = f.x + f.ax * start;
        const y = f.y + f.ay * start;
        const deep = feature.depthMm !== null ? feature.depthMm * scale : 9;
        // Prostokąt od ściany w głąb pomieszczenia.
        const box = (offset: number, thickness: number) => ({
          x: f.ax ? x : f.ix > 0 ? x + offset : x - offset - thickness,
          y: f.ay ? y : f.iy > 0 ? y + offset : y - offset - thickness,
          width: f.ax ? size : thickness,
          height: f.ay ? size : thickness,
        });
        const cx = x + (f.ax * size) / 2;
        const cy = y + (f.ay * size) / 2;
        // Podpis w dwóch wierszach, zawsze po wewnętrznej stronie ściany.
        const title = `${NAMES[feature.kind]}${known ? ` ${feature.widthMm}` : ""}`;
        const position =
          feature.offsetMm !== null ? `od naroż. ${feature.offsetMm}` : "poł. orient.";
        const inset = Math.max(feature.kind === "pion" ? size + 4 : deep + 4, 10) + 6;
        const half = Math.max(title.length, position.length) * 2.5;
        const anchor = f.ax ? "middle" : f.ix > 0 ? "start" : "end";
        const labelX = f.ax
          ? Math.min(Math.max(cx, left + half + 8), Math.max(left + half + 8, right - half - 8))
          : cx + f.ix * inset;
        const labelY = f.ax ? cy + f.iy * (inset + 6) + (f.iy > 0 ? 0 : -10) : cy - 3;
        return (
          <g key={`${feature.kind}-${index}`} data-feature={feature.kind}>
            {feature.kind === "okno" || feature.kind === "drzwi" ? (
              <>
                <rect {...box(-4, 8)} fill="var(--card)" />
                {feature.kind === "okno" && (
                  <rect {...box(-2, 4)} fill="none" stroke="currentColor" strokeWidth="1" />
                )}
              </>
            ) : feature.kind === "pion" ? (
              <circle
                cx={cx + f.ix * (size / 2 + 4)}
                cy={cy + f.iy * (size / 2 + 4)}
                r={Math.max(4, size / 2)}
                fill="var(--secondary)"
                stroke="currentColor"
              />
            ) : feature.kind === "gniazdko" ? (
              <circle cx={cx + f.ix * 8} cy={cy + f.iy * 8} r="4" fill="var(--primary)" />
            ) : (
              <rect
                {...box(4, deep)}
                fill="var(--secondary)"
                stroke="currentColor"
                strokeDasharray={feature.kind === "skos" ? "4 3" : undefined}
              />
            )}
            <text x={labelX} y={labelY} textAnchor={anchor} fontSize="9" fill="var(--primary)">
              <tspan x={labelX}>{title}</tspan>
              <tspan x={labelX} dy="10">
                {position}
              </tspan>
            </text>
          </g>
        );
      })}

      {plan.nicheHeightMm !== null && (
        <text x="180" y="266" textAnchor="middle" fontSize="10" fill="var(--muted-foreground)">
          Wysokość wnęki: {plan.nicheHeightMm} mm (poza rzutem)
        </text>
      )}
    </svg>
  );
}

/** Rzut z góry wyłącznie z zadeklarowanych elementów — bez szablonu pomieszczenia. */
export function RoomPlanSvg({ measurements }: { measurements: MeasurementItem[] }) {
  const plan = buildRoomPlan(measurements);
  return (
    <div className="h-full w-full overflow-y-auto bg-card px-3 py-2">
      {plan.walls.length > 0 ? (
        <PlanDrawing plan={plan} />
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">
          Brak ścian lub wnęki do narysowania. Podaj np. „ściana tylna 3000” albo „wnęka szerokość
          1440, głębokość 580”.
        </p>
      )}
      {plan.unplaced.length > 0 && (
        <div className="px-2 text-[11px] text-muted-foreground">
          <p className="font-semibold">Poza rysunkiem (brak ściany lub wymiaru):</p>
          <ul>
            {plan.unplaced.map((text) => (
              <li key={text}>• {text}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
