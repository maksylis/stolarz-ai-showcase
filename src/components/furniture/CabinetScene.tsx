import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Edges, Environment, Lightformer, Line, OrbitControls } from '@react-three/drei';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ReleaseGl } from '@/components/three/ReleaseGl';
import { ExtrudeGeometry, Shape, Vector2, Vector3 } from 'three';
import type { CabinetUnit } from '@/lib/furniture';
import type { DimensionAxis } from '@/lib/dimension-edit';
import { describeUnitDetails, getShelfClearances, plinthHeight, unitSlope } from '@/lib/furniture';
import { formatAngle } from '@/lib/slope';
import { cabinetBounds, FRONT_TYPES, getWorldSolids, toScenePanel, visibleIn3d } from '@/lib/cabinet-geometry';

// Jaśniejszy kolor dla płyt w głębi (plecy, cokół) i wyposażenia, ciemniejsze krawędzie dla korpusu.
const BACK_TONE = new Set(['back', 'plinth', 'shelf', 'drawer', 'countertop']);
// Te same materiały co w 3D pomieszczenia: dębowy blat, ciemny cokół.
const MATERIAL: Record<string, string> = { countertop: '#c49a6c', plinth: '#44403c', hood: '#c4c8cc' };

type Palette = { surface: string; edge: string; accent: string; back: string };
function Panel({ size, position, palette, back = false, color }: { size: [number, number, number]; position: [number, number, number]; palette: Palette; back?: boolean; color?: string | undefined }) {
  return <mesh position={position}><boxGeometry args={size} /><meshStandardMaterial color={color ?? (back ? palette.back : palette.surface)} roughness={.75} /><Edges color={palette.edge} threshold={15} /></mesh>;
}
/** Element docięty pod skos: obrys z cabinet-geometry wyciągnięty na głębokość. */
function Prism({ shape, depth, position, palette, back }: { shape: Array<[number, number]>; depth: number; position: [number, number, number]; palette: Palette; back: boolean }) {
  const key = JSON.stringify(shape);
  const geometry = useMemo(() => {
    const extruded = new ExtrudeGeometry(new Shape(shape.map(([x, y]) => new Vector2(x, y))), { depth, bevelEnabled: false });
    extruded.translate(0, 0, -depth / 2);
    return extruded;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, depth]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} position={position}><meshStandardMaterial color={back ? palette.back : palette.surface} roughness={.75} /><Edges color={palette.edge} threshold={15} /></mesh>;
}
function Ready({ onReady }: { onReady: () => void }) {
  useFrame(() => onReady());
  return null;
}
// Napis obok linii (nie na niej), po stronie od bryły.
const SIDES = { left: 'translate(calc(-100% - 4px), -50%)', right: 'translate(4px, -50%)', below: 'translate(-50%, 4px)', above: 'translate(-50%, calc(-100% - 4px))' };
type Point = [number,number,number];
type DimensionSpec = { a: Point; b: Point; label: string; side: keyof typeof SIDES; light?: boolean; axis?: DimensionAxis };

