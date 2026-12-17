import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { resolveRecording } from "@/lib/voice-recording";

const play = (name: string) => {
  const e = JSON.parse(fs.readFileSync(`src/test/recordings/${name}.json`, "utf8"));
  const out = resolveRecording({
    current: e.before,
    latest: e.before,
    text: e.text,
    spoken: e.spoken,
    isAppended: e.isAppended,
    parsed: e.parsed,
    layoutPatch: e.layoutPatch,
  });
  if (out.kind !== "save") throw new Error(out.kind);
  return out.project.measurements;
};

describe("wnęka w sypialni: szafa na całą wnękę z dwoma modułami", () => {
  for (const name of ["wneka-sypialnia-glebokosc-wneki", "wneka-sypialnia-szafa-rozbita"]) {
    it(name, () => {
      const wardrobes = play(name).filter((item) => item.dimensions);
      expect(wardrobes).toHaveLength(1);
      const [wardrobe] = wardrobes;
      expect(wardrobe!.dimensions).toMatchObject({ widthMm: 2000, heightMm: 2500, depthMm: 650 });
      expect(wardrobe!.slidingDoors).toBe(true);
      const columns = wardrobe!.interior!.columns;
      // Dwa równe moduły: szerokość null = podział po równo.
      expect(columns.map((c) => c.widthMm ?? 1000)).toEqual([1000, 1000]);
      // Lewy: drążek na 1700 i półka nad nim; prawy: 4 półki bez drążka.
      expect(columns.map((c) => [c.rods, c.shelves])).toEqual([
        [1, 1],
        [0, 4],
      ]);
      expect(columns[0]!.rodsHeights).toEqual([1700]);
      // "Półka nad nim" bez "od góry": w połowie miejsca nad drążkiem, nie 300 pod górą szafy.
      expect(columns[0]!.shelvesZone).toBe("above_rod");
      expect(columns[0]!.shelvesLayout).toBeUndefined();
    });
  }
});
