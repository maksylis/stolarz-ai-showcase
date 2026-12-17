import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildBom } from "@/lib/bom";
import { getCabinetSolids } from "@/lib/cabinet-geometry";
import { furnitureSpec } from "@/lib/furniture-type";
import { getCabinetUnits } from "@/lib/furniture";
import { withMirrorDefaults } from "@/lib/layout-voice";
import type { MeasurementProject } from "@/lib/measurements";
import { resolveRecording } from "@/lib/voice-recording";

const entry = JSON.parse(
  readFileSync("src/test/recordings/przedpokoj-lustro-szafa-od-prawej.json", "utf8"),
);
const project = (() => {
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
})();

describe("lustro to płaski panel na ścianie (test 6.1)", () => {
  it.each([
    ["Lustro", "mirror"],
    ["Lustro w ramie", "mirror"],
    ["Panel lustrzany", "mirror"],
    ["Szafa z lustrem", "wardrobe"],
    ["Szafka z lustrem", "cabinet"],
  ])("%s → %s", (label, type) => {
    expect(furnitureSpec(label).type).toBe(type);
  });

  it("bryła: szkło przed płytą, bez korpusu i drzwi", () => {
    const mirror = getCabinetUnits(project).find((u) => u.label === "Lustro")!;
    expect(getCabinetSolids(mirror).map((s) => s.type)).toEqual(["mirror", "panel"]);
  });

  it("zestawienie: płyta pod lustro, bez zawiasów i boków dla lustra", () => {
    const bom = buildBom(project);
    expect(bom.boards).toContainEqual(
      expect.objectContaining({ name: "Płyta pod lustro", lengthMm: 1200, widthMm: 600 }),
    );
    // Zawiasy tylko szafy (2 skrzydła), nic od lustra.
    const onlyWardrobe = buildBom({
      ...project,
      measurements: project.measurements.filter((m) => m.label === "Szafa"),
    });
    expect(bom.hardware.hinges).toBe(onlyWardrobe.hardware.hinges);
  });

  it("żadna uwaga nie mówi o drzwiach lustra", () => {
    expect(
      project.redFlags.filter((f) => f.elementLabel === "Lustro" && /drzwi|skrzyd/iu.test(f.title)),
    ).toEqual([]);
  });

  it("lustro z listy od modelu z wymiarami szafki dostaje wymiary lustra", () => {
    const fixed = withMirrorDefaults({
      id: "lustro",
      label: "Lustro",
      valueMm: 820,
      dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
      assumedDepth: true,
      assumedSize: true,
      confirmedSize: ["widthMm"],
    });
    expect(fixed.dimensions).toEqual({ heightMm: 1200, widthMm: 600, depthMm: 22 });
    expect(fixed.assumedDepth).toBeUndefined();
    expect(fixed.open).toBe(true);
  });

  it("podana wysokość lustra zostaje", () => {
    const fixed = withMirrorDefaults({
      id: "lustro",
      label: "Lustro",
      valueMm: 1500,
      dimensions: { heightMm: 1500, widthMm: 600, depthMm: 560 },
      assumedDepth: true,
      assumedSize: true,
      confirmedSize: ["widthMm", "heightMm"],
    });
    expect(fixed.dimensions!.heightMm).toBe(1500);
  });
});