// Ustawia napisy HTML w miejscu środków linii po każdej wyrenderowanej klatce.
function PlaceLabels({ points, labels, bar }: { points: Point[]; labels: RefObject<Array<HTMLElement | null>>; bar: RefObject<HTMLDivElement | null> }) {
  const vector = useMemo(() => new Vector3(), []);
  const invalidate = useThree(state => state.invalidate);
  useEffect(() => invalidate());
  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld();
    points.forEach((point, i) => {
      const element = labels.current[i];
      if (!element) return;
      vector.set(...point).project(camera);
      // Etykieta nie wychodzi poza kadr w poziomie (szeroka szafa: "W max" z lewej, "W min" z prawej).
      const x = (vector.x + 1) / 2 * size.width;
      const width = element.offsetWidth;
      const side = element.dataset["side"];
      const [min, max] = side === "left" ? [width + 8, size.width - 4] : side === "right" ? [4, size.width - width - 8] : [width / 2 + 4, size.width - width / 2 - 4];
      element.style.left = `${min <= max ? Math.min(Math.max(x, min), max) : x}px`;
      // Etykieta do dotykania nie może schować się pod paskiem wymiarów na dole.
      const limit = element.tagName === 'BUTTON' ? size.height - (bar.current?.offsetHeight ?? 0) - element.offsetHeight - 8 : Infinity;
      element.style.top = `${Math.min((1 - vector.y) / 2 * size.height, limit)}px`;
    });
  });
  return null;
}
export default function CabinetScene({ units, open, selectedId, onEdit, sideBlendas = false }: { units: CabinetUnit[]; open: boolean; selectedId: string; /** Z blendami bocznymi (pojedynczy mebel). */ sideBlendas?: boolean; /** Dotknięcie wymiaru W / S / G wybranego mebla. */ onEdit?: ((axis: DimensionAxis) => void) | undefined }) {
  const [palette, setPalette] = useState<Palette | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const labels = useRef<Array<HTMLElement | null>>([]);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const style = getComputedStyle(document.documentElement);
    const canvas = document.createElement('canvas');
    canvas.width = 1; canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    const resolve = (token: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = style.getPropertyValue(token).trim();
      context.fillRect(0, 0, 1, 1);
      const pixel = context.getImageData(0, 0, 1, 1).data;
      return `#${Array.from(pixel).slice(0, 3).map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
    };
    setPalette({surface: resolve('--card'),edge:resolve('--foreground'),accent:resolve('--primary'),back:resolve('--secondary')});
  }, []);
  const bounds = useMemo(() => cabinetBounds(units, { sideBlendas }), [units, sideBlendas]);
  const worldSolids = useMemo(() => getWorldSolids(units, { sideBlendas }), [units, sideBlendas]);
  // Z edycją pasek pod bryłą i etykiety są wyższe — bryła mniejsza i wyżej.
  const scale = (onEdit ? 2.2 : 2.5) / Math.max(bounds.widthMm, bounds.heightMm, bounds.depthMm);
  const selected = units.find(u => u.id === selectedId) ?? units[0];
  if (!palette) return <div className="h-full bg-card" />;
  const offset: Point = [-bounds.widthMm*scale/2, -bounds.heightMm*scale/2+(onEdit ? .34 : .22), 0];
  const wall = -bounds.depthMm*scale/2;
  const dimensions: DimensionSpec[] = [];
  if (selected) {
    const x=selected.xMm*scale,y=selected.yMm*scale,w=selected.dimensions.widthMm*scale,h=selected.dimensions.heightMm*scale,d=selected.dimensions.depthMm*scale;
    // Płytsze korpusy stoją przy ścianie, więc lico wybranego jest d przed ścianą.
    const front = wall + d;
    const plinth = plinthHeight(selected);
    const slope = unitSlope(selected);
    dimensions.push(
      { a:[x,y-.17,front+.13], b:[x+w,y-.17,front+.13], label:`S ${selected.dimensions.widthMm} mm`, side:'below', axis:'widthMm' },
      { a:[x+w+.15,y,wall], b:[x+w+.15,y,front], label:`G ${selected.dimensions.depthMm} mm`, side:'right', axis:'depthMm' },
    );
    if (slope) {
      // Pod skosem: W_max po wysokiej stronie, W_min po niskiej i kąt nad skośną linią.
      const right = slope.side === 'right';
      const highX = right ? x - .18 : x + w + .18;
      const lowX = right ? x + w + .18 : x - .18;
      const lowEnd = right ? x + w : x;
      dimensions.push(
        { a:[highX,y,front+.13], b:[highX,y+h,front+.13], label:`W max ${selected.dimensions.heightMm} mm`, side: right ? 'left' : 'right', axis:'heightMm' },
        { a:[lowX,y,front+.13], b:[lowX,y+slope.lowMm*scale,front+.13], label:`W min ${slope.lowMm} mm`, side: right ? 'right' : 'left' },
        { a:[x+slope.breakXMm*scale,y+h+.12,front], b:[lowEnd,y+slope.lowMm*scale+.12,front], label:`α ${formatAngle(slope.angleDeg)} · ${Math.round(slope.lengthMm)} mm`, side:'above' },
      );
    } else {
      dimensions.push({ a:[x-.18,y,front+.13], b:[x-.18,y+h,front+.13], label:`W ${selected.dimensions.heightMm} mm`, side:'left', axis:'heightMm' });
    }
    if (plinth) dimensions.push({ a:[x-.38,y,front+.13], b:[x-.38,y+plinth*scale,front+.13], label:`Cokół ${plinth} mm`, side:'left' });
    if (open) {
      for (const gap of getShelfClearances(selected)) {
        const gx = x + (gap.xMm + gap.widthMm*.12)*scale;
        dimensions.push({ a:[gx,y+gap.fromMm*scale,front], b:[gx,y+gap.toMm*scale,front], label:String(gap.clearMm), side:'right', light:true });
      }
    }
  }
  const solids = worldSolids.filter(solid => visibleIn3d(solid, open));
  const middles = dimensions.map(({a,b}): Point => [offset[0]+(a[0]+b[0])/2, offset[1]+(a[1]+b[1])/2, offset[2]+(a[2]+b[2])/2]);
  const halo = [-1,1].flatMap(x => [-1,1].map(y => `${x}px ${y}px 1px ${palette.surface}`)).concat(`0 0 3px ${palette.surface}`).join(',');
  return <div ref={wrapper} className="relative h-full w-full touch-none">
    <Canvas frameloop="demand" dpr={[1,1.5]} orthographic camera={{position:[2.2,1.3,6],zoom:70,near:.01,far:100}}>
      <ReleaseGl /><ambientLight intensity={1.2} /><directionalLight position={[4,6,5]} intensity={2} />
      <Environment resolution={64}><Lightformer intensity={2} position={[0,5,0]} scale={[10,10,1]} /><Lightformer intensity={1} position={[-5,1,0]} rotation-y={Math.PI/2} scale={[10,3,1]} /></Environment>
      <group position={offset}>
        {solids.map((solid, j) => {
          // Te same prostopadłościany co w 2D i izometrii, tylko przeskalowane.
          const { size, position, shape } = toScenePanel(solid, scale, bounds.depthMm);
          if (shape) return <Prism key={j} shape={shape} depth={Math.max(.002,size[2])} position={position} palette={palette} back={BACK_TONE.has(solid.type)} />;
          if (solid.type === 'rod') {
            // Okrągły pręt z uchwytami na końcach — nie do pomylenia z płytą półki.
            const radius = Math.max(.016, size[1]/2);
            const pieces: Array<[number, number, number]> = [[radius, size[0], 0], [radius*2.2, radius, size[0]/2-radius/2], [radius*2.2, radius, radius/2-size[0]/2]];
            return <group key={j} position={position} rotation={[0,0,Math.PI/2]}>
              {pieces.map(([r, length, at], k) => <mesh key={k} position={[0, at, 0]}>
                <cylinderGeometry args={[r, r, length, 16]} />
                <meshStandardMaterial color={palette.accent} metalness={.4} roughness={.35} />
              </mesh>)}
            </group>;
          }
          // Szczelina między frontami i skrzynkami szuflad, żeby było widać podział.
          const gap = FRONT_TYPES.includes(solid.type) ? .008 : solid.type === 'drawer' ? .006 : 0;
          return <Panel key={j} size={[Math.max(.002,size[0]-gap),Math.max(.002,size[1]-gap),Math.max(.002,size[2])]} position={position} palette={palette} back={BACK_TONE.has(solid.type)} color={MATERIAL[solid.type]} />;
        })}
        {dimensions.map(({a,b,light},i) => <Line key={i} points={[a,b]} color={light ? palette.edge : palette.accent} lineWidth={light ? .8 : 1.2} />)}
      </group>
      <OrbitControls makeDefault enablePan={false} minZoom={35} maxZoom={180} target={[0,0,0]} />
      <Ready onReady={()=>{ if (wrapper.current) wrapper.current.dataset['sceneReady'] = 'true'; }} />
      <PlaceLabels points={middles} labels={labels} bar={bar} />
    </Canvas>
    <div className="pointer-events-none absolute inset-0 z-[1] overflow-hidden">
      {dimensions.map(({label,side,light,axis},i) => axis && onEdit
        ? <button key={side+i} type="button" ref={element => { labels.current[i] = element; }} data-dimension data-side={side} onClick={() => onEdit(axis)} aria-label={`Popraw ${label}`} className="pointer-events-auto absolute inline-flex min-h-9 min-w-9 items-center justify-center whitespace-nowrap" style={{transform:SIDES[side]}}><span className="rounded border border-primary/70 bg-card/90 px-1.5 py-0.5 text-[11px] font-bold leading-tight tabular-nums text-foreground">{label}</span></button>
        : <span key={side+i} ref={element => { labels.current[i] = element; }} data-dimension data-side={side} className={`absolute whitespace-nowrap font-bold leading-none tabular-nums ${light ? 'text-[9px] text-foreground' : 'text-[11px] text-primary'}`} style={{transform:SIDES[side],textShadow:halo}}>{label}</span>)}
    </div>
    {selected && (!onEdit || selected.dimensions.slope || describeUnitDetails(selected).length > 0) && <div ref={bar} className="pointer-events-none absolute inset-x-2 bottom-1 z-[2] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-card/95 py-1 text-[10px] font-semibold tabular-nums text-primary" aria-label="Wymiary wybranego modułu">
      {/* Przy edycji W / S / G są klikalne na rysunku, więc nie powtarzamy ich pod bryłą. */}
      {!onEdit && <span>W {selected.dimensions.heightMm} mm</span>}{selected.dimensions.slope && <span>W min {selected.dimensions.slope.lowHeightMm} mm</span>}{!onEdit && <><span>S {selected.dimensions.widthMm} mm</span><span>G {selected.dimensions.depthMm} mm</span></>}
      {describeUnitDetails(selected).map((detail,i) => <span key={i}>{detail}</span>)}
    </div>}
  </div>;
}
