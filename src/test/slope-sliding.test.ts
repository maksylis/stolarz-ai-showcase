import { describe, expect, it } from "vitest";
import { getCabinetUnits } from "@/lib/furniture";
import { getSlopeCuts } from "@/lib/slope-cuts";
import { analyzeRedFlags } from "@/lib/measurements";
import { buildBom } from "@/lib/bom";
import { resolveRecording, type RecordingInput } from "@/lib/voice-recording";
import recording from "./recordings/poddasze-szafa-pod-skosem-od-lewej.json";

describe("szafa pod skosem z drzwiami przesuwnymi", () => {
  it("rozkrój nazywa skrzydła przesuwnymi, bez zawiasów", () => {
    const entry = recording as unknown as RecordingInput & { before: RecordingInput["current"] };
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    expect(outcome.kind).toBe("save");
    if (outcome.kind !== "save") return;
    const unit = getCabinetUnits(outcome.project).find((u) => /skos/i.test(u.label))!;
    const lines = getSlopeCuts(unit)!.lines;
    expect(lines.filter((line) => line.startsWith("Skrzydło przesuwne"))).toHaveLength(2);
    expect(lines.join("\n")).not.toContain("zawiasy");
  });
});

describe("drzwi przesuwne pod skosem: kiedy działają", () => {
  const entry = recording as unknown as RecordingInput & { before: RecordingInput["current"] };
  const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
  const item =
    outcome.kind === "save" ? outcome.project.measurements.find((m) => m.dimensions?.slope)! : null;
  const flags = (widthMm: number, flatWidthMm: number) => {
    const changed = {
      ...item!,
      dimensions: {
        ...item!.dimensions!,
        widthMm,
        slope: { ...item!.dimensions!.slope!, flatWidthMm },
      },
    };
    return analyzeRedFlags([changed]).map((flag) => flag.title);
  };

  it("cała szafa pod skosem: wyższe skrzydło utyka", () => {
    expect(flags(1500, 0)).toContain("Skrzydło przesuwne nie ruszy się pod skosem");
  });

  it("skos tylko nad skrajnym skrzydłem, reszta pod prostą górą: bez ostrzeżenia", () => {
    expect(flags(3000, 2000)).not.toContain("Skrzydło przesuwne nie ruszy się pod skosem");
    expect(flags(3000, 2000)).not.toContain("Drzwi uderzą w skos przy otwieraniu");
  });
});

describe("zestawienie: fronty pod skosem", () => {
  it("powierzchnia frontów to rzeczywisty kształt skrzydeł, nie prostokąty do cięcia", () => {
    const entry = recording as unknown as RecordingInput & { before: RecordingInput["current"] };
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    if (outcome.kind !== "save") throw new Error("brak projektu");
    const bom = buildBom(outcome.project);
    const rectangles = bom.fronts.panels.reduce(
      (sum, p) => sum + (p.lengthMm * p.widthMm * p.count) / 1e6,
      0,
    );
    expect(rectangles).toBeCloseTo(3.15, 1);
    // Dwa trapezy ok. 765 mm: (1000+1723)/2 i (1694+2400)/2 wysokości → ok. 2,6 m².
    expect(bom.fronts.areaM2).toBeGreaterThan(2.5);
    expect(bom.fronts.areaM2).toBeLessThan(2.7);
  });
});

describe("drzwi przesuwne przy kilku szafach", () => {
  it('"druga taka sama szafa" też ma drzwi przesuwne', async () => {
    const two = (await import("./recordings/przedpokoj-drzwi-dwie-szafy.json"))
      .default as unknown as RecordingInput & {
      before: RecordingInput["current"];
    };
    const outcome = resolveRecording({ ...two, current: two.before, latest: two.before });
    if (outcome.kind !== "save") throw new Error("brak projektu");
    const wardrobes = outcome.project.measurements.filter((m) => m.label === "Szafa");
    expect(wardrobes.map((m) => m.slidingDoors)).toEqual([true, true]);
    expect(buildBom(outcome.project).hardware.hinges).toBe(0);
  });
});
