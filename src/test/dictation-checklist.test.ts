import { describe, expect, it } from "vitest";
import { dictationSteps } from "@/lib/dictation-checklist";

describe("dictationSteps", () => {
  it("nic nie odhacza przy pustym tekście", () => {
    expect(dictationSteps("", "room").every((s) => !s.done)).toBe(true);
    expect(dictationSteps("", "furniture").every((s) => !s.done)).toBe(true);
  });

  it("odhacza ściany, wysokość, okno i meble", () => {
    const steps = dictationSteps(
      "Kuchnia w kształcie L, ściana A 3000, ściana B 2400, wysokość 2500. Na A okno 1000. Na A od lewej słupek z lodówką 600, szafka dolna 400, zlew 800, zmywarka 600.",
      "room",
    );
    expect(steps.map((s) => [s.label, s.done, s.detail])).toEqual([
      ["Ściany", true, "A, B"],
      ["Wysokość", true, undefined],
      ["Okna, drzwi", true, undefined],
      ["Meble od lewej", true, undefined],
    ]);
  });

  it("w trybie mebla pyta o rodzaj, wymiary, wnętrze i fronty", () => {
    const steps = dictationSteps("Szafa 2400 wysokości, 1200 szerokości, 600 głębokości, drzwi przesuwne", "furniture");
    expect(steps.map((s) => s.done)).toEqual([true, true, false, true]);
  });
});
