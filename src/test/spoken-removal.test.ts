import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getRoomLayout } from "@/lib/layout";
import { toLayoutPatch, type LayoutPatch } from "@/lib/layout-voice";
import { mergeVoiceResult, withSpokenListFixes } from "@/lib/layout-voice-apply";
import { placeFurniture } from "@/lib/layout-placement";
import { diffMeasurements } from "@/lib/ai-measurements";
import { analyzeRedFlags, type MeasurementProject } from "@/lib/measurements";
import { spokenRemovals, withoutSpokenRemovals } from "@/lib/spoken-removal";
import { describeChanges } from "@/lib/changes";

const e = JSON.parse(
  // Test 3.1 (14.12): „Usuń komodę” — model oddał komodę w liście, bez removeIds.
  readFileSync("src/test/dogranie/sypialnia-usun-komode.json", "utf8"),
) as {
  spoken: string;
  before: MeasurementProject;
  parsed: { data: MeasurementProject["measurements"] };
  layoutPatch: LayoutPatch;
};
const merge = (spoken = e.spoken, items = e.parsed.data, patch = e.layoutPatch) => {
  const transcript = [e.before.transcript, spoken].join(" ");
  return mergeVoiceResult(
    { ...e.before, transcript, parsedTranscript: transcript },
    items,
    toLayoutPatch(patch),
    spoken,
  );
};
const labels = (project: MeasurementProject) => project.measurements.map((m) => m.label);

describe("Dograj: „Usuń komodę” (test 3.1)", () => {
  it("komoda znika, szafa ma 2000, biurko zostaje, gniazdko pod oknem", () => {
    const project = merge();
    expect(labels(project)).toEqual(["Szafa", "Biurko"]);
    const placed = placeFurniture(project, getRoomLayout(project)!).placed;
    expect(placed.map((u) => [u.unit.label, u.wallId, u.alongMm, u.widthMm])).toEqual([
      ["Szafa", "A", 0, 2000],
      ["Biurko", "B", 1000, 1200],
    ]);
    expect(project.layout!.installations.map((i) => [i.wallId, i.alongMm, i.heightMm])).toEqual([
      ["B", 1600, 300],
    ]);
    expect(project.redFlags).toEqual(analyzeRedFlags(project.measurements, project.layout));
  });

  it("po zapisie komody nie ma (różnica do stanu sprzed dogrania)", () => {
    const { removed } = diffMeasurements(e.before.measurements, merge().measurements);
    expect(removed.map((item) => item.label)).toEqual(["Komoda"]);
  });

  it("podgląd Dograj (test 3.2) ma wiersz o usunięciu komody i zmianę szafy", () => {
    const shown = withSpokenListFixes(e.parsed.data, e.before.measurements, e.spoken);
    const lines = describeChanges(e.before.measurements, shown);
    expect(lines.filter((l) => l.sign === "-").map((l) => JSON.stringify(l))).toHaveLength(1);
    expect(JSON.stringify(lines.filter((l) => l.sign === "-"))).toContain("Komoda");
    expect(JSON.stringify(lines)).toContain("2000");
  });

  it("model podał komodę także w ustawieniu na ścianie: i tak znika", () => {
    const patch = {
      ...e.layoutPatch,
      placements: [
        ...e.layoutPatch.placements,
        { ...e.layoutPatch.placements[0]!, label: "Komoda", widthMm: 1000 },
      ],
    };
    expect(labels(merge(e.spoken, e.parsed.data, patch))).toEqual(["Szafa", "Biurko"]);
  });

  it("model sam usunął komodę: wynik ten sam", () => {
    const items = e.parsed.data.filter((m) => m.label !== "Komoda");
    expect(labels(merge(e.spoken, items))).toEqual(["Szafa", "Biurko"]);
  });

  it.each([
    "Usuń komodę.",
    "Komodę usuń.",
    "Komodę usuwamy.",
    "Wyrzuć komodę.",
    "Rezygnujemy z komody.",
    "Proszę usunąć tę komodę.",
    "Usuń komodę ze ściany A.",
    "Szafa ma 2000, komodę wywal.",
  ])("„%s” usuwa komodę", (spoken) => {
    expect(labels(merge(spoken))).not.toContain("Komoda");
  });

  it.each([
    "Nie usuwaj komody.",
    "Komoda ma 1200 szerokości.",
    "Usuń gniazdko pod oknem.",
    "Obok komody regał 800.",
  ])("„%s” nie usuwa komody", (spoken) => {
    expect(labels(merge(spoken))).toContain("Komoda");
  });

  it("„Usuń komodę i biurko” usuwa oba", () => {
    expect(
      labels(merge("Usuń komodę i biurko.", e.parsed.data, { ...e.layoutPatch, placements: [] })),
    ).toEqual(["Szafa"]);
  });
});

