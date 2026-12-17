import { describe, expect, it } from "vitest";
import { placeFurniture } from "@/lib/layout-placement";
import { withApplianceDefaults as withSinkInMiddle } from "@/lib/appliance-defaults";
import type { LayoutPatch } from "@/lib/layout-voice";
import { analyzeRedFlags } from "@/lib/measurements";
import { resolveRecording } from "@/lib/voice-recording";
import recording from "./recordings/kuchnia-wyspa-zlew-pierwszy.json";

/**
 * "…na A słupek 600, dolne 3 po 800, okno 1200 nad zlewem": jak model nazwie szafki, jest
 * przypadkowe. Każdy wariant musi dać ten sam plan — zlew w środkowej szafce, okno nad nią.
 */
type Placement = LayoutPatch["placements"][number];
const entry = recording as unknown as Parameters<typeof resolveRecording>[0] & {
  before: Parameters<typeof resolveRecording>[0]["current"];
  layoutPatch: LayoutPatch;
};
const base = (label: string, widthMm: number | null = 800): Placement => ({
  ...entry.layoutPatch.placements[1]!,
  label,
  widthMm,
});
const column = entry.layoutPatch.placements[0]!;

const VARIANTS: Record<string, Placement[]> = {
  "zlew pierwszy (test 8)": [base("Zlew"), base("Szafka dolna"), base("Szafka dolna")],
  "zlew ostatni": [base("Szafka dolna"), base("Szafka dolna"), base("Zlew")],
  "trzy zlewy (test 6)": [base("Zlew"), base("Zlew"), base("Zlew")],
  "żadnego zlewu": [base("Szafka dolna"), base("Szafka dolna"), base("Szafka dolna")],
  "dolna szafka zlewowa": [
    base("Dolna szafka zlewowa"),
    base("Dolna szafka"),
    base("Dolna szafka"),
  ],
  "pod zlew w środku": [base("Szafka dolna"), base("Szafka pod zlew"), base("Szafka dolna")],
  "zlew bez szerokości jako czwarta": [
    base("Szafka dolna"),
    base("Szafka dolna"),
    base("Szafka dolna"),
    base("Zlew", null),
  ],
};

describe("'dolne 3 po 800, okno 1200 nad zlewem' whatever the model calls the cabinets", () => {
  for (const [name, placements] of Object.entries(VARIANTS)) {
    it(name, () => {
      const outcome = resolveRecording({
        ...entry,
        current: entry.before,
        latest: entry.before,
        layoutPatch: { ...entry.layoutPatch, placements: [column, ...placements] },
      });
      if (outcome.kind !== "save") throw new Error(outcome.kind);
      const project = outcome.project;
      const placed = [...placeFurniture(project, project.layout!).placed].sort(
        (a, b) => a.alongMm - b.alongMm,
      );
      expect(placed.map((u) => u.widthMm)).toEqual([600, 800, 800, 800]);
      expect(placed.map((u) => /zlew/iu.test(u.unit.label))).toEqual([false, false, true, false]);
      expect(project.layout!.openings).toEqual([
        expect.objectContaining({ kind: "window", wallId: "A", alongMm: 1200, widthMm: 1200 }),
      ]);
      const flags = analyzeRedFlags(project.measurements, project.layout).map((f) => f.title);
      expect(flags).not.toContain("Parapet blokuje dosunięcie szafki");
    });
  }
});

describe("a sink with its own size stays where the model put it", () => {
  const patch = (labels: string[]): LayoutPatch => ({
    ...entry.layoutPatch,
    placements: labels.map((label) => base(label)),
  });
  it("keeps 'zlew 800' and 'pod zlew 600' in the dictated order", () => {
    const run = patch(["Zlew", "Szafka dolna", "Szafka dolna"]);
    expect(withSinkInMiddle(run, "dolne: zlew 800, potem dwie po 800")).toBe(run);
    expect(withSinkInMiddle(run, "szafka 600, pod zlew 800, zmywarka 600")).toBe(run);
  });

  it("leaves a plan without any sink mention untouched", () => {
    const run = patch(["Szafka dolna", "Szafka dolna", "Szafka dolna"]);
    expect(withSinkInMiddle(run, "dolne 3 po 800, okno 1200")).toBe(run);
  });
});
