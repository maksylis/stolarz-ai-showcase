import { Info, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  addCabinetPart,
  composeRodSize,
  getCabinetParts,
  parseRodSize,
  removeCabinetPart,
  restoreCabinetPart,
  sectionName,
  updateCabinetPart,
  type CabinetPart,
  type NewPartType,
  type PartResult,
} from "@/lib/cabinet-parts";
import { getSlopeCuts } from "@/lib/slope-cuts";
import { getMarkingGroups } from "@/lib/workshop";
import { createPiece, PieceCards, type Piece, type PieceKind } from "./PieceCards";
import { getDrawerGroups, getInteriorLayout, type CabinetUnit } from "@/lib/furniture";
import type { CabinetInterior, ShelfLayout } from "@/lib/measurements";

interface Props {
  unit: CabinetUnit;
  /** Zwraca false, gdy zapis się nie powiódł. */
  onChange: (interior: CabinetInterior) => boolean;
}

interface RowsProps extends Props {
  /** Cofnięcie usunięcia: działa na najnowszym zapisanym wnętrzu. */
  onRestore: (restore: (current: CabinetInterior | undefined) => PartResult) => void;
}

const TYPES: Array<{ value: NewPartType; label: string }> = [
  { value: "plinth", label: "Cokół" },
  { value: "shelves", label: "Półki" },
  { value: "rods", label: "Drążek" },
  { value: "drawers", label: "Szuflady" },
  { value: "fronts", label: "Fronty" },
  { value: "detail", label: "Własny element" },
];
// Przykłady zależne od typu; typy bez przykładu nie mają placeholdera.
const SIZE_HINTS: Partial<Record<NewPartType, string>> = {
  shelves: "np. 873 × 560",
  drawers: "np. 873 × 500",
  fronts: "np. 2280 × 446",
};
const SELECT_CLASS = "h-9 w-full rounded-md border border-border bg-card px-2 text-sm";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5 text-xs font-semibold text-muted-foreground">
      <span>{label}</span>
      {children}
    </label>
  );
}

