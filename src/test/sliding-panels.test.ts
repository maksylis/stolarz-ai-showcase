import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { describeChanges } from "@/lib/changes";
import { getCabinetUnits, getFronts } from "@/lib/furniture";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import type { MeasurementItem, MeasurementProject } from "@/lib/measurements";

/**
 * Test 14 (16.12): szafa 1200 z drzwiami przesuwnymi miała 3 skrzydła po ~420 mm (po jednym na
 * sekcję domyślnego podziału), a liczby skrzydeł nie dało się zmienić ani głosem, ani ręcznie.
 */
const wardrobe = (width: number, extra: Partial<MeasurementItem> = {}): MeasurementItem => ({
  id: "szafa",
  label: "Szafa",
  valueMm: 2600,
  dimensions: { heightMm: 2600, widthMm: width, depthMm: 600 },
  slidingDoors: true,
  ...extra,
});
const panels = (item: MeasurementItem) =>
  getFronts(
    getCabinetUnits({ measurements: [item], floorPlanType: "wardrobe" } as MeasurementProject)[0]!,
  ).length;
const col = { widthMm: null, shelves: 0, rods: 0, drawers: 0 };

describe("liczba skrzydeł przesuwnych", () => {
  it.each([
    [1200, 2],
    [2000, 2],
    [2400, 2],
    [3000, 3],
  ])("szafa %i bez podanych sekcji → %i skrzydła", (width, count) => {
    expect(panels(wardrobe(width))).toBe(count);
  });

  it("podane 3 moduły po 1000 → 3 skrzydła (jak dotąd)", () => {
    expect(panels(wardrobe(3000, { interior: { plinthMm: null, columns: [col, col, col] } }))).toBe(
      3,
    );
  });

  it("podane 3 sekcje w szafie 1200 (skrzydła po 400) → 2 skrzydła", () => {
    expect(panels(wardrobe(1200, { interior: { plinthMm: null, columns: [col, col, col] } }))).toBe(
      2,
    );
  });

  it("podana liczba skrzydeł wygrywa", () => {
    expect(panels(wardrobe(1200, { slidingPanels: 3 }))).toBe(3);
  });
});

describe("głosem: liczba skrzydeł (Dograj)", () => {
  const e = JSON.parse(
    readFileSync("src/test/dogranie/pokoj-dziecka-przesuwne-regal-obok-biurka.json", "utf8"),
  ) as { before: MeasurementProject };
  const run = (spoken: string) => {
    const transcript = [e.before.transcript, spoken].join(" ");
    return mergeVoiceResult(
      { ...e.before, transcript, parsedTranscript: transcript },
      e.before.measurements,
      null,
      spoken,
    );
  };
  it.each([
    "Szafa ma dwa skrzydła przesuwne.",
    "Szafa ma drzwi przesuwne dwuskrzydłowe.",
    "Drzwi przesuwne, 2 skrzydła.",
  ])("%s → przesuwne, 2 skrzydła, wiersz w podglądzie", (spoken) => {
    const project = run(spoken);
    const szafa = project.measurements.find((m) => m.label === "Szafa")!;
    expect([szafa.slidingDoors, szafa.slidingPanels]).toEqual([true, 2]);
    expect(
      describeChanges(e.before.measurements, project.measurements).map((l) => l.text),
    ).toContain("Drzwi: uchylne → przesuwne, 2 skrzydła");
  });
});
