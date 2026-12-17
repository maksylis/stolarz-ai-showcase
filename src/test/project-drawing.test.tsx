import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectDrawing } from "@/components/furniture/ProjectDrawing";
import type { CabinetUnit } from "@/lib/furniture";
import { createLayout, ISLAND_DEFAULTS } from "@/lib/layout";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";

// Sceny WebGL zastępujemy atrapami, które pokazują, co dostały do narysowania.
vi.mock("@/components/furniture/CabinetScene", () => ({
  default: ({ units, selectedId }: { units: CabinetUnit[]; selectedId: string }) => (
    <pre data-testid="single">
      {JSON.stringify({
        selectedId,
        units: units.map((u) => [u.id, u.dimensions.widthMm, u.xMm, u.yMm, u.type, u.countertop]),
      })}
    </pre>
  ),
}));
vi.mock("@/components/layout/LayoutScene", () => ({
  default: () => <div data-testid="whole" />,
}));

const cabinet = (id: string, label: string, wallId: string): MeasurementItem => ({
  id,
  label,
  valueMm: 820,
  dimensions: { heightMm: 820, widthMm: 800, depthMm: 560 },
  placement: { wallId, alongMm: null },
});

function project() {
  const p = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  p.layout = {
    ...createLayout("L", [3600, 2400]),
    island: { ...ISLAND_DEFAULTS, wallId: "A", alongMm: 600 },
  };
  p.measurements = [
    cabinet("zlew", "Zlewozmywak", "B"),
    cabinet("plyta", "Szafka pod płytę", "island"),
    cabinet("wisz", "Szafka wisząca", "B"),
  ];
  return p;
}

const drawn = async () => JSON.parse((await screen.findByTestId("single")).textContent!);

describe("single furniture 3D view", () => {
  afterEach(cleanup);

  it("renders only the chosen cabinet, starting with the first one", async () => {
    render(<ProjectDrawing project={project()} />);
    fireEvent.click(screen.getByRole("tab", { name: "Bryła 3D" }));
    await screen.findByTestId("whole");
    fireEvent.click(screen.getByText("Pojedynczy mebel"));
    expect(await drawn()).toEqual({
      selectedId: "zlew",
      units: [["zlew", 800, 0, 0, "kitchen-base", true]],
    });

    const select = screen.getByLabelText("Moduł z wymiarami");
    fireEvent.change(select, { target: { value: "wisz" } });
    // Szafka wisząca też staje od zera i bez blatu.
    expect((await drawn()).units).toEqual([["wisz", 800, 0, 0, "upper", false]]);
  });

  it("shows the cabinet list in its own full-width row with full names", async () => {
    render(<ProjectDrawing project={project()} />);
    fireEvent.click(screen.getByRole("tab", { name: "Bryła 3D" }));
    fireEvent.click(screen.getByText("Pojedynczy mebel"));
    const select = screen.getByLabelText("Moduł z wymiarami");
    expect(select.className).toContain("basis-full");
    expect(select.className).not.toContain("flex-1");
    expect([...select.querySelectorAll("option")].map((o) => o.textContent)).toEqual([
      "01 · Zlewozmywak",
      "02 · Szafka pod płytę",
      "03 · Szafka wisząca",
    ]);
  });
});

describe("drawing card and view switch layout", () => {
  afterEach(cleanup);

  it("puts the view switch above the drawing (full 310 px height)", () => {
    render(<ProjectDrawing project={project()} />);
    const panel = screen.getByRole("tabpanel");
    const tabs = screen.getByRole("tablist");
    // Nowy wygląd (2026-12-16): przełącznik widoków nad rysunkiem; wysokość pola rysunku bez zmian.
    expect(panel.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(panel.className).toContain("h-[310px]");
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Rzut z góry",
      "Ściany (2D)",
      "Bryła 3D",
    ]);
  });

  it("keeps the module list next to the 'single furniture' button in the whole-kitchen 3D view", () => {
    render(<ProjectDrawing project={project()} />);
    fireEvent.click(screen.getByRole("tab", { name: "Bryła 3D" }));
    const select = screen.getByLabelText("Moduł z wymiarami");
    const toggle = screen.getByText("Pojedynczy mebel");
    expect(select.parentElement).toBe(toggle.parentElement);
    expect(select.className).toContain("flex-1");
  });
});
