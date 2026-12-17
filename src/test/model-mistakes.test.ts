import { describe, expect, it } from "vitest";
import { resolveRecording, type RecordingInput } from "@/lib/voice-recording";
import { MODEL_MISTAKES } from "./scenarios/model-mistakes";
import { resultMismatches, type ExpectedResult } from "./scenarios/recording-result";

/**
 * Każde nagranie × każda pasująca pomyłka modelu (scenarios/model-mistakes.ts): wynik ma być
 * taki, jak spisany w "expect" nagrania. Kombinacje z KNOWN_GAPS jeszcze nie działają — test
 * pilnuje, że nadal nie działają (po naprawie trzeba je stąd skreślić).
 */
// Gabinet: model już w nagraniu pominął kontener w ustawieniu na ścianach; gdy do tego zwróci pustą
// listę mebli, kontenera nie ma ani w liście, ani w ustawieniu — zostaje tylko w samym zdaniu
// (aplikacja nie składa jeszcze mebli wprost ze zdania).
// Kuchnia w jednej ścianie bez litery (test 12.12): lista mebli jest jedynym źródłem mebli.
// Komoda z zapisków taty (pojedynczy mebel, bez ścian): bez listy od modelu nie ma skąd wziąć mebla.
const LIST_EMPTY_GAPS = [
  "gabinet-biurko-kontener-polki",
  "kuchnia-jedna-sciana-bez-litery",
  "tata-komoda-sama-szerokosc",
];
const KNOWN_GAPS = new Set<string>(LIST_EMPTY_GAPS.map((name) => `${name} | furniture-list-empty`));
/** Pary pomyłek, których aplikacja jeszcze nie obsługuje ("nagranie | pierwsza + druga"). */
const KNOWN_PAIR_GAPS = new Set<string>(
  [
    "wall-missing + furniture-list-empty",
    "wall-in-cm + furniture-list-empty",
    "installations-in-cm + furniture-list-empty",
    "room-height-from-elsewhere + furniture-list-empty",
    "positions-lost + furniture-list-empty",
    "positions-computed + furniture-list-empty",
    "furniture-list-empty + uppers-without-width",
    "furniture-list-empty + mounts-as-heights",
    "short-names + furniture-list-empty",
    "word-order + furniture-list-empty",
  ].flatMap((pair) => LIST_EMPTY_GAPS.map((name) => `${name} | ${pair}`)),
);

type Recording = RecordingInput & {
  before: RecordingInput["current"];
  expect?: ExpectedResult & {
    installations?: Record<string, unknown>[];
    openings?: Record<string, unknown>[];
    island?: Record<string, unknown>;
  };
};

const files = import.meta.glob<Recording>("./recordings/*.json", {
  eager: true,
  import: "default",
});

describe("recordings survive typical model mistakes", () => {
  for (const [path, entry] of Object.entries(files)) {
    const name = path.slice("./recordings/".length, -".json".length);
    const answer = { parsed: entry.parsed, layoutPatch: entry.layoutPatch };
    for (const mistake of MODEL_MISTAKES) {
      if (!mistake.applies(answer, entry.spoken)) continue;
      const key = `${name} | ${mistake.id}`;
      const run = KNOWN_GAPS.has(key) ? it.fails : it;
      run(`${name}: ${mistake.label}`, () => {
        const outcome = resolveRecording({
          ...entry,
          ...mistake.mutate(answer, entry.spoken),
          current: entry.before,
          latest: entry.before,
        });
        expect(outcome.kind).toBe("save");
        if (outcome.kind !== "save") return;
        expect(resultMismatches(outcome.project, entry.expect ?? {})).toEqual([]);
      });
    }
  }
});

/**
 * Model myli się czasem w kilku miejscach naraz: każde nagranie × każda para pasujących pomyłek.
 * Jeden test na nagranie, w wyniku lista par, po których wynik różni się od "expect".
 */
describe("recordings survive two model mistakes at once", () => {
  for (const [path, entry] of Object.entries(files)) {
    const name = path.slice("./recordings/".length, -".json".length);
    const answer = { parsed: entry.parsed, layoutPatch: entry.layoutPatch };
    it(name, () => {
      const failed: string[] = [];
      const fitting = MODEL_MISTAKES.filter((m) => m.applies(answer, entry.spoken));
      fitting.forEach((first, i) => {
        for (const second of fitting.slice(i + 1)) {
          const once = first.mutate(answer, entry.spoken);
          if (!second.applies(once, entry.spoken)) continue;
          const key = `${first.id} + ${second.id}`;
          if (KNOWN_PAIR_GAPS.has(`${name} | ${key}`)) continue;
          const outcome = resolveRecording({
            ...entry,
            ...second.mutate(once, entry.spoken),
            current: entry.before,
            latest: entry.before,
          });
          const wrong =
            outcome.kind !== "save"
              ? [outcome.kind]
              : resultMismatches(outcome.project, entry.expect ?? {});
          if (wrong.length) failed.push(`${key}: ${wrong.join("; ")}`);
        }
      });
      expect(failed).toEqual([]);
      // Każda para pomyłek to pełne przeliczenie nagrania: przy równoległym przebiegu całości
      // największe kuchnie zbliżają się do domyślnych 5 s.
    }, 20_000);
  }
});
