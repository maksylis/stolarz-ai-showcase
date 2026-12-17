import type { MeasurementMode } from "./measurements";

/** Jeden krok dyktowania: co powiedzieć i czy już padło w tekście. */
export interface DictationStep {
  label: string;
  done: boolean;
  /** Co rozpoznano, np. litery ścian "A, B". */
  detail?: string;
}

const WALL = /ścian\p{L}*\s+([a-f])(?![\p{L}])/giu;
const SHAPE = /\bw\s+kształcie\s+[lu]\b|\bkuchni\p{L}*\s+(?:prost|liniow|w\s+lini)/iu;
const FURNITURE =
  /szafk\p{L}*|słup\p{L}*|zlew\p{L}*|zmywark\p{L}*|lodówk\p{L}*|piekarnik\p{L}*|płyt\p{L}*\s+(?:indukc|gaz|grzew|ceram)\p{L}*|okap\p{L}*|szaf[aęyo]\b|regał\p{L}*|komod\p{L}*|biurk\p{L}*|półk\p{L}*|łóżk\p{L}*|lustr\p{L}*|szuflad\p{L}*\s+na\s+buty/iu;

/**
 * Lista kroków do odhaczania na ekranie nagrywania (zarazem podpowiedź kolejności).
 * Tylko podpowiedź: wymiary i tak czyta model, lista niczego nie zmienia w projekcie.
 */
export function dictationSteps(text: string, mode: MeasurementMode): DictationStep[] {
  const t = text.toLowerCase();
  if (mode === "furniture") {
    return [
      { label: "Rodzaj mebla", done: /szaf|komod|regał|biurk|półk|szafk|słup|witryn|garderob/u.test(t) },
      { label: "Wymiary", done: /wysok|szerok|głęb/u.test(t) || (t.match(/\d{3,4}/g)?.length ?? 0) >= 3 },
      { label: "Wnętrze", done: /półk|szuflad|drąż|przegrod|sekcj/u.test(t) },
      { label: "Fronty", done: /drzwi|front|przesuw|otwart|skrzyd/u.test(t) },
    ];
  }
  const walls = [...new Set([...t.matchAll(WALL)].map((m) => m[1]!.toUpperCase()))].sort();
  // Liczymy wypowiedzi (między przecinkami), nie słowa: "słupek z lodówką" to jeden mebel.
  const furniture = t.split(/[,.;]/).filter((part) => FURNITURE.test(part)).length;
  return [
    {
      label: "Ściany",
      done: walls.length > 0 || SHAPE.test(t),
      ...(walls.length ? { detail: walls.join(", ") } : {}),
    },
    { label: "Wysokość", done: /wysoko/u.test(t) },
    { label: "Okna, drzwi", done: /okn|drzwi|balkon/u.test(t) },
    // Bez liczby: zdania poprawek ("zmywarkę przestaw…") zawyżałyby licznik.
    { label: "Meble od lewej", done: furniture > 0 },
  ];
}
