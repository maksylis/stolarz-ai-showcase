import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { layoutData, LayoutPlanView } from "@/components/layout/LayoutViews";
import { createLayout } from "@/lib/layout";
import type { Installation, InstallationKind } from "@/lib/layout-items";
import { applyLayoutPatch, guardLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import { createMeasurementProject } from "@/lib/measurements";

const sill = (topMm: number) => ({
  kind: "window",
  wallId: "B",
  widthMm: 1200,
  alongMm: 1200,
  bottomMm: topMm,
  sillTopMm: topMm,
});

function radiator(text: string, model: Record<string, unknown>, sillTopMm = 900) {
  const guarded = guardLayoutPatch(
    toLayoutPatch({
      openings: [sill(sillTopMm)],
      installations: [{ kind: "radiator", wallId: "B", alongMm: null, ...model }],
    }),
    `Na ścianie B okno 1200 od 1200, parapet ${sillTopMm}, ${text}`,
  );
  const { layout } = applyLayoutPatch(createLayout("U", [3600, 3600, 3600]), guarded, []);
  return layout!.installations[0]!;
}

describe("radiator under the window", () => {
  it("is not a low strip when only width and depth were said", () => {
    // Model wpisał głębokość 120 jako wysokość grzejnika.
    const item = radiator("pod oknem grzejnik 1000 szerokości i 120 głębokości", {
      widthMm: 1000,
      sizeHeightMm: 120,
      heightMm: 120,
    });
    expect(item).toMatchObject({
      widthMm: 1000,
      protrudeMm: 120,
      heightMm: 0,
      sizeHeightMm: 700,
      alongMm: 1300,
    });
  });

  it("is 200 mm under the sill, kept between 500 and 700 mm", () => {
    const said = "pod oknem grzejnik 800";
    expect(radiator(said, { widthMm: 800 }, 900).sizeHeightMm).toBe(700);
    expect(radiator(said, { widthMm: 800 }, 800).sizeHeightMm).toBe(600);
    expect(radiator(said, { widthMm: 800 }, 600).sizeHeightMm).toBe(500);
    expect(radiator(said, { widthMm: 800 }, 1300).sizeHeightMm).toBe(700);
  });

  it("keeps a height that was said", () => {
    expect(
      radiator("pod oknem grzejnik 800 na 450", { widthMm: 800, sizeHeightMm: 450 }).sizeHeightMm,
    ).toBe(450);
  });
});

const point = (id: string, kind: InstallationKind, alongMm: number, extra = {}): Installation => ({
  id,
  kind,
  wallId: "A",
  alongMm,
  heightMm: kind === "switch" ? 1050 : 1100,
  floorFromWallMm: null,
  protrudeMm: null,
  widthMm: null,
  sizeHeightMm: null,
  diameterMm: null,
  toAlongMm: null,
  toHeightMm: null,
  ...extra,
});

describe("plan labels of close installations", () => {
  afterEach(cleanup);

  function labels(installations: Installation[]) {
    const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
    project.layout = { ...createLayout("U", [3600, 3600, 3600]), installations };
    const { container } = render(<LayoutPlanView data={layoutData(project)!} />);
    return [...container.querySelectorAll("[data-installation] text")].map((text) => [
      Number(text.getAttribute("x")),
      Number(text.getAttribute("y")),
    ]);
  }
  const minDistance = (points: number[][]) =>
    Math.min(
      ...points.flatMap((a, i) =>
        points.slice(i + 1).map((b) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)),
      ),
    );

  it("moves labels closer than 250 mm apart onto separate rows", () => {
    const near = labels([
      point("w", "switch", 950),
      point("g", "socket", 1100),
      point("v", "vent", 1000, { widthMm: 300, sizeHeightMm: 150, heightMm: 2300 }),
    ]);
    expect(near).toHaveLength(3);
    expect(minDistance(near)).toBeGreaterThanOrEqual(10);
    // Wspólna oś podobnych opisów nie ma ich nakładać: te same punkty rozsunięte na 4 rzędy.
    const wall = labels([
      point("k", "waste", 400),
      point("wd", "water", 520),
      point("g", "gas", 640),
      point("v", "vent", 560, { widthMm: 200, sizeHeightMm: 150, heightMm: 2300 }),
    ]);
    expect(minDistance(wall)).toBeGreaterThanOrEqual(10);
  });

  it("leaves distant labels on the same row", () => {
    const far = labels([point("a", "switch", 500), point("b", "socket", 2500)]);
    const along = far.map(([x, y]) => [x, y]);
    // Różnią się tylko położeniem wzdłuż ściany, nie rzędem (ta sama odległość od ściany).
    expect(
      Math.abs(along[0]![0]! - along[1]![0]!) < 1 || Math.abs(along[0]![1]! - along[1]![1]!) < 1,
    ).toBe(true);
  });
});
