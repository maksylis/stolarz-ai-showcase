import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { describeChanges } from "@/lib/changes";
import type { MeasurementProject } from "@/lib/measurements";
import { previewVoiceResult } from "@/lib/voice-preview";

const load = (name: string) =>
  JSON.parse(readFileSync(`src/test/dogranie/${name}.json`, "utf8")) as {
    spoken: string;
    before: MeasurementProject;
    parsed: { data: MeasurementProject["measurements"] };
    layoutPatch: never;
  };
const lines = (name: string) => {
  const e = load(name);
  const preview = previewVoiceResult(e.before, e.parsed.data, e.layoutPatch, e.spoken);
  return describeChanges(e.before.measurements, preview.items).map(
    (line) => `${line.sign} ${line.subject ? `${line.subject}: ` : ""}${line.text}`,
  );
};

describe("podgląd Dograj = to, co się zapisze", () => {
  it("kuchnia U (test 10.2): dwie górne 720, usunięta szafka dolna, zlew 900", () => {
    const shown = lines("kuchnia-u-gorne-usun-zlew");
    expect(shown.filter((l) => l.startsWith("+")).map((l) => l.replace(/^\+ /u, ""))).toEqual([
      expect.stringMatching(/^Szafka górna: .*720/u),
      expect.stringMatching(/^Szafka górna: .*720/u),
    ]);
    expect(shown.some((l) => /^- Szafka dolna/u.test(l))).toBe(true);
    expect(shown).toContain("~ Zlew: Szerokość: 800 mm → 900 mm");
    expect(shown.join("\n")).not.toMatch(/500 × 600/u);
  });

  it.each([
    ["sypialnia-usun-komode", /^- Komoda/u],
    ["kuchnia-wyrzuc-szafke-z-szufladami", /^- Szafka z szufladami/u],
    ["przedpokoj-dodaj-wieszak", /^\+ Wieszak/u],
    ["kuchnia-l-zlew-900-dodaj-szafke", /^\+ Szafka dolna/u],
  ])("%s: wiersz zgodny z zapisem", (name, wanted) => {
    expect(lines(name).some((l) => wanted.test(l))).toBe(true);
  });
});
