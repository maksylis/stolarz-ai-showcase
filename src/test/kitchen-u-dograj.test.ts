import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getRoomLayout } from "@/lib/layout";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { placeFurniture } from "@/lib/layout-placement";
import type { MeasurementProject } from "@/lib/measurements";

const e = JSON.parse(readFileSync("src/test/dogranie/kuchnia-u-gorne-usun-zlew.json", "utf8")) as {
  spoken: string;
  before: MeasurementProject;
  parsed: { data: MeasurementProject["measurements"] };
};

describe("Dograj w kuchni U: górne bez ściany, usunięcie, zmiana zlewu (test 10.1)", () => {
  const transcript = [e.before.transcript, e.spoken].join(" ");
  const project = mergeVoiceResult(
    { ...e.before, transcript, parsedTranscript: transcript },
    e.parsed.data,
    null,
    e.spoken,
  );
  const result = placeFurniture(project, getRoomLayout(project)!);

  it("dolne na B dosunięte od lewej, szafka dolna usunięta, zlew 900", () => {
    expect(
      result.placed
        .filter((u) => u.wallId === "B" && u.level === "floor")
        .map((u) => `${u.unit.label} ${u.alongMm}+${u.widthMm}`),
    ).toEqual([
      "Zmywarka 0+600",
      "Zlew 600+900",
      "Szafka z szufladami 1500+600",
      "Płyta indukcyjna 2100+600",
    ]);
  });

  it("dwie górne: nad zmywarką i nad szafką z szufladami, 720 wysokości, spód 820+38+500", () => {
    expect(result.unassigned).toHaveLength(0);
    expect(
      result.placed
        .filter((u) => u.level === "upper")
        .map(
          (u) => `${u.wallId} ${u.alongMm}+${u.widthMm} na ${u.bottomMm} h${u.topMm - u.bottomMm}`,
        ),
    ).toEqual(["B 0+600 na 1358 h720", "B 1500+600 na 1358 h720"]);
  });

  it("górna przed oknem daje uwagę krytyczną", () => {
    expect(project.redFlags.map((f) => f.title)).toContain("Szafka górna zasłania okno");
  });
});
