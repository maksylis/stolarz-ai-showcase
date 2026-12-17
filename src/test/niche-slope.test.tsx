import { describe, expect, it } from "vitest";
import { cabinetBounds, getWorldSolids, sideBlendaSolids } from "@/lib/cabinet-geometry";
import { getFronts, toCabinetUnit } from "@/lib/furniture";
import { spokenModuleCount } from "@/lib/layout-voice";
import {
  nicheLayoutPatch,
  nicheWardrobeFromText,
  withNicheWardrobe,
  withSpokenSlopeSide,
} from "@/lib/layout-voice-apply";
import type { MeasurementItem } from "@/lib/measurements";
import { withSpokenInterior } from "@/lib/wardrobe-voice";

const niche = (extra: Partial<MeasurementItem> = {}): MeasurementItem => ({
  id: "wneka",
  label: "Wnęka",
  valueMm: 2600,
  dimensions: {
    heightMm: 2600,
    widthMm: 2460,
    depthMm: 600,
    slope: {
      lowHeightMm: 2200,
      side: "right",
      flatWidthMm: 0,
      input: "heights",
      sideAssumed: true,
    },
  },
  ...extra,
});

describe("niche wardrobe from a recording", () => {
  it("a lone 'Wnęka' becomes the wardrobe only when a wardrobe was spoken and none was listed", () => {
    const spoken = "Wnęka 2460. Szafa z trzech modułów po 800.";
    expect(withNicheWardrobe([niche()], new Set(), spoken)[0]!.label).toBe("Szafa wnękowa");
    expect(withNicheWardrobe([niche()], new Set(), "Wnęka 2460, półki co 300")[0]!.label).toBe(
      "Wnęka",
    );
    const wardrobe = { ...niche({ id: "szafa", label: "Szafa" }) };
    // Szafa jest na liście: wnęka to pomieszczenie, nie drugi mebel.
    expect(
      withNicheWardrobe([niche(), wardrobe], new Set(), spoken).map((item) => item.label),
    ).toEqual(["Szafa"]);
  });

  it("'od lewej 2600, od prawej 2200' sets the slope side instead of assuming it", () => {
    const left = withSpokenSlopeSide(
      [niche()],
      new Set(),
      "wysokość od lewej 2600, od prawej 2200",
    );
    expect(left[0]!.dimensions!.slope).toMatchObject({ side: "right" });
    expect(left[0]!.dimensions!.slope!.sideAssumed).toBeUndefined();
    const right = withSpokenSlopeSide([niche()], new Set(), "z prawej 2600, z lewej 2200");
    expect(right[0]!.dimensions!.slope!.side).toBe("left");
    expect(
      withSpokenSlopeSide([niche()], new Set(), "skos")[0]!.dimensions!.slope!.sideAssumed,
    ).toBe(true);
  });

  it("module counts in other cases and misheard 'blendy' are understood", () => {
    expect(spokenModuleCount("Szafa z trzech modułów po 800")).toBe(3);
    expect(spokenModuleCount("z dwóch modułów")).toBe(2);
    expect(spokenModuleCount("pięciu modułów")).toBe(5);
    for (const words of [
      "plędy po bokach po 30",
      "blendy po bokach po 30",
      "po bokach blendy po 30",
    ]) {
      const [item] = withSpokenInterior([{ ...niche(), label: "Szafa wnękowa" }], new Set(), words);
      expect(item!.dimensions!.widthMm).toBe(2400);
    }
  });

  it("equal modules get the same number of doors, edge modules included", () => {
    const unit = toCabinetUnit({
      ...niche({ label: "Szafa wnękowa" }),
      dimensions: { heightMm: 2600, widthMm: 2400, depthMm: 600 },
      interior: {
        plinthMm: null,
        columns: [0, 1, 2].map(() => ({ widthMm: null, shelves: 0, rods: 0, drawers: 0 })),
      },
    })!;
    expect(getFronts(unit)).toHaveLength(3);
  });
  it("the single-furniture view gets the side blendas, the low one ending under the slope", () => {
    const unit = toCabinetUnit({
      ...niche({ label: "Szafa wnękowa" }),
      dimensions: { ...niche().dimensions!, widthMm: 2400 },
      interior: {
        plinthMm: null,
        columns: [],
        details: [{ name: "Blendy boczne", column: null, count: 2, size: "30" }],
      },
    })!;
    const blendas = sideBlendaSolids(unit);
    expect(blendas.map((solid) => [solid.x, solid.y])).toEqual([
      [
        [-30, 0],
        [0, 2600],
      ],
      [
        [2400, 2430],
        [0, 2200],
      ],
    ]);
    const shifted = { ...unit, xMm: 30 };
    expect(cabinetBounds([shifted], { sideBlendas: true }).widthMm).toBe(2460);
    expect(getWorldSolids([shifted]).some((solid) => solid.type === "blenda")).toBe(false);
  });
  it("an empty model answer about a niche wardrobe builds it from the niche numbers", () => {
    const item = nicheWardrobeFromText(
      "Wnęka szerokość 2460, wysokość od lewej 2600, od prawej 2200. Szafa z trzech modułów.",
    );
    expect(item?.dimensions).toMatchObject({
      widthMm: 2460,
      heightMm: 2600,
      slope: { lowHeightMm: 2200, side: "right" },
    });
    expect(
      nicheWardrobeFromText("Wnęka 1800, wysokość 2500, głębokość 550, szafa")?.dimensions,
    ).toEqual({ widthMm: 1800, heightMm: 2500, depthMm: 550 });
    // Bez szafy albo bez wnęki: nic (prosty parser jak dotąd).
    expect(nicheWardrobeFromText("Wnęka szerokość 2460, wysokość 2600")).toBeNull();
    expect(nicheWardrobeFromText("Szafa 2400 na 1800")).toBeNull();
  });
});

describe("niche as a room", () => {
  it("a niche with a wardrobe becomes a U layout with a ceiling slope toward the lower side", () => {
    const wardrobe: MeasurementItem = { ...niche({ id: "s", label: "Szafa wnękowa" }) };
    const patch = nicheLayoutPatch("Wnęka szerokość 2460, wysokość od lewej 2600, od prawej 2200", [
      wardrobe,
    ]);
    expect(patch).toMatchObject({
      shape: "U",
      walls: [
        { id: "A", lengthMm: 600 },
        { id: "B", lengthMm: 2460 },
        { id: "C", lengthMm: 600 },
      ],
      heightMm: 2600,
      ceilingSlope: { wallId: "C", lowHeightMm: 2200, widthMm: 2460 },
      placements: [{ label: "Szafa wnękowa", wallId: "B" }],
    });
    expect(nicheLayoutPatch("Wnęka 1800, wysokość 2500", [wardrobe])?.ceilingSlope).toBeNull();
    expect(nicheLayoutPatch("Wnęka 1800, wysokość 2500", [])).toBeNull();
    expect(nicheLayoutPatch("Szafa 2400", [wardrobe])).toBeNull();
  });
});
