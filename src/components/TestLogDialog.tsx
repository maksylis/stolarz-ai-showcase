import { useEffect, useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";
import { plural } from "@/lib/project-icon";
import { clearVoiceLog, copyVoiceLog, readVoiceLog, shareVoiceLog } from "@/lib/voice-log";

/**
 * "Wyślij dziennik testu": użytkownik świadomie wysyła twórcy swoje ostatnie nagrania i wyniki
 * (przez Messengera, WhatsAppa, e-mail), z własnymi uwagami. Nic nie wychodzi z telefonu samo.
 */
export function TestLogDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [count, setCount] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (open) setCount(readVoiceLog().length);
    setConfirmClear(false);
  }, [open]);

  // Dwa kliknięcia: pierwsze pyta, drugie czyści (bez przypadkowej utraty nagrań).
  const clear = () => {
    if (!confirmClear) return setConfirmClear(true);
    clearVoiceLog();
    setCount(0);
    setConfirmClear(false);
    toast.success("Dziennik wyczyszczony. Następny plik będzie miał tylko nowe nagrania.");
  };

  const send = async () => {
    setBusy(true);
    try {
      const result = await shareVoiceLog(note);
      if (result === "shared") toast.success("Dziennik wysłany. Dziękuję!");
      else if (result === "downloaded")
        toast.success("Plik zapisany w pobranych — wyślij go twórcy aplikacji.");
      if (result !== "cancelled") onOpenChange(false);
    } catch {
      toast.error("Nie udało się wysłać pliku. Spróbuj „Kopiuj do schowka”.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await copyVoiceLog(note);
      toast.success("Skopiowane. Wklej to w wiadomości do twórcy aplikacji.");
    } catch {
      toast.error("Nie udało się skopiować.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[380px] rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-base font-bold">Wyślij dziennik testu</DialogTitle>
          <DialogDescription className="text-[14px] leading-relaxed">
            Plik zawiera Twoje ostatnie nagrania (tekst, który podyktowałeś), to, co z nich wyszło,
            i te pomiary po Twoich poprawkach, razem z nazwą i adresem projektu. Bez zdjęć. Nic nie
            wyjdzie z telefonu, dopóki sam nie wybierzesz, komu go wysłać.
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm font-semibold text-foreground">
          {count
            ? `Do wysłania: ${plural(count, "nagranie", "nagrania", "nagrań")}`
            : "Nie ma jeszcze żadnych nagrań do wysłania."}
        </p>
        <div className="space-y-1.5">
          <label htmlFor="test-log-note" className="text-sm font-semibold text-foreground">
            Twoje uwagi (nieobowiązkowe)
          </label>
          <Textarea
            id="test-log-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={4}
            placeholder="Co się zgadzało z kartką, co nie, co Cię zaskoczyło?"
          />
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <Button
            type="button"
            onClick={send}
            disabled={busy || count === 0}
            className="h-12 w-full bg-primary text-base text-primary-foreground"
          >
            {busy ? "Wysyłam…" : "Wyślij plik"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={copy}
            disabled={count === 0}
            className="w-full"
          >
            Kopiuj do schowka
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={clear}
            disabled={count === 0}
            className="w-full text-destructive"
          >
            {confirmClear ? `Na pewno wyczyścić ${count}?` : "Wyczyść dziennik"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
