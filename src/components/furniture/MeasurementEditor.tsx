import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog,DialogContent,DialogHeader,DialogTitle,DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { canHaveSlidingDoors, furnitureSpec } from '@/lib/furniture-type';
import { normalizeDimensions,validateMeasurementMm,measurementIdFromLabel,type MeasurementItem } from '@/lib/measurements';
import { formatAngle, slopeLine, solveSlope, type FurnitureSlope, type SlopeSide } from '@/lib/slope';

type SlopeMode = FurnitureSlope['input'];

/**
 * Pola mebla, których formularz nie pokazuje (zawieszenie, blat, zabudowa otwarta, odchyłki,
 * potwierdzony rozmiar): edycja wymiarów ich nie kasuje. Przyjęty rozmiar zostaje tylko, gdy
 * wysokość i szerokość się nie zmieniły.
 */
function furnitureExtras(item: MeasurementItem | null, dimensions: NonNullable<MeasurementItem['dimensions']>): Partial<MeasurementItem> {
  if (!item?.dimensions) return {};
  const sameSize = dimensions.heightMm === item.dimensions.heightMm && dimensions.widthMm === item.dimensions.widthMm;
  return {
    ...(item.mountHeightMm !== undefined ? { mountHeightMm: item.mountHeightMm } : {}),
    ...(item.countertop !== undefined ? { countertop: item.countertop } : {}),
    ...(item.open ? { open: true } : {}),
    ...(item.deviations?.length ? { deviations: item.deviations } : {}),
    ...(item.confirmedSize?.length ? { confirmedSize: item.confirmedSize } : {}),
    ...(item.assumedSize && sameSize ? { assumedSize: true } : {}),
  };
}

const optionalMm = (text: string) => (text.trim() ? validateMeasurementMm(text) : null);
const optionalAngle = (text: string) => {
  const value = Number(text.replace(',', '.'));
  return text.trim() && Number.isFinite(value) ? value : null;
};

function Toggle<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (value: T) => void }) {
  return <div className={`grid gap-1 rounded-md bg-secondary p-1 ${options.length === 2 ? 'grid-cols-2' : options.length === 4 ? 'grid-cols-4' : 'grid-cols-3'}`} role="group" aria-label={label}>
    {options.map(([option, text]) => <Button key={option} type="button" variant="ghost" size="sm" aria-pressed={value === option} onClick={() => onChange(option)} className={`h-8 text-xs ${value === option ? 'bg-card' : ''}`}>{text}</Button>)}
  </div>;
}

