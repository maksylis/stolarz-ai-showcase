import { describe, expect, it } from "vitest";
import { missingDimensions } from "@/lib/layout-checklist";
import type { MeasurementItem } from "@/lib/measurements";

/**
 * Test 5.1: dwa regały w salonie, a "Do zmierzenia" pisało tylko "Regał" — nie wiadomo, o który
 * chodzi. Przy powtarzającej się nazwie lista podaje numer z rysunku ("Regał 03"), a jednakowe
 * wpisy łączy w jedną linię z numerami.
 */
const item = (
  id: string,
  label: string,
  extra: Partial<MeasurementItem> = {},
): MeasurementItem => ({
  id,
  label,
  valueMm: 2000,
  dimensions: { heightMm: 2000, widthMm: 800, depthMm: 350 },
  ...extra,
});
const lines = (measurements: MeasurementItem[]) =>
  missingDimensions({ measurements }).map((x) => `${x.text} — ${x.where}`);

describe("„Do zmierzenia”: numery przy tej samej nazwie", () => {
  it("jeden z dwóch regałów bez głębokości → Regał 03", () => {
    expect(
      lines([
        item("regal", "Regał"),
        item("rtv", "Szafka RTV", { assumedDepth: true }),
        item("regal-2", "Regał", { assumedDepth: true }),
      ]),
    ).toEqual([
      "Głębokość (przyjęta domyślna) — Szafka RTV",
      "Głębokość (przyjęta domyślna) — Regał 03",
    ]);
  });

  it("oba regały bez głębokości → jedna linia z numerami", () => {
    expect(
      lines([
        item("regal", "Regał", { assumedDepth: true }),
        item("rtv", "Szafka RTV"),
        item("regal-2", "Regał", { assumedDepth: true }),
      ]),
    ).toEqual(["Głębokość (przyjęta domyślna) — Regał 01, 03"]);
  });

  it("różne wpisy dla dwóch regałów → każdy ze swoim numerem", () => {
    expect(
      lines([
        item("regal", "Regał", { assumedDepth: true }),
        item("regal-2", "Regał", { assumedSize: true, confirmedSize: ["widthMm"] }),
      ]),
    ).toEqual([
      "Głębokość (przyjęta domyślna) — Regał 01",
      "Wysokość przyjęta domyślnie (2000) — potwierdź — Regał 02",
    ]);
  });

  it("nazwa jedyna w projekcie → bez numeru", () => {
    expect(lines([item("regal", "Regał", { assumedDepth: true }), item("k", "Komoda")])).toEqual([
      "Głębokość (przyjęta domyślna) — Regał",
    ]);
  });
});
