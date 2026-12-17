import { EditTag } from "@/components/EditTag";
import { memo, useId, type ReactNode } from "react";
import type { RoomLayout } from "@/lib/layout";
import { ceilingAlongWall, DEFAULT_ROOM_HEIGHT_MM } from "@/lib/layout-geometry";
import {
  formatSigned,
  GAS_RISER_MM,
  INSTALLATION_CODES,
  isFloorPoint,
  labelRows,
  POINT_KINDS,
  riserBox,
  unitNumberDrop,
  type Installation,
} from "@/lib/layout-items";

export const ELEVATION_VIEW = { width: 380, height: 310 };
/** Instalacje rysowane prostokątem (grzejnik, kratka, okap): za meblami, z obrysem zasłoniętej części. */
const BOX_KINDS = new Set<Installation["kind"]>(["radiator", "vent", "hood"]);
const MARGIN = { left: 30, right: 16, top: 18, bottom: 40 };

export interface ElevationTools {
  /** mm na ścianie (od lewego końca) i od podłogi → współrzędne rysunku. */
  x: (alongMm: number) => number;
  y: (heightMm: number) => number;
  scale: number;
}

/**
 * Rozwinięcie ściany (widok z przodu, ze środka pomieszczenia): okna z parapetem, drzwi,
 * instalacje z wysokościami i linia sufitu (także skośnego).
 */
