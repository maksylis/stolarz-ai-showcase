import { describe, expect, it } from "vitest";
import { ceilingAlongWall } from "@/lib/layout-geometry";
import { placeFurniture } from "@/lib/layout-placement";
import { spokenCeilingSlope } from "@/lib/layout-voice";
import { withDigits } from "@/lib/number-words";
import { resolveRecording } from "@/lib/voice-recording";
import recording from "./recordings/poddasze-skos.json";

type Input = Parameters<typeof resolveRecording>[0];
const entry = recording as unknown as Input & { before: Input["current"] };

describe("ceiling slope read from the sentence", () => {
  it("reads knee wall, start and side the way a carpenter says them", () => {
    expect(spokenCeilingSlope(withDigits(entry.spoken))).toEqual({
      wallId: "A",
      lowHeightMm: 1200,
      widthMm: 1200,
      side: "right",
    });
    expect(
      spokenCeilingSlope(
        withDigits(
          "Poddasze, ściana A trzy metry, ścianka kolankowa metr, skos od lewej, szerokość skosu 90",
        ),
      ),
    ).toEqual({ wallId: null, lowHeightMm: 1000, widthMm: 900, side: "left" });
    expect(spokenCeilingSlope("Kuchnia, ściana A 3600, szafka dolna 600")).toBeNull();
  });
});

/** Zdanie 8 i różne odpowiedzi modelu: wynik zawsze ten sam. */
describe("attic sentence 8 whatever the model answers", () => {
  const slopes = [
    null,
    { wallId: "A", lowHeightMm: 1200, widthMm: null },
    { wallId: "A", lowHeightMm: 1200, widthMm: 1200 },
    { wallId: "A", lowHeightMm: null, widthMm: null },
    { wallId: "B", lowHeightMm: 1200, widthMm: 1200 },
  ];
  const walls = [[{ id: "A", lengthMm: 3100 }], [], [{ id: "A", lengthMm: 310 }]];
  const placements = [
    { alongMm: null, widthMm: 1800, depthMm: 500 },
    { alongMm: 1300, widthMm: 1800, depthMm: 500 },
    { alongMm: null, widthMm: 1800, depthMm: null },
  ];
  const lists = [
    entry.parsed,
    {
      ok: true,
      data: [
        ...(entry.parsed.ok ? entry.parsed.data : []),
        {
          id: "szafka-niska-pod-skosem",
          label: "Szafka niska pod skosem",
          valueMm: 1800,
          dimensions: { heightMm: null, widthMm: 1800, depthMm: 500 },
        },
      ],
    },
  ];
  for (const slope of slopes)
    for (const wall of walls)
      for (const [p, place] of placements.entries())
        for (const [k, parsed] of lists.entries())
          it(`slope ${JSON.stringify(slope)}, wall ${wall[0]?.lengthMm ?? "-"}, placement ${p}, list ${k}`, () => {
            const layoutPatch = {
              ...entry.layoutPatch!,
              walls: wall,
              ceilingSlope: slope,
              placements: [
                {
                  label: "szafka niska pod skosem",
                  wallId: "A",
                  side: "kitchen",
                  heightMm: null,
                  ...place,
                },
              ],
            } as unknown as NonNullable<Input["layoutPatch"]>;
            const outcome = resolveRecording({
              ...entry,
              parsed: parsed as Input["parsed"],
              layoutPatch,
              current: entry.before,
              latest: entry.before,
            });
            if (outcome.kind !== "save") throw new Error(outcome.kind);
            const layout = outcome.project.layout!;
            expect(layout.walls.map((w) => [w.id, w.lengthMm])).toEqual([["A", 3100]]);
            expect(layout.heightMm).toBe(2000);
            expect(ceilingAlongWall(layout, "A")).toEqual([
              [0, 2000],
              [1900, 2000],
              [3100, 1200],
            ]);
            const placed = placeFurniture(outcome.project, layout).placed;
            expect(placed.map((u) => [u.alongMm, u.widthMm])).toEqual([[1300, 1800]]);
            expect(placed[0]!.topMm).toBeLessThanOrEqual(1200);
          });
});
