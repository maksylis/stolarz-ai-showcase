import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildBom } from "@/lib/bom";
import { getCabinetSolids } from "@/lib/cabinet-geometry";
import { getCabinetUnits, getFronts, hoodStyle } from "@/lib/furniture";
import { createLayout } from "@/lib/layout";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";
import { layoutData, WallView } from "@/components/layout/LayoutViews";

afterEach(cleanup);

const item = (id: string, label: string, w: number, h: number, d: number, wallId = "A"): MeasurementItem => ({
  id,
  label,
  valueMm: h,
  dimensions: { heightMm: h, widthMm: w, depthMm: d },
  placement: { wallId, alongMm: null },
});

function kitchen(items: MeasurementItem[]) {
  const p = createMeasurementProject("Kuchnia", "", "k");
  p.layout = { ...createLayout("L", [3000, 2400]), heightMm: 2500 };
  p.measurements = items;
  return p;
}

describe("okap", () => {
  it("zwykły 'okap' to okap kominowy: sama stal, bez frontów i płyt w zestawieniu", () => {
    const project = kitchen([item("o", "Okap", 600, 700, 320)]);
    const [unit] = getCabinetUnits(project);
    expect(hoodStyle(unit!)).toBe("chimney");
    expect(getFronts(unit!)).toEqual([]);
    expect(new Set(getCabinetSolids(unit!).map((s) => s.type))).toEqual(new Set(["hood"]));
    const bom = buildBom(project);
    expect(bom.boards.length + bom.backs.length + bom.fronts.panels.length + bom.hardware.hinges).toBe(0);
  });

  it("okap podszafkowy zostaje szafką z drzwiami i stalową listwą pod nimi", () => {
    const project = kitchen([item("o", "Szafka z okapem podszafkowym", 600, 720, 320)]);
    const [unit] = getCabinetUnits(project);
    expect(hoodStyle(unit!)).toBe("builtin");
    const solids = getCabinetSolids(unit!);
    expect(solids.some((s) => s.type === "hood")).toBe(true);
    expect(solids.some((s) => s.type === "door")).toBe(true);
    expect(buildBom(project).boards.length).toBeGreaterThan(0);
  });
});

describe("okap kominowy na ścianie", () => {
  it("bez prostokąta szafki wokół okapu (widać sam okap)", () => {
    const project = kitchen([item("s", "Szafka dolna", 600, 820, 560), item("o", "Okap", 600, 700, 320)]);
    const { container } = render(<WallView data={layoutData(project)!} wallId="A" />);
    expect(container.querySelector('[data-placed="o"]')).toBeNull();
    expect(container.querySelector('[data-part="hood"]')).not.toBeNull();
  });
});
