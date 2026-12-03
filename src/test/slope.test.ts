import { describe, expect, it } from "vitest";
import { furnitureSpec } from "@/lib/furniture-type";
import { normalizeDimensions } from "@/lib/measurements";
import { furnitureIconKind } from "@/lib/project-icon";
import {
  formatAngle,
  slopeLine,
  slopeProblems,
  solveSlope,
  type FurnitureSlope,
} from "@/lib/slope";

const slope = (patch: Partial<FurnitureSlope> = {}): FurnitureSlope => ({
  lowHeightMm: 1100,
  side: "right",
  flatWidthMm: 0,
  input: "heights",
  ...patch,
});

describe("slope calculator", () => {
  it("computes the angle from both heights", () => {
    // Odcinek skosu: 2000 − 18 (wewnętrzne lico wysokiego boku) = 1982 mm.
    expect(
      solveSlope({ widthMm: 2000, heightMm: 2400, lowHeightMm: 1100, angleDeg: null }),
    ).toEqual({
      heightMm: 2400,
      lowHeightMm: 1100,
      angleDeg: 33.3,
    });
  });

  it("computes the missing height from one height and the angle", () => {
    const fromLow = solveSlope({ widthMm: 2000, heightMm: null, lowHeightMm: 1100, angleDeg: 35 });
    expect(fromLow).toEqual({ heightMm: 2488, lowHeightMm: 1100, angleDeg: 35 });
    const fromHigh = solveSlope({ widthMm: 2000, heightMm: 2400, lowHeightMm: null, angleDeg: 35 });
    expect(fromHigh).toEqual({ heightMm: 2400, lowHeightMm: 1012, angleDeg: 35 });
    // Odcinek prosty skraca skos: 2000 − 500.
    const flat = solveSlope({
      widthMm: 2000,
      heightMm: 2400,
      lowHeightMm: null,
      angleDeg: 45,
      flatWidthMm: 500,
    });
    expect(flat).toEqual({ heightMm: 2400, lowHeightMm: 900, angleDeg: 45 });
  });

  it("rejects impossible input", () => {
    const error = (input: Parameters<typeof solveSlope>[0]) =>
      "error" in solveSlope(input) ? (solveSlope(input) as { error: string }).error : "";
    expect(error({ widthMm: 2000, heightMm: 1100, lowHeightMm: 2400, angleDeg: null })).toMatch(
      /mniejsza/,
    );
    expect(error({ widthMm: 2000, heightMm: 2400, lowHeightMm: null, angleDeg: null })).toMatch(
      /Podaj/,
    );
    expect(error({ widthMm: 2000, heightMm: 2400, lowHeightMm: null, angleDeg: 70 })).toMatch(
      /wychodzi -/,
    );
    expect(
      error({ widthMm: 400, heightMm: 2400, lowHeightMm: 1100, angleDeg: null, flatWidthMm: 500 }),
    ).toMatch(/szerszy/);
  });

  it("describes the slope line on both sides", () => {
    const right = slopeLine(2000, 2400, slope())!;
    expect([right.topAt(0), right.topAt(18), right.topAt(2000)]).toEqual([2400, 2400, 1100]);
    expect(right.lengthMm).toBeCloseTo(Math.hypot(1982, 1300), 6);
    expect(right.innerTopAt(2000)).toBeCloseTo(1100 - 18 / right.cos, 6);
    expect(right.innerTopAt(0)).toBe(2400 - 18);

    const left = slopeLine(2000, 2400, slope({ side: "left" }))!;
    expect([left.topAt(0), left.topAt(1982), left.topAt(2000)]).toEqual([1100, 2400, 2400]);
    expect(formatAngle(left.angleDeg)).toBe("33,3°");
    expect(slopeLine(2000, 2400, slope({ lowHeightMm: 2400 }))).toBeNull();
  });
});

describe("slope data and checks", () => {
  it("stores the slope with the dimensions and keeps old projects unchanged", () => {
    expect(normalizeDimensions({ heightMm: 2400, widthMm: 2000, depthMm: 600 })).toEqual({
      heightMm: 2400,
      widthMm: 2000,
      depthMm: 600,
    });
    expect(
      normalizeDimensions({
        heightMm: 2400,
        widthMm: 2000,
        depthMm: 600,
        slope: { lowHeightMm: 1100, side: "left", input: "angle", angleDeg: 35 },
      })?.slope,
    ).toEqual({ lowHeightMm: 1100, side: "left", flatWidthMm: 0, input: "angle", angleDeg: 35 });
    expect(
      normalizeDimensions({ heightMm: 2400, widthMm: 2000, depthMm: 600, slope: { side: "left" } })
        ?.slope,
    ).toBeUndefined();
  });

  it("flags unrealistic or unconfirmed slopes", () => {
    const types = (...args: Parameters<typeof slopeProblems>) =>
      slopeProblems(...args).map((problem) => problem.type);
    const dims = (patch: Partial<FurnitureSlope>, heightMm = 2400) => ({
      heightMm,
      widthMm: 2000,
      slope: slope(patch),
    });
    expect(types(dims({}))).toEqual([]);
    expect(types(dims({ lowHeightMm: 2500 }))).toEqual(["impossible"]);
    expect(types(dims({ lowHeightMm: 130 }), 100)).toEqual(["impossible"]);
    expect(types(dims({ lowHeightMm: 2300 }))).toEqual(["angle"]);
    expect(types(dims({}, 3600))).toEqual(["too_high"]);
    expect(types(dims({}), 0, 2300)).toEqual(["too_high"]);
    expect(types(dims({ sideAssumed: true }))).toEqual(["side_assumed"]);
  });

  it("recognises a wardrobe under a slope", () => {
    expect(furnitureSpec("Szafa ze skosem").type).toBe("slope-wardrobe");
    expect(furnitureSpec("Zabudowa na poddaszu").kind).toBe("wardrobe");
    const item = {
      id: "s",
      label: "Szafa ze skosem",
      valueMm: 2400,
      dimensions: { heightMm: 2400, widthMm: 2000, depthMm: 600 },
    };
    expect(furnitureIconKind("Pan Nowak", [item])).toBe("slope");
  });
});
