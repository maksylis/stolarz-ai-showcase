import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getRoomLayout } from "@/lib/layout";
import { describeLayoutPatch } from "@/lib/layout-voice";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { placeFurniture } from "@/lib/layout-placement";
import type { MeasurementProject } from "@/lib/measurements";
import { spokenAdditions, withSpokenAdditions } from "@/lib/spoken-additions";

const e = JSON.parse(readFileSync("src/test/dogranie/przedpokoj-dodaj-wieszak.json", "utf8")) as {
  spoken: string;
  before: MeasurementProject;
  parsed: { data: MeasurementProject["measurements"] };
};
const merge = (spoken = e.spoken, items = e.parsed.data) => {
  const transcript = [e.before.transcript, spoken].join(" ");
  return mergeVoiceResult(
    { ...e.before, transcript, parsedTranscript: transcript },
    items,
    null,
    spoken,
  );
};
const placed = (project: MeasurementProject) =>
  placeFurniture(project, getRoomLayout(project)!).placed.map(
    (u) =>
      `${u.unit.label} ${u.wallId} ${u.alongMm}+${u.widthMm} h${project.measurements.find((m) => m.id === u.unit.id)?.dimensions?.heightMm}`,
  );

describe("Dograj: „Dodaj wieszak 400 na B, 100 od lewej” (test 6.1)", () => {
  it("wieszak staje na B od 100, szafa ma 2200 i stoi tam, gdzie stała", () => {
    const rows = placed(merge());
    expect(rows).toContain("Wieszak B 100+400 h2500");
    expect(rows).toContain("Szafa A 1200+1200 h2200");
  });

  it("podgląd Dograj pokazuje dodany wieszak", () => {
    const patch = withSpokenAdditions(null, e.parsed.data, e.before.measurements, e.spoken);
    expect(describeLayoutPatch(patch!).join(" ")).toMatch(/Wieszak/u);
  });

  it("model sam oddał wieszak: drugiego nie ma", () => {
    const hanger = {
      id: "wieszak",
      label: "Wieszak",
      valueMm: 2500,
      dimensions: { heightMm: 2500, widthMm: 400, depthMm: 350 },
    };
    const labels = merge(e.spoken, [...e.parsed.data, hanger]).measurements.map((m) => m.label);
    expect(labels.filter((l) => l === "Wieszak")).toHaveLength(1);
  });

  it.each([
    ["Dodaj wieszak 400 na B, 100 od lewej.", "Wieszak", 400, "B", 100],
    ["Dołóż komodę 1000 na ścianie A.", "Komoda", 1000, "A", null],
    ["Dodaj jeszcze jedną szafkę dolną 600 na A.", "Szafka dolna", 600, "A", null],
    ["Dodaj drugi regał 800 na B, od lewej 200.", "Regał", 800, "B", 200],
    ["Dodaj lustro 600 na B.", "Lustro", 600, "B", null],
  ])("%s", (spoken, label, widthMm, wallId, alongMm) => {
    expect(spokenAdditions(spoken)).toEqual([{ label, widthMm, wallId, alongMm }]);
  });

  it.each([
    "Dodaj dwie półki w szafie.",
    "Dodaj gniazdko na B 300.",
    "Dodaj okno 1200 na B.",
    "Szafa ma 2200 wysokości.",
  ])("„%s” nie dokłada mebla", (spoken) => {
    expect(withSpokenAdditions(null, [], e.before.measurements, spoken)).toBeNull();
  });
});

describe("Dograj: nowy mebel od modelu bez ściany dostaje ścianę ze zdania (test 8.1)", () => {
  const k = JSON.parse(
    readFileSync("src/test/dogranie/kuchnia-l-zlew-900-dodaj-szafke.json", "utf8"),
  ) as typeof e;
  const transcript = [k.before.transcript, k.spoken].join(" ");
  const project = mergeVoiceResult(
    { ...k.before, transcript, parsedTranscript: transcript },
    k.parsed.data,
    null,
    k.spoken,
  );

  it("szafka dolna na A od 0, zlew 900 urósł w lewo przy zmywarce, nic bez przypisania", () => {
    const result = placeFurniture(project, getRoomLayout(project)!);
    expect(result.unassigned).toHaveLength(0);
    expect(
      result.placed.map((u) => `${u.unit.label} ${u.wallId} ${u.alongMm}+${u.widthMm}`).sort(),
    ).toEqual([
      "Szafka dolna A 0+400",
      "Słupek z piekarnikiem A 2600+600",
      "Zlew A 1100+900",
      "Zmywarka A 2000+600",
    ]);
    expect(project.measurements.filter((m) => m.label === "Szafka dolna")).toHaveLength(1);
  });
});
