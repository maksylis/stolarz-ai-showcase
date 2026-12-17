import { describe, expect, it } from "vitest";
import { saidAsPosition } from "@/lib/layout-voice";

/** Położenie szafki ma paść w zdaniu; liczba z innego miejsca (szerokość, wysokość) to nie ono. */
describe("a cabinet position must be said", () => {
  const text =
    "Ściana A 3400, ściana B 1800, wysokość 2600. Na ścianie A od lewej: słupek 600, szafka dolna 800, szafka dolna 600, szafka pod zlew 800. Nad szafkami od 600 do 2800 ciąg szafek wiszących.";

  it.each([1200, 1800, 2600])("%i from the model's own sums is dropped", (value) => {
    expect(saidAsPosition(value, text)).toBeNull();
  });

  it("'od 600' stays", () => {
    expect(saidAsPosition(600, text)).toBe(600);
  });

  it.each([
    ["Szafka na 1400 od lewej", 1400],
    ["Zlewozmywak na ścianie B od 1200", 1200],
    ["Szafka od 1,2 m", 1200],
    ["Szafka w odległości 300 od rogu", 300],
    ["Szafka 1000 od lewej", 1000],
  ])("%s", (said, value) => {
    expect(saidAsPosition(value, said)).toBe(value);
  });

  it("nothing to check", () => {
    expect(saidAsPosition(null, text)).toBeNull();
  });
});
