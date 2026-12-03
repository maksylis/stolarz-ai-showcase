import { Plus, Trash2 } from "lucide-react";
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
import type { RoomLayout } from "@/lib/layout";
import { describeDeviation, WALL_HEIGHT_PRESETS } from "@/lib/layout-items";
import type { ItemDeviation, MeasurementItem } from "@/lib/measurements";

type Where = "wall" | "floor" | "item";

const parse = (text: string) => {
  const value = Number(text.replace(",", ".").replace("−", "-").trim());
  return text.trim() && Number.isFinite(value) ? Math.round(value) : null;
};

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col justify-end gap-1">
      <label htmlFor={id} className="text-[11px] font-semibold leading-tight text-muted-foreground">
        {label}
      </label>
      {children}
      {hint && <p className="text-[10px] leading-tight text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Zmiana znaku wpisanej odchyłki bez szukania minusa na klawiaturze telefonu. */
const withSign = (text: string, sign: 1 | -1) => {
  const digits = text.replace(/^[\s+\-−]+/, "");
  return sign < 0 ? `-${digits}` : digits;
};

/**
 * Nierówności: pion ściany (punkt na długości + wysokość z przycisków albo wpisana), poziom
 * podłogi (wzdłuż ściany i od niej — także pod wyspą) i pomiary na szerokości pojedynczego mebla.
 */
export function DeviationsEditor({
  layout,
  items,
  onClose,
  onSaveLayout,
  onSaveItems,
}: {
  layout: RoomLayout | null;
  items: MeasurementItem[];
  onClose: () => void;
  onSaveLayout: (layout: RoomLayout) => boolean;
  onSaveItems: (items: MeasurementItem[]) => boolean;
}) {
  const furniture = items.filter((item) => item.dimensions);
  const [where, setWhere] = useState<Where>(layout ? "wall" : "item");
  const [wallId, setWallId] = useState(layout?.walls[0]?.id ?? "A");
  const [itemId, setItemId] = useState(furniture[0]?.id ?? "");
  const [itemSurface, setItemSurface] = useState<"floor" | "wall">("floor");
  const [along, setAlong] = useState("");
  const [height, setHeight] = useState("1200");
  const [fromWall, setFromWall] = useState("0");
  const [value, setValue] = useState("");
  const wallMode = where === "wall" || (where === "item" && itemSurface === "wall");

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    const alongMm = parse(along);
    const valueMm = parse(value);
    const heightMm = parse(height);
    if (alongMm === null || alongMm < 0) return void toast.error("Podaj odległość (mm)");
    if (valueMm === null || Math.abs(valueMm) > 300)
      return void toast.error("Odchyłka: liczba mm (np. -10 albo 12)");
    if (wallMode && (heightMm === null || heightMm < 0))
      return void toast.error("Podaj wysokość pomiaru");
    if (where === "item") {
      const item = furniture.find((entry) => entry.id === itemId);
      if (!item) return void toast.error("Wybierz mebel");
      const deviation: ItemDeviation = {
        surface: itemSurface,
        alongMm,
        heightMm: itemSurface === "wall" ? heightMm : null,
        valueMm,
      };
      if (
        onSaveItems(
          items.map((entry) =>
            entry.id === item.id
              ? { ...entry, deviations: [...(entry.deviations ?? []), deviation] }
              : entry,
          ),
        )
      ) {
        setAlong("");
        setValue("");
      }
      return;
    }
    if (!layout) return;
    const fromWallMm = parse(fromWall) ?? 0;
    const next: RoomLayout = {
      ...layout,
      deviations: [
        ...layout.deviations,
        {
          id: `odchylka-${crypto.randomUUID()}`,
          surface: where,
          wallId,
          alongMm,
          heightMm: where === "wall" ? heightMm : null,
          floorFromWallMm: where === "floor" ? Math.max(0, fromWallMm) : null,
          valueMm,
        },
      ],
    };
    if (onSaveLayout(next)) {
      setAlong("");
      setValue("");
    }
  };

  const removeItemDeviation = (id: string, index: number) =>
    onSaveItems(
      items.map((entry) =>
        entry.id === id
          ? { ...entry, deviations: entry.deviations!.filter((_, i) => i !== index) }
          : entry,
      ),
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] max-w-[380px] overflow-y-auto rounded-lg">
        <DialogHeader>
          <DialogTitle>Nierówności ścian i podłogi</DialogTitle>
        </DialogHeader>
        <ul className="divide-y divide-border py-2 text-[12px]" aria-label="Zmierzone nierówności">
          {layout?.deviations.map((dev) => (
            <li key={dev.id} className="flex items-center gap-1 py-1.5">
              <span className="min-w-0 flex-1">{describeDeviation(dev)}</span>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 hover:text-destructive"
                aria-label={`Usuń ${describeDeviation(dev)}`}
                onClick={() =>
                  onSaveLayout({
                    ...layout,
                    deviations: layout.deviations.filter((item) => item.id !== dev.id),
                  })
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
          {furniture.flatMap((item) =>
            (item.deviations ?? []).map((dev, i) => {
              const text = describeDeviation(dev, item.label);
              return (
                <li key={`${item.id}-${i}`} className="flex items-center gap-1 py-1.5">
                  <span className="min-w-0 flex-1">{text}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 hover:text-destructive"
                    aria-label={`Usuń ${text}`}
                    onClick={() => removeItemDeviation(item.id, i)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              );
            }),
          )}
          {!layout?.deviations.length && !furniture.some((item) => item.deviations?.length) && (
            <li className="py-3 text-center text-muted-foreground">
              Brak pomiarów — dodaj pierwszy poniżej.
            </li>
          )}
        </ul>
        <form onSubmit={add} className="space-y-2 rounded-md border border-border p-3">
          <div
            className="grid grid-cols-3 gap-1 rounded-md bg-secondary p-1"
            role="group"
            aria-label="Gdzie zmierzono"
          >
            {(
              [
                ["wall", "Ściana"],
                ["floor", "Podłoga"],
                ["item", "Mebel"],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                variant="ghost"
                size="sm"
                disabled={key !== "item" && !layout}
                aria-pressed={where === key}
                onClick={() => setWhere(key)}
                className={`h-8 text-xs ${where === key ? "bg-card" : ""}`}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {where === "item" ? (
              <>
                <Field id="dev-item" label="Mebel">
                  <select
                    id="dev-item"
                    value={itemId}
                    onChange={(e) => setItemId(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm"
                  >
                    {furniture.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field id="dev-item-surface" label="Co zmierzono">
                  <select
                    id="dev-item-surface"
                    value={itemSurface}
                    onChange={(e) => setItemSurface(e.target.value === "wall" ? "wall" : "floor")}
                    className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm"
                  >
                    <option value="floor">Podłoga pod meblem</option>
                    <option value="wall">Ściana za meblem</option>
                  </select>
                </Field>
              </>
            ) : (
              <Field id="dev-wall" label={where === "floor" ? "Ściana odniesienia" : "Ściana"}>
                <select
                  id="dev-wall"
                  value={wallId}
                  onChange={(e) => setWallId(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm"
                >
                  {layout?.walls.map((wall) => (
                    <option key={wall.id} value={wall.id}>
                      Ściana {wall.id}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field
              id="dev-along"
              label={where === "item" ? "Od lewego boku mebla (mm)" : "Od lewego końca ściany (mm)"}
            >
              <Input
                id="dev-along"
                type="number"
                inputMode="numeric"
                className="h-10"
                value={along}
                onChange={(e) => setAlong(e.target.value)}
              />
            </Field>
            {where === "floor" && (
              <Field
                id="dev-from-wall"
                label="Odległość od ściany (mm)"
                hint="0 = przy samej ścianie"
              >
                <Input
                  id="dev-from-wall"
                  type="number"
                  inputMode="numeric"
                  className="h-10"
                  value={fromWall}
                  onChange={(e) => setFromWall(e.target.value)}
                />
              </Field>
            )}
            <Field id="dev-value" label="Odchyłka (mm)">
              <Input
                id="dev-value"
                inputMode="numeric"
                className="h-10"
                placeholder="np. 10"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </Field>
          </div>
          <div className="space-y-1">
            <div className="grid grid-cols-2 gap-1" role="group" aria-label="Znak odchyłki">
              {(
                [
                  [1, wallMode ? "+ wystaje do środka" : "+ w górę"],
                  [-1, wallMode ? "− ucieka" : "− spadek"],
                ] as const
              ).map(([sign, label]) => {
                const active =
                  sign < 0 ? value.trim().startsWith("-") : !value.trim().startsWith("-");
                return (
                  <Button
                    key={sign}
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-pressed={active}
                    onClick={() => setValue(withSign(value, sign))}
                    className={`h-9 text-xs ${active ? "border-primary font-bold text-primary" : ""}`}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
            <p className="text-[10px] leading-tight text-muted-foreground">
              +10 = wystaje do środka / w górę, −10 = ucieka / spadek
            </p>
          </div>
          {wallMode && (
            <div className="space-y-1">
              <div className="grid grid-cols-3 gap-1" role="group" aria-label="Wysokość pomiaru">
                {WALL_HEIGHT_PRESETS.map((preset) => (
                  <Button
                    key={preset.label}
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-pressed={height === String(preset.heightMm)}
                    onClick={() => setHeight(String(preset.heightMm))}
                    className={`h-8 text-xs ${height === String(preset.heightMm) ? "border-primary text-primary" : ""}`}
                  >
                    {preset.label} {preset.heightMm}
                  </Button>
                ))}
              </div>
              <Field id="dev-height" label="Wysokość pomiaru (mm)">
                <Input
                  id="dev-height"
                  type="number"
                  inputMode="numeric"
                  value={height}
                  onChange={(e) => setHeight(e.target.value)}
                />
              </Field>
            </div>
          )}
          <Button type="submit" className="w-full">
            <Plus className="mr-1 h-4 w-4" />
            Dodaj pomiar
          </Button>
        </form>
        <DialogFooter className="mt-2">
          <Button type="button" variant="outline" className="w-full" onClick={onClose}>
            Zamknij
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
