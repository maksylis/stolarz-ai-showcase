import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectDrawing } from "@/components/furniture/ProjectDrawing";
import { createLayout } from "@/lib/layout";
import { createMeasurementProject } from "@/lib/measurements";

vi.mock("@/components/layout/LayoutScene", () => ({
  default: ({ selectedLabel }: { selectedLabel: string }) => <div data-testid="label">{selectedLabel}</div>,
}));
vi.mock("@/components/furniture/CabinetScene", () => ({ default: () => <div /> }));
afterEach(cleanup);

function project() {
  const p = createMeasurementProject("Kuchnia", "", "k");
  p.layout = createLayout("L", [3000, 2400]);
  p.measurements = ["Słupek z lodówką", "Zlew"].map((label, i) => ({
    id: `m${i}`,
    label,
    valueMm: 820,
    dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
    placement: { wallId: "A", alongMm: null },
  }));
  return p;
}

describe("podpis mebla w 3D", () => {
  it("bez wybrania mebla nie ma etykiety; po wybraniu z listy jest", async () => {
    render(<ProjectDrawing project={project()} />);
    fireEvent.click(screen.getByRole("tab", { name: "Bryła 3D" }));
    expect((await screen.findByTestId("label")).textContent).toBe("");
    fireEvent.change(screen.getByLabelText("Moduł z wymiarami"), { target: { value: "m1" } });
    expect(screen.getByTestId("label").textContent).toBe("Zlew");
  });
});
