/**
 * Kod dostępu do funkcji z OpenAI (nagrania, zdjęcia szkiców). Zapisany w telefonie po pierwszym
 * wpisaniu; serwer porównuje go z sekretem ACCESS_CODE i bez niego nie wywołuje OpenAI.
 */
const KEY = "stolarz_access_code_v1";

/** Komunikat serwera przy złym lub brakującym kodzie — po nim aplikacja prosi o kod ponownie. */
export const ACCESS_DENIED = "Nieprawidłowy kod dostępu — wpisz go ponownie.";
/** Serwer bez sekretu ACCESS_CODE w wersji opublikowanej nie wpuszcza nikogo. */
export const ACCESS_NOT_CONFIGURED =
  "Serwer nie ma ustawionego kodu dostępu (ACCESS_CODE w Secrets).";
/** Zdarzenie w oknie: kod okazał się zły, pokaż ekran kodu. */
export const ACCESS_EVENT = "stolarz-access-denied";

export function accessCode(): string {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveAccessCode(code: string) {
  try {
    globalThis.localStorage?.setItem(KEY, code.trim());
  } catch {
    // Prywatny tryb przeglądarki: kod trzeba będzie wpisać ponownie.
  }
}

export function forgetAccessCode() {
  try {
    globalThis.localStorage?.removeItem(KEY);
  } catch {
    // jw.
  }
}

/** Po odpowiedzi serwera "zły kod": zapomnij kod i pokaż ekran wpisania. */
export function handleAccessError(error: string) {
  if (error !== ACCESS_DENIED) return;
  forgetAccessCode();
  globalThis.dispatchEvent?.(new Event(ACCESS_EVENT));
}

/** Porównanie bez wczesnego wyjścia (czas nie zdradza, ile znaków się zgadza). */
export function sameCode(given: string, expected: string): boolean {
  const a = given.trim();
  const b = expected.trim();
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i += 1) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0 && b.length > 0;
}
