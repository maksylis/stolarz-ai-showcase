import { lazy, memo, Suspense, useMemo, useState } from "react";
import { Box, Layers, PanelTop, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RoomPlanSvg } from "@/components/RoomPlanSvg";
import { getCabinetUnits, sideBlendaMm } from "@/lib/furniture";
import { DimensionEditDialog } from "@/components/DimensionEditDialog";
import { describeTarget, type EditTarget } from "@/lib/dimension-edit";
import { unplacedRoomItems } from "@/lib/layout";
import { planLegend } from "@/lib/layout-items";
import {
  IslandView,
  LayoutPlanView,
  rowUnits,
  useLayoutData,
  WallView,
} from "@/components/layout/LayoutViews";
import { flagSeverityFor, type MeasurementProject } from "@/lib/measurements";
import type { UnitFlags } from "@/components/layout/LayoutFurniture";
import { FurniturePlan } from "./FurniturePlan";

const loadCabinet = () => import("./CabinetScene");
const CabinetScene = lazy(loadCabinet);
// Scena całej kuchni: osobny plik, ładowany dopiero po wejściu w widok 3D.
const loadLayout = () => import("@/components/layout/LayoutScene");
const LayoutScene = lazy(loadLayout);
const loadScene = () => {
  void loadCabinet();
  void loadLayout();
};
/** Wybór w widoku ścian: ściana układu albo meble bez przypisania. */
const FURNITURE = "meble";
/** Widoki wyspy w wyborze ścian. */
const ISLAND_SIDES = { "wyspa-kuchnia": "kitchen", "wyspa-salon": "salon" } as const;
// memo: okna i powiadomienia na ekranie wyników nie przerysowują rysunków.
/** suspend3d: na czas nagrywania głosu bryła 3D jest odmontowana (pamięć Safari na iPhonie). */
export const ProjectDrawing = memo(function ProjectDrawing({
  project,
  suspend3d = false,
  initialView,
  onApplyEdit,
}: {
  project: MeasurementProject;
  suspend3d?: boolean;
  initialView?: "top" | "front" | "3d";
  /** Zapis wymiaru poprawionego dotknięciem etykiety; zwraca komunikat błędu albo null. */
  onApplyEdit?: (target: EditTarget, valueMm: number) => string | null;
}) {
  const [view, setView] = useState<string>(
    initialView ?? (project.measurementMode === "furniture" ? "front" : "top"),
  );
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const editable = Boolean(onApplyEdit);
  const field = editing ? describeTarget(project, editing) : null;
  const openEdit = (event: React.SyntheticEvent) => {
    const tag = (event.target as Element).closest?.("[data-edit]");
    if (tag && onApplyEdit) setEditing(JSON.parse(tag.getAttribute("data-edit")!) as EditTarget);
  };
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const [wallView, setWallView] = useState("");
  const [reset, setReset] = useState(0);
  const [whole, setWhole] = useState(true);
  const units = useMemo(() => getCabinetUnits(project), [project]);
  const data = useLayoutData(project);
  const layout = data?.layout ?? null;
  // Widok z przodu "Meble": tylko meble bez przypisania do ściany, gdy układ istnieje.
  const loose = useMemo(() => (data ? rowUnits(data.placement.unassigned) : units), [data, units]);
  const unplaced = useMemo(() => unplacedRoomItems(project), [project]);
  const legend = useMemo(() => (layout ? planLegend(layout) : []), [layout]);
  // Meble z uwagą audytu podświetlone na rzucie i ścianach (ten sam audyt co okno Red Flags).
  const flagged = useMemo<UnitFlags>(
    () =>
      new Map(
        units.flatMap((u) => {
          const level = flagSeverityFor(u.id, project.redFlags);
          return level ? [[u.id, level] as const] : [];
        }),
      ),
    [units, project.redFlags],
  );
  const selectedId = units.some((u) => u.id === selected) ? selected : (units[0]?.id ?? "");
  // "Pojedynczy mebel": tylko wybrany moduł, postawiony na podłodze — nie cały rząd obok siebie.
  const single = useMemo(
    () =>
      data && !whole
        ? units
            .filter((u) => u.id === selectedId)
            // Lewa blenda boczna stoi obok korpusu, więc mebel zaczyna się za nią.
            .map((u) => ({ ...u, xMm: sideBlendaMm(u), yMm: 0 }))
        : units,
    [data, whole, units, selectedId],
  );
  // Widok ścian: wybrana ściana albo meble (gdy są, a ściany nie wybrano).
  const islandView =
    data?.placement.island && wallView in ISLAND_SIDES
      ? ISLAND_SIDES[wallView as keyof typeof ISLAND_SIDES]
      : null;
  const wallId = islandView
    ? wallView
    : layout?.walls.some((w) => w.id === wallView)
      ? wallView
      : wallView === FURNITURE && loose.length
        ? FURNITURE
        : (layout?.walls[0]?.id ?? FURNITURE);
  const layoutTop = view === "top" && layout !== null;
  // 3D całego układu, gdy są ściany (przełącznik: pojedynczy mebel).
  const room3d = view === "3d" && data !== null && whole;
  const layoutFront = view === "front" && layout !== null && wallId !== FURNITURE;
  // Rzut pomieszczenia z pomiarów; same szafki (bez wymiarów pomieszczenia) pokazujemy jako moduły.
  const roomTop =
    !layoutTop &&
    view === "top" &&
    project.measurementMode === "room" &&
    (!units.length || project.measurements.some((item) => !item.dimensions));
  const empty =
    layoutTop || layoutFront || room3d
      ? false
      : roomTop
        ? !project.measurements.length
        : !units.length;
  const tabs = [
    { id: "top", label: "Rzut z góry", Icon: Layers },
    { id: "front", label: layout ? "Ściany (2D)" : "Widok mebla (2D)", Icon: PanelTop },
    { id: "3d", label: "Bryła 3D", Icon: Box },
  ];
  return (
    <section className="mx-3 mt-2" aria-label="Rysunek techniczny">
      <div
        role="tablist"
        aria-label="Widok rysunku"
        className="mb-2 grid grid-cols-3 gap-1.5 rounded-2xl bg-secondary p-1.5"
      >
        {tabs.map(({ id, label, Icon }) => (
          <Button
            key={id}
            role="tab"
            aria-selected={view === id}
            aria-controls="drawing-panel"
            id={`view-${id}`}
            variant="ghost"
            onClick={() => setView(id)}
            onPointerDown={id === "3d" ? () => void loadScene() : undefined}
            className={`h-12 min-w-0 flex-col gap-0.5 rounded-xl px-1 text-[15px] font-bold leading-tight transition ${view === id ? "bg-slate-surface text-slate-surface-foreground shadow-sm hover:bg-slate-surface hover:text-slate-surface-foreground" : "text-muted-foreground"}`}
          >
            <Icon className="h-5 w-5" />
            {label}
          </Button>
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border border-input bg-card p-1 shadow-sm">
        <div
          role="tabpanel"
          id="drawing-panel"
          aria-labelledby={`view-${view}`}
          onClick={openEdit}
          onKeyDown={(event) => {
            if (event.key === "Enter") openEdit(event);
          }}
          className="tech-grid tech-drawing relative h-[310px] overflow-hidden rounded-xl border border-border"
        >
          {empty ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-muted-foreground">
              <Box className="h-8 w-8" />
              <p className="text-sm">
                {roomTop ? "Brak pomiarów pomieszczenia" : "Brak modułów meblowych"}
              </p>
            </div>
          ) : view === "3d" && suspend3d ? (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
              Bryła 3D wstrzymana na czas nagrywania
            </div>
          ) : view === "3d" ? (
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  Wczytywanie bryły…
                </div>
              }
            >
              {room3d ? (
                <LayoutScene
                  key={reset}
                  data={data!}
                  selectedId={selectedId}
                  // Podpis mebla dopiero po wybraniu go z listy — domyślny pierwszy mebel nie dostaje etykiety.
                  selectedLabel={selected ? (units.find((u) => u.id === selectedId)?.label ?? "") : ""}
                />
              ) : (
                <CabinetScene
                  key={reset}
                  units={single}
                  sideBlendas={data !== null && !whole}
                  open={open}
                  selectedId={selectedId}
                  onEdit={
                    onApplyEdit
                      ? (axis) => setEditing({ kind: "cabinet", id: selectedId, axis })
                      : undefined
                  }
                />
              )}
            </Suspense>
          ) : layoutTop ? (
            <LayoutPlanView data={data!} editable={editable} flagged={flagged} />
          ) : layoutFront ? (
            islandView ? (
              <IslandView data={data!} side={islandView} />
            ) : (
              <WallView data={data!} wallId={wallId} editable={editable} flagged={flagged} />
            )
          ) : roomTop ? (
            <RoomPlanSvg measurements={project.measurements} />
          ) : (
            <FurniturePlan
              units={view === "front" && layout ? loose : units}
              numbers={view === "front" && layout ? data?.numbers : undefined}
              top={view === "top"}
            />
          )}
        </div>
      </div>
      {layoutTop && legend.length > 0 && (
        <p className="mt-1.5 px-1 text-[13px] leading-snug text-muted-foreground" aria-label="Oznaczenia na rzucie">
          Oznaczenia: {legend.join(", ")}
        </p>
      )}
      {(layoutTop || (view === "front" && layout)) && unplaced.length > 0 && (
        <div className="mt-2 text-[14px] text-muted-foreground" aria-label="Poza rysunkiem">
          <p className="font-semibold">Poza rysunkiem (brak ściany lub odległości):</p>
          <ul>
            {unplaced.map((text) => (
              <li key={text}>• {text}</li>
            ))}
          </ul>
        </div>
      )}
      {view === "front" && layout && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            aria-label="Ściana"
            value={wallId}
            onChange={(e) => setWallView(e.target.value)}
            className="h-12 min-w-0 flex-1 rounded-xl border border-input bg-card px-3 text-[17px] font-semibold text-foreground"
          >
            {layout.walls.map((w) => (
              <option key={w.id} value={w.id}>
                Ściana {w.id} ({w.lengthMm} mm)
              </option>
            ))}
            {data?.placement.island && (
              <>
                <option value="wyspa-kuchnia">Wyspa od kuchni</option>
                <option value="wyspa-salon">Wyspa od salonu</option>
              </>
            )}
            {loose.length > 0 && (
              <option value={FURNITURE}>
                {loose.length === units.length ? "Meble (widok z przodu)" : "Meble bez przypisania"}
              </option>
            )}
          </select>
        </div>
      )}
      {units.length > 0 && view === "3d" && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {view === "3d" && data && (
            <Button
              variant="outline"
              size="sm"
              aria-pressed={whole}
              onClick={() => setWhole(!whole)}
              className={`h-11 border border-input text-[15px] font-semibold ${room3d ? "order-2" : ""}`}
            >
              {whole ? "Pojedynczy mebel" : "Pomieszczenie"}
            </Button>
          )}
          {view === "3d" && !room3d && (
            <>
              <Button
                variant="outline"
                size="sm"
                aria-pressed={open}
                onClick={() => setOpen(!open)}
                className="h-11 border border-input text-[15px] font-semibold"
              >
                <PanelTop className="mr-1 h-4 w-4" />
                {open ? "Wnętrze" : "Fronty zamknięte"}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-11 w-11"
                title="Przywróć widok"
                aria-label="Przywróć widok"
                onClick={() => setReset(reset + 1)}
              >
                <RotateCcw className="h-4 w-4" />
              </Button>
            </>
          )}
          <select
            aria-label="Moduł z wymiarami"
            value={selectedId}
            onChange={(e) => setSelected(e.target.value)}
            // Osobny wiersz na całą szerokość (w 3D całej kuchni obok przycisku); 16+ px, żeby iPhone nie przybliżał.
            className={`h-12 rounded-xl border border-input bg-card px-3 text-[17px] font-semibold text-foreground ${room3d ? "order-1 min-w-0 flex-1" : "w-full basis-full"}`}
          >
            {units.map((u, i) => (
              <option key={u.id} value={u.id}>
                {String(i + 1).padStart(2, "0")} · {u.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {editing && field && onApplyEdit && (
        <DimensionEditDialog
          key={JSON.stringify(editing)}
          field={field}
          onClose={() => setEditing(null)}
          onSubmit={(value) => onApplyEdit(editing, value)}
        />
      )}
    </section>
  );
});
