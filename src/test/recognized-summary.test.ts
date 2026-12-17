import { describe, expect, it } from "vitest";
import { createMeasurementProject, withUpdatedLayout, withUpdatedMeasurements } from "@/lib/measurements";
import { recognizedSummary } from "@/lib/recognized-summary";
import type { RoomLayout } from "@/lib/layout";

const layout = (heightMm: number | null): RoomLayout => ({
  walls: [
    { id: "A", lengthMm: 3000 },
    { id: "B", lengthMm: 2400 },
  ],
  cornersDeg: [90],
  closed: false,
  firstWall: "lewa",
  heightMm,
  ceilingSlope: null,
  openings: [{ id: "o1", kind: "window", wallId: "A", alongMm: 1200, widthMm: 1000, bottomMm: 950, heightMm: 1200 }],
  island: null,
  deviations: [],
  installations: [],
}) as unknown as RoomLayout;

describe("recognizedSummary", () => {
  it("pokazuje ściany, wysokość, okna i meble per ściana", () => {
    let project = createMeasurementProject("Kuchnia", "", "k");
    project = withUpdatedLayout(project, layout(2500));
    project = withUpdatedMeasurements(project, [
      { id: "z", label: "Zlew", valueMm: 820, dimensions: { heightMm: 820, widthMm: 800, depthMm: 560 }, placement: { wallId: "A", alongMm: null } },
      { id: "p", label: "Płyta indukcyjna", valueMm: 820, dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 }, placement: { wallId: "B", alongMm: null } },
    ]);
    expect(recognizedSummary(project)).toEqual([
      { label: "Ściany", value: "A 3000 · B 2400", ok: true },
      { label: "Wysokość", value: "2500 mm", ok: true },
      { label: "Okna i drzwi", value: "1 okno", ok: true },
      { label: "Meble", value: "2 (A: 1, B: 1)", ok: true },
    ]);
  });

  it("oznacza brak wysokości i mebli", () => {
    const project = withUpdatedLayout(createMeasurementProject("Pokój", "", "p"), layout(null));
    const lines = recognizedSummary(project);
    expect(lines.find((l) => l.label === "Wysokość")?.ok).toBe(false);
    expect(lines.find((l) => l.label === "Meble")?.ok).toBe(false);
  });
});
