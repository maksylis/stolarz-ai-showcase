import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getRoomLayout } from "@/lib/layout";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { placeFurniture } from "@/lib/layout-placement";
import type { LayoutPatch } from "@/lib/layout-voice";
import type { MeasurementProject } from "@/lib/measurements";
import { previewVoiceResult } from "@/lib/voice-preview";

/**
 * Test 14 (pokój dziecka, 16.12), Dograj: „Szafa ma drzwi przesuwne. Obok biurka po lewej regał
 * 600, wysokość 2000.” Model przeniósł biurko z B na A (nikt o to nie prosił), regał wylądował na
 * A poza ścianą, a drzwi przesuwne szafy, która już stała, przepadły.
 */
const e = JSON.parse(
  readFileSync("src/test/dogranie/pokoj-dziecka-przesuwne-regal-obok-biurka.json", "utf8"),
) as {
  spoken: string;
  before: MeasurementProject;
  parsed: { data: MeasurementProject["measurements"] };
  layoutPatch: LayoutPatch;
};
const run = (patch: LayoutPatch | null, spoken = e.spoken) => {
  const transcript = [e.before.transcript, spoken].join(" ");
  return mergeVoiceResult(
    { ...e.before, transcript, parsedTranscript: transcript },
    e.parsed.data,
    patch,
    spoken,
  );
};
const floor = (project: MeasurementProject) =>
  placeFurniture(project, getRoomLayout(project)!)
    .placed.filter((u) => u.level === "floor")
    .map((u) => `${u.unit.label} ${u.wallId} ${u.alongMm}+${u.widthMm}`)
    .sort();

describe.each([
  ["z układem od modelu", e.layoutPatch],
  ["bez układu od modelu", null],
])("Dograj w pokoju dziecka (test 14) — %s", (_name, patch) => {
  const project = run(patch);

  it("biurko zostaje na B; regał na B tuż na lewo od biurka", () => {
    expect(floor(project)).toEqual(["Biurko B 700+1400", "Regał B 100+600", "Szafa A 200+1200"]);
    expect(project.redFlags.map((f) => f.title)).not.toContain("Zabudowa dłuższa niż ściana A");
  });

  it("szafa ma drzwi przesuwne", () => {
    expect(project.measurements.find((m) => m.label === "Szafa")!.slidingDoors).toBe(true);
  });
});

describe("„obok X po prawej” i przeniesienie na wskazaną ścianę", () => {
  it("Obok biurka po prawej regał 600 → B 2100+600", () => {
    expect(floor(run(null, "Obok biurka po prawej regał 600, wysokość 2000."))).toContain(
      "Regał B 2100+600",
    );
  });

  it("„Biurko przenieś na ścianę A” — przeniesienie wypowiedziane zostaje", () => {
    const patch: LayoutPatch = {
      ...e.layoutPatch,
      placements: [{ ...e.layoutPatch.placements[1]!, wallId: "A" }],
    };
    const project = run(patch, "Biurko przenieś na ścianę A.");
    expect(project.measurements.find((m) => m.label === "Biurko")!.placement!.wallId).toBe("A");
  });
});

describe("podgląd Dograj: ściany z wyniku, nie z propozycji modelu (test 14.2)", () => {
  it("regał → ściana B; biurko i szafa bez wiersza (nie zmieniają ściany)", () => {
    const transcript = [e.before.transcript, e.spoken].join(" ");
    const preview = previewVoiceResult(
      { ...e.before, transcript, parsedTranscript: transcript },
      e.parsed.data,
      e.layoutPatch,
      e.spoken,
    );
    expect(preview.walls).toEqual(["Regał → ściana B"]);
  });
});
