import { memo } from 'react';
import type { CabinetUnit } from '@/lib/furniture';
import { getDrawerGroups, getInteriorLayout, getShelfClearances, plinthHeight, unitSlope } from '@/lib/furniture';
import { cabinetBounds, getWorldSolids, unitOutline, visibleInElevation, type Point, type Solid } from '@/lib/cabinet-geometry';
import { formatAngle } from '@/lib/slope';
import { formatSigned } from '@/lib/layout-items';
import type { ItemDeviation } from '@/lib/measurements';
import { COUNTERTOP_MM } from '@/lib/construction';

/** Płyty korpusu i półki: pełna płyta 18 mm z podwójną linią ciągłą (przerywany jest tylko drążek). */
const BOARDS = new Set(['side', 'bottom', 'top', 'divider', 'shelf']);
const BOARD_LINE = { fill: 'var(--secondary)', stroke: 'currentColor', strokeWidth: .6 };
/** Najmniejsza grubość płyty na rysunku, żeby obie linie były widoczne (data-mm bez zmian). */
const MIN_DRAWN = 2.6;

/** Element bryły w widoku z przodu; data-mm = x0 y0 x1 y1 w mm (test spójności widoków). */
export function SolidShape({ solid, originX, floorY, scale }: { solid: Solid; originX: number; floorY: number; scale: number }) {
  // SVG rośnie w dół: y od podłogi odejmujemy od jej położenia.
  const left = originX + solid.x[0] * scale;
  const top = floorY - solid.y[1] * scale;
  const width = (solid.x[1] - solid.x[0]) * scale;
  const height = (solid.y[1] - solid.y[0]) * scale;
  const middle = top + height / 2;
  const mm = `${solid.x[0]} ${solid.y[0]} ${solid.x[1]} ${solid.y[1]}`;
  if (solid.profile) {
    // Element docięty pod skos: ten sam wielokąt co w 3D i izometrii.
    const points = solid.profile.map(([px, py]) => `${originX + px * scale},${floorY - py * scale}`).join(' ');
    return <polygon data-part={solid.type} data-mm={mm} data-profile={solid.profile.length} points={points} {...BOARD_LINE} />;
  }
  if (solid.type === 'rod') return <g data-part="rod" data-mm={mm} stroke="var(--primary)" fill="none">
    <line x1={left} x2={left + width} y1={middle} y2={middle} strokeWidth="1.4" strokeDasharray="5 3" />
    <circle cx={left + width / 2} cy={middle} r="3.5" strokeWidth="1.2" fill="var(--card)" />
  </g>;
  if (solid.type === 'drawer') return <g data-part="drawer" data-mm={mm}>
    <rect x={left + .5} y={top + .5} width={Math.max(1, width - 1)} height={Math.max(1, height - 1)} fill="var(--secondary)" stroke="currentColor" strokeWidth=".8" />
    <path d={`M${left + width * .38} ${middle}h${width * .24}`} stroke="currentColor" strokeWidth="1.6" />
  </g>;
  // Trawers biurka stoi z tyłu, przy ścianie: linia przerywana (nie płyta przed nogami).
  if (solid.type === 'rail') return <rect data-part="rail" data-mm={mm} x={left} y={top} width={width} height={Math.max(1, height)} fill="none" stroke="currentColor" strokeWidth=".6" strokeDasharray="4 3" />;
  // Lustro: jasna tafla z dwiema kreskami odblasku; płyta pod nim jest schowana za szkłem.
  if (solid.type === 'panel') return null;
  if (solid.type === 'mirror') return <g data-part="mirror" data-mm={mm}>
    <rect x={left} y={top} width={width} height={Math.max(1, height)} fill="#dbeafe" stroke="currentColor" strokeWidth=".8" />
    <path d={`M${left + width * .2} ${top + height * .35}l${width * .25} ${-height * .2}M${left + width * .2} ${top + height * .5}l${width * .4} ${-height * .32}`} stroke="#93c5fd" strokeWidth="1.2" fill="none" />
  </g>;
  // Okap: stal (jasnoszary) z obrysem — urządzenie, nie płyta.
  if (solid.type === 'hood') return <rect data-part="hood" data-mm={mm} x={left} y={top} width={width} height={Math.max(1, height)} fill="#d4d8dc" stroke="currentColor" strokeWidth=".8" />;
  if (solid.type === 'countertop') return <rect data-part="countertop" data-mm={mm} x={left} y={top} width={width} height={height} fill="var(--muted-foreground)" stroke="currentColor" strokeWidth=".8" />;
  if (BOARDS.has(solid.type)) {
    const drawnWidth = Math.max(MIN_DRAWN, width);
    const drawnHeight = Math.max(MIN_DRAWN, height);
    return <rect data-part={solid.type} data-mm={mm} x={left - (drawnWidth - width) / 2} y={top - (drawnHeight - height) / 2} width={drawnWidth} height={drawnHeight} {...BOARD_LINE} />;
  }
  return <rect data-part={solid.type} data-mm={mm} x={left} y={top} width={width} height={Math.max(1, height)} fill="var(--muted-foreground)" fillOpacity={solid.type === 'plinth' ? .45 : .8} />;
}

