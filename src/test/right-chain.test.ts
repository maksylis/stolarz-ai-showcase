import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { placeFurniture } from "@/lib/layout-placement";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import type { MeasurementProject } from "@/lib/measurements";
import { resolveRecording } from "@/lib/voice-recording";

const entry = JSON.parse(
  readFileSync("src/test/recordings/gabinet-od-prawej-regal-obok-biurko.json", "utf8"),
);
const floorOnB = (spoken: string) => {
  const outcome = resolveRecording({
    current: entry.before,
    latest: entry.before,
    text: spoken,
    spoken,
    isAppended: false,
    parsed: entry.parsed,
    layoutPatch: entry.layoutPatch,
  });
  if (outcome.kind !== "save") throw new Error(outcome.kind);
  const project = outcome.project as MeasurementProject;
  return placeFurniture(project, project.layout!)
    .placed.filter((u) => u.wallId === "B" && u.level === "floor")
    .map((u) => `${u.unit.label} ${u.alongMm}`)
    .sort();
};
const head = "Gabinet, ściana A 3000, ściana B 2800, wysokość 2600. Na A okno 1200 na środku.";
const tail = "Nad biurkiem półka wisząca 1200 na wysokości 1300.";

describe("„od prawej” na początku ciągu: od prawego rogu w lewo (test 7.1)", () => {
  it.each([
    "Na B od prawej regał 900, wysokość 2200, obok biurko 1400.",
    "Na B od prawej: regał 900, wysokość 2200, biurko 1400.",
    "Na ścianie B od prawej regał 900, wysokość 2200, obok biurko 1400.",
  ])("%s", (middle) => {
    expect(floorOnB(`${head} ${middle} ${tail}`)).toEqual(["Biurko 500", "Regał 1900"]);
  });

  it("„od lewej” bez zmian: regał w lewym rogu, biurko obok", () => {
    expect(
      floorOnB(`${head} Na B od lewej regał 900, wysokość 2200, obok biurko 1400. ${tail}`),
    ).toEqual(["Biurko 900", "Regał 0"]);
  });
});

describe("Dograj „biurko ma 1600”: mebel rośnie w stronę wolnego miejsca (test 7.1, krok 2)", () => {
  const first = () => {
    const outcome = resolveRecording({
      current: entry.before,
      latest: entry.before,
      text: entry.text,
      spoken: entry.spoken,
      isAppended: false,
      parsed: entry.parsed,
      layoutPatch: entry.layoutPatch,
    });
    if (outcome.kind !== "save") throw new Error(outcome.kind);
    return outcome.project as MeasurementProject;
  };
  const widen = (project: MeasurementProject, label: string, widthMm: number, spoken: string) => {
    const items = project.measurements.map((m) =>
      m.label === label ? { ...m, dimensions: { ...m.dimensions!, widthMm } } : m,
    );
    const after = mergeVoiceResult(
      { ...project, transcript: `${project.transcript} ${spoken}` },
      items,
      null,
      spoken,
    );
    return {
      after,
      rows: placeFurniture(after, after.layout!)
        .placed.filter((u) => u.level === "floor")
        .map((u) => `${u.unit.label} ${u.alongMm}+${u.widthMm}`)
        .sort(),
    };
  };

  it("biurko przy regale w rogu rośnie w lewo, półka znika, bez kolizji", () => {
    const { after, rows } = widen(
      first(),
      "Biurko",
      1600,
      "Usuń półkę wiszącą. Biurko ma 1600 szerokości.",
    );
    expect(rows).toEqual(["Biurko 300+1600", "Regał 1900+900"]);
    expect(after.measurements.map((m) => m.label)).toEqual(["Regał", "Biurko"]);
    expect(after.redFlags.map((f) => f.title)).not.toContain("Szafki nachodzą na siebie");
  });

  it("mebel z wolnym miejscem z prawej rośnie w prawo (regał w lewym rogu)", () => {
    const project = first();
    const left = {
      ...project,
      measurements: project.measurements.map((m) =>
        m.label === "Regał"
          ? { ...m, placement: { wallId: "B", alongMm: 0 } }
          : m.label === "Biurko"
            ? { ...m, placement: { wallId: "B", alongMm: 900 } }
            : m,
      ),
    };
    expect(widen(left, "Biurko", 1600, "Biurko ma 1600 szerokości.").rows).toEqual([
      "Biurko 900+1600",
      "Regał 0+900",
    ]);
  });
});
