import { describe, expect, it } from "vitest";
import { withUpperWidthsFromBase } from "@/lib/layout-voice-apply";
import type { LayoutPatch } from "@/lib/layout-voice";

const placement = (label: string, widthMm: number | null, wallId = "A") => ({
  label,
  wallId,
  alongMm: null,
  side: "kitchen" as const,
  widthMm,
  heightMm: null,
  depthMm: null,
});
const patch = (placements: LayoutPatch["placements"]): LayoutPatch => ({
  shape: null,
  walls: [{ id: "A", lengthMm: 3000 }],
  cornersDeg: [],
  heightMm: null,
  ceilingSlope: null,
  openings: [],
  installations: [],
  island: null,
  deviations: [],
  placements,
});
const widths = (p: LayoutPatch) => p.placements.map((x) => x.widthMm);

describe("'nad dolnymi wiszące': upper cabinets take the widths of the base cabinets", () => {
  const run = patch([
    placement("Słupek", 600),
    placement("Dolna szafka", 800),
    placement("Dolna szafka", 800),
    placement("Szafka dolna", 400),
    placement("Wisząca szafka", null),
    placement("Szafka wisząca", 800),
    placement("Wisząca szafka", null),
  ]);

  it("fills missing widths in order, keeps the given ones", () => {
    for (const spoken of [
      "Dalej trzy dolne, nad dolnymi wiszące, wysokość 720.",
      "Trzy dolne i wiszące nad nimi.",
      "Górne nad dolnymi.",
    ])
      expect(widths(withUpperWidthsFromBase(run, spoken))).toEqual([
        600, 800, 800, 400, 800, 800, 400,
      ]);
  });

  it("does nothing without 'nad dolnymi' or when the counts differ", () => {
    expect(withUpperWidthsFromBase(run, "trzy dolne i trzy wiszące")).toBe(run);
    const fewer = patch(run.placements.slice(0, 6));
    expect(withUpperWidthsFromBase(fewer, "nad dolnymi wiszące")).toBe(fewer);
  });
});
