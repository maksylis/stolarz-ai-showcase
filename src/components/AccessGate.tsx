import { useEffect, useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ACCESS_DENIED,
  ACCESS_EVENT,
  accessCode,
  forgetAccessCode,
  saveAccessCode,
} from "@/lib/access-code";
import { verifyAccess } from "@/lib/voice.functions";

async function check(code: string) {
  try {
    return await verifyAccess({ data: { access: code } });
  } catch {
    return null;
  }
}

/**
 * Ekran kodu dostępu przed aplikacją: kod jest sprawdzany na serwerze i zapamiętany w telefonie.
 * Bez połączenia aplikacja działa dalej (pomiary są w telefonie) — kod sprawdzi następne nagranie.
 */
export function AccessGate() {
  const [asking, setAsking] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void check(accessCode()).then((result) => {
      if (!active || !result || result.ok) return;
      if (result.error !== ACCESS_DENIED) setError(result.error);
      setAsking(true);
    });
    const ask = () => {
      setError(null);
      setAsking(true);
    };
    window.addEventListener(ACCESS_EVENT, ask);
    return () => {
      active = false;
      window.removeEventListener(ACCESS_EVENT, ask);
    };
  }, []);

  if (!asking) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    const result = await check(code);
    setBusy(false);
    if (!result) setError("Brak połączenia z serwerem — spróbuj ponownie.");
    else if (result.ok) {
      saveAccessCode(code);
      setAsking(false);
    } else {
      forgetAccessCode();
      setError(result.error === ACCESS_DENIED ? "Nieprawidłowy kod." : result.error);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="access-title"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background px-6"
    >
      <form onSubmit={submit} className="w-full max-w-[360px] space-y-4">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <KeyRound aria-hidden className="h-7 w-7" />
        </div>
        <h1 id="access-title" className="text-2xl font-bold text-foreground">
          Kod dostępu
        </h1>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          Aplikacja jest w wersji testowej. Wpisz kod, który dostałeś razem z linkiem — wystarczy
          raz, telefon go zapamięta.
        </p>
        <Input
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setError(null);
          }}
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          aria-label="Kod dostępu"
          aria-invalid={error !== null}
          className="h-12 text-lg"
        />
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy || !code.trim()} className="h-12 w-full text-base">
          {busy ? "Sprawdzam…" : "Wejdź"}
        </Button>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Nagrania głosu i zdjęcia szkiców są wysyłane do OpenAI, żeby rozpoznać wymiary. Pomiary
          zostają w tym telefonie.
        </p>
      </form>
    </div>
  );
}