describe("spokenRemovals: która nazwa i który mebel", () => {
  const item = (id: string, label: string) =>
    ({
      id,
      label,
      valueMm: 820,
      dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
    }) as MeasurementProject["measurements"][number];
  const kitchen = [
    item("a", "Szafka dolna"),
    item("b", "Szafka dolna"),
    item("c", "Szafka górna"),
    item("d", "Słupek z piekarnikiem"),
    item("e", "Szafka dolna pod zlew"),
    item("f", "Szafa"),
    item("g", "Szafka z szufladami"),
  ];
  const left = (spoken: string) =>
    withoutSpokenRemovals(kitchen, kitchen, spoken)
      .map((m) => m.id)
      .join("");

  it.each([
    ["Usuń szafkę górną.", "abdefg"],
    ["Usuń górną szafkę.", "abdefg"],
    ["Usuń słupek.", "abcefg"],
    ["Wyrzuć słupek z piekarnikiem.", "abcefg"],
    ["Usuń słupek ze ściany A.", "abcefg"],
    ["Usuń szafkę pod zlew.", "abcdfg"],
    ["Usuń szafę.", "abcdeg"],
    ["Wyrzuć szafkę z szufladami.", "abcdef"],
    ["Usuń szafkę z szufladami ze ściany B.", "abcdef"],
    ["Szafkę z szufladami usuwamy.", "abcdef"],
    // Dwie szafki dolne: nie zgadujemy, którą.
    ["Usuń szafkę dolną.", "abcdefg"],
    ["Usuń szafkę.", "abcdefg"],
    ["Usuń regał.", "abcdefg"],
  ])("%s → zostaje %s", (spoken, rest) => {
    expect(left(spoken)).toBe(rest);
  });

  it("nazwy po poleceniu", () => {
    expect(spokenRemovals("Usuń komodę i biurko, a szafa 2000.")).toEqual([["komod"], ["biurk"]]);
    expect(spokenRemovals("Szafa 2000. Gniazdko 300.")).toEqual([]);
  });
});

describe("Dograj: „Wyrzuć szafkę z szufladami” (test 4.1)", () => {
  const k = JSON.parse(
    readFileSync("src/test/dogranie/kuchnia-wyrzuc-szafke-z-szufladami.json", "utf8"),
  ) as Omit<typeof e, "layoutPatch">;
  const transcript = [k.before.transcript, k.spoken].join(" ");
  const project = mergeVoiceResult(
    { ...k.before, transcript, parsedTranscript: transcript },
    k.parsed.data,
    null,
    k.spoken,
  );

  it("podgląd: szafka dolna 400 → 500 i usunięta szafka z szufladami", () => {
    const lines = describeChanges(
      k.before.measurements,
      withSpokenListFixes(k.parsed.data, k.before.measurements, k.spoken),
    );
    expect(lines.map((l) => `${l.sign} ${l.subject ?? ""}${l.text}`).join("\n")).toMatch(
      /- Szafka z szufladami/u,
    );
    expect(lines.filter((l) => l.sign === "~")).toHaveLength(1);
  });

  it("zostają 4 meble, ciąg dosunięty od lewej", () => {
    const placed = placeFurniture(project, getRoomLayout(project)!).placed;
    expect(placed.map((u) => [u.unit.label, u.alongMm, u.widthMm])).toEqual([
      ["Słupek z lodówką", 0, 600],
      ["Szafka dolna", 600, 500],
      ["Zlew", 1100, 800],
      ["Zmywarka", 1900, 600],
    ]);
    expect(project.redFlags).toEqual([]);
  });
});
