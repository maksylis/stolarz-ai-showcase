import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RedFlagsDrawer } from "@/components/ResultModals";
import { createLayout } from "@/lib/layout";
import { missingDimensions } from "@/lib/layout-checklist";
import type { Installation, Opening } from "@/lib/layout-items";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";
import { buildReport } from "@/lib/report";

const window: Opening = {
  id: "o",
  kind: "window",
  wallId: "B",
  alongMm: 600,
  widthMm: 900,
  heightMm: null,
  bottomMm: 900,
  hinge: "left",
  opensInward: true,
  frameMm: 0,
  sill: null,
  revealMm: null,
  counterInNiche: false,
  estimated: true,
};
const radiator: Installation = {
  id: "g",
  kind: "radiator",
  wallId: "A",
  alongMm: 300,
  heightMm: null,
  floorFromWallMm: null,
  protrudeMm: null,
  widthMm: 800,
  sizeHeightMm: null,
  diameterMm: null,
  toAlongMm: null,
  toHeightMm: null,
};
const cabinet = (id: string, placed: boolean): MeasurementItem => ({
  id,
  label: `Szafka ${id}`,
  valueMm: 820,
  dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
  ...(placed ? { placement: { wallId: "B", alongMm: null } } : { assumedDepth: true }),
});

function project() {
  const p = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  p.layout = { ...createLayout("L", [3000, 3600]), openings: [window], installations: [radiator] };
  p.measurements = [cabinet("a", true), cabinet("b", false)];
  return p;
}

describe("checklist of missing dimensions", () => {
  afterEach(cleanup);

  it("lists what was not measured or was assumed", () => {
    const texts = missingDimensions(project()).map((item) => `${item.text} — ${item.where}`);
    expect(texts).toEqual([
      "Głębokość (przyjęta domyślna) — Szafka b",
      "Wysokość pomieszczenia — Układ",
      "Kąty narożników (przyjęto 90°) — Układ",
      "Odległość od narożnika — Okno 900, ściana B",
      "Wysokość okna — Okno 900, ściana B",
      "Parapet: górna krawędź, grubość, wysunięcie — Okno 900, ściana B",
      "Szerokość i wysokość grzejnika — Grzejnik, ściana A",
      "Dolna krawędź od podłogi — Grzejnik, ściana A",
      "Odstanie od ściany — Grzejnik, ściana A",
      "Przypisz do ściany lub wyspy — Szafka b",
      "Poziom podłogi pod zabudową (brak pomiaru) — Podłoga",
      "Pion ścian za zabudową (brak pomiaru) — Ściany",
    ]);
  });

  it("drops items once they are measured", () => {
    const p = project();
    p.layout = {
      ...p.layout!,
      heightMm: 2600,
      cornersDeg: [89.5],
      openings: [
        {
          ...window,
          estimated: false,
          heightMm: 1200,
          sill: { topMm: 900, thicknessMm: 20, projectionMm: 40, sideOverhangMm: 0 },
        },
      ],
      installations: [{ ...radiator, heightMm: 150, sizeHeightMm: 500, protrudeMm: 100 }],
      deviations: [
        {
          id: "f",
          surface: "floor",
          wallId: "B",
          alongMm: 300,
          heightMm: null,
          floorFromWallMm: 200,
          valueMm: 0,
        },
        {
          id: "w",
          surface: "wall",
          wallId: "B",
          alongMm: 300,
          heightMm: 1200,
          floorFromWallMm: null,
          valueMm: 0,
        },
      ],
    };
    p.measurements = [cabinet("a", true)];
    expect(missingDimensions(p)).toEqual([]);
  });

  it("shows the checklist in the audit and on the workshop card", () => {
    const items = missingDimensions(project());
    render(
      <RedFlagsDrawer
        open
        onOpenChange={() => {}}
        warnings={[]}
        projectName="Kuchnia"
        checklist={items}
      />,
    );
    expect(screen.getByText(`Do zmierzenia (${items.length})`)).toBeTruthy();
    const workshop = buildReport(project(), [], "workshop").blocks.map((block) => block.heading);
    expect(workshop).toContain(`Do zmierzenia (${items.length})`);
    expect(
      buildReport(project(), [], "client")
        .blocks.map((block) => block.heading)
        .join(),
    ).not.toContain("Do zmierzenia");
  });
});