/** Pole parametru jednej sztuki; drążek ma osobno średnicę i długość. */
function SizeFields({
  type,
  id,
  label,
  value,
  onChange,
}: {
  type: NewPartType;
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  if (type !== "rods") {
    return (
      <Field label={label}>
        <Input
          id={id}
          value={value}
          maxLength={60}
          placeholder={SIZE_HINTS[type]}
          onChange={(event) => onChange(event.target.value)}
        />
      </Field>
    );
  }

  const rod = parseRodSize(value);
  const prefix = label.startsWith("Wymiar / parametr (") ? "" : `${label}: `;
  return (
    <div className="grid grid-cols-2 gap-2">
      <Field label={`${prefix}średnica (mm)`}>
        <Input
          id={`${id}-diameter`}
          inputMode="decimal"
          value={rod.diameter}
          maxLength={12}
          placeholder="Ø 25"
          onChange={(event) => onChange(composeRodSize({ ...rod, diameter: event.target.value }))}
        />
      </Field>
      <Field label={`${prefix}długość (mm)`}>
        <Input
          id={`${id}-length`}
          inputMode="decimal"
          value={rod.length}
          maxLength={12}
          placeholder="dł. 873"
          onChange={(event) => onChange(composeRodSize({ ...rod, length: event.target.value }))}
        />
      </Field>
      {rod.rest && (
        <p className="col-span-2 text-[11px] text-muted-foreground">Dodatkowy opis: {rod.rest}</p>
      )}
    </div>
  );
}

/** Jeden formularz dla edycji (part) i dodawania (bez part). */
function PartDialog({
  unit,
  part,
  onChange,
  onClose,
}: Props & { part?: CabinetPart; onClose: () => void }) {
  const { interior } = unit;
  const column =
    part && part.kind !== "plinth" && part.kind !== "detail"
      ? interior.columns[part.column]
      : undefined;
  const detail = part?.kind === "detail" ? interior.details?.[part.index] : undefined;

  const [type, setType] = useState<NewPartType>(part?.kind ?? "shelves");
  const [value, setValue] = useState(() => {
    if (part?.kind === "plinth") return String(interior.plinthMm);
    if (part?.kind === "detail") return String(detail?.count ?? "");
    return part && column ? String(column[part.kind]) : "";
  });
  const [name, setName] = useState(detail?.name ?? "");
  const [size, setSize] = useState(
    part?.kind === "plinth" ? (interior.plinthSize ?? "") : (detail?.size ?? ""),
  );
  const [rodHeight, setRodHeight] = useState("");
  const [drawerHeight, setDrawerHeight] = useState(String(column?.drawerHeightMm ?? ""));
  const sectionCount = Math.max(1, interior.columns.length);
  const [layout, setLayout] = useState<ShelfLayout>(column?.shelvesLayout ?? "even");
  const [spacing, setSpacing] = useState(String(column?.shelvesSpacingMm ?? ""));
  // Edycja wielu sztuk: każda ma własną kartę.
  const cardKind: PieceKind | null = !part
    ? null
    : part.kind === "shelves" || part.kind === "drawers" || part.kind === "rods"
      ? part.kind
      : detail && /^front/i.test(detail.name)
        ? "fronts"
        : null;
  const [pieces, setPieces] = useState<Piece[]>(() => {
    if (column && part && part.kind !== "plinth" && part.kind !== "detail") {
      const kind = part.kind;
      return Array.from({ length: column[kind] }, (_, i) =>
        createPiece(
          column[`${kind}Sizes`]?.[i] ?? "",
          String(
            (kind === "shelves"
              ? column.shelvesHeights?.[i]
              : kind === "drawers"
                ? (column.drawersHeights?.[i] ?? column.drawerHeightMm)
                : column.rodsHeights?.[i]) ?? "",
          ),
        ),
      );
    }
    if (!detail) return [];
    return Array.from({ length: detail.count ?? 1 }, (_, i) =>
      createPiece(detail.sizes?.[i] ?? detail.size),
    );
  });
  const [section, setSection] = useState(String(detail?.column ?? (type === "detail" ? "" : 0)));

  // Fronty i własny element dotyczą całego mebla albo wybranej sekcji.
  const isLoose = type === "detail" || type === "fronts";
  const hintType: NewPartType = detail && /^front/i.test(detail.name) ? "fronts" : type;
  const heightReference = unit.kind === "upper" ? "spodu szafki" : "podłogi";

  // Podgląd na żywo: gdzie wypadnie każda sztuka przy bieżących wpisach.
  const captions: Array<string | undefined> = (() => {
    if (!part || part.kind === "plinth" || part.kind === "detail") return [];
    const parsed = pieces.map((piece) => Number(piece.height.trim()) || null);
    const draft: CabinetUnit = {
      ...unit,
      interior: {
        ...interior,
        columns: interior.columns.map((item, index) => {
          if (index !== part.column) return item;
          const next = { ...item, [part.kind]: pieces.length };
          if (part.kind === "drawers") {
            delete next.drawerHeightMm;
            return { ...next, drawersHeights: parsed };
          }
          if (part.kind === "rods") return { ...next, rodsHeights: parsed };
          delete next.shelvesLayout;
          return {
            ...next,
            ...(layout !== "even" ? { shelvesLayout: layout } : {}),
            shelvesSpacingMm: Number(spacing) || undefined,
            shelvesHeights: parsed,
          } as typeof item;
        }),
      },
    };
    if (part.kind === "drawers") {
      const group = getDrawerGroups(draft).find((item) => item.column === part.column);
      return pieces.map((_, i) => group && `w świetle: ${group.heightsMm[i]} mm`);
    }
    if (part.kind === "rods") {
      const rods = getInteriorLayout(draft).filter((item) => item.rod?.column === part.column);
      return pieces.map((_, i) => {
        const rod = rods.find((item) => item.rod?.index === i);
        return rod && `${Math.round(rod.yMm + rod.heightMm / 2)} mm od ${heightReference}`;
      });
    }
    const shelves = getInteriorLayout(draft).filter((item) => item.shelf?.column === part.column);
    return pieces.map((_, i) => {
      const shelf = shelves.find((item) => item.shelf?.index === i);
      return shelf && `${Math.round(shelf.yMm)} mm od ${heightReference}`;
    });
  })();

  // Dodawanie drążka: podgląd, na jakiej wysokości wypadnie nowa sztuka.
  const rodPreview = (() => {
    if (part || type !== "rods") return undefined;
    const target = Number(section) || 0;
    const result = addCabinetPart(unit, "rods", { value, column: target, heights: [rodHeight] });
    if ("error" in result) return undefined;
    const rods = getInteriorLayout({ ...unit, interior: result.interior }).filter(
      (item) => item.rod?.column === target,
    );
    const last = rods[rods.length - 1];
    return last && `${Math.round(last.yMm + last.heightMm / 2)} mm od ${heightReference}`;
  })();

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const input = {
      value: cardKind ? String(pieces.length) : value,
      name,
      drawerHeight,
      column: section === "" ? null : Number(section),
      ...(cardKind ? { sizes: pieces.map((piece) => piece.size) } : { size }),
      ...(type === "shelves" ? { layout, spacing } : {}),
      ...(cardKind && cardKind !== "fronts"
        ? { heights: pieces.map((piece) => piece.height) }
        : {}),
      ...(!part && type === "rods" ? { heights: [rodHeight] } : {}),
    };
    // Usunięcie wszystkich sztuk usuwa całą pozycję.
    const result = !part
      ? addCabinetPart(unit, type, input)
      : cardKind && !pieces.length
        ? { interior: removeCabinetPart(interior, part, unit) }
        : updateCabinetPart(unit, part, input);
    if ("error" in result) toast.error(result.error);
    else if (onChange(result.interior)) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[88dvh] max-w-[380px] overflow-y-auto rounded-lg">
        <form noValidate onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{part ? `Edytuj: ${part.label}` : "Dodaj wyposażenie"}</DialogTitle>
            <DialogDescription className="text-xs">{unit.label}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {!part && (
              <Field label="Rodzaj elementu">
                <select
                  className={SELECT_CLASS}
                  value={type}
                  onChange={(event) => {
                    const next = event.target.value as NewPartType;
                    setType(next);
                    setSection(next === "detail" || next === "fronts" ? "" : "0");
                    // Parametr jednego typu nie pasuje do innego.
                    setSize("");
                    setValue("");
                  }}
                >
                  {TYPES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            {type === "detail" && (
              <Field label="Nazwa elementu">
                <Input
                  id="part-name"
                  value={name}
                  maxLength={60}
                  placeholder="np. Front, Blenda, Listwa"
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
            )}

            {type !== "plinth" && (isLoose || !part) && (
              <Field label="Sekcja">
                <select
                  id="part-section"
                  className={SELECT_CLASS}
                  value={section}
                  onChange={(event) => setSection(event.target.value)}
                >
                  {isLoose && <option value="">Cały mebel</option>}
                  {Array.from({ length: sectionCount }, (_, i) => (
                    <option key={i} value={i}>
                      {sectionName(i, sectionCount) || "sekcja 1"}
                    </option>
                  ))}
                  {!isLoose && sectionCount < 8 && (
                    <option value={sectionCount}>Nowa sekcja (po prawej)</option>
                  )}
                </select>
              </Field>
            )}

            {!cardKind && (
              <Field
                label={type === "plinth" ? "Wysokość cokołu (mm)" : "Liczba sztuk (opcjonalnie)"}
              >
                <Input
                  id="part-value"
                  type="number"
                  inputMode="numeric"
                  value={value}
                  placeholder={type === "plinth" ? "np. 100" : undefined}
                  onChange={(event) => setValue(event.target.value)}
                />
              </Field>
            )}

            {type === "shelves" && (
              <>
                <Field label="Rozmieszczenie półek">
                  <select
                    id="part-layout"
                    className={SELECT_CLASS}
                    value={layout}
                    onChange={(event) => setLayout(event.target.value as ShelfLayout)}
                  >
                    <option value="even">Równo w dostępnej przestrzeni</option>
                    <option value="from_bottom">Od dołu sekcji</option>
                    <option value="from_top">Od góry sekcji / pawlacz</option>
                  </select>
                </Field>
                {layout !== "even" && (
                  <Field label="Odstęp między półkami (mm)">
                    <Input
                      id="part-spacing"
                      type="number"
                      inputMode="numeric"
                      value={spacing}
                      placeholder="300"
                      onChange={(event) => setSpacing(event.target.value)}
                    />
                  </Field>
                )}
                {part && (
                  <p className="text-[11px] text-muted-foreground">
                    {unit.kind === "upper"
                      ? "Szafka wisząca: wysokość mierzona od spodu szafki do spodu półki."
                      : "Wysokość od podłogi (poziom 0, z cokołem) do dolnej krawędzi półki."}
                  </p>
                )}
              </>
            )}

            {type === "rods" && !part && (
              <Field label={`Wys. od ${unit.kind === "upper" ? "spodu szafki" : "podłogi"} (mm)`}>
                <Input
                  id="part-rod-height"
                  type="number"
                  inputMode="numeric"
                  value={rodHeight}
                  placeholder="auto"
                  onChange={(event) => setRodHeight(event.target.value)}
                />
                {rodPreview && <span className="block font-normal">{rodPreview}</span>}
              </Field>
            )}

            {type === "drawers" && !part && (
              <Field label="Wys. modułu w świetle (mm), puste = auto">
                <Input
                  id="part-drawer-height"
                  type="number"
                  inputMode="numeric"
                  value={drawerHeight}
                  onChange={(event) => setDrawerHeight(event.target.value)}
                />
              </Field>
            )}

            {cardKind ? (
              <PieceCards
                kind={cardKind}
                pieces={pieces}
                captions={captions}
                heightReference={heightReference}
                onChange={setPieces}
              />
            ) : (
              <SizeFields
                type={hintType}
                id="part-size"
                label={
                  type === "plinth"
                    ? "Dodatkowy opis (opcjonalnie)"
                    : "Wymiar / parametr (opcjonalnie)"
                }
                value={size}
                onChange={setSize}
              />
            )}
          </div>

          <DialogFooter className="flex-row gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
              Anuluj
            </Button>
            <Button type="submit" className="flex-1">
              {part ? "Zapisz" : "Dodaj"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Wiersze podrzędne tabeli: cokół i wyposażenie mebla. */
export function CabinetPartRows({ unit, onChange, onRestore }: RowsProps) {
  // null = zamknięte, "" = dodawanie, inaczej klucz edytowanego wiersza.
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Trasowanie i rozkrój liczone tylko po zmianie mebla, nie przy każdym rozwinięciu wiersza.
  const { parts, markings, slope } = useMemo(
    () => ({
      parts: getCabinetParts(unit),
      markings: getMarkingGroups(unit),
      slope: getSlopeCuts(unit),
    }),
    [unit],
  );
  const [marked, setMarked] = useState<string | null>(null);
  const edited = parts.find((part) => part.key === openKey);

  return (
    <>
      {slope && (
        <div>
          {/* Skos zmienia się ołówkiem przy wymiarach mebla; tu podsumowanie i rozkrój. */}
          <div
            data-part-row="slope"
            className="grid grid-cols-[40%_60%] divide-x divide-border border-t border-border/60 bg-secondary/30"
          >
            <div className="flex min-w-0 gap-1 py-2 pl-5 pr-2 text-[12px] text-muted-foreground">
              <span aria-hidden="true">↳</span>
              <span className="min-w-0 break-words">
                Skos
                <button
                  type="button"
                  aria-expanded={marked === "slope"}
                  aria-label={`Rozkrój pod skosem: ${unit.label}`}
                  className="block py-1 text-[11px] font-semibold text-primary"
                  onClick={() => setMarked(marked === "slope" ? null : "slope")}
                >
                  Rozkrój {marked === "slope" ? "▴" : "▾"}
                </button>
              </span>
            </div>
            <div className="flex min-w-0 items-center px-2 py-2 text-[12px] tabular-nums text-foreground">
              {slope.summary.replace(/^Skos /, "")}
            </div>
          </div>
          {marked === "slope" && (
            <ul className="space-y-0.5 border-t border-border/60 bg-card py-2 pl-5 pr-3 text-[11px] tabular-nums text-foreground">
              {slope.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {parts.map((part) => {
        const name = `${part.label} — ${unit.label}`;
        const marking =
          part.kind === "shelves" || part.kind === "rods"
            ? markings.find((group) => group.kind === part.kind && group.column === part.column)
            : undefined;
        return (
          <div key={part.key}>
            <div
              data-part-row={part.key}
              className="grid grid-cols-[40%_60%] divide-x divide-border border-t border-border/60 bg-secondary/30"
            >
              <div className="flex min-w-0 gap-1 py-2 pl-5 pr-2 text-[12px] text-muted-foreground">
                <span aria-hidden="true">↳</span>
                <span className="min-w-0 break-words">
                  {part.label}
                  {marking && (
                    <button
                      type="button"
                      aria-expanded={marked === part.key}
                      aria-label={`Trasowanie: ${name}`}
                      className="block py-1 text-[11px] font-semibold text-primary"
                      onClick={() => setMarked(marked === part.key ? null : part.key)}
                    >
                      Trasowanie {marked === part.key ? "▴" : "▾"}
                    </button>
                  )}
                </span>
                {part.kind === "drawers" && (
                  <Popover>
                    <PopoverTrigger
                      aria-label={`Informacja o wymiarze: ${name}`}
                      className="-my-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:text-foreground"
                    >
                      <Info className="h-3.5 w-3.5" />
                    </PopoverTrigger>
                    <PopoverContent side="top" className="w-60 p-3 text-xs leading-relaxed">
                      Podana szerokość dotyczy światła wnęki korpusu, nie wymiaru frontu ani
                      skrzynki.
                    </PopoverContent>
                  </Popover>
                )}
              </div>
              <div className="flex min-w-0 items-center gap-1 px-2 py-1">
                <span className="min-w-0 flex-1 break-words text-[12px] tabular-nums text-foreground">
                  {part.value}
                </span>
                <div className="ml-auto flex shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground"
                    aria-label={`Edytuj ${name}`}
                    title={`Edytuj ${name}`}
                    onClick={() => setOpenKey(part.key)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                    aria-label={`Usuń ${name}`}
                    title={`Usuń ${name}`}
                    onClick={() => {
                      const before = unit.interior;
                      if (onChange(removeCabinetPart(before, part, unit))) {
                        toast.success(`Usunięto: ${part.label}`, {
                          duration: 6000,
                          action: {
                            label: "Cofnij",
                            onClick: () =>
                              onRestore((current) => restoreCabinetPart(current, before, part)),
                          },
                        });
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
            {marking && marked === part.key && (
              <ul className="space-y-0.5 border-t border-border/60 bg-card py-2 pl-5 pr-3 text-[11px] tabular-nums text-foreground">
                {marking.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      <div className="border-t border-border/60 bg-secondary/30 pl-4">
        <Button
          variant="ghost"
          size="sm"
          className="h-8 px-1 text-[12px] text-muted-foreground"
          aria-label={`Dodaj wyposażenie — ${unit.label}`}
          onClick={() => setOpenKey("")}
        >
          <Plus className="mr-1 h-3.5 w-3.5" />
          Dodaj wyposażenie
        </Button>
      </div>
      {(openKey === "" || edited) && (
        <PartDialog
          unit={unit}
          {...(edited ? { part: edited } : {})}
          onChange={onChange}
          onClose={() => setOpenKey(null)}
        />
      )}
    </>
  );
}
