import { Pencil, Plus, Trash2 } from "lucide-react";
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
import { flagSeverityFor, type RedFlagWarning } from "@/lib/measurements";
import {
  describeInstallation,
  describeOpening,
  INSTALLATION_KINDS,
  INSTALLATION_NAMES,
  normalizeInstallations,
  normalizeOpenings,
  POINT_KINDS,
  type InstallationKind,
} from "@/lib/layout-items";

type Kind = "window" | "door" | InstallationKind;

interface FieldSpec {
  key: string;
  label: string;
  type?: "number" | "checkbox" | "hinge" | "wall";
  required?: boolean;
  placeholder?: string;
  /** Pole schowane pod "Szczegóły" (rzadko mierzone). */
  more?: boolean;
  /** Pole widoczne tylko dla gniazdka/przyłącza na ścianie albo w podłodze. */
  place?: Place;
}

type Place = "wall" | "floor";

const WHERE: FieldSpec[] = [
  { key: "wallId", label: "Ściana", type: "wall" },
  { key: "alongMm", label: "Od lewego końca ściany (mm)", required: true },
];

/** Pola formularza dla każdego rodzaju elementu (wszystko w mm od podłogi / lica ściany). */
const FIELDS: Record<Kind, FieldSpec[]> = {
  window: [
    ...WHERE,
    { key: "widthMm", label: "Szerokość okna (mm)", required: true },
    { key: "bottomMm", label: "Wysokość dolnej krawędzi od podłogi (mm)" },
    { key: "heightMm", label: "Wysokość okna (mm)" },
    { key: "hinge", label: "Zawiasy skrzydła", type: "hinge", more: true },
    {
      key: "sill.topMm",
      label: "Parapet: góra od podłogi (mm)",
      placeholder: "= dół okna",
      more: true,
    },
    { key: "sill.thicknessMm", label: "Parapet: grubość (mm)", placeholder: "20", more: true },
    {
      key: "sill.projectionMm",
      label: "Parapet: wystaje ze ściany (mm)",
      placeholder: "40",
      more: true,
    },
    {
      key: "sill.sideOverhangMm",
      label: "Parapet: występ na boki (mm)",
      placeholder: "0",
      more: true,
    },
    { key: "revealMm", label: "Głębokość wnęki (mm)", placeholder: "np. 250", more: true },
    {
      key: "counterInNiche",
      label: "Blat wchodzi we wnękę okienną",
      type: "checkbox",
      more: true,
    },
  ],
  door: [
    ...WHERE,
    { key: "widthMm", label: "Szerokość drzwi (mm)", required: true },
    { key: "heightMm", label: "Wysokość drzwi (mm)" },
    { key: "frameMm", label: "Opaska / ościeżnica (mm)", placeholder: "np. 60", more: true },
    { key: "hinge", label: "Zawiasy skrzydła", type: "hinge", more: true },
    { key: "opensInward", label: "Otwierane do środka", type: "checkbox", more: true },
  ],
  ...(Object.fromEntries(
    INSTALLATION_KINDS.map((kind): [InstallationKind, FieldSpec[]] => {
      if (POINT_KINDS.has(kind)) {
        return [
          kind,
          [
            ...WHERE,
            { key: "heightMm", label: "Wysokość od podłogi (mm)", place: "wall" },
            {
              key: "floorFromWallMm",
              label: "Odległość od ściany (mm)",
              place: "floor",
              required: true,
            },
            { key: "protrudeMm", label: "Ile wystaje (mm)", placeholder: "np. 50" },
          ],
        ];
      }
      if (kind === "riser") {
        return [
          kind,
          [
            ...WHERE,
            { key: "diameterMm", label: "Średnica" },
            { key: "protrudeMm", label: "Odstanie od ściany (do zewnętrznej krawędzi)" },
            { key: "widthMm", label: "Szerokość obudowy (pion prostokątny)", more: true },
          ],
        ];
      }
      if (kind === "pipe") {
        return [
          kind,
          [
            ...WHERE,
            { key: "heightMm", label: "Początek: wysokość osi" },
            { key: "toAlongMm", label: "Koniec: od lewego końca ściany" },
            { key: "toHeightMm", label: "Koniec: wysokość osi" },
            { key: "diameterMm", label: "Średnica" },
            { key: "protrudeMm", label: "Odsunięcie osi od ściany" },
          ],
        ];
      }
      return [
        kind,
        [
          ...WHERE,
          { key: "widthMm", label: "Szerokość", required: true },
          { key: "heightMm", label: "Dolna krawędź od podłogi" },
          { key: "sizeHeightMm", label: "Wysokość elementu" },
          ...(kind === "radiator"
            ? [{ key: "protrudeMm", label: "Odstanie od ściany (głębokość)" }]
            : []),
        ],
      ];
    }),
  ) as Record<InstallationKind, FieldSpec[]>),
};

