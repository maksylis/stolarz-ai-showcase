import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getRoomLayout } from "@/lib/layout";
import { toLayoutPatch, type LayoutPatch } from "@/lib/layout-voice";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { placeFurniture } from "@/lib/layout-placement";
import type { MeasurementProject } from "@/lib/measurements";

const e = JSON.parse(readFileSync("src/test/dogranie/salon-rtv-na-srodku.json", "utf8")) as {
  spoken: string;
  before: MeasurementProject;
  parsed: { data: MeasurementProject["measurements"] };
  layoutPatch: LayoutPatch;
};
const merge = (spoken = e.spoken, patch = e.layoutPatch, items = e.parsed.data) => {
  const transcript = [e.before.transcript, spoken].join(" ");
  return mergeVoiceResult(
    { ...e.before, transcript, parsedTranscript: transcript },
    items,
    toLayoutPatch(patch),
    spoken,
  );
};
const onB = (project: MeasurementProject) =>
  placeFurniture(project, getRoomLayout(project)!)
    .placed.filter((u) => u.wallId === "B")
    .map((u) => `${u.unit.label} ${u.alongMm}-${u.alongMm + u.widthMm}`);

describe("Dograj: „Szafka RTV stoi na środku ściany B” (test 5.1)", () => {
  it("szafka RTV na środku, drugi regał tuż po jej prawej, pierwszy regał od 0", () => {
    expect(onB(merge())).toEqual(["Regał 0-800", "Szafka RTV 900-2700", "Regał 2700-3500"]);
  });

  it.each([
    "Szafka RTV na środku ściany B.",
    "Szafka RTV ma stać na środku ściany.",
    "Na środku ściany B szafka RTV.",
  ])("„%s” → szafka RTV 900–2700", (spoken) => {
    const patch = { ...e.layoutPatch, placements: [e.layoutPatch.placements[0]!] };
    const items = e.parsed.data.filter((m) => m.id !== "rega-2");
    expect(onB(merge(spoken, patch, items))).toContain("Szafka RTV 900-2700");
  });

  it("bez „na środku” szafka zostaje za regałem", () => {
    const patch = { ...e.layoutPatch, placements: [e.layoutPatch.placements[0]!] };
    const items = e.parsed.data.filter((m) => m.id !== "rega-2");
    expect(onB(merge("Szafka RTV jest z płyty dębowej.", patch, items))).toEqual([
      "Regał 0-800",
      "Szafka RTV 800-2600",
    ]);
  });

  it("„okno na środku, pod oknem biurko”: na środku jest okno, nie mebel z dalszej części", () => {
    const patch = {
      ...e.layoutPatch,
      placements: [{ ...e.layoutPatch.placements[0]!, label: "Biurko", widthMm: 1200 }],
    };
    const desk = {
      id: "biurko",
      label: "Biurko",
      valueMm: 750,
      dimensions: { heightMm: 750, widthMm: 1200, depthMm: 600 },
    };
    const project = merge("Na A okno 1000 na środku, pod oknem biurko 1200.", patch, [
      ...e.parsed.data.filter((m) => m.id !== "rega-2"),
      desk,
    ]);
    expect(onB(project).find((x) => x.startsWith("Biurko"))).not.toBe("Biurko 1200-2400");
  });
});
