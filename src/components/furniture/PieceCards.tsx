import { Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { composeRodSize, parseRodSize } from "@/lib/cabinet-parts";

export type PieceKind = "shelves" | "drawers" | "rods" | "fronts";

export interface Piece {
  key: string;
  size: string;
  /** Półka: spód od podłogi; szuflada: wysokość. Pusta = automatycznie. */
  height: string;
}

export const MAX_PIECES: Record<PieceKind, number> = {
  shelves: 12,
  drawers: 8,
  rods: 3,
  fronts: 99,
};

let nextKey = 0;
export const createPiece = (size = "", height = ""): Piece => ({
  key: `piece-${(nextKey += 1)}`,
  size,
  height,
});

const SIZE_FIELDS: Record<Exclude<PieceKind, "rods">, { label: string; placeholder: string }> = {
  shelves: { label: "Wymiar płyty", placeholder: "np. 873 × 560" },
  drawers: { label: "Wymiar", placeholder: "np. 873 × 500" },
  fronts: { label: "Wymiar frontu", placeholder: "np. 2280 × 446" },
};

interface CellProps {
  id: string;
  label: string;
  ariaLabel: string;
  value: string;
  placeholder: string;
  caption?: string | undefined;
  numeric?: boolean;
  onChange: (value: string) => void;
}

function Cell({ id, label, ariaLabel, value, placeholder, caption, numeric, onChange }: CellProps) {
  return (
    <label className="min-w-0 flex-1 text-[10px] font-semibold text-muted-foreground">
      <span className="flex min-h-[2.5em] items-end leading-tight">{label}</span>
      <Input
        id={id}
        aria-label={ariaLabel}
        inputMode={numeric ? "numeric" : "text"}
        value={value}
        maxLength={60}
        placeholder={placeholder}
        className="mt-0.5 h-8 px-2 text-xs"
        onChange={(event) => onChange(event.target.value)}
      />
      {caption && <span className="mt-0.5 block text-[10px] font-normal">{caption}</span>}
    </label>
  );
}

interface FieldsProps {
  kind: PieceKind;
  idSuffix: string;
  /** Prefiks etykiet dla czytników ekranu, np. "Sztuka 2". */
  name: string;
  piece: Pick<Piece, "size" | "height">;
  heightCaption?: string | undefined;
  heightReference: string;
  /** Wspólne pole półek: bez wysokości (dwie półki nie mogą być w jednym miejscu). */
  sizeOnly?: boolean;
  onChange: (patch: Partial<Pick<Piece, "size" | "height">>) => void;
}

/** Dwa wąskie pola jednej sztuki, zależne od rodzaju elementu. */
function PieceFields({
  kind,
  idSuffix,
  name,
  piece,
  heightCaption,
  heightReference,
  sizeOnly,
  onChange,
}: FieldsProps) {
  if (kind === "rods") {
    const rod = parseRodSize(piece.size);
    return (
      <>
        {!sizeOnly && (
          <Cell
            id={`part-height-${idSuffix}`}
            label="Wys. od podłogi (mm)"
            ariaLabel={`${name}: wysokość drążka od ${heightReference} (mm)`}
            value={piece.height}
            placeholder="auto"
            numeric
            caption={heightCaption}
            onChange={(height) => onChange({ height })}
          />
        )}
        <Cell
          id={`part-diameter-${idSuffix}`}
          label="Średnica"
          ariaLabel={`${name}: średnica`}
          value={rod.diameter}
          placeholder="Ø 25"
          onChange={(diameter) => onChange({ size: composeRodSize({ ...rod, diameter }) })}
        />
        <Cell
          id={`part-length-${idSuffix}`}
          label="Długość"
          ariaLabel={`${name}: długość`}
          value={rod.length}
          placeholder="dł. 873"
          onChange={(length) => onChange({ size: composeRodSize({ ...rod, length }) })}
        />
      </>
    );
  }

  const size = SIZE_FIELDS[kind];
  return (
    <>
      {!sizeOnly && (kind === "shelves" || kind === "drawers") && (
        <Cell
          id={`part-height-${idSuffix}`}
          label={kind === "shelves" ? "Wys. od podłogi (mm)" : "Wys. modułu w świetle (mm)"}
          ariaLabel={
            kind === "shelves"
              ? `${name}: wysokość od ${heightReference} do spodu półki (mm)`
              : `${name}: wysokość modułu w świetle (mm)`
          }
          value={piece.height}
          placeholder="auto"
          numeric
          caption={heightCaption}
          onChange={(height) => onChange({ height })}
        />
      )}
      <Cell
        id={`part-size-${idSuffix}`}
        label={size.label}
        ariaLabel={`${name}: ${size.label.toLowerCase()}`}
        value={piece.size}
        placeholder={size.placeholder}
        onChange={(value) => onChange({ size: value })}
      />
    </>
  );
}

/** Pasek cofnięcia usuniętej sztuki; znika po 6 sekundach. */
function UndoBar({
  text,
  disabled,
  onUndo,
  onExpire,
}: {
  text: string;
  disabled: boolean;
  onUndo: () => void;
  onExpire: () => void;
}) {
  const expireRef = useRef(onExpire);
  useEffect(() => {
    const timer = window.setTimeout(() => expireRef.current(), 6000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div
      role="status"
      className="flex items-center justify-between gap-2 rounded-md bg-slate-surface px-3 py-2 text-xs font-semibold text-slate-surface-foreground shadow-md"
    >
      <span>{text}</span>
      <Button type="button" size="sm" className="h-7 text-xs" disabled={disabled} onClick={onUndo}>
        Cofnij
      </Button>
    </div>
  );
}

interface PieceCardsProps {
  kind: PieceKind;
  pieces: Piece[];
  /** Podpis pod polem wysokości: wyliczona pozycja lub wysokość w świetle. */
  captions: Array<string | undefined>;
  heightReference: string;
  onChange: (pieces: Piece[]) => void;
}

export function PieceCards({ kind, pieces, captions, heightReference, onChange }: PieceCardsProps) {
  const same = (field: "size" | "height") =>
    pieces.every((piece) => piece[field] === pieces[0]?.[field]) ? (pieces[0]?.[field] ?? "") : "";

  const [removed, setRemoved] = useState<Array<{ id: number; piece: Piece; index: number }>>([]);

  return (
    <div className="space-y-2">
      {pieces.length > 1 && (
        <fieldset className="rounded-md border border-dashed border-border p-2">
          <legend className="px-1 text-[11px] font-bold text-muted-foreground">
            Wszystkie sztuki
          </legend>
          <div className="flex items-start gap-2">
            <PieceFields
              kind={kind}
              sizeOnly={kind === "shelves" || kind === "rods"}
              idSuffix="all"
              name="Wszystkie sztuki"
              piece={{ size: same("size"), height: same("height") }}
              heightReference={heightReference}
              onChange={(patch) => onChange(pieces.map((piece) => ({ ...piece, ...patch })))}
            />
          </div>
        </fieldset>
      )}

      {pieces.map((piece, index) => (
        <div key={piece.key} data-piece className="rounded-md border border-border bg-card p-2">
          <p className="mb-1 text-[11px] font-bold text-foreground">Sztuka {index + 1}</p>
          <div className="flex items-start gap-2">
            <PieceFields
              kind={kind}
              idSuffix={String(index)}
              name={`Sztuka ${index + 1}`}
              piece={piece}
              heightCaption={captions[index]}
              heightReference={heightReference}
              onChange={(patch) =>
                onChange(pieces.map((item, i) => (i === index ? { ...item, ...patch } : item)))
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="mt-4 h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
              aria-label={`Usuń sztukę ${index + 1}`}
              onClick={() => {
                nextKey += 1;
                setRemoved((list) => [...list, { id: nextKey, piece, index }]);
                onChange(pieces.filter((_, i) => i !== index));
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      ))}

      {!pieces.length && (
        <p className="text-xs text-muted-foreground">Brak sztuk — zapisanie usunie całą pozycję.</p>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full text-xs"
        disabled={pieces.length >= MAX_PIECES[kind]}
        onClick={() => onChange([...pieces, createPiece()])}
      >
        <Plus className="mr-1 h-3.5 w-3.5" />
        Dodaj kolejną sztukę
      </Button>

      {/* Przyklejone do dołu okna, więc widać je także przy długiej liście. */}
      {removed.length > 0 && (
        <div className="sticky bottom-0 z-10 space-y-1">
          {removed.map((entry) => (
            <UndoBar
              key={entry.id}
              text={`Usunięto: Sztuka ${entry.index + 1}`}
              disabled={pieces.length >= MAX_PIECES[kind]}
              onExpire={() => setRemoved((list) => list.filter((item) => item.id !== entry.id))}
              onUndo={() => {
                const at = Math.min(entry.index, pieces.length);
                onChange([...pieces.slice(0, at), entry.piece, ...pieces.slice(at)]);
                setRemoved((list) => list.filter((item) => item.id !== entry.id));
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
