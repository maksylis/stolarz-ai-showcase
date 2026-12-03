import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { layoutData, LayoutPlanView } from "@/components/layout/LayoutViews";
import { createLayout, type RoomLayout } from "@/lib/layout";
import type { Installation, InstallationKind } from "@/lib/layout-items";
import { placeFurniture, runDepthAt } from "@/lib/layout-placement";
import { buildLayoutScene } from "@/lib/layout-scene";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";

const point = (id: string, kind: InstallationKind, alongMm: number, heightMm: number | null) =>
  ({
    id,
    kind,
    wallId: "A",
    alongMm,
    heightMm,
    floorFromWallMm: null,
    protrudeMm: null,
    widthMm: null,
    sizeHeightMm: null,
    diameterMm: null,
    toAlongMm: null,
    toHeightMm: null,
  }) satisfies Installation;

const cabinet = (id: string, label: string, alongMm: number): MeasurementItem => ({
  id,
  label,
  valueMm: 820,
  dimensions: { heightMm: 820, widthMm: 750, depthMm: 560 },
  placement: { wallId: "A", alongMm },
});

function kitchen(installations: Installation[]): MeasurementProject {
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  const layout: RoomLayout = { ...createLayout("L", [3600, 2400]), installations };
  project.layout = layout;
  project.measurements = [cabinet("d1", "Szafka dolna", 600), cabinet("d2", "Szafka dolna", 1350)];
  return project;
}

describe("installations behind base cabinets", () => {
  afterEach(cleanup);

  it("are shown in 3D as dots drawn over the cabinets", () => {
    const project = kitchen([
      point("w", "water", 900, 500),
      point("g", "socket", 2000, 1100),
      { ...point("r", "riser", 3000, null), diameterMm: 110 },
    ]);
    const scene = buildLayoutScene(project.layout!, placeFurniture(project, project.layout!));
    // Pion jest widoczny sam (rura do sufitu), punkty dostają kropki.
    expect(scene.installationPoints.map((p) => p.id)).toEqual(["w", "g"]);
    expect(scene.installationPoints[0]!.at[1]).toBeCloseTo(0.5);
  });

  it("put their plan label in front of the cabinets, not on the cabinet number", () => {
    const project = kitchen([point("w", "water", 900, 500), point("s", "socket", 3300, 300)]);
    const data = layoutData(project)!;
    // Szafka 560 + front 18 i blat do 598 mm od ściany.
    expect(runDepthAt(data.placement, "A", 900)).toBe(598);
    expect(runDepthAt(data.placement, "A", 3300)).toBe(0);
    const { container } = render(<LayoutPlanView data={data} />);
    expect(
      container.querySelector('[data-installation="water"]')!.getAttribute("data-behind"),
    ).toBe("true");
    expect(
      container.querySelector('[data-installation="socket"]')!.getAttribute("data-behind"),
    ).toBeNull();
  });

  it("are reported in the audit as a cut-out in the back", () => {
    const flags = (installations: Installation[]) =>
      analyzeRedFlags(kitchen(installations).measurements, kitchen(installations).layout).filter(
        (flag) => flag.title.includes("za szafką"),
      );
    const water = flags([point("w", "water", 900, 500)]);
    expect(water.map((flag) => flag.title)).toEqual(["Przyłącze wody za szafką — otwór w plecach"]);
    expect(water[0]!.description).toContain("na wysokości 500 mm");
    expect(flags([point("g", "gas", 900, 300)])[0]!.description).toContain("zaworu gazu");
    // Nad szafką (np. 1200 mm) albo poza zabudową — nic.
    expect(flags([point("w", "water", 900, 1200)])).toEqual([]);
    expect(flags([point("w", "water", 3300, 500)])).toEqual([]);
  });
});
