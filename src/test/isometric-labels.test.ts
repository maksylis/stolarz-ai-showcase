import { describe, expect, it } from "vitest";
import { getIsometricShapes } from "@/lib/isometric";
import { getRoomLayout } from "@/lib/layout";
import { placeFurniture, wallRowUnits } from "@/lib/layout-placement";
import { resolveRecording, type RecordingInput } from "@/lib/voice-recording";
import kitchen from "./recordings/kuchnia-dwa-okna-zlew-podwojony.json";
import uKitchen from "./recordings/kuchnia-u-pulapki.json";
import hall from "./recordings/przedpokoj-drzwi-dwie-szafy.json";
import hallBench from "./recordings/przedpokoj-wieszak-z-lawka.json";

const wallShapes = (recording: unknown, wallId: string) => {
  const entry = recording as RecordingInput & { before: RecordingInput["current"] };
  const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
  if (outcome.kind !== "save") throw new Error("brak projektu");
  const layout = getRoomLayout(outcome.project)!;
  const units = wallRowUnits(placeFurniture(outcome.project, layout), wallId);
  return getIsometricShapes(units).flatMap((shape) => (shape.type === "text" ? [shape] : []));
};
const wallTexts = (recording: unknown, wallId: string) =>
  wallShapes(recording, wallId).map((shape) => shape.text);

describe("rysunek 3D ściany: wymiary mebli, nie ściany", () => {
  it("kuchnia: szerokość każdej szafki, takie same obok siebie jednym opisem", () => {
    const texts = wallTexts(kitchen, "A");
    expect(texts).toEqual(
      expect.arrayContaining(["S 600", "S 800", "3 × S 600 = 1800", "W 820 mm", "G 560 mm"]),
    );
    expect(texts.filter((text) => text.startsWith("S ") || text.includes("× S"))).toHaveLength(4);
    expect(texts.some((text) => text.startsWith("S 4"))).toBe(false);
  });

  it("dwie szafy przy drzwiach: każda ma swoją szerokość, bez długości ściany", () => {
    const texts = wallTexts(hall, "A");
    expect(texts.filter((text) => text === "S 1200")).toHaveLength(2);
    expect(texts).toEqual(expect.arrayContaining(["W 2600 mm", "G 600 mm"]));
    expect(texts.some((text) => /S 3[0-9]{3}/.test(text))).toBe(false);
  });

  it("wąskie słupki obok siebie: opis w dwóch linijkach przy szafce, nie odsunięty", () => {
    const shapes = wallShapes(uKitchen, "A");
    const texts = shapes.map((shape) => shape.text);
    expect(texts).toEqual(expect.arrayContaining(["S 600", "W 2100", "S 800", "W 820"]));
    expect(texts).not.toContain("S 600 · W 2100");
    // Szerokości dolnych szafek na jednej linii pod spodem (pochylonej o 30°) — żadna nie odstaje.
    const widths = shapes.filter((shape) => /^S \d+$/.test(shape.text));
    const offsets = widths.map((shape) => shape.at[1] - shape.at[0] * Math.tan(Math.PI / 6));
    expect(widths).toHaveLength(3);
    expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThan(1);
  });

  it("każdy mebel ma przy sobie trzy wymiary: S, W i G (szafa i szafka na buty)", () => {
    const words = wallTexts(hallBench, "A")
      .flatMap((text) => text.split(" · "))
      .map((text) => text.replace(/ mm$/, ""));
    for (const size of ["S 1800", "W 2600", "G 600", "S 600", "W 1000", "G 350"])
      expect(words.filter((word) => word === size).length).toBeGreaterThan(0);
    // W i G szafy w jej opisie, nie tylko na liniach całości.
    expect(words.filter((word) => word === "G 600")).toHaveLength(1);
    expect(words.filter((word) => word === "W 1000")).toHaveLength(1);
  });
});