export function MeasurementEditor({ item, furnitureDefault, walls = [], onClose, onSave }: { item: MeasurementItem | null; furnitureDefault: boolean; /** Ściany układu, do których można przypisać mebel. */ walls?: string[]; onClose:()=>void; onSave:(item:MeasurementItem)=>boolean }) {
  const saved = item?.dimensions?.slope;
  const [furniture,setFurniture] = useState(item ? Boolean(item.dimensions) : furnitureDefault);
  const [label,setLabel] = useState(item?.label ?? '');
  const [value,setValue] = useState(item?.valueMm ? String(item.valueMm) : '');
  const [size,setSize] = useState(item?.size ?? '');
  const [h,setH] = useState(item?.dimensions ? String(item.dimensions.heightMm) : '');
  const [w,setW] = useState(item?.dimensions ? String(item.dimensions.widthMm) : '');
  const [d,setD] = useState(item?.dimensions ? String(item.dimensions.depthMm) : '');
  // Skos: włączony dla zapisanego skosu albo nazwy "szafa ze skosem" / "poddasze".
  const [sloped,setSloped] = useState(Boolean(saved));
  const [mode,setMode] = useState<SlopeMode>(saved?.input ?? 'heights');
  const [low,setLow] = useState(saved ? String(saved.lowHeightMm) : '');
  const [angle,setAngle] = useState(saved?.angleDeg !== undefined ? String(saved.angleDeg) : '');
  const [side,setSide] = useState<SlopeSide>(saved?.side ?? 'right');
  const [flat,setFlat] = useState(saved?.flatWidthMm ? String(saved.flatWidthMm) : '');
  const [hinges,setHinges] = useState(Boolean(saved?.doorPairs));
  // Drzwi szafy: uchylne albo przesuwne (szafa, zabudowa wnękowa, szafa pod skosem; nie zabudowa otwarta).
  const [doors,setDoors] = useState<'hinged'|'sliding'>(item?.slidingDoors ? 'sliding' : 'hinged');
  // Liczba skrzydeł przesuwnych: "auto" = z szerokości szafy (do 1200 mm na skrzydło).
  const [panels,setPanels] = useState<'auto'|'2'|'3'|'4'>(item?.slidingPanels && item.slidingPanels <= 4 ? String(item.slidingPanels) as '2'|'3'|'4' : 'auto');
  const doorChoice = furniture && !item?.open && canHaveSlidingDoors(label);
  // Ustawienie na ścianie układu; puste "od" = obok poprzedniego mebla.
  const [placeWall,setPlaceWall] = useState(item?.placement?.wallId ?? '');
  const [placeSide,setPlaceSide] = useState<'kitchen'|'salon'>(item?.placement?.side ?? 'kitchen');
  const [placeAlong,setPlaceAlong] = useState(item?.placement?.alongMm != null ? String(item.placement.alongMm) : '');
  const suggestSlope = furniture && !sloped && furnitureSpec(label).type === 'slope-wardrobe';

  // Przelicznik w obie strony: dwie wysokości → kąt, jedna wysokość i kąt → druga wysokość.
  const width = validateMeasurementMm(w);
  const solution = sloped && width !== null
    ? solveSlope({
        widthMm: width,
        heightMm: optionalMm(h),
        lowHeightMm: optionalMm(low),
        angleDeg: mode === 'angle' ? optionalAngle(angle) : null,
        flatWidthMm: optionalMm(flat) ?? 0,
      })
    : null;
  const preview = solution && !('error' in solution) && width !== null
    ? slopeLine(width, solution.heightMm, { lowHeightMm: solution.lowHeightMm, side, flatWidthMm: optionalMm(flat) ?? 0, input: mode })
    : null;

  return <Dialog open onOpenChange={v=>{if(!v)onClose();}}><DialogContent className="max-h-[92dvh] max-w-[380px] overflow-y-auto rounded-lg"><form onSubmit={e=>{
    e.preventDefault();
    let slope: FurnitureSlope | null = null;
    let heightText = h;
    if (furniture && sloped) {
      if (!solution || 'error' in solution) { toast.error(solution && 'error' in solution ? `Skos: ${solution.error}` : 'Skos: podaj szerokość'); return; }
      heightText = String(solution.heightMm);
      slope = {
        lowHeightMm: solution.lowHeightMm,
        side,
        flatWidthMm: optionalMm(flat) ?? 0,
        input: mode,
        ...(mode === 'angle' ? { angleDeg: solution.angleDeg } : {}),
        ...(hinges ? { doorPairs: true } : {}),
      };
    }
    const dimensions = furniture ? normalizeDimensions({heightMm:heightText,widthMm:w,depthMm:d,...(slope ? { slope } : {})}) : null;
    // Sam parametr tekstowy wystarczy dla pojedynczej pozycji (valueMm = 0).
    const valueMm = furniture ? dimensions?.heightMm ?? null : !value.trim() && size.trim() ? 0 : validateMeasurementMm(value);
    if (!label.trim() || valueMm===null || (furniture && !dimensions)) {toast.error('Podaj nazwę i poprawne wymiary (10–20000 mm)');return;}
    // Zmieniona głębokość przestaje być przyjętą domyślną.
    const keepAssumed = item?.assumedDepth && dimensions?.depthMm === item.dimensions?.depthMm;
    const along = placeAlong.trim() ? Number(placeAlong) : null;
    if (along !== null && !(Number.isFinite(along) && along >= 0)) {toast.error('Odległość od lewego końca ściany: liczba mm');return;}
    const { side: _side, ...previous } = item?.placement ?? { side: undefined };
    const placement = dimensions && placeWall ? { ...previous, wallId: placeWall, alongMm: along === null ? null : Math.round(along), ...(placeWall === 'island' ? { side: placeSide } : {}) } : null;
    const next: MeasurementItem = {id:item?.id ?? `${measurementIdFromLabel(label)}-${crypto.randomUUID()}`,label:label.trim(),valueMm,...(size.trim() ? {size:size.trim()} : {}),...(dimensions ? {dimensions} : {}),...(keepAssumed ? {assumedDepth:true} : {}),...(placement ? {placement} : {}),...(dimensions && item?.interior ? {interior:item.interior} : {}),...(dimensions ? furnitureExtras(item, dimensions) : {}),...(dimensions && doorChoice && doors==='sliding' ? {slidingDoors:true} : {}),...(dimensions && doorChoice && doors==='sliding' && panels!=='auto' ? {slidingPanels:Number(panels)} : {}),...(!dimensions && item?.room && item.label===label.trim() ? {room:item.room} : {})};
    if(onSave(next))onClose();
  }}>
    <DialogHeader><DialogTitle>{item ? `Edytuj ${item.label}` : 'Dodaj wymiar'}</DialogTitle></DialogHeader>
    <div className="space-y-4 py-4">
      {!item && <div className="grid grid-cols-2 gap-1 rounded-md bg-secondary p-1" role="group" aria-label="Rodzaj elementu"><Button type="button" variant="ghost" aria-pressed={!furniture} onClick={()=>setFurniture(false)} className={!furniture ? 'bg-card' : ''}>Pomieszczenie</Button><Button type="button" variant="ghost" aria-pressed={furniture} onClick={()=>setFurniture(true)} className={furniture ? 'bg-card' : ''}>Mebel W×S×G</Button></div>}
      <div className="space-y-1.5"><label htmlFor="measurement-label" className="text-xs font-semibold text-muted-foreground">Element</label><Input id="measurement-label" value={label} onChange={e=>setLabel(e.target.value)} placeholder={furniture ? 'np. Szafka dolna zlewowa' : 'np. Ściana prawa'} autoFocus={!item} /></div>
      {furniture ? <div className="grid grid-cols-3 gap-2">{[{id:'height',label:sloped ? 'W max' : 'Wysokość',value:h,set:setH},{id:'width',label:'Szerokość',value:w,set:setW},{id:'depth',label:'Głębokość',value:d,set:setD}].map(axis=><div key={axis.id} className="space-y-1.5"><label htmlFor={axis.id} className="text-[11px] font-semibold text-muted-foreground">{axis.label} (mm)</label><Input id={axis.id} type="number" inputMode="numeric" min={10} max={20000} value={axis.value} onChange={e=>axis.set(e.target.value)} /></div>)}</div> : <div className="space-y-1.5"><label htmlFor="measurement-value" className="text-xs font-semibold text-muted-foreground">Wymiar (mm)</label><Input id="measurement-value" aria-label={item ? `Edytuj wymiar dla ${item.label}` : 'Wymiar (mm)'} type="number" inputMode="numeric" min={10} max={20000} value={value} onChange={e=>setValue(e.target.value)} /></div>}
      {doorChoice && <Toggle label="Drzwi" value={doors} onChange={setDoors} options={[['hinged', 'Drzwi uchylne'], ['sliding', 'Drzwi przesuwne']]} />}
      {doorChoice && doors==='sliding' && <div className="space-y-1"><p className="text-xs text-muted-foreground">Skrzydła przesuwne</p><Toggle label="Skrzydła przesuwne" value={panels} onChange={setPanels} options={[['auto', 'Auto'], ['2', '2'], ['3', '3'], ['4', '4']]} /></div>}
      {furniture && <div className="space-y-3 rounded-md border border-border p-3">
        <label className="flex items-center gap-2 text-xs font-semibold">
          <input type="checkbox" checked={sloped} onChange={e=>setSloped(e.target.checked)} aria-label="Skos" />
          Szafa pod skosem{suggestSlope && <span className="font-normal text-primary"> — nazwa wskazuje skos</span>}
        </label>
        {sloped && <>
          <Toggle label="Sposób pomiaru skosu" value={mode} onChange={setMode} options={[['heights', 'W max / W min'], ['angle', 'Wysokość + kąt °']]} />
          {mode === 'angle' && <p className="text-[11px] text-muted-foreground">Podaj kąt i jedną wysokość (W max albo W min przy ściance kolankowej) — drugą wyliczy aplikacja, gdy pole zostawisz puste.</p>}
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5"><label htmlFor="slope-low" className="text-[11px] font-semibold text-muted-foreground">W min (mm)</label><Input id="slope-low" type="number" inputMode="numeric" value={low} onChange={e=>setLow(e.target.value)} /></div>
            {mode === 'angle' && <div className="space-y-1.5"><label htmlFor="slope-angle" className="text-[11px] font-semibold text-muted-foreground">Kąt skosu (°)</label><Input id="slope-angle" type="number" inputMode="decimal" step="0.1" value={angle} onChange={e=>setAngle(e.target.value)} /></div>}
            <div className="space-y-1.5"><label htmlFor="slope-flat" className="text-[11px] font-semibold text-muted-foreground">Odcinek prosty (mm)</label><Input id="slope-flat" type="number" inputMode="numeric" value={flat} placeholder="0" onChange={e=>setFlat(e.target.value)} /></div>
          </div>
          <Toggle label="Strona opadania skosu" value={side} onChange={setSide} options={[['left', 'Opada w lewo'], ['right', 'Opada w prawo']]} />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={hinges} onChange={e=>setHinges(e.target.checked)} />
            Drzwi w parach (domyślnie zawiasy od wysokiej strony)
          </label>
          <p data-slope-preview className="text-xs font-semibold tabular-nums text-primary" aria-live="polite">
            {solution && 'error' in solution
              ? solution.error
              : solution && preview
                ? `α ${formatAngle(solution.angleDeg)} · W max ${solution.heightMm} · W min ${solution.lowHeightMm} · skos ${Math.round(preview.lengthMm)} mm`
                : 'Podaj szerokość i wysokości albo wysokość z kątem'}
          </p>
        </>}
      </div>}
      {furniture && walls.length>0 && <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5"><label htmlFor="place-wall" className="text-[11px] font-semibold text-muted-foreground">Ustawienie</label><select id="place-wall" value={placeWall} onChange={e=>setPlaceWall(e.target.value)} className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm"><option value="">Bez przypisania</option>{walls.map(w=><option key={w} value={w}>{w==='island' ? 'Wyspa' : `Ściana ${w}`}</option>)}</select></div>
        <div className="space-y-1.5"><label htmlFor="place-along" className="text-[11px] font-semibold text-muted-foreground">Od lewego końca (mm)</label><Input id="place-along" type="number" inputMode="numeric" value={placeAlong} placeholder="obok poprzedniej" disabled={!placeWall} onChange={e=>setPlaceAlong(e.target.value)} /></div>
        {placeWall==='island' && <div className="col-span-2 space-y-1.5"><label htmlFor="place-side" className="text-[11px] font-semibold text-muted-foreground">Strona wyspy</label><select id="place-side" value={placeSide} onChange={e=>setPlaceSide(e.target.value==='salon' ? 'salon' : 'kitchen')} className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm"><option value="kitchen">Od kuchni</option><option value="salon">Od salonu (wyspa dwustronna)</option></select></div>}
      </div>}
      <div className="space-y-1.5"><label htmlFor="measurement-size" className="text-xs font-semibold text-muted-foreground">Dodatkowy wymiar / parametr (opcjonalnie)</label><Input id="measurement-size" value={size} maxLength={60} onChange={e=>setSize(e.target.value)} placeholder="Opcjonalnie" /></div>
    </div>
    <DialogFooter className="flex-row gap-2"><Button type="button" variant="outline" className="flex-1" onClick={onClose}>Anuluj</Button><Button type="submit" className="flex-1">{item ? 'Zapisz wymiar' : 'Dodaj'}</Button></DialogFooter>
  </form></DialogContent></Dialog>;
}