const KIND_NAMES: Record<Kind, string> = { window: "Okno", door: "Drzwi", ...INSTALLATION_NAMES };

const DETAILS_LABEL: Partial<Record<Kind, string>> = {
  window: "Szczegóły parapetu i skrzydła",
  door: "Szczegóły skrzydła i opaski",
};

type Values = Record<string, string | boolean>;

const get = (source: unknown, key: string): unknown =>
  key
    .split(".")
    .reduce<unknown>((value, part) => (value as Record<string, unknown> | null)?.[part], source);

function toValues(kind: Kind, source: unknown): Values {
  return Object.fromEntries(
    FIELDS[kind].map((field) => {
      const value = get(source, field.key);
      if (field.type === "checkbox")
        return [field.key, field.key === "opensInward" ? value !== false : value === true];
      return [field.key, value === null || value === undefined ? "" : String(value)];
    }),
  );
}

const visible = (field: FieldSpec, place: Place) => !field.place || field.place === place;
const filled = (value: string | boolean | undefined) =>
  typeof value === "string" ? value.trim() !== "" : false;

/** Czy szczegóły mają już wpisane dane (wtedy rozwijamy je od razu przy edycji). */
const hasDetails = (kind: Kind, values: Values) =>
  FIELDS[kind].some(
    (field) =>
      field.more &&
      (field.type === "checkbox"
        ? field.key === "counterInNiche" && values[field.key] === true
        : field.type !== "hinge" && filled(values[field.key])),
  );

/** Wartości formularza → surowy obiekt; poprawność sprawdza ta sama normalizacja co przy odczycie. */
function fromValues(kind: Kind, id: string, values: Values, place: Place): Record<string, unknown> {
  const raw: Record<string, unknown> = { id, kind };
  for (const field of FIELDS[kind]) {
    const value = visible(field, place) ? values[field.key] : "";
    let parsed: unknown = value;
    if (field.type !== "checkbox" && field.type !== "hinge" && field.type !== "wall") {
      parsed = typeof value === "string" && value.trim() ? Number(value.replace(",", ".")) : null;
    }
    const [head, tail] = field.key.split(".");
    if (tail) raw[head!] = { ...((raw[head!] as object) ?? {}), [tail]: parsed };
    else raw[head!] = parsed;
  }
  // Parapet bez podanej górnej krawędzi leży na dole okna.
  const sill = raw["sill"] as Record<string, unknown> | undefined;
  if (sill && sill["topMm"] === null && Object.values(sill).some((v) => v !== null)) {
    sill["topMm"] = raw["bottomMm"];
  }
  return raw;
}

