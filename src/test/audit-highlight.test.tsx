import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectDrawing } from "@/components/furniture/ProjectDrawing";
import { RedFlagsDrawer } from "@/components/ResultModals";
import { createLayout } from "@/lib/layout";
import { createMeasurementProject, type RedFlagWarning } from "@/lib/measurements";

vi.mock("@/components/layout/LayoutScene", () => ({ default: () => <div /> }));
vi.mock("@/components/furniture/CabinetScene", () => ({ default: () => <div /> }));
afterEach(cleanup);

const flag = (severity: RedFlagWarning["severity"]): RedFlagWarning => ({
  id: "f1",
  severity,
  title: "Zlew pod oknem za nisko",
  description: "Okno schodzi poniżej blatu.",
  elementId: "zlew",
  elementLabel: "Zlew",
  valueMm: 40,
});

function project(warnings: RedFlagWarning[]) {
  const p = createMeasurementProject("Kuchnia", "", "k");
  p.layout = createLayout("L", [3000, 2400]);
  p.measurements = [
    { id: "zlew", label: "Zlew", valueMm: 820, dimensions: { heightMm: 820, widthMm: 800, depthMm: 560 }, placement: { wallId: "A", alongMm: null } },
    { id: "szafka", label: "Szafka dolna", valueMm: 820, dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 }, placement: { wallId: "A", alongMm: null } },
  ];
  p.redFlags = warnings;
  return p;
}

describe("podświetlenie mebla z uwagą audytu", () => {
  it("na rzucie i na ścianie zaznacza tylko mebel z uwagą", () => {
    const { container } = render(<ProjectDrawing project={project([flag("critical")])} />);
    expect([...container.querySelectorAll("[data-flagged]")].map((e) => e.getAttribute("data-flagged"))).toEqual(["critical"]);
    fireEvent.click(screen.getByRole("tab", { name: "Ściany (2D)" }));
    expect(container.querySelectorAll("[data-flagged]").length).toBe(1);
  });

  it("bez uwag nic nie jest podświetlone", () => {
    const { container } = render(<ProjectDrawing project={project([])} />);
    expect(container.querySelectorAll("[data-flagged]").length).toBe(0);
  });
});

describe("okno audytu", () => {
  it("liczniki i szybkie poprawki prowadzą do edycji mebla albo Dograj", () => {
    const onEdit = vi.fn((_id: string, _check?: boolean) => true);
    const onVoice = vi.fn();
    render(
      <RedFlagsDrawer open onOpenChange={() => {}} warnings={[flag("critical")]} projectName="Kuchnia" onEdit={onEdit} onVoice={onVoice} />,
    );
    expect(screen.getByLabelText("Podsumowanie audytu").textContent).toContain("1Krytyczne");
    fireEvent.click(screen.getByRole("button", { name: /Popraw wymiar/ }));
    expect(onEdit).toHaveBeenLastCalledWith("zlew");
    fireEvent.click(screen.getByRole("button", { name: /Popraw głosem/ }));
    expect(onVoice).toHaveBeenCalled();
  });
});
