import { describe, expect, it } from "vitest";
import { spokenAbovePairs } from "@/lib/spoken-alignment";

const names = (text: string) =>
  spokenAbovePairs(text).map(({ upper, lower }) =>
    [upper, lower].map((term) =>
      term.kind === "opening"
        ? term.opening
        : term.kind === "installation"
          ? term.installation[0]
          : term.label.source,
    ),
  );

describe("'X nad Y' puts X on the axis of Y", () => {
  it("reads which element is above in every word order", () => {
    expect(names("okno 1200 nad zlewem")).toEqual([["window", "zlew"]]);
    expect(names("zlew pod oknem")).toEqual([["window", "zlew"]]);
    expect(names("Na B pod oknem grzejnik na 400 od lewej")).toEqual([["window", "radiator"]]);
    expect(names("okap nad płytą indukcyjną")).toEqual([["hood", "p[łl]yt|indukc|kuchenk"]]);
    expect(names("gniazdko nad zmywarką, okno 1200")).toEqual([["socket", "zmywar"]]);
  });

  it("ignores 'nad' and 'pod' without two known elements", () => {
    expect(names("szafki pod sufit, nad podłogą 100")).toEqual([]);
  });
});