/** Szafa pod skosem: W_max po wysokiej stronie, W_min po niskiej, kąt i długość wzdłuż skosu. */
function SlopeLabels({ x, floor, w, scale, slope }: { x: number; floor: number; w: number; scale: number; slope: NonNullable<ReturnType<typeof unitSlope>> }) {
  const right = slope.side === 'right';
  const side = (high: boolean) => (high === right ? x - 7 : x + w + 7);
  const vertical = (px: number, height: number, label: string, kind: string) => (
    <text data-label={kind} x={px} y={floor - height * scale / 2} textAnchor="middle" fontSize="9" transform={`rotate(-89.9 ${px} ${floor - height * scale / 2})`} fill="currentColor">{label}</text>
  );
  const from: Point = [x + slope.breakXMm * scale, floor - slope.highMm * scale];
  const to: Point = [right ? x + w : x, floor - slope.lowMm * scale];
  let angle = Math.atan2(to[1] - from[1], to[0] - from[0]) * 180 / Math.PI;
  if (Math.abs(angle) > 90) angle -= Math.sign(angle) * 180;
  const normal = (angle - 90) * Math.PI / 180;
  const at: Point = [(from[0] + to[0]) / 2 + Math.cos(normal) * 6, (from[1] + to[1]) / 2 + Math.sin(normal) * 6];
  return <>
    {vertical(side(true), slope.highMm, `W max ${slope.highMm}`, 'slope-high')}
    {vertical(side(false), slope.lowMm, `W min ${slope.lowMm}`, 'slope-low')}
    <text data-label="slope" x={at[0]} y={at[1]} textAnchor="middle" fontSize="8" fontWeight="700" fill="var(--primary)" stroke="var(--card)" strokeWidth="2.5" paintOrder="stroke" transform={`rotate(${angle} ${at[0]} ${at[1]})`}>α {formatAngle(slope.angleDeg)} · skos {Math.round(slope.lengthMm)}</text>
  </>;
}

