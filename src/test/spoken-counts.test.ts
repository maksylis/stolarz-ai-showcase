import { describe, expect, it } from "vitest";
import { spokenOpenings } from "@/lib/installation-speech";
import { spokenWidthCount } from "@/lib/layout-voice-apply";

describe("ile szafek o danej szerokości padło w zdaniu", () => {
  const text =
    "Kuchnia w L, ściana A 3100, ściana B 2200. Na A szafka dolna 600, pod zlew 800, zmywarka 600. Na B dwie dolne po 800. Na C trzy szafki 600.";
  it("liczy osobno dla każdej ściany", () => {
    expect(spokenWidthCount(text, 800, "A")).toBe(1);
    expect(spokenWidthCount(text, 800, "B")).toBe(2);
    expect(spokenWidthCount(text, 600, "A")).toBe(2);
    expect(spokenWidthCount(text, 600, "C")).toBe(3);
    expect(spokenWidthCount(text, 800)).toBe(3);
  });
});

describe("okna wyliczone po kolei", () => {
  it("pierwsze i drugie okno mają swoje położenie i szerokość", () => {
    const said = spokenOpenings(
      "Kuchnia prosta, ściana A 4200. Na ścianie A dwa okna: pierwsze na 500 od lewej, szerokość 900, drugie na 2600 od lewej, szerokość 1200, oba z dołem na 900.",
    );
    expect(said).toEqual([
      { kind: "window", wallId: "A", widthMm: 900, alongMm: 500, centered: false },
      { kind: "window", wallId: "A", widthMm: 1200, alongMm: 2600, centered: false },
    ]);
  });
});
