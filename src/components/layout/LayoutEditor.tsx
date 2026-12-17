import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  cornerCount,
  createLayout,
  layoutShape,
  SHAPES,
  wallName,
  type LayoutShape,
  type RoomLayout,
} from "@/lib/layout";

const MIN_ANGLE = 30;
const MAX_ANGLE = 150;

const parseMm = (text: string) => {
  const value = Number(text.trim());
  return text.trim() && Number.isInteger(value) && value >= 10 && value <= 30000 ? value : null;
};
const parseAngle = (text: string) => {
  const value = Number(text.replace(",", ".").trim());
  return text.trim() && Number.isFinite(value) ? value : null;
};

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-[11px] font-semibold text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

/** Ściany, kąty narożników, wysokość i skos sufitu. Odległości liczone od lewego końca ściany. */
export function LayoutEditor({
  layout,
  onClose,
  onSave,
}: {
  layout: RoomLayout | null;
  onClose: () => void;
  onSave: (layout: RoomLayout) => boolean;
}) {
  const start = layout ?? createLayout("L");
  const [shape, setShape] = useState<LayoutShape>(layoutShape(start));
  const [lengths, setLengths] = useState(start.walls.map((wall) => String(wall.lengthMm)));
  const [corners, setCorners] = useState(start.cornersDeg.map(String));
  const [height, setHeight] = useState(start.heightMm ? String(start.heightMm) : "");
  const [sloped, setSloped] = useState(Boolean(start.ceilingSlope));
  const [slopeWall, setSlopeWall] = useState(start.ceilingSlope?.wallId ?? "A");
  const [slopeLow, setSlopeLow] = useState(String(start.ceilingSlope?.lowHeightMm ?? ""));
  const [slopeWidth, setSlopeWidth] = useState(String(start.ceilingSlope?.widthMm ?? ""));

  const { walls, closed } = SHAPES[shape];
  const changeShape = (next: LayoutShape) => {
    const count = SHAPES[next].walls;
    setShape(next);
    setLengths((old) => Array.from({ length: count }, (_, i) => old[i] ?? ""));
    setCorners((old) =>
      Array.from(
        { length: cornerCount({ walls: Array(count), closed: SHAPES[next].closed }) },
        (_, i) => old[i] ?? "90",
      ),
    );
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const values = lengths.map(parseMm);
    if (values.some((value) => value === null)) {
      toast.error("Podaj długość każdej ściany (10–30000 mm)");
      return;
    }
    const angles = corners.map(parseAngle);
    if (angles.some((angle) => angle === null || angle < MIN_ANGLE || angle > MAX_ANGLE)) {
      toast.error(`Kąt narożnika: ${MIN_ANGLE}–${MAX_ANGLE}°`);
      return;
    }
    const heightMm = height.trim() ? parseMm(height) : null;
    if (height.trim() && heightMm === null) {
      toast.error("Wysokość pomieszczenia: 10–30000 mm");
      return;
    }
    let ceilingSlope: RoomLayout["ceilingSlope"] = null;
    if (sloped) {
      const low = parseMm(slopeLow);
      const width = parseMm(slopeWidth);
      if (low === null || width === null) {
        toast.error("Skos sufitu: podaj wysokość przy ścianie i szerokość skosu");
        return;
      }
      if (heightMm !== null && low >= heightMm) {
        toast.error("Skos sufitu: wysokość przy ścianie musi być niższa od pomieszczenia");
        return;
      }
      // Skos wzdłuż ściany (z nagrania) zostaje wzdłuż tej samej ściany.
      const side = start.ceilingSlope?.wallId === slopeWall ? start.ceilingSlope.side : undefined;
      ceilingSlope = {
        wallId: slopeWall,
        lowHeightMm: low,
        widthMm: width,
        ...(side ? { side } : {}),
      };
    }
    const next: RoomLayout = {
      ...createLayout(shape),
      walls: values.map((lengthMm, i) => ({ id: wallName(i), lengthMm: lengthMm! })),
      cornersDeg: angles as number[],
      closed,
      // Orientacja rysunku zostaje, dopóki nie zmienia się kształt.
      firstWall:
        layout && layoutShape(layout) === shape ? layout.firstWall : createLayout(shape).firstWall,
      heightMm,
      ceilingSlope,
      // Okna, drzwi i instalacje zostają na ścianach, które nadal istnieją.
      island: start.island && start.island.wallId < wallName(values.length) ? start.island : null,
      openings: start.openings.filter((item) => item.wallId < wallName(values.length)),
      deviations: start.deviations.filter((item) => item.wallId < wallName(values.length)),
      installations: start.installations.filter((item) => item.wallId < wallName(values.length)),
    };
    if (onSave(next)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-[380px] overflow-y-auto rounded-lg">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>Ściany i obrys</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div
              className="grid grid-cols-4 gap-1 rounded-md bg-secondary p-1"
              role="group"
              aria-label="Kształt układu"
            >
              {(Object.keys(SHAPES) as LayoutShape[]).map((key) => (
                <Button
                  key={key}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={shape === key}
                  onClick={() => changeShape(key)}
                  className={`h-8 px-1 text-xs ${shape === key ? "bg-card" : ""}`}
                >
                  {SHAPES[key].label}
                </Button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Ściany A, B, C… od lewej, zgodnie z ruchem wskazówek zegara, patrząc ze środka.
              {!closed && walls > 1 ? " Strona bez ściany zostaje otwarta (np. na salon)." : ""}
            </p>
            <div className="space-y-2">
              {Array.from({ length: walls }, (_, i) => (
                <div key={i} className="space-y-2">
                  <Field id={`wall-${wallName(i)}`} label={`Ściana ${wallName(i)} (mm)`}>
                    <Input
                      id={`wall-${wallName(i)}`}
                      type="number"
                      inputMode="numeric"
                      value={lengths[i] ?? ""}
                      onChange={(e) =>
                        setLengths((old) => old.map((v, j) => (j === i ? e.target.value : v)))
                      }
                    />
                  </Field>
                  {i < corners.length && (
                    <Field
                      id={`corner-${i}`}
                      label={`Narożnik ${wallName(i)}/${wallName((i + 1) % walls)} — kąt wewnętrzny (°)`}
                    >
                      <Input
                        id={`corner-${i}`}
                        type="number"
                        inputMode="decimal"
                        step="0.1"
                        value={corners[i] ?? ""}
                        onChange={(e) =>
                          setCorners((old) => old.map((v, j) => (j === i ? e.target.value : v)))
                        }
                      />
                    </Field>
                  )}
                </div>
              ))}
            </div>
            <Field id="room-height" label="Wysokość pomieszczenia (mm, opcjonalnie)">
              <Input
                id="room-height"
                type="number"
                inputMode="numeric"
                value={height}
                onChange={(e) => setHeight(e.target.value)}
              />
            </Field>
            <div className="space-y-2 rounded-md border border-border p-3">
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={sloped}
                  onChange={(e) => setSloped(e.target.checked)}
                  aria-label="Skos sufitu"
                />
                Skos sufitu
              </label>
              {sloped && (
                <div className="grid grid-cols-3 gap-2">
                  <Field id="slope-wall" label="Opada ku ścianie">
                    <select
                      id="slope-wall"
                      value={slopeWall}
                      onChange={(e) => setSlopeWall(e.target.value)}
                      className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm"
                    >
                      {Array.from({ length: walls }, (_, i) => (
                        <option key={i} value={wallName(i)}>
                          {wallName(i)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field id="slope-low" label="Wys. przy ścianie">
                    <Input
                      id="slope-low"
                      type="number"
                      inputMode="numeric"
                      value={slopeLow}
                      onChange={(e) => setSlopeLow(e.target.value)}
                    />
                  </Field>
                  <Field id="slope-width" label="Szerokość skosu">
                    <Input
                      id="slope-width"
                      type="number"
                      inputMode="numeric"
                      value={slopeWidth}
                      onChange={(e) => setSlopeWidth(e.target.value)}
                    />
                  </Field>
                </div>
              )}
            </div>
          </div>
          <DialogFooter className="flex-row gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
              Anuluj
            </Button>
            <Button type="submit" className="flex-1">
              Zapisz układ
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
