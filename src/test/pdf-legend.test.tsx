import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PdfSummaryModal } from "@/components/PdfSummaryModal";
import { createLayout } from "@/lib/layout";
import { createMeasurementProject } from "@/lib/measurements";

vi.mock("@/lib/report-file", () => ({
  createReportPdf: vi.fn(async () => new File([], "raport.pdf")),
  shareOrDownload: vi.fn(),
}));

function kitchen() {
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  const layout = createLayout("L", [3600, 2400]);
  layout.installations = [
    {
      id: "g",
      kind: "socket",
      wallId: "A",
      alongMm: 2000,
      heightMm: 1100,
      floorFromWallMm: null,
      protrudeMm: null,
      widthMm: null,
      sizeHeightMm: null,
      diameterMm: null,
      toAlongMm: null,
      toHeightMm: null,
    },
  ];
  layout.openings = [{ ...(layout.openings[0] ?? {}), id: "o", kind: "window", wallId: "A", alongMm: 300, widthMm: 900 } as never];
  project.layout = layout;
  project.measurements = [
    {
      id: "d1",
      label: "Szafka dolna",
      valueMm: 820,
      dimensions: { heightMm: 820, widthMm: 600, depthMm: 560 },
      placement: { wallId: "A", alongMm: 600 },
    },
  ];
  return project;
}

describe("legenda skrótów w PDF", () => {
  afterEach(cleanup);

  it("jest pod rzutem i trafia do pliku jako podpis rysunku; klient bez instalacji", async () => {
    vi.useFakeTimers();
    render(
      <PdfSummaryModal open onOpenChange={() => {}} project={kitchen()} warnings={[]} />,
    );
    await act(() => vi.advanceTimersByTimeAsync(200));
    const plan = () => document.querySelector<HTMLElement>('[data-report-drawing="layout-plan"]')!;
    expect(plan().dataset["reportCaption"]).toBe("Oznaczenia: O okno, G gniazdko 230 V");
    expect(screen.getByText("Oznaczenia: O okno, G gniazdko 230 V")).toBeTruthy();
    fireEvent.click(screen.getByText("Dla klienta"));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(plan().dataset["reportCaption"]).toBe("Oznaczenia: O okno");
    vi.useRealTimers();
  });
});
