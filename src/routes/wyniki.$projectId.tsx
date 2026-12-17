import { createFileRoute, Link } from '@tanstack/react-router';
import { ChevronLeft, FileText, Mic, Pencil, Plus, ShieldAlert, SquareDashed, Trash2, Zap, Grid2x2, Waves, ChevronUp, ChevronDown, Table2, type LucideIcon } from 'lucide-react';
import { useCallback,useEffect,useMemo,useState } from 'react';
import { BomDialog } from '@/components/BomDialog';
import { PhotoSection } from '@/components/PhotoSection';
import { addPhotos,SKETCH_TAG } from '@/lib/photos';
import { ModuleView } from '@/components/ModuleView';
import { applyDimensionEdit,type EditTarget } from '@/lib/dimension-edit';
import { toast } from 'sonner';
import { AuditBadge } from '@/components/AuditBadge';
import { ProjectTile } from '@/components/icons/FurnitureIcons';
import { PdfSummaryModal } from '@/components/PdfSummaryModal';
import { RedFlagsDrawer } from '@/components/ResultModals';
import { RecognizedCard } from '@/components/RecognizedCard';
import { clearJustDictated,isJustDictated } from '@/lib/recognized-summary';
import { Button } from '@/components/ui/button';
import { ProjectDrawing } from '@/components/furniture/ProjectDrawing';
import { MeasurementEditor } from '@/components/furniture/MeasurementEditor';
import { VoiceUpdateDialog } from '@/components/VoiceUpdateDialog';
import type { LayoutPatch } from '@/lib/layout-voice';
import { mergeVoiceResult,ROOM_ELEMENT } from '@/lib/layout-voice-apply';
import { CabinetPartRows } from '@/components/furniture/CabinetPartRows';
import { LayoutEditor } from '@/components/layout/LayoutEditor';
import { LayoutItemsEditor } from '@/components/layout/LayoutItemsEditor';
import { IslandEditor } from '@/components/layout/IslandEditor';
import { DeviationsEditor } from '@/components/layout/DeviationsEditor';
import { unitKind } from '@/lib/furniture';
import { getRoomLayout, type RoomLayout } from '@/lib/layout';
import { placeFurniture } from '@/lib/layout-placement';
import { missingDimensions } from '@/lib/layout-checklist';
import { getCabinetUnits } from '@/lib/furniture';
import { loadProjects,saveProject,withUpdatedLayout,withUpdatedMeasurements,formatMeasurement,type MeasurementProject,type MeasurementItem } from '@/lib/measurements';