export const WallElevation = memo(function WallElevation({
  layout,
  wallId,
  children,
  client = false,
  editable = false,
  units = [],
  counters = [],
}: {
  /** Blaty na ścianie (mm, góra i spód): opisy instalacji nie wchodzą na blat ani jego opis. */
  counters?: ReadonlyArray<{ fromMm: number; toMm: number; bottomMm: number; topMm: number }>;
  layout: RoomLayout;
  wallId: string;
  /** Szafki na ścianie (mm): opisy instalacji omijają ich numery i krawędzie. */
  units?: ReadonlyArray<{ fromMm: number; toMm: number; bottomMm: number; topMm: number }>;
  /** Etykiety wymiarów do poprawiania dotknięciem (tylko podgląd, nie wydruk). */
  editable?: boolean;
  /** Wersja dla klienta: bez instalacji. */
  client?: boolean;
  /** Meble na tej ścianie (kolejny etap) w tym samym układzie współrzędnych. */
  children?: (tools: ElevationTools) => ReactNode;
}) {
  const wall = layout.walls.find((item) => item.id === wallId) ?? layout.walls[0]!;
  const room = layout.heightMm ?? DEFAULT_ROOM_HEIGHT_MM;
  const scale = Math.min(
    (ELEVATION_VIEW.width - MARGIN.left - MARGIN.right) / wall.lengthMm,
    (ELEVATION_VIEW.height - MARGIN.top - MARGIN.bottom) / room,
  );
  const left =
    MARGIN.left + (ELEVATION_VIEW.width - MARGIN.left - MARGIN.right - wall.lengthMm * scale) / 2;
  const floor = ELEVATION_VIEW.height - MARGIN.bottom;
  const x = (along: number) => left + along * scale;
  const y = (height: number) => floor - height * scale;
  const ceiling = ceilingAlongWall(layout, wall.id);
  const outline = [[0, 0], [wall.lengthMm, 0], ...[...ceiling].reverse()] as Array<
    [number, number]
  >;
  // Wysokość pokoju opisana przy pełnej wysokości: gdy skos obniża lewy koniec ściany, napis
  // przy ściance kolankowej mylił (W 2400 obok 1000) — wtedy stoi przy prawym końcu.
  const lowLeft = (ceiling[0]?.[1] ?? room) < room - 1 && (ceiling.at(-1)?.[1] ?? room) >= room - 1;
  const heightX = lowLeft ? x(wall.lengthMm) + 14 : x(0) - 8;
  const openings = layout.openings.filter((item) => item.wallId === wall.id);
  const installations = client
    ? []
    : layout.installations.filter((item) => item.wallId === wall.id && !isFloorPoint(item));
  // Bliskie punkty: opisy w kolejnych rzędach nad punktem.
  const pointItems = installations.filter((item) => POINT_KINDS.has(item.kind));
  const rows = new Map(
    labelRows(
      pointItems.map((item) => item.alongMm * scale),
      34,
    ).map((row, i) => [pointItems[i]!.id, row]),
  );
  const edge = (px: number) =>
    px > ELEVATION_VIEW.width - 40 ? "end" : px < 40 ? "start" : "middle";
  // Opis obok znacznika. Punkty w tym samym miejscu (np. woda i kanalizacja na 1500 / 550):
  // jeden opis nad kropką, drugi pod nią, kolejne dalej — nic się nie styka.
  const labelDy = (item: Installation) => {
    const h = item.heightMm ?? 0;
    const cluster = pointItems
      .filter(
        (other) =>
          Math.abs(other.alongMm - item.alongMm) * scale < 34 &&
          Math.abs((other.heightMm ?? 0) - h) * scale < 12,
      )
      .sort((a, b) => (rows.get(a.id) ?? 0) - (rows.get(b.id) ?? 0));
    if (cluster.length < 2) return null;
    const k = cluster.findIndex((other) => other.id === item.id);
    return [-4, 10, -15, 21, -26, 32][k] ?? 2.5;
  };
  const pointText = (item: Installation) =>
    `${INSTALLATION_CODES[item.kind]}${item.heightMm !== null ? ` ${item.heightMm}` : ""}`;
  // Miejsce opisu punktu: strona (prawo/lewo) i przesunięcie w pionie tak, by nie wejść na numer
  // szafki, jej krawędź ani opis innego punktu (tekst 7 px, ok. 4,3 px na znak).
  const labels = new Map<string, { x: number; y: number; anchor: "start" | "end" }>();
  {
    type Box = [number, number, number, number];
    const hit = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const numberBoxes: Box[] = units.map((u) => {
      const cx = x((u.fromMm + u.toMm) / 2);
      const ty = y(u.topMm) + unitNumberDrop(u, pointItems, scale);
      return [cx - 7, ty - 7, cx + 7, ty + 1];
    });
    const edges = [
      ...units.flatMap((u) =>
        [u.fromMm, u.toMm].map((a) => ({ x: x(a), y0: y(u.topMm), y1: y(u.bottomMm) })),
      ),
      // Boki ściany: punkt przy narożniku ma opis po stronie pokoju ("Wł 1100" nie na krawędzi).
      ...[0, wall.lengthMm].map((a) => ({ x: x(a), y0: y(room), y1: y(0) })),
    ];
    // Górne krawędzie szafek: linia przez środek opisu ("Wd.600") też go psuje.
    const tops = units.map((u) => ({ y: y(u.topMm), x0: x(u.fromMm), x1: x(u.toMm) }));
    // Blat (pasek) i jego opis "blat 2200 × 598 · góra 858" nad środkiem (ok. 100 px).
    const counterBoxes: Box[] = counters.flatMap((c) => {
      const cx = x((c.fromMm + c.toMm) / 2);
      return [
        [x(c.fromMm), y(c.topMm), x(c.toMm), y(c.bottomMm)] as Box,
        [cx - 50, y(c.topMm) - 10, cx + 50, y(c.topMm)] as Box,
      ];
    });
    // Pionowy opis wysokości pokoju ("W 2650") przy lewej krawędzi ściany: opisy punktów go omijają.
    const badgeHalf = (layout.heightMm !== null ? 16 : 40) + 2;
    const taken: Box[] = [[x(0) - 18, y(room / 2) - badgeHalf, x(0) + 3, y(room / 2) + badgeHalf]];
    // Znaczniki punktów (kwadraty 6 px): opis innego punktu ich nie zasłania.
    const markers: Box[] = pointItems.map((p) => {
      const mx = x(p.alongMm);
      const my = y(p.heightMm ?? 0);
      return [mx - 3, my - 3, mx + 3, my + 3];
    });
    for (const item of [...pointItems].sort((a, b) => a.alongMm - b.alongMm)) {
      const px = x(item.alongMm);
      const py = y(item.heightMm ?? 0);
      const width = pointText(item).length * 4.3;
      const fixed = labelDy(item);
      const sides: Array<"start" | "end"> =
        edge(px) === "end" ? ["end", "start"] : ["start", "end"];
      let best: { score: number; x: number; y: number; anchor: "start" | "end"; box: Box } | null =
        null;
      for (const anchor of sides) {
        // Punkty w grupie mają swoje miejsce na pierwszym planie, ale mogą je zmienić, gdy wchodzi
        // na numer szafki, znacznik albo inny opis.
        const preferred = fixed ?? 2.5;
        const offsets = [
          preferred,
          ...[2.5, -7, 12, -16, 21, -26, 30].filter((d) => d !== preferred),
        ];
        for (const dy of offsets) {
          const tx = anchor === "start" ? px + 8 : px - 8;
          const box: Box =
            anchor === "start"
              ? [tx, py + dy - 6, tx + width, py + dy + 1]
              : [tx - width, py + dy - 6, tx, py + dy + 1];
          if (box[0] < 1 || box[2] > ELEVATION_VIEW.width - 1) continue;
          const crossed =
            edges.filter(
              (e) => e.x > box[0] + 0.5 && e.x < box[2] - 0.5 && e.y0 < box[3] && e.y1 > box[1],
            ).length +
            tops.filter(
              (t) => t.y > box[1] + 1 && t.y < box[3] - 0.5 && t.x0 < box[2] && t.x1 > box[0],
            ).length;
          const score =
            (numberBoxes.some((b) => hit(box, b)) ? 10 : 0) +
            (counterBoxes.some((b) => hit(box, b)) ? 6 : 0) +
            (taken.some((b) => hit(box, b)) ? 20 : 0) +
            (markers.some((b) => hit(box, b)) ? 8 : 0) +
            crossed * 3 +
            (anchor === sides[0] ? 0 : 0.5) +
            Math.abs(dy - preferred) * 0.05;
          if (!best || score < best.score) best = { score, x: tx, y: py + dy, anchor, box };
        }
      }
      if (!best) continue;
      taken.push(best.box);
      labels.set(item.id, { x: best.x, y: best.y, anchor: best.anchor });
    }
  }

  const openingTop = (opening: RoomLayout["openings"][number]) =>
    opening.bottomMm + (opening.heightMm ?? (opening.kind === "door" ? 2050 : 1300));
  const boxItems = installations.filter((item) => BOX_KINDS.has(item.kind));
  const itemBox = (item: Installation) => {
    const bottom = item.heightMm ?? 0;
    const size = item.sizeHeightMm ?? (item.kind === "radiator" ? 600 : 150);
    return { along: item.alongMm, width: item.widthMm ?? 400, bottom, top: bottom + size };
  };
  const clipId = `hidden-${useId().replace(/:/g, "")}`;

  return (
    <svg
      viewBox={`0 0 ${ELEVATION_VIEW.width} ${ELEVATION_VIEW.height}`}
      className="block h-full w-full text-foreground"
      role="img"
      aria-label={`Ściana ${wall.id} z przodu`}
    >
      <polygon
        data-wall-face={wall.id}
        points={outline.map(([a, h]) => `${x(a)},${y(h)}`).join(" ")}
        fill="var(--card)"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeDasharray={layout.heightMm === null ? "4 3" : undefined}
      />

      {/* Okna, drzwi, grzejniki, kratki, okapy: za meblami (mebel je zasłania). */}
      {openings.map((opening) => {
        const top = openingTop(opening);
        const [x0, x1] = [x(opening.alongMm), x(opening.alongMm + opening.widthMm)];
        const hingeX = opening.hinge === "left" ? x0 : x1;
        const freeX = opening.hinge === "left" ? x1 : x0;
        return (
          <g key={opening.id} data-opening-body={opening.kind}>
            <rect
              x={x0}
              y={y(top)}
              width={x1 - x0}
              height={(top - opening.bottomMm) * scale}
              fill="var(--secondary)"
              stroke="currentColor"
              strokeWidth="0.9"
              strokeDasharray={opening.heightMm !== null ? undefined : "3 2"}
            />
            {/* Strona zawiasów: linie zbiegają się przy zawiasach (rysunek architektoniczny). */}
            <path
              d={`M${freeX} ${y(top)}L${hingeX} ${(y(top) + y(opening.bottomMm)) / 2}L${freeX} ${y(opening.bottomMm)}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="0.5"
              strokeDasharray="3 2"
            />
            {opening.sill && (
              <rect
                data-sill="true"
                x={x(opening.alongMm - opening.sill.sideOverhangMm)}
                y={y(opening.sill.topMm)}
                width={(opening.widthMm + 2 * opening.sill.sideOverhangMm) * scale}
                height={Math.max(1.5, opening.sill.thicknessMm * scale)}
                fill="currentColor"
              />
            )}
          </g>
        );
      })}
      {boxItems.map((item) => {
        const box = itemBox(item);
        return (
          <rect
            key={item.id}
            data-installation-body={item.kind}
            x={x(box.along)}
            y={y(box.top)}
            width={box.width * scale}
            height={(box.top - box.bottom) * scale}
            fill={item.kind === "radiator" ? "var(--secondary)" : "none"}
            stroke="currentColor"
            strokeWidth="0.8"
            strokeDasharray={item.kind === "radiator" ? undefined : "2 2"}
          />
        );
      })}

      {children?.({ x, y, scale })}

      {/* Obrys części zasłoniętej meblem: cienka przerywana linia tylko na meblach. */}
      {units.length > 0 && (openings.length > 0 || boxItems.length > 0) && (
        <g data-hidden-outline="true">
          <clipPath id={clipId}>
            {units.map((u, i) => (
              <rect
                key={i}
                x={x(u.fromMm)}
                y={y(u.topMm)}
                width={(u.toMm - u.fromMm) * scale}
                height={(u.topMm - u.bottomMm) * scale}
              />
            ))}
          </clipPath>
          <g
            clipPath={`url(#${clipId})`}
            fill="none"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeDasharray="4 2.5"
            opacity="0.85"
          >
            {openings.map((opening) => (
              <rect
                key={opening.id}
                x={x(opening.alongMm)}
                y={y(openingTop(opening))}
                width={opening.widthMm * scale}
                height={(openingTop(opening) - opening.bottomMm) * scale}
              />
            ))}
            {boxItems.map((item) => {
              const box = itemBox(item);
              return (
                <rect
                  key={item.id}
                  x={x(box.along)}
                  y={y(box.top)}
                  width={box.width * scale}
                  height={(box.top - box.bottom) * scale}
                />
              );
            })}
          </g>
        </g>
      )}

      {openings.map((opening) => {
        const top = openingTop(opening);
        const known = opening.heightMm !== null;
        const [x0, x1] = [x(opening.alongMm), x(opening.alongMm + opening.widthMm)];
        return (
          <g key={opening.id} data-opening={opening.kind}>
            <text
              x={(x0 + x1) / 2}
              y={y(top) - 4}
              textAnchor="middle"
              fontSize="8"
              fontWeight="700"
              fill="var(--primary)"
            >
              {opening.kind === "window" ? "Okno" : "Drzwi"} {opening.widthMm}
              {known ? `×${opening.heightMm}` : ""}
            </text>
            {opening.kind === "window" && (
              <text
                // W oknie, przy dolnej krawędzi: pod oknem często stoi blat ze swoim opisem.
                x={(x0 + x1) / 2}
                y={y(opening.bottomMm) - 4}
                textAnchor="middle"
                fontSize="7"
                fill="var(--muted-foreground)"
              >
                {opening.sill ? `parapet ${opening.sill.topMm}` : `dół ${opening.bottomMm}`}
              </text>
            )}
          </g>
        );
      })}

      {installations.map((item) => {
        const code = item.kind === "riser" && item.gas ? "Pion gaz" : INSTALLATION_CODES[item.kind];
        const h = item.heightMm ?? 0;
        if (item.kind === "radiator" || item.kind === "vent" || item.kind === "hood") {
          const width = item.widthMm ?? 400;
          const size = item.sizeHeightMm ?? (item.kind === "radiator" ? 600 : 150);
          return (
            <g key={item.id} data-installation={item.kind}>
              <text
                // Grzejnik: opis w środku. Kratka i okap są małe — opis nad ramką, nie na niej.
                x={x(item.alongMm + width / 2)}
                y={item.kind === "radiator" ? y(h + size / 2) + 3 : y(h + size) - 3}
                textAnchor="middle"
                fontSize="7"
                fill="currentColor"
                stroke="var(--card)"
                strokeWidth="2"
                paintOrder="stroke"
                strokeLinejoin="round"
              >
                {code}
                {item.heightMm !== null
                  ? item.kind === "radiator"
                    ? ` od ${item.heightMm}`
                    : ` ${item.heightMm}`
                  : ""}
              </text>
            </g>
          );
        }
        if (item.kind === "riser") {
          const diameter = item.diameterMm ?? (item.gas ? GAS_RISER_MM : 110);
          const box = riserBox(item);
          return (
            <g key={item.id} data-installation="riser">
              <rect
                x={x(box.from)}
                y={y(room)}
                width={Math.max(2, (box.to - box.from) * scale)}
                height={room * scale}
                fill="var(--secondary)"
                stroke="currentColor"
                strokeWidth="0.6"
              />
              <text
                x={x(item.alongMm) + (edge(x(item.alongMm)) === "end" ? -4 : 4)}
                y={y(room) + 10}
                textAnchor={edge(x(item.alongMm)) === "end" ? "end" : "start"}
                fontSize="7"
                fill="currentColor"
              >
                {code} {item.widthMm !== null ? `${item.widthMm}×${box.depth}` : `Ø${diameter}`}
              </text>
            </g>
          );
        }
        if (item.kind === "pipe") {
          const end: [number, number] = [item.toAlongMm ?? item.alongMm, item.toHeightMm ?? h];
          return (
            <g key={item.id} data-installation="pipe">
              <line
                x1={x(item.alongMm)}
                y1={y(h)}
                x2={x(end[0])}
                y2={y(end[1])}
                stroke="var(--primary)"
                strokeWidth={Math.max(1.4, (item.diameterMm ?? 20) * scale)}
              />
              <text
                x={x((item.alongMm + end[0]) / 2)}
                y={y((h + end[1]) / 2) - 4}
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
        return (
          <g key={item.id} data-installation={item.kind}>
            <rect
              x={x(item.alongMm) - 3}
              y={y(h) - 3}
              width="6"
              height="6"
              fill={item.kind === "switch" ? "var(--card)" : "var(--primary)"}
              stroke="var(--primary)"
              strokeWidth="1"
            />
            <text
              // Opis obok znacznika (nie nad nim): punkty jeden nad drugim w jednej linii X
              // (woda 550, kanalizacja 450) nie zasłaniają sobie opisów; obwódka w kolorze tła
              // trzyma tekst czytelnym na krawędziach szafek (także na wydruku).
              x={labels.get(item.id)?.x ?? x(item.alongMm) + 8}
              y={labels.get(item.id)?.y ?? y(h) + 2.5}
              textAnchor={labels.get(item.id)?.anchor ?? "start"}
              fontSize="7"
              fontWeight="700"
              fill="var(--primary)"
              stroke="var(--card)"
              strokeWidth="2"
              paintOrder="stroke"
              strokeLinejoin="round"
            >
              {POINT_KINDS.has(item.kind) ? pointText(item) : code}
            </text>
          </g>
        );
      })}

      {!client &&
        layout.deviations
          .filter(
            (dev) =>
              dev.wallId === wall.id &&
              (dev.surface === "wall" || (dev.floorFromWallMm ?? 0) <= 700),
          )
          .map((dev) => {
            const h = dev.surface === "wall" ? (dev.heightMm ?? 1200) : 0;
            const labelX = x(dev.alongMm) + 5;
            const labelY = y(h) - (dev.surface === "wall" ? 4 : 8);
            return (
              <g key={dev.id} data-deviation={dev.surface}>
                {dev.surface === "wall" ? (
                  <circle
                    cx={x(dev.alongMm)}
                    cy={y(h)}
                    r="3"
                    fill="var(--card)"
                    stroke="var(--primary)"
                    strokeWidth="1.2"
                  />
                ) : (
                  <path d={`M${x(dev.alongMm)} ${y(0)}l-4 -6h8z`} fill="var(--primary)" />
                )}
                <EditTag
                  target={{ kind: "deviation", id: dev.id }}
                  editable={editable}
                  x={labelX + 13}
                  y={labelY - 2}
                  width={32}
                >
                  <text x={labelX} y={labelY} fontSize="7" fontWeight="700" fill="var(--primary)">
                    {formatSigned(dev.valueMm)} mm
                  </text>
                </EditTag>
              </g>
            );
          })}
      <g stroke="var(--primary)" fill="none" strokeWidth="0.8">
        <path
          d={`M${x(0)} ${floor + 12}H${x(wall.lengthMm)}M${x(0)} ${floor + 8}v8M${x(wall.lengthMm)} ${floor + 8}v8`}
        />
      </g>
      <EditTag
        target={{ kind: "wall", wallId: wall.id }}
        editable={editable}
        x={x(wall.lengthMm / 2)}
        y={floor + 23}
        width={130}
      >
        <text
          x={x(wall.lengthMm / 2)}
          y={floor + 26}
          textAnchor="middle"
          fontSize="10"
          fill="var(--primary)"
        >
          Ściana {wall.id} · {wall.lengthMm} mm
        </text>
      </EditTag>
      <EditTag
        target={{ kind: "room-height" }}
        editable={editable}
        x={heightX}
        y={y(room / 2) - 3}
        width={layout.heightMm !== null ? 46 : 92}
        transform={`rotate(-89.9 ${heightX} ${y(room / 2)})`}
      >
        <text
          x={heightX}
          y={y(room / 2)}
          textAnchor="middle"
          fontSize="9"
          fill={editable ? "var(--primary)" : "currentColor"}
          transform={`rotate(-89.9 ${heightX} ${y(room / 2)})`}
        >
          {layout.heightMm !== null ? `W ${layout.heightMm}` : "wysokość nie podana"}
        </text>
      </EditTag>
    </svg>
  );
});
