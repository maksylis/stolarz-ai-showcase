import { describe, expect, it } from "vitest";
import { spokenInstallations } from "@/lib/installation-speech";
import { placeFurniture } from "@/lib/layout-placement";
import { spokenWallLengths } from "@/lib/layout-voice";
import { withDigits } from "@/lib/number-words";
import { resolveRecording } from "@/lib/voice-recording";
import recording from "./recordings/lazienka-umywalka.json";

/** Stolarz dyktuje w metrach i centymetrach: "metr 80", "na metr od lewej", "90 i 110". */
describe("meters the way a carpenter says them", () => {
  it("turns 'metr 80', '2 metry 10', 'na metr' into numbers", () => {
    expect(withDigits("ściana A, metr 80, szafka")).toBe("ściana A, 1,80 m, szafka");
    expect(withDigits("ściana A metr osiemdziesiąt")).toBe("ściana A 1,80 m");
    expect(withDigits("dwa metry dziesięć wysoki")).toBe("2,10 m wysoki");
    expect(withDigits("2 metry 5")).toBe("2,05 m");
    expect(withDigits("odpływ na metr od lewej")).toBe("odpływ na 1 m od lewej");
    expect(withDigits("ściana A 3 metry, wysokość 270")).toBe("ściana A 3 m, wysokość 270");
    // Bez zmian: centymetry podane wprost, liczby z przecinkiem.
    expect(withDigits("metr 20 cm dalej")).toBe("metr 20 cm dalej");
    expect(withDigits("ściana A 2,80 m")).toBe("ściana A 2,80 m");
  });

  it("reads wall lengths straight from the sentence", () => {
    const walls = (text: string) => Object.fromEntries(spokenWallLengths(withDigits(text)));
    expect(walls("Łazienka, ściana A, metr 80, szafka 80")).toEqual({ A: 1800 });
    expect(walls("ściana A 3600, ściana B 2400")).toEqual({ A: 3600, B: 2400 });
    expect(walls("Ściana A, 2,80 m, od lewej słupek")).toEqual({ A: 2800 });
    expect(walls("ściana C 280, ściana D ma 240 cm")).toEqual({ C: 2800, D: 2400 });
    // "Na ścianie A na 140 od lewej" to położenie punktu, nie długość ściany.
    expect(walls("Gniazdko na ścianie A na 140 od lewej")).toEqual({});
  });

  it("gives points the height said after a comma", () => {
    const water = spokenInstallations(
      withDigits("woda zimna i ciepła na 90 i 110 od lewej, wysokość 60."),
    );
    expect(water.map((w) => [w.kind, w.alongMm, w.heightMm])).toEqual([
      ["water", 90, 60],
      ["water", 110, 60],
    ]);
    // "Wysokość pomieszczenia 2600" po przecinku to nie wysokość gniazdka.
    const socket = spokenInstallations("gniazdko na 300 od lewej, wysokość pomieszczenia 2600");
    expect(socket[0]!.heightMm).toBeNull();
  });
});

describe("bathroom from sentence 7", () => {
  const entry = recording as unknown as Parameters<typeof resolveRecording>[0] & {
    before: Parameters<typeof resolveRecording>[0]["current"];
  };
  const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
  if (outcome.kind !== "save") throw new Error(outcome.kind);
  const project = outcome.project;
  const layout = project.layout!;

  it("has the 1800 wall and no room height taken from the cabinet", () => {
    expect(layout.walls.map((w) => [w.id, w.lengthMm])).toEqual([["A", 1800]]);
    expect(layout.heightMm).toBeNull();
    expect(project.measurements.find((m) => m.label === "Ściana A")?.valueMm ?? 1800).toBe(1800);
  });

  it("puts the vanity on the axis of the waste", () => {
    const [vanity] = placeFurniture(project, layout).placed;
    expect([vanity!.alongMm, vanity!.widthMm]).toEqual([600, 800]);
    const waste = layout.installations.find((i) => i.kind === "waste")!;
    expect(vanity!.alongMm + vanity!.widthMm / 2).toBe(waste.alongMm);
  });
});

/**
 * To samo zdanie 7, różne odpowiedzi modelu (prawdziwe nagrania dały już dwie różne): wysokość
 * pokoju z "wysokość 60" albo z szafki, woda w cm lub mm, ściana zgubiona albo z samej "80".
 * Wynik ma być zawsze ten sam.
 */
describe("bathroom sentence 7 whatever the model answers", () => {
  const entry = recording as unknown as Parameters<typeof resolveRecording>[0] & {
    before: Parameters<typeof resolveRecording>[0]["current"];
  };
  const point = (kind: string, alongMm: number | null, heightMm: number | null) => ({
    kind,
    wallId: "A",
    alongMm,
    heightMm,
    floorFromWallMm: null,
    protrudeMm: null,
    widthMm: null,
    sizeHeightMm: null,
    diameterMm: null,
    toAlongMm: null,
    toHeightMm: null,
    underWindow: null,
  });
  const rooms = [null, 600, 650, 60];
  const walls = [
    [],
    [{ id: "A", lengthMm: 1800 }],
    [{ id: "A", lengthMm: 800 }],
    [{ id: "A", lengthMm: 180 }],
  ];
  const waters: Array<[number | null, number | null, number | null]> = [
    [90, 110, 60],
    [90, 110, null],
    [900, 1100, 600],
    [null, null, null],
  ];
  const wastes: Array<[number | null, number | null]> = [
    [1000, 55],
    [1000, 550],
    [null, 55],
    [100, 55],
  ];
  const vanities = [null, 600];
  for (const room of rooms)
    for (const wall of walls)
      for (const [w1, w2, wh] of waters)
        for (const [wa, wah] of wastes)
          for (const vanity of vanities) {
            const name = `room ${room}, wall ${wall[0]?.lengthMm ?? "-"}, water ${w1}/${w2}@${wh}, waste ${wa}@${wah}, vanity ${vanity}`;
            it(name, () => {
              const layoutPatch = {
                ...entry.layoutPatch!,
                heightMm: room,
                walls: wall,
                installations: [
                  point("waste", wa, wah),
                  point("water", w1, wh),
                  point("water", w2, wh),
                ],
                placements: [
                  {
                    label: "szafka pod umywalkę",
                    wallId: "A",
                    alongMm: vanity,
                    side: "kitchen",
                    widthMm: 800,
                    heightMm: 650,
                    depthMm: 450,
                  },
                ],
              } as unknown as NonNullable<typeof entry.layoutPatch>;
              const outcome = resolveRecording({
                ...entry,
                layoutPatch,
                current: entry.before,
                latest: entry.before,
              });
              if (outcome.kind !== "save") throw new Error(outcome.kind);
              const layout = outcome.project.layout!;
              expect(layout.walls.map((w) => [w.id, w.lengthMm])).toEqual([["A", 1800]]);
              expect(layout.heightMm).toBeNull();
              expect(
                layout.installations.map((i) => [i.kind, i.alongMm, i.heightMm]).sort(),
              ).toEqual([
                ["waste", 1000, 550],
                ["water", 1100, 600],
                ["water", 900, 600],
              ]);
              const placed = placeFurniture(outcome.project, layout).placed;
              expect(placed.map((u) => [u.alongMm, u.widthMm])).toEqual([[600, 800]]);
            });
          }
});