/** client = widok poglądowy bez wymiarów produkcyjnych. */
/** numbers: numery z listy mebli (np. meble bez przypisania to wycinek — 04, nie 01). */
export const FurniturePlan = memo(function FurniturePlan({ units, top = false, client = false, numbers }: { units: CabinetUnit[]; top?: boolean; client?: boolean; numbers?: ReadonlyMap<string, string> | undefined }) {
  const bounds = cabinetBounds(units);
  const scale = Math.min(290 / bounds.widthMm, 210 / (top ? bounds.depthMm : bounds.heightMm));
  const shown = units.filter(u => !top || u.kind !== 'upper');
  // Wyśrodkowanie całości: po lewej dochodzi pionowy opis wymiaru (SIDE).
  const SIDE = 18;
  const drawingWidth = Math.max(0, ...shown.map(u => u.xMm + u.dimensions.widthMm)) * scale;
  const originX = (380 - drawingWidth - SIDE) / 2 + SIDE;
  const FLOOR_Y = 258;
  const solids = top ? [] : getWorldSolids(units).filter(visibleInElevation);
  return <svg viewBox="0 0 380 310" className="block h-full w-full text-foreground" role="img" aria-label={top ? 'Rzut modułów z góry' : 'Widok mebla z wymiarami'}>
    <defs><pattern id="cad-grid" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M16 0H0V16" fill="none" stroke="var(--border)" strokeWidth=".4" /></pattern></defs>
    <rect width="380" height="310" fill="url(#cad-grid)" />
    {shown.map((u, i) => {
      const w = u.dimensions.widthMm * scale;
      const h = (top ? u.dimensions.depthMm : u.dimensions.heightMm) * scale;
      const x = originX + u.xMm * scale;
      const y = top ? 70 : FLOOR_Y - (u.yMm + u.dimensions.heightMm) * scale;
      const unitIndex = units.indexOf(u);
      const slope = top ? null : unitSlope(u);
      const number = numbers?.get(u.id) ?? String(i + 1).padStart(2, '0');
      const toSvg = ([px, py]: Point) => `${x + px * scale},${y + h - py * scale}`;
      return <g key={u.id}>
        {/* Biurko: bez obrysu skrzynki — pod blatem jest pusto (widać boki, blat i trawers). */}
        {!top && u.type === 'desk' ? null : slope
          ? <polygon data-label="outline" points={unitOutline(u).map(toSvg).join(' ')} fill="var(--card)" stroke="currentColor" strokeWidth="1.2" />
          : <rect x={x} y={y} width={w} height={h} fill={top ? 'var(--secondary)' : 'var(--card)'} stroke="currentColor" strokeWidth="1.2" />}
        {!top && <>
          {solids.filter(solid => solid.unitIndex === unitIndex).map((solid, j) => <SolidShape key={j} solid={solid} originX={originX} floorY={FLOOR_Y} scale={scale} />)}
          {!client && (u.deviations ?? []).map((dev, j) => <UnitDeviation key={`dev-${j}`} x={x + dev.alongMm * scale} y={y + h - (dev.surface === 'wall' ? (dev.heightMm ?? 1200) : 0) * scale} dev={dev} />)}
          {!client && plinthHeight(u) > 0 && <text data-label="plinth" x={x+w/2} y={y+h-2} textAnchor="middle" fontSize={w < 60 ? 5 : 8} fontWeight="700" fill="currentColor" stroke="var(--card)" strokeWidth="2.5" paintOrder="stroke">Cokół {plinthHeight(u)}{w < 60 ? '' : ' mm'}</text>}
          {!client && getShelfClearances(u).map((gap, j) => {
            // Wysokość w świetle przy lewej krawędzi sekcji; pomijana, gdy nie ma na nią miejsca.
            const px = x + gap.xMm * scale + 5;
            const from = y + h - gap.fromMm * scale;
            const to = y + h - gap.toMm * scale;
            if (from - to < 9) return null;
            return <g key={`gap-${j}`} data-label="clearance">
              <path d={`M${px} ${from - 1}V${to + 1}m-2 0h4M${px - 2} ${from - 1}h4`} stroke="var(--muted-foreground)" strokeWidth=".6" fill="none" />
              <text x={px + 4} y={(from + to) / 2 + 2.5} fontSize="7" fill="var(--muted-foreground)">{gap.clearMm}</text>
            </g>;
          })}
          {!client && getInteriorLayout(u).filter(part => part.shelf?.fixed).map((part, j) => {
            // Znacznik trasowania (spód półki od podłogi) przy prawej krawędzi, inny niż prześwity.
            const px = x + (part.xMm + part.widthMm) * scale - 2;
            const py = y + h - part.yMm * scale;
            return <g key={`floor-${j}`} data-label="floor-height">
              <path d={`M${px} ${py}l-4 4h4z`} fill="var(--primary)" />
              <text x={px - 5} y={py + 7} textAnchor="end" fontSize="7" fontWeight="700" fill="var(--primary)" stroke="var(--card)" strokeWidth="2" paintOrder="stroke">H {Math.round(part.yMm)}</text>
            </g>;
          })}
          {!client && getInteriorLayout(u).filter(part => part.rod?.fixed).map((part, j) => {
            // Znacznik osi drążka od podłogi.
            const px = x + (part.xMm + part.widthMm) * scale - 3;
            const py = y + h - (part.yMm + part.heightMm / 2) * scale;
            return <text key={`rod-${j}`} data-label="rod-height" x={px} y={py - 3} textAnchor="end" fontSize="7" fontWeight="700" fill="var(--primary)" stroke="var(--card)" strokeWidth="2" paintOrder="stroke">H {Math.round(part.yMm + part.heightMm / 2)}</text>;
          })}
          {!client && getDrawerGroups(u).map(group => {
            // Etykieta nad stosem szuflad; pełny opis jest też pod rysunkiem.
            const width = group.widthMm * scale;
            const cx = x + (group.xMm + group.widthMm / 2) * scale;
            const stackTop = y + h - group.topMm * scale;
            // Dwa wiersze, każdy mieszczący się w swojej sekcji (bez najeżdżania na przegrodę).
            const lines = [`${group.count}× ${group.heightText}×${group.widthMm}`, ...(group.note ? [`(${group.note})`] : [])];
            const room = Math.max(8, width - 6);
            return <g key={group.column} data-label="drawers">
              {lines.map((line, k) => {
                const size = Math.max(5, Math.min(8, room / (line.length * .6)));
                const squeeze = line.length * size * .6 > room;
                return <text key={line} x={cx} y={Math.max(y + 8 * (k + 1), stackTop - 3 - (lines.length - 1 - k) * 8)} textAnchor="middle" fontSize={size} {...(squeeze ? { textLength: room, lengthAdjust: 'spacingAndGlyphs' as const } : {})} fontWeight="700" fill="var(--primary)" stroke="var(--card)" strokeWidth="2.5" paintOrder="stroke">{line}</text>;
              })}
            </g>;
          })}
        </>}
        <g stroke="var(--primary)" fill="none" strokeWidth=".8">
          <path d={`M${x} ${y+h+14}h${w}m-${w} -4v8m${w} -8v8`} />
        </g>
        <text x={x+w/2} y={y+h+28} textAnchor="middle" fontSize="10" fill="var(--primary)">{u.dimensions.widthMm}</text>
        {slope ? <SlopeLabels x={x} floor={y + h} w={w} scale={scale} slope={slope} /> : <text x={x-7} y={y+h/2} textAnchor="middle" fontSize="9" transform={`rotate(-89.9 ${x-7} ${y+h/2})`} fill="currentColor">{top ? 'G' : 'W'} {top ? u.dimensions.depthMm : u.dimensions.heightMm}</text>}
        {/* Numer modułu: w rzucie z góry w środku; w widoku z przodu nad bryłą (nad blatem), przy
            wysokiej stronie, żeby nie nachodził na opisy wnętrza. */}
        {top
          ? <text data-label="unit-number" x={x+w/2} y={y+Math.min(16,h/2)} textAnchor="middle" fontSize="9" fill="var(--muted-foreground)">{number}</text>
          : <text data-label="unit-number" x={slope?.side === 'left' ? x+w : x} y={y - (u.countertop ? COUNTERTOP_MM * scale : 0) - 4} textAnchor={slope?.side === 'left' ? 'end' : 'start'} fontSize="9" fontWeight="700" fill="var(--muted-foreground)">{number}</text>}
      </g>;
    })}
  </svg>;
});

/** Znacznik odchyłki zmierzonej na szerokości mebla (podłoga: trójkąt, ściana: kółko). */
export function UnitDeviation({ x, y, dev }: { x: number; y: number; dev: ItemDeviation }) {
  return (
    <g data-deviation={`unit-${dev.surface}`}>
      {dev.surface === "wall" ? (
        <circle cx={x} cy={y} r="3" fill="var(--card)" stroke="var(--primary)" strokeWidth="1.2" />
      ) : (
        <path d={`M${x} ${y}l-4 -6h8z`} fill="var(--primary)" />
      )}
      <text x={x + 5} y={y - (dev.surface === "wall" ? 4 : 8)} fontSize="7" fontWeight="700" fill="var(--primary)">
        {formatSigned(dev.valueMm)} mm
      </text>
    </g>
  );
}
