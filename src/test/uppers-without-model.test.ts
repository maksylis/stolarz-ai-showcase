import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getRoomLayout } from "@/lib/layout";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { placeFurniture } from "@/lib/layout-placement";
import type { MeasurementProject } from "@/lib/measurements";
import { previewVoiceResult } from "@/lib/voice-preview";

/**
 * Test 10.3: to samo zdanie co w 10.1 ("Górne szafki nad zmywarką i szafką z szufladami, 500 od
 * blatu …"), ale model nie oddał żadnej górnej szafki. Zdanie mówi wprost, gdzie wiszą — aplikacja
 * stawia je sama (standard 720 × 320, szerokość dolnej pod spodem), zamiast pominąć po cichu.
 */
const e = JSON.parse(readFileSync("src/test/dogranie/kuchnia-u-gorne-usun-zlew.json", "utf8")) as {
  spoken: string;
  before: MeasurementProject;
  parsed: { data: MeasurementProject["measurements"] };
};
const withoutUpper = e.parsed.data.filter((item) => !/g[óo]rn/iu.test(item.label));
const transcript = [e.before.transcript, e.spoken].join(" ");
const before = { ...e.before, transcript, parsedTranscript: transcript };

const uppers = (project: MeasurementProject) =>
  placeFurniture(project, getRoomLayout(project)!)
    .placed.filter((u) => u.level === "upper")
    .map((u) => `${u.wallId} ${u.alongMm}+${u.widthMm} na ${u.bottomMm} h${u.topMm - u.bottomMm}`);

describe("Dograj: górne ze zdania, gdy model ich nie oddał (test 10.3)", () => {
  it("dwie górne nad zmywarką i szafką z szufladami, 720, spód 820+38+500", () => {
    const project = mergeVoiceResult(before, withoutUpper, null, e.spoken);
    expect(uppers(project)).toEqual(["B 0+600 na 1358 h720", "B 1500+600 na 1358 h720"]);
    expect(placeFurniture(project, getRoomLayout(project)!).unassigned).toHaveLength(0);
  });

  it("podgląd pokazuje te same dwie górne", () => {
    const preview = previewVoiceResult(before, withoutUpper, null, e.spoken);
    const added = preview.items.filter(
      (item) => !before.measurements.some((old) => old.id === item.id),
    );
    expect(added.map((item) => `${item.label} ${item.dimensions?.heightMm}`)).toEqual([
      "Szafka górna 720",
      "Szafka górna 720",
    ]);
  });

  it("powtórzone zdanie nie dokłada drugiej warstwy górnych", () => {
    const once = mergeVoiceResult(before, withoutUpper, null, e.spoken);
    const again = mergeVoiceResult(
      once,
      once.measurements.filter((item) => !/g[óo]rn/iu.test(item.label)),
      null,
      "Górne szafki nad zmywarką i szafką z szufladami, 500 od blatu.",
    );
    expect(uppers(again)).toEqual(uppers(once));
  });

  it("z górną od modelu wynik bez zmian (10.1)", () => {
    const project = mergeVoiceResult(before, e.parsed.data, null, e.spoken);
    expect(uppers(project)).toEqual(["B 0+600 na 1358 h720", "B 1500+600 na 1358 h720"]);
  });
});
