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
import { ISLAND_DEFAULTS, type KitchenIsland, type RoomLayout } from "@/lib/layout";

type NumberKey =
  | "alongMm"
  | "gapMm"
  | "lengthMm"
  | "kitchenDepthMm"
  | "salonDepthMm"
  | "overhangMm"
  | "heightMm"
  | "plinthMm";

const FIELDS: Array<{ key: NumberKey; label: string; twoSided?: boolean }> = [
  { key: "alongMm", label: "Od lewego końca ściany (mm)" },
  { key: "gapMm", label: "Przejście od ciągu ściany (mm)" },
  { key: "lengthMm", label: "Długość wyspy (mm)" },
  { key: "kitchenDepthMm", label: "Głębokość korpusu od kuchni" },
  { key: "salonDepthMm", label: "Głębokość korpusu od salonu", twoSided: true },
  { key: "overhangMm", label: "Występ barowy blatu (od salonu)" },
  { key: "heightMm", label: "Wysokość korpusu z cokołem" },
  { key: "plinthMm", label: "Cokół (ze wszystkich stron)" },
];

/** Wyspa kuchenna: położenie względem ściany, wymiary, układ jedno- lub dwustronny. */
export function IslandEditor({
  layout,
  onClose,
  onSave,
}: {
  layout: RoomLayout;
  onClose: () => void;
  onSave: (layout: RoomLayout) => boolean;
}) {
  const start: KitchenIsland = layout.island ?? {
    ...ISLAND_DEFAULTS,
    // Domyślnie przy najdłuższej ścianie, na jej środku.
    wallId: layout.walls.reduce((a, b) => (b.lengthMm > a.lengthMm ? b : a)).id,
    alongMm: Math.max(
      0,
      Math.round((Math.max(...layout.walls.map((w) => w.lengthMm)) - ISLAND_DEFAULTS.lengthMm) / 2),
    ),
  };
  const [wallId, setWallId] = useState(start.wallId);
  const [rotation, setRotation] = useState<0 | 90>(start.rotationDeg);
  const [twoSided, setTwoSided] = useState(start.twoSided);
  const [values, setValues] = useState<Record<NumberKey, string>>(
    Object.fromEntries(FIELDS.map((field) => [field.key, String(start[field.key])])) as Record<
      NumberKey,
      string
    >,
  );

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = {} as Record<NumberKey, number>;
    for (const field of FIELDS) {
      const value = Number(values[field.key]);
      if (!values[field.key].trim() || !Number.isFinite(value) || value < 0) {
        toast.error(`Podaj: ${field.label.toLowerCase()}`);
        return;
      }
      parsed[field.key] = Math.round(value);
    }
    const island: KitchenIsland = { ...parsed, wallId, rotationDeg: rotation, twoSided };
    if (onSave({ ...layout, island })) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-[380px] overflow-y-auto rounded-lg">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>Wyspa kuchenna</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2 py-4">
            <div className="space-y-1">
              <label
                htmlFor="island-wall"
                className="text-[11px] font-semibold text-muted-foreground"
              >
                Ściana odniesienia
              </label>
              <select
                id="island-wall"
                value={wallId}
                onChange={(e) => setWallId(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm"
              >
                {layout.walls.map((wall) => (
                  <option key={wall.id} value={wall.id}>
                    Ściana {wall.id}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="island-rotation"
                className="text-[11px] font-semibold text-muted-foreground"
              >
                Ustawienie
              </label>
              <select
                id="island-rotation"
                value={rotation}
                onChange={(e) => setRotation(Number(e.target.value) === 90 ? 90 : 0)}
                className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm"
              >
                <option value={0}>Równolegle (0°)</option>
                <option value={90}>Prostopadle (90°)</option>
              </select>
            </div>
            <label className="col-span-2 flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={twoSided}
                onChange={(e) => setTwoSided(e.target.checked)}
              />
              Dwustronna (szafki od kuchni i od salonu)
            </label>
            {FIELDS.filter((field) => !field.twoSided || twoSided).map((field) => (
              <div key={field.key} className="space-y-1">
                <label
                  htmlFor={`island-${field.key}`}
                  className="text-[11px] font-semibold leading-tight text-muted-foreground"
                >
                  {field.label}
                </label>
                <Input
                  id={`island-${field.key}`}
                  type="number"
                  inputMode="numeric"
                  value={values[field.key]}
                  onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
                />
              </div>
            ))}
            <p className="col-span-2 text-[11px] text-muted-foreground">
              Przejście mierzone od krawędzi blatu (albo frontów, albo ściany) do blatu wyspy.
              Jednostronna: plecy z płyty 18 mm od salonu. Szafki przypisz do wyspy w edycji mebla.
            </p>
          </div>
          <DialogFooter className="flex-row gap-2">
            {layout.island && (
              <Button
                type="button"
                variant="outline"
                className="flex-1 text-destructive"
                onClick={() => onSave({ ...layout, island: null }) && onClose()}
              >
                Usuń wyspę
              </Button>
            )}
            <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
              Anuluj
            </Button>
            <Button type="submit" className="flex-1">
              Zapisz
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
