import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getRoomLayout } from "@/lib/layout";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { placeFurniture } from "@/lib/layout-placement";
import type { LayoutPatch } from "@/lib/layout-voice";
import type { MeasurementProject } from "@/lib/measurements";

/**
 * Test 13 (kuchnia L, 16.12), Dograj: „Zmywarkę przestaw na lewo od zlewu. Nad płytą okap 600.
 * Szafka z szufladami ma 800 szerokości.” Przestawienie nie działało, a okap stanął na górnej
 * szafce nad płytą (krytyczne „Szafki nachodzą na siebie”).
 */
const e = JSON.parse(
  readFileSync("src/test/dogranie/kuchnia-l-przestaw-zmywarke-okap.json", "utf8"),
) as {
  spoken: string;
  before: MeasurementProject;
  parsed: { data: MeasurementProject["measurements"] };
  layoutPatch: LayoutPatch;
};
const transcript = [e.before.transcript, e.spoken].join(" ");
const run = (patch: LayoutPatch | null) =>
  mergeVoiceResult(
    { ...e.before, transcript, parsedTranscript: transcript },
    e.parsed.data,
    patch,
    e.spoken,
  );
const units = (project: MeasurementProject, level: "floor" | "upper", wall: string) =>
  placeFurniture(project, getRoomLayout(project)!)
    .placed.filter((u) => u.level === level && u.wallId === wall)
    .sort((a, b) => a.alongMm - b.alongMm)
    .map((u) => `${u.unit.label} ${u.alongMm}+${u.widthMm}`);

describe.each([
  ["z układem od modelu", e.layoutPatch],
  ["bez układu od modelu", null],
])("Dograj w kuchni L (test 13) — %s", (_name, patch) => {
  const project = run(patch);

  it("zmywarka na lewo od zlewu: szafka 400, zmywarka, zlew", () => {
    expect(units(project, "floor", "A")).toEqual([
      "Słupek z lodówką 0+600",
      "Szafka dolna 600+400",
      "Zmywarka 1000+600",
      "Zlew 1600+800",
    ]);
  });

  it("okap zastępuje górną szafkę nad płytą; szuflady 800", () => {
    expect(units(project, "floor", "B")).toEqual([
      "Szafka narożna 0+900",
      "Płyta indukcyjna 900+600",
      "Szafka z szufladami 1500+800",
    ]);
    // 2026-12-17: górna nad szufladami idzie za ich szerokością (600 → 800).
    expect(units(project, "upper", "B")).toEqual(["Okap 900+600", "Szafka górna 1500+800"]);
    expect(project.redFlags.map((f) => f.title)).not.toContain("Szafki nachodzą na siebie");
  });
});

describe("przestawianie — warianty zdania", () => {
  const order = (spoken: string) => {
    const text = [e.before.transcript, spoken].join(" ");
    const project = mergeVoiceResult(
      { ...e.before, transcript: text, parsedTranscript: text },
      e.before.measurements,
      null,
      spoken,
    );
    return units(project, "floor", "A").map((line) => line.split(" ").slice(0, -1).join(" "));
  };

  it.each([
    [
      "Przestaw zmywarkę na lewo od zlewu.",
      ["Słupek z lodówką", "Szafka dolna", "Zmywarka", "Zlew"],
    ],
    [
      "Szafkę dolną przesuń na prawo od zlewu.",
      ["Słupek z lodówką", "Zlew", "Szafka dolna", "Zmywarka"],
    ],
    [
      "Przenieś zmywarkę na lewo od szafki dolnej.",
      ["Słupek z lodówką", "Zmywarka", "Szafka dolna", "Zlew"],
    ],
    ["Zlew ma 900 szerokości.", ["Słupek z lodówką", "Szafka dolna", "Zlew", "Zmywarka"]],
  ])("%s", (spoken, expected) => {
    expect(order(spoken)).toEqual(expected);
  });

  it("„Nad płytą okap” bez okapu od modelu: okap dołożony w osi płyty, zamiast górnej szafki", () => {
    const spoken = "Nad płytą okap.";
    const text = [e.before.transcript, spoken].join(" ");
    const project = mergeVoiceResult(
      { ...e.before, transcript: text, parsedTranscript: text },
      e.before.measurements,
      null,
      spoken,
    );
    expect(units(project, "upper", "B")).toEqual(["Okap 900+600", "Szafka górna 1500+600"]);
  });
});