/** Okna, drzwi i instalacje: lista z edycją i usuwaniem, formularz dla każdego rodzaju. */
export function LayoutItemsEditor({
  layout,
  onClose,
  onSave,
  warnings = [],
}: {
  layout: RoomLayout;
  onClose: () => void;
  onSave: (layout: RoomLayout) => boolean;
  /** Ostrzeżenia audytu: kropka przy elemencie, którego dotyczą. */
  warnings?: RedFlagWarning[];
}) {
  const [editing, setEditing] = useState<{ kind: Kind; id: string } | null>(null);
  const [values, setValues] = useState<Values>({});
  const [newKind, setNewKind] = useState<Kind>("window");
  const [place, setPlace] = useState<Place>("wall");
  const [showMore, setShowMore] = useState(false);
  const wallIds = layout.walls.map((wall) => wall.id);

  const open = (kind: Kind, id: string, source: unknown) => {
    const next = { ...toValues(kind, source), wallId: String(get(source, "wallId") ?? wallIds[0]) };
    const fromWall = get(source, "floorFromWallMm");
    setEditing({ kind, id });
    setValues(next);
    setPlace(typeof fromWall === "number" && fromWall > 0 ? "floor" : "wall");
    setShowMore(hasDetails(kind, next));
  };
  const remove = (id: string) =>
    onSave({
      ...layout,
      openings: layout.openings.filter((item) => item.id !== id),
      installations: layout.installations.filter((item) => item.id !== id),
    });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const { kind, id } = editing;
    const missing = FIELDS[kind].find(
      (field) => field.required && visible(field, place) && !String(values[field.key] ?? "").trim(),
    );
    if (missing) {
      toast.error(`Podaj: ${missing.label.toLowerCase()}`);
      return;
    }
    const raw = fromValues(kind, id, values, place);
    const isOpening = kind === "window" || kind === "door";
    const [item] = isOpening
      ? normalizeOpenings([raw], wallIds)
      : normalizeInstallations([raw], wallIds);
    if (!item) {
      toast.error("Sprawdź wymiary — wartości w mm, bez liczb ujemnych");
      return;
    }
    const replace = <T extends { id: string }>(list: T[], next: T) =>
      list.some((entry) => entry.id === id)
        ? list.map((entry) => (entry.id === id ? next : entry))
        : [...list, next];
    const next: RoomLayout = isOpening
      ? { ...layout, openings: replace(layout.openings, item as RoomLayout["openings"][number]) }
      : {
          ...layout,
          installations: replace(layout.installations, item as RoomLayout["installations"][number]),
        };
    if (onSave(next)) setEditing(null);
  };

  const renderField = (field: FieldSpec) => {
    const id = `item-${field.key.replace(".", "-")}`;
    const value = values[field.key];
    if (field.type === "checkbox") {
      return (
        <label key={field.key} className="col-span-2 flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={value === true}
            onChange={(e) => setValues({ ...values, [field.key]: e.target.checked })}
          />
          {field.label}
        </label>
      );
    }
    const control =
      field.type === "wall" || field.type === "hinge" ? (
        <select
          id={id}
          value={String(value)}
          onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
          className="h-10 w-full rounded-md border border-border bg-card px-2 text-sm"
        >
          {field.type === "wall"
            ? wallIds.map((wall) => (
                <option key={wall} value={wall}>
                  Ściana {wall}
                </option>
              ))
            : [
                ["left", "Z lewej"],
                ["right", "Z prawej"],
              ].map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
        </select>
      ) : (
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          className="h-10"
          placeholder={field.placeholder}
          value={String(value ?? "")}
          onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
        />
      );
    return (
      <div key={field.key} className="flex flex-col justify-end gap-1">
        <label
          htmlFor={id}
          className="text-[11px] font-semibold leading-tight text-muted-foreground"
        >
          {field.label}
        </label>
        {control}
      </div>
    );
  };

  const fields = editing ? FIELDS[editing.kind].filter((field) => visible(field, place)) : [];
  const details = fields.filter((field) => field.more);

  return (
    <Dialog open onOpenChange={(value) => !value && (editing ? setEditing(null) : onClose())}>
      <DialogContent className="max-h-[92dvh] max-w-[380px] overflow-y-auto rounded-lg">
        {editing ? (
          <form onSubmit={submit}>
            <DialogHeader>
              <DialogTitle>{KIND_NAMES[editing.kind]}</DialogTitle>
            </DialogHeader>
            {POINT_KINDS.has(editing.kind as InstallationKind) && (
              <div
                className="mt-3 grid grid-cols-2 gap-1 rounded-md bg-secondary p-1"
                role="group"
                aria-label="Gdzie jest"
              >
                {(
                  [
                    ["wall", "Na ścianie"],
                    ["floor", "W podłodze (pod wyspę)"],
                  ] as const
                ).map(([key, label]) => (
                  <Button
                    key={key}
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-pressed={place === key}
                    onClick={() => setPlace(key)}
                    className={`h-9 text-xs ${place === key ? "bg-card font-bold text-foreground shadow-xs" : "text-muted-foreground"}`}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 py-4">
              {fields.filter((field) => !field.more).map(renderField)}
              {details.length > 0 && (
                <button
                  type="button"
                  aria-expanded={showMore}
                  onClick={() => setShowMore(!showMore)}
                  className="col-span-2 mt-1 rounded-md border border-dashed border-border py-2.5 text-xs font-semibold text-primary"
                >
                  {showMore
                    ? "− Ukryj szczegóły"
                    : `+ ${DETAILS_LABEL[editing.kind] ?? "Szczegóły"}`}
                </button>
              )}
              {showMore && details.map(renderField)}
            </div>
            <DialogFooter className="flex-row gap-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => setEditing(null)}
              >
                Wróć
              </Button>
              <Button type="submit" className="flex-1">
                Zapisz
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Okna, drzwi i instalacje</DialogTitle>
            </DialogHeader>
            <ul
              className="divide-y divide-border py-2 text-[12px]"
              aria-label="Elementy na ścianach"
            >
              {[
                ...layout.openings.map((item) => ({
                  item,
                  kind: item.kind as Kind,
                  text: describeOpening(item),
                })),
                ...layout.installations.map((item) => ({
                  item,
                  kind: item.kind as Kind,
                  text: describeInstallation(item),
                })),
              ].map(({ item, kind, text }) => {
                const flag = flagSeverityFor(item.id, warnings);
                return (
                  <li
                    key={item.id}
                    className="flex items-center gap-1 py-1.5"
                    data-flag={flag ?? undefined}
                  >
                    {flag && (
                      <span
                        role="img"
                        aria-label={
                          flag === "critical" ? "Błąd krytyczny w audycie" : "Ostrzeżenie w audycie"
                        }
                        title={
                          flag === "critical" ? "Błąd krytyczny w audycie" : "Ostrzeżenie w audycie"
                        }
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${flag === "critical" ? "bg-status-danger" : "bg-status-amber"}`}
                      />
                    )}
                    <span className="min-w-0 flex-1 break-words">
                      {text}
                      {item.estimated ? " (położenie przyjęte)" : ""}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      aria-label={`Edytuj ${text}`}
                      onClick={() => open(kind, item.id, item)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 hover:text-destructive"
                      aria-label={`Usuń ${text}`}
                      onClick={() => remove(item.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </li>
                );
              })}
              {!layout.openings.length && !layout.installations.length && (
                <li className="py-3 text-center text-muted-foreground">
                  Brak elementów — dodaj okno, drzwi albo instalację.
                </li>
              )}
            </ul>
            <div className="flex gap-2">
              <select
                aria-label="Rodzaj elementu"
                value={newKind}
                onChange={(e) => setNewKind(e.target.value as Kind)}
                className="h-10 min-w-0 flex-1 rounded-md border border-border bg-card px-2 text-sm"
              >
                {(Object.keys(KIND_NAMES) as Kind[]).map((kind) => (
                  <option key={kind} value={kind}>
                    {KIND_NAMES[kind]}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                className="h-10"
                onClick={() =>
                  open(newKind, `${newKind}-${crypto.randomUUID()}`, {
                    wallId: wallIds[0],
                    opensInward: true,
                  })
                }
              >
                <Plus className="mr-1 h-4 w-4" />
                Dodaj
              </Button>
            </div>
            <DialogFooter className="mt-3">
              <Button type="button" variant="outline" className="w-full" onClick={onClose}>
                Zamknij
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
