import { describe, expect, it } from "vitest";
import { withSpokenSliding } from "@/lib/layout-voice-apply";
import type { MeasurementItem } from "@/lib/measurements";

const wardrobe: MeasurementItem = {
  id: "szafa",
  label: "Szafa",
  valueMm: 2600,
  dimensions: { heightMm: 2600, widthMm: 2000, depthMm: 600 },
};

describe("drzwi przesuwne ze zdania", () => {
  it.each([
    "Szafa 2000 z drzwiami przesuwnymi.",
    "Szafa 2000, drzwi przesuwne.",
    "Szafa 2000 z przesuwnymi drzwiami.",
    "Szafa 2000 z przesuwanymi drzwiami.",
    "Szafa 2000 z frontami przesuwnymi.",
    "Szafa 2000 ze skrzydłami przesuwnymi.",
  ])("%s", (spoken) => {
    expect(withSpokenSliding([wardrobe], new Set(), spoken)[0]!.slidingDoors).toBe(true);
  });

  it("bez słów o przesuwaniu zostają drzwi uchylne", () => {
    const [item] = withSpokenSliding([wardrobe], new Set(), "Szafa 2000 z drzwiami, półka wysuwana.");
    expect(item!.slidingDoors).toBeUndefined();
  });
});
