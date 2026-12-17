import { describe, expect, it } from "vitest";
import { planLegend } from "@/lib/layout-items";

describe("legenda skrótów na rzucie", () => {
  const layout = {
    openings: [{ kind: "window" }],
    installations: [{ kind: "socket" }, { kind: "water" }, { kind: "waste" }, { kind: "socket" }],
  } as never;
  it("tylko oznaczenia z rysunku, bez powtórzeń", () => {
    expect(planLegend(layout)).toEqual(["O okno", "G gniazdko 230 V", "Wd przyłącze wody", "K kanalizacja"]);
  });
  it("dla klienta same otwory (instalacji klient nie widzi)", () => {
    expect(planLegend(layout, true)).toEqual(["O okno"]);
  });
});