export const Route = createFileRoute('/wyniki/$projectId')({
  ssr:false,
  // ?modul=<id>: warsztatowy widok jednego mebla z tego zlecenia.
  validateSearch:(search:Record<string,unknown>):{modul?:string}=>typeof search['modul']==='string' ? {modul:search['modul']} : {},
  head:()=>({meta:[
    {title:'Wyniki i Edycja — Pomiary i rozpis mebli'},
    {name:'description',content:'Wymiary pomieszczeń i modułów meblowych, rzut z góry, elewacja 2D, interaktywna bryła 3D i raport PDF.'},
    {property:'og:title',content:'Wyniki i Edycja — Pomiary i rozpis mebli'},
    {property:'og:description',content:'Edytuj wysokość, szerokość i głębokość modułów w mm oraz sprawdzaj rysunki 2D i 3D.'},
    {property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'},
  ]}),component:ResultsRoute,
});
function ResultsRoute() {
  const {projectId}=Route.useParams();
  const {modul}=Route.useSearch();
  return modul ? <ModuleView key={modul} projectId={projectId} moduleId={modul} /> : <ResultsAndEditPage />;
}
/**
 * Kafelek akcji pod rysunkiem: duża ikona i czytelny podpis, wygodny pod kciuk. compact = cztery
 * kafelki w rzędzie — podpis jest o 1 px mniejszy, żeby "Nierówności" mieściło się w ramce.
 */
function ActionTile({icon:Icon,label,aria,onClick,tone='plain',compact=false,children}:{icon:LucideIcon;label:React.ReactNode;aria?:string;onClick:()=>void;tone?:'plain'|'dark'|'alert';compact?:boolean;children?:React.ReactNode}){
  const palette=tone==='dark' ? 'border-slate-surface bg-slate-surface text-slate-surface-foreground' : tone==='alert' ? 'border-[3px] border-primary bg-card text-foreground' : 'border-input bg-card text-foreground';
  return <button type="button" {...(aria?{'aria-label':aria}:{})} onClick={onClick} className={`relative flex h-[72px] min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border-2 px-0.5 text-center font-bold leading-[1.1] tracking-tight shadow-xs transition active:scale-[0.97] ${compact ? 'text-[14px]' : 'text-[15px]'} ${palette}`}><Icon className={`h-7 w-7 ${tone==='dark' ? '' : 'text-orange-700'}`} aria-hidden="true" />{label}{children}</button>;
}
function ResultsAndEditPage() {
  const {projectId}=Route.useParams();
  // Trasa działa tylko w przeglądarce: projekt jest od pierwszej klatki, bez ekranu "Wczytywanie".
  const [project,setProject]=useState<MeasurementProject|null>(()=>loadProjects().find(p=>p.id===projectId)??null);
  const [loaded,setLoaded]=useState(project!==null);
  const [editor,setEditor]=useState<{item:MeasurementItem|null}|null>(null);
  const [pdfOpen,setPdfOpen]=useState(false);
  const [redFlagsOpen,setRedFlagsOpen]=useState(false);
  const [voiceOpen,setVoiceOpen]=useState(false);
  const [layoutOpen,setLayoutOpen]=useState(false);
  const [itemsOpen,setItemsOpen]=useState(false);
  const [islandOpen,setIslandOpen]=useState(false);
  const [deviationsOpen,setDeviationsOpen]=useState(false);
  // Po pierwszym dyktowaniu: karta "Tak zrozumiałem" nad rysunkiem, aż stolarz potwierdzi.
  const [justDictated,setJustDictated]=useState(false);
  useEffect(()=>setJustDictated(isJustDictated(projectId)),[projectId]);
  const [bomOpen,setBomOpen]=useState(false);
  // Zdjęcie szkicu do odczytu wymiarów (to samo okno zmian co dyktowanie).
  const [sketch,setSketch]=useState<string|null>(null);
  const savePhotos=(next:MeasurementProject)=>{
    if(!saveProject(next)){toast.error('Brak miejsca w pamięci przeglądarki — usuń starsze zdjęcia.');return false;}
    setProject(next);return true;
  };
  // Stała funkcja (rysunek jest w memo); zapis zawsze na najnowszym stanie z pamięci.
  const applyEdit=useCallback((target:EditTarget,valueMm:number)=>{
    const current=loadProjects().find(p=>p.id===projectId);
    if(!current)return 'Nie znaleziono projektu';
    const next=applyDimensionEdit(current,target,valueMm);
    if(typeof next==='string')return next;
    if(!saveProject(next))return 'Nie udało się zapisać zmian w pamięci przeglądarki.';
    setProject(next);toast.success('Zapisano wymiar');return null;
  },[projectId]);
  const saveLayout=(layout:RoomLayout)=>{
    if(!project)return false;
    const next=withUpdatedLayout(project,layout);
    if(!saveProject(next)){toast.error('Nie udało się zapisać zmian w pamięci przeglądarki.');return false;}
    setProject(next);toast.success('Zapisano układ');return true;
  };
  useEffect(()=>{setProject(loadProjects().find(p=>p.id===projectId)??null);setLoaded(true);},[projectId]);
  const commit=(items:MeasurementItem[])=>{
    if(!project)return false;
    const next=withUpdatedMeasurements(project,items);
    if(!saveProject(next)){toast.error('Nie udało się zapisać zmian w pamięci przeglądarki.');return false;}
    setProject(next);return true;
  };
  const applyVoice=(items:MeasurementItem[],added:string,layout:LayoutPatch|null,keepPhoto=false)=>{
    if(!project)return false;
    // Tekst oznaczamy jako przetworzony, by "ZAKOŃCZ" nie odczytał go drugi raz.
    const transcript=[project.transcript.trim(),added].filter(Boolean).join(' ');
    const merged=mergeVoiceResult({...project,transcript,parsedTranscript:transcript},items,layout,added);
    const next=keepPhoto&&sketch ? addPhotos(merged,[{name:'Szkic',dataUrl:sketch,tag:SKETCH_TAG}]) : merged;
    if(!saveProject(next)){toast.error('Nie udało się zapisać zmian w pamięci przeglądarki.');return false;}
    setProject(next);toast.success(sketch&&!items.length&&!layout ? 'Zapisano zdjęcie' : 'Zaktualizowano pomiary i rysunki');return true;
  };
  // Cofnięcie działa na najnowszym zapisie, by nie nadpisać zmian zrobionych po usunięciu.
  const restore=(update:(items:MeasurementItem[])=>MeasurementItem[]|string)=>{
    const current=loadProjects().find(p=>p.id===projectId);
    if(!current)return;
    const items=update(current.measurements);
    if(typeof items==='string'){toast.error(items);return;}
    const next=withUpdatedMeasurements(current,items);
    if(!saveProject(next)){toast.error('Nie udało się zapisać zmian w pamięci przeglądarki.');return;}
    setProject(next);
  };
  // Kolejność szafek w ciągu ściany (lub strony wyspy) = kolejność w tabeli; strzałki ją zmieniają.
  const runMates=(item:MeasurementItem)=>!project||!item.placement ? [] : project.measurements.filter(i=>i.dimensions&&i.placement?.wallId===item.placement!.wallId&&(i.placement?.side??'kitchen')===(item.placement!.side??'kitchen')&&(unitKind(i.label)==='upper')===(unitKind(item.label)==='upper'));
  const moveItem=(item:MeasurementItem,dir:-1|1)=>{
    if(!project)return;
    const mates=runMates(item);
    const other=mates[mates.indexOf(item)+dir];
    if(!other)return;
    const list=[...project.measurements];
    const [a,b]=[list.indexOf(item),list.indexOf(other)];
    [list[a],list[b]]=[list[b]!,list[a]!];
    commit(list);
  };
  const removeItem=(item:MeasurementItem)=>{
    if(!project)return;
    const index=project.measurements.findIndex(i=>i.id===item.id);
    if(!commit(project.measurements.filter(i=>i.id!==item.id)))return;
    toast.success(`Usunięto: ${item.label}`,{duration:6000,action:{label:'Cofnij',onClick:()=>restore(items=>items.some(i=>i.id===item.id) ? items : [...items.slice(0,index),item,...items.slice(index)])}});
    // Okna i instalacje na rysunkach są w układzie — wiersz w tabeli był tylko kopią.
    const layout=getRoomLayout(project);
    if(layout&&(layout.openings.length||layout.installations.length)&&ROOM_ELEMENT.test(item.label))toast.info('Okno lub instalację z rysunku usuniesz w „Okna i instalacje”.',{duration:8000,action:{label:'Otwórz',onClick:()=>setItemsOpen(true)}});
  };
  // Bryły liczone tylko po zmianie projektu — otwieranie okien nie przelicza rysunków.
  const units=useMemo(()=>project ? getCabinetUnits(project) : [],[project]);
  // Gdzie stoi mebel w układzie (także dosunięty automatycznie): "ściana B · od 650".
  const checklist=useMemo(()=>project ? missingDimensions(project) : [],[project]);
  const placedAt=useMemo(()=>{
    const layout=project && getRoomLayout(project);
    if(!project||!layout)return new Map<string,string>();
    const placement=placeFurniture(project,layout);
    return new Map([...placement.placed.map(p=>[p.unit.id,`ściana ${p.wallId} · od ${Math.round(p.alongMm)} mm`] as const),...(placement.island?.units ?? []).map(p=>[p.unit.id,`wyspa, od ${p.side==='kitchen' ? 'kuchni' : 'salonu'} · od ${Math.round(p.alongMm)} mm`] as const)]);
  },[project]);
  if(!loaded)return <div className="p-6 text-center text-muted-foreground">Wczytywanie wyników…</div>;
  if(!project)return <div className="p-6 text-center"><p>Nie znaleziono tego projektu.</p><Link to="/" className="text-primary">Wróć do listy pomiarów</Link></div>;
  const warnings=project.redFlags;
  const roomLayout=getRoomLayout(project);
  const hasFurniture=project.measurements.some(i=>i.dimensions);
  // Nagłówek: "2 ściany · wys. 2500 · 9 mebli" i pasek kompletności (wymiary bez listy "Do zmierzenia").
  const summary=[roomLayout?.walls.length ? `${roomLayout.walls.length} ${roomLayout.walls.length===1 ? 'ściana' : roomLayout.walls.length<5 ? 'ściany' : 'ścian'}` : '',roomLayout?.heightMm ? `wys. ${roomLayout.heightMm}` : '',units.length ? `${units.length} ${units.length===1 ? 'mebel' : units.length%10>=2&&units.length%10<=4&&(units.length%100<10||units.length%100>=20) ? 'meble' : 'mebli'}` : ''].filter(Boolean).join(' · ');
  const dimensionTotal=units.length*3+(roomLayout ? roomLayout.walls.length+1 : 0);
  const completeness=dimensionTotal ? Math.max(4,Math.round(100*Math.max(0,dimensionTotal-checklist.length)/dimensionTotal)) : 0;
  return <div className="flex min-h-full flex-1 flex-col">
    <header className="app-header flex items-center gap-2 px-3 pb-2">
      <Link to="/pomiar/$projectId" params={{projectId:project.id}} aria-label="Wróć" className="-ml-1 inline-flex h-11 w-9 shrink-0 items-center justify-center rounded-xl text-foreground hover:text-primary"><ChevronLeft className="h-6 w-6" /></Link>
      <ProjectTile title={project.title} measurements={project.measurements} size="sm" />
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[17px] font-extrabold leading-tight tracking-tight text-foreground">{project.title}</h1>
        <p className="truncate text-[14px] text-muted-foreground">{summary || project.address}</p>
      </div>
      <button type="button" aria-label="Status audytu" onClick={()=>setRedFlagsOpen(true)} className="shrink-0 rounded-full"><AuditBadge warnings={warnings} hasMeasurements={project.measurements.length>0} /></button>
    </header>
    {completeness&&<button type="button" aria-label="Kompletność pomiaru" onClick={()=>setRedFlagsOpen(true)} className="mx-3 mt-2 block rounded-2xl border border-border bg-card px-3.5 py-2.5 text-left shadow-xs">
      <span className="flex items-baseline justify-between gap-2 text-[14px]"><span className="font-semibold text-foreground">Kompletność pomiaru</span><span className="font-bold tabular-nums text-muted-foreground">{checklist.length ? `${checklist.length} do zmierzenia` : 'komplet'}</span></span>
      <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-secondary"><span className={`block h-full rounded-full ${checklist.length ? 'bg-primary' : 'bg-status-success'}`} style={{width:`${completeness}%`}} /></span>
    </button>}
    <main className="flex-1 pb-4">
      {justDictated&&<RecognizedCard project={project} onConfirm={()=>{clearJustDictated();setJustDictated(false);}} onVoice={()=>setVoiceOpen(true)} />}
      <ProjectDrawing project={project} suspend3d={voiceOpen||sketch!==null} onApplyEdit={applyEdit} />
      <p className="mx-4 mt-2 text-[13px] font-extrabold uppercase tracking-wider text-muted-foreground">Układ</p>
      <div className="mx-3 mt-1 grid grid-cols-4 gap-1.5">
        <ActionTile compact icon={SquareDashed} label="Ściany i obrys" onClick={()=>setLayoutOpen(true)} />
        <ActionTile compact icon={Zap} label="Okna i instalacje" onClick={()=>roomLayout ? setItemsOpen(true) : toast.info('Najpierw ustaw ściany i obrys')} />
        <ActionTile compact icon={Grid2x2} label="Wyspa" onClick={()=>roomLayout ? setIslandOpen(true) : toast.info('Najpierw ustaw ściany i obrys')} />
        <ActionTile compact icon={Waves} label="Nierówności" onClick={()=>setDeviationsOpen(true)} />
      </div>
      <section className="px-3 pt-4" aria-label="Tabela wymiarów">
        <div className="overflow-hidden rounded-2xl border-2 border-border bg-card shadow-xs">
          <div className="grid grid-cols-[40%_60%] divide-x divide-border border-b border-border bg-table-header text-[12px] font-extrabold uppercase tracking-wide text-muted-foreground"><div className="px-3 py-3">Element</div><div className="px-3 py-3">{hasFurniture || project.measurementMode==='furniture' ? 'Wymiary W×S×G (mm)' : 'Wymiar (mm)'}</div></div>
          <div className="divide-y divide-border">{!project.measurements.length ? <p className="px-4 py-6 text-center text-sm text-muted-foreground">Brak wymiarów. Dodaj pierwszy element poniżej.</p> : project.measurements.map(item=><div key={item.id}><div className="grid grid-cols-[40%_60%] divide-x divide-border">
            <div className="flex min-w-0 items-center gap-1.5 px-3 py-3 text-[15px] font-medium text-foreground"><span className="break-words">{item.label}{placedAt.get(item.id) && <span className="block text-[13px] font-normal text-muted-foreground">{placedAt.get(item.id)}</span>}</span>{warnings.some(w=>w.elementId===item.id)&&<span className="h-2 w-2 shrink-0 rounded-full bg-status-danger" title="Wymaga uwagi w audycie" />}</div>
            <div className="flex min-w-0 items-center gap-1 px-2 py-2.5"><span className="min-w-0 flex-1 break-words text-[14px] font-semibold tabular-nums text-foreground">{formatMeasurement(item)}</span><div className="ml-auto flex shrink-0">{runMates(item).length>1&&<div className="flex flex-col"><Button variant="ghost" size="icon" className="h-4 w-7 text-muted-foreground" aria-label={`Przesuń wcześniej ${item.label}`} disabled={runMates(item)[0]===item} onClick={()=>moveItem(item,-1)}><ChevronUp className="h-3.5 w-3.5" /></Button><Button variant="ghost" size="icon" className="h-4 w-7 text-muted-foreground" aria-label={`Przesuń dalej ${item.label}`} disabled={runMates(item).at(-1)===item} onClick={()=>moveItem(item,1)}><ChevronDown className="h-3.5 w-3.5" /></Button></div>}<Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" aria-label={`Edytuj ${item.label}`} title={`Edytuj ${item.label}`} onClick={()=>setEditor({item})}><Pencil className="h-3.5 w-3.5" /></Button><Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" aria-label={`Usuń ${item.label}`} title={`Usuń ${item.label}`} onClick={()=>removeItem(item)}><Trash2 className="h-3.5 w-3.5" /></Button></div></div>
          </div>{units.filter(u=>u.id===item.id).map(unit=><CabinetPartRows key={unit.id} unit={unit} onChange={interior=>commit(project.measurements.map(i=>i.id===item.id ? {...i,interior}:i))} onRestore={update=>restore(items=>{const target=items.find(i=>i.id===item.id);if(!target)return 'Ten mebel został już usunięty';const result=update(target.interior);return 'error' in result ? result.error : items.map(i=>i.id===item.id ? {...i,interior:result.interior}:i);})} />)}</div>)}</div>
        </div>
        <Button variant="outline" onClick={()=>setEditor({item:null})} className="mt-3 h-12 w-full rounded-2xl border-2 border-input bg-card text-[15px] font-semibold text-foreground"><Plus className="mr-1.5 h-4 w-4" />Dodaj wymiar</Button>
      </section>
      <PhotoSection project={project} onSave={savePhotos} onReadSketch={setSketch} />
    </main>
    <footer className="app-footer"><nav aria-label="Akcje projektu" className="grid grid-cols-[1fr_1fr_1fr_1.55fr] items-stretch gap-1.5">
      <FooterAction icon={Table2} label="Materiały" aria="Zestawienie materiałów (BOM)" onClick={()=>setBomOpen(true)} />
      <FooterAction icon={FileText} label="PDF" aria="Generuj PDF" onClick={()=>setPdfOpen(true)} />
      <FooterAction icon={ShieldAlert} label="Audyt" aria="Audyt Red Flags" onClick={()=>setRedFlagsOpen(true)} badge={warnings.length} critical={warnings.some(w=>w.severity==='critical')} />
      <Button onClick={()=>setVoiceOpen(true)} aria-label="Dograj / aktualizuj głosem" className="h-[60px] flex-col gap-0.5 rounded-[18px] px-2 text-[15px] font-extrabold leading-none shadow-[0_10px_22px_-12px_rgb(234_88_12/0.8)] [&_svg]:size-6"><Mic />Dograj głosem</Button>
    </nav></footer>
    {editor&&<MeasurementEditor item={editor.item} furnitureDefault={project.measurementMode==='furniture'} walls={[...(roomLayout?.walls.map(w=>w.id) ?? []), ...(roomLayout?.island ? ['island'] : [])]} onClose={()=>setEditor(null)} onSave={item=>{const next=editor.item ? project.measurements.map(i=>i.id===item.id ? item:i):[...project.measurements,item];if(!commit(next))return false;toast.success('Zapisano wymiar i zaktualizowano rysunki');return true;}} />}
    {layoutOpen&&<LayoutEditor layout={getRoomLayout(project)} onClose={()=>setLayoutOpen(false)} onSave={saveLayout} />}
    {deviationsOpen&&<DeviationsEditor layout={roomLayout} items={project.measurements} onClose={()=>setDeviationsOpen(false)} onSaveLayout={saveLayout} onSaveItems={items=>{if(!commit(items))return false;toast.success('Zapisano pomiar');return true;}} />}
    {islandOpen&&roomLayout&&<IslandEditor layout={roomLayout} onClose={()=>setIslandOpen(false)} onSave={saveLayout} />}
    {itemsOpen&&roomLayout&&<LayoutItemsEditor layout={roomLayout} warnings={warnings} onClose={()=>setItemsOpen(false)} onSave={saveLayout} />}
    {voiceOpen&&<VoiceUpdateDialog project={project} onClose={()=>setVoiceOpen(false)} onApply={applyVoice} />}
    {sketch&&<VoiceUpdateDialog key={sketch.length} project={project} sketch={sketch} onClose={()=>setSketch(null)} onApply={applyVoice} />}
    <RedFlagsDrawer open={redFlagsOpen} onOpenChange={setRedFlagsOpen} warnings={warnings} projectName={project.title} checklist={checklist} onEdit={(id,check)=>{const item=project.measurements.find(i=>i.id===id);if(!item)return false;if(!check){setRedFlagsOpen(false);setEditor({item});}return true;}} onVoice={()=>{setRedFlagsOpen(false);setVoiceOpen(true);}} />
    {bomOpen&&<BomDialog project={project} onClose={()=>setBomOpen(false)} />}
    <PdfSummaryModal open={pdfOpen} onOpenChange={setPdfOpen} project={project} warnings={warnings} />
  </div>;
}

/** Przycisk dolnego paska: ikona nad podpisem, opcjonalny licznik uwag. */
function FooterAction({icon:Icon,label,aria,onClick,badge=0,critical=false}:{icon:LucideIcon;label:string;aria:string;onClick:()=>void;badge?:number;critical?:boolean}){
  return <button type="button" aria-label={aria} onClick={onClick} className="relative flex h-[60px] min-w-0 flex-col items-center justify-center gap-1 rounded-[16px] text-[13px] font-bold text-foreground transition-colors hover:bg-secondary active:bg-secondary">
    <Icon className="h-[22px] w-[22px]" aria-hidden="true" />{label}
    {badge>0&&<span className={`absolute right-2 top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[12px] font-extrabold tabular-nums ${critical ? 'bg-status-danger text-primary-foreground' : 'bg-status-amber text-foreground'}`}>{badge}</span>}
  </button>;
}
