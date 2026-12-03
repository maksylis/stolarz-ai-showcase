import { Check } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { EditField } from "@/lib/dimension-edit";

/**
 * Poprawka jednego wymiaru. Okno przypięte do góry ekranu, więc klawiatura (iOS i Android)
 * nie zasłania ani pola, ani przycisku zatwierdzenia.
 */
export function DimensionEditDialog({
  field,
  onClose,
  onSubmit,
}: {
  field: EditField;
  onClose: () => void;
  /** Zwraca komunikat błędu albo null po zapisaniu. */
  onSubmit: (valueMm: number) => string | null;
}) {
  const [negative, setNegative] = useState(field.valueMm < 0);
  const [text, setText] = useState(String(Math.abs(field.valueMm)));
  const [error, setError] = useState<string | null>(null);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const number = Number(text.replace(",", ".").trim());
    if (!text.trim() || !Number.isFinite(number)) return setError("Podaj liczbę w mm");
    const message = onSubmit(field.signed && negative ? -Math.abs(number) : number);
    if (message) setError(message);
    else onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="top-3 max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[340px] translate-y-0 grid-cols-[minmax(0,1fr)] gap-3 overflow-y-auto rounded-lg p-4">
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="text-sm">{field.title}</DialogTitle>
          <DialogDescription className="text-xs">
            Wartość w milimetrach. Zapis oznacza ją jako zmierzoną.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-2">
          {field.signed && (
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Znak odchyłki">
              {[false, true].map((minus) => (
                <Button
                  key={String(minus)}
                  type="button"
                  variant="outline"
                  aria-pressed={negative === minus}
                  onClick={() => setNegative(minus)}
                  className={`h-10 ${negative === minus ? "border-primary font-bold text-primary" : ""}`}
                >
                  {minus ? "− ucieka" : "+ wystaje"}
                </Button>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              autoFocus
              inputMode="numeric"
              aria-label="Wartość w mm"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setError(null);
              }}
              onFocus={(event) => event.target.select()}
              className="h-11 min-w-0 flex-1 rounded-md border border-border bg-card px-3 text-lg font-bold tabular-nums text-foreground"
            />
            <Button type="submit" className="h-11 px-4">
              <Check className="mr-1 h-4 w-4" />
              Zapisz
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-xs font-semibold text-destructive">
              {error}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
