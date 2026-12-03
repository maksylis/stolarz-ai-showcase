import { describe, expect, it } from "vitest";
import { mergeMeasurements, toMeasurementItems } from "@/lib/ai-measurements";
import { defaultDepthMm } from "@/lib/default-depth";
import { missingDimensions } from "@/lib/layout-checklist";
import {
  analyzeRedFlags,
  normalizeMeasurements,
  parseDictatedMeasurements,
} from "@/lib/measurements";
import { createLevelSmoother, levelFromRms, RIBBONS, waveOffset } from "@/lib/wave";

const none = {
  valueMm: null,
  heightMm: null,
  widthMm: null,
  depthMm: null,
  interior: null,
  room: null,
};
const dresser = {
  ...none,
  label: "Komoda",
  heightMm: 4000,
  widthMm: 2000,
  interior: { plinthMm: null, columns: [{ widthMm: null, shelves: 0, rods: 0, drawers: 3 }] },
};
const flags = (items: ReturnType<typeof parseDictatedMeasurements>) =>
  analyzeRedFlags(items).map((flag) => flag.title);

describe("incomplete furniture dimensions", () => {
  it("picks a default depth by furniture type", () => {
    expect(
      [
        "Komoda",
        "Szafka RTV",
        "Szafka wisząca",
        "Szafa",
        "Zabudowa kuchenna",
        "Wnęka",
        "Regał",
        "Witryna",
        "Szafka dolna",
        "Kuchnia",
        "Okno",
      ].map(defaultDepthMm),
    ).toEqual([450, 450, 320, 600, 600, 600, 350, 400, 600, 600, null]);
  });

  it("keeps a parsed cabinet without depth and lists it for measuring", () => {
    const items = toMeasurementItems({ items: [dresser] }, "furniture");
    expect(items[0]?.dimensions).toEqual({ heightMm: 4000, widthMm: 2000, depthMm: 450 });
    expect(items[0]?.interior?.columns[0]?.drawers).toBe(3);
    expect(normalizeMeasurements(items)[0]?.assumedDepth).toBe(true);
    // Brak pomiaru to nie kolizja: tylko lista "Do zmierzenia".
    expect(flags(items)).toEqual([]);
    const toMeasure = (list: typeof items) =>
      missingDimensions({ measurements: list }).map((entry) => entry.text);
    expect(toMeasure(items)).toContain("Głębokość (przyjęta domyślna)");

    const measured = mergeMeasurements(
      items,
      { changes: [{ ...none, id: items[0]!.id, label: "Komoda", depthMm: 520 }] },
      "furniture",
    );
    expect(measured[0]?.dimensions?.depthMm).toBe(520);
    expect(toMeasure(measured)).not.toContain("Głębokość (przyjęta domyślna)");
  });

  it("parses the dictated dresser with the simple parser too", () => {
    const items = parseDictatedMeasurements(
      "Komoda, wysokość 4000 mm, szerokość 2000 mm, 3 szuflady",
      [],
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      label: "Komoda",
      assumedDepth: true,
      dimensions: { heightMm: 4000, widthMm: 2000, depthMm: 450 },
    });
    expect(items[0]?.interior?.columns[0]?.drawers).toBe(3);
  });

  it("recognises every furniture name in the simple parser", () => {
    const names = ["Szafa", "Komoda", "Szafka", "Witryna", "Regał", "Kuchnia", "Zabudowa", "Wnęka"];
    for (const name of names) {
      const [item] = parseDictatedMeasurements(`${name} wysokość 900 szerokość 800`, []);
      expect([item?.label, item?.dimensions?.widthMm]).toEqual([name, 800]);
    }
  });

  it("adds a flagged depth to a niche with height and width only", () => {
    const entry = (label: string, valueMm: number, role: string) => ({
      ...none,
      label,
      valueMm,
      room: { kind: "wneka", element: "wneka-1", role, wall: null },
    });
    const items = toMeasurementItems(
      {
        items: [
          entry("Szerokość wnęki", 1800, "szerokosc"),
          entry("Wysokość wnęki", 2600, "wysokosc"),
        ],
      },
      "room",
    );
    expect(items[2]).toMatchObject({ label: "Głębokość wnęki", valueMm: 600, assumedDepth: true });
  });
});

describe("voice wave", () => {
  it("is three times as sensitive and ignores silence", () => {
    expect(levelFromRms(0.005)).toBe(0);
    expect(levelFromRms(0.048)).toBeCloseTo(0.54);
    expect(levelFromRms(0.3)).toBe(1);
  });

  it("follows the voice gently, without jumps", () => {
    const smooth = createLevelSmoother();
    // Nagłe słowo, potem cisza; klatki co 1/60 s.
    const levels = Array.from({ length: 120 }, (_, frame) => smooth(frame < 60 ? 1 : 0, 1 / 60));
    const steps = levels.map((level, i) => Math.abs(level - (levels[i - 1] ?? 0)));
    expect(Math.max(...steps)).toBeLessThan(0.07);
    // Nadal wyraźnie reaguje w ułamku sekundy i wraca do spoczynku.
    expect(levels[24]).toBeGreaterThan(0.6);
    expect(levels[119]).toBeLessThan(0.15);
  });

  it("stays smooth: zero at the edges, never clipped into flat tops", () => {
    for (const curve of RIBBONS.flatMap((ribbon) => ribbon.edges)) {
      for (let time = 0; time < 6; time += 0.41) {
        expect(waveOffset(0, time, curve)).toBeCloseTo(0);
        expect(waveOffset(1, time, curve)).toBeCloseTo(0);
        const points = Array.from({ length: 111 }, (_, i) => waveOffset(i / 110, time, curve));
        for (let i = 1; i < 110; i += 1) {
          expect(Math.abs(points[i]!)).toBeLessThanOrEqual(1);
          // Brak załamań: nachylenie zmienia się łagodnie.
          expect(Math.abs(points[i + 1]! - 2 * points[i]! + points[i - 1]!)).toBeLessThan(0.025);
        }
      }
    }
  });
});
