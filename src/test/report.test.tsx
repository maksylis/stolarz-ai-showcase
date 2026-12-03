import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CabinetPartRows } from "@/components/furniture/CabinetPartRows";
import { FurniturePlan } from "@/components/furniture/FurniturePlan";
import { PdfSummaryModal } from "@/components/PdfSummaryModal";
import { getCabinetParts } from "@/lib/cabinet-parts";
import { getCabinetUnits, getInteriorLayout } from "@/lib/furniture";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type CabinetInterior,
  type InteriorColumn,
  type MeasurementItem,
} from "@/lib/measurements";
import { buildPdf } from "@/lib/pdf";
import { buildReport } from "@/lib/report";
import { createReportPdf, shareOrDownload } from "@/lib/report-file";
import { dropUnspoken } from "@/lib/spoken-guard";
import { getMarkingGroups } from "@/lib/workshop";

vi.mock("@/lib/report-file", () => ({
  createReportPdf: vi.fn(async () => new File(["x"], "raport.pdf")),
  shareOrDownload: vi.fn(async () => "shared"),
}));

const base: InteriorColumn = { widthMm: null, shelves: 0, rods: 0, drawers: 0 };

function item(column: Partial<InteriorColumn>): MeasurementItem {
  return {
    id: "szafa",
    label: "Szafa",
    valueMm: 2400,
    dimensions: { heightMm: 2400, widthMm: 1000, depthMm: 600 },
    interior: { plinthMm: 100, columns: [{ ...base, ...column }] },
  };
}

function projectWith(column: Partial<InteriorColumn>) {
  const project = createMeasurementProject("Meble", "Test", "t", "furniture");
  project.measurements = [item(column)];
  return project;
}

const unitOf = (column: Partial<InteriorColumn>) => getCabinetUnits(projectWith(column))[0]!;
const axes = (column: Partial<InteriorColumn>) =>
  getInteriorLayout(unitOf(column))
    .filter((part) => part.rod)
    .map((part) => Math.round(part.yMm + part.heightMm / 2));

describe("rod height, marking heights and report", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("puts rods exactly at the given height from the floor and reports it", () => {
    expect(axes({ rods: 2, rodsHeights: [1100, 2100] })).toEqual([1100, 2100]);
    const column = { rods: 1, rodsHeights: [1900], rodsSizes: ["Ø 25"] };
    expect(getCabinetParts(unitOf(column))[1]?.value).toBe("1 szt. · H 1900 · Ø 25");
    const { container } = render(<FurniturePlan units={[unitOf(column)]} />);
    expect(container.querySelector('[data-label="rod-height"]')?.textContent).toBe("H 1900");
  });

  it("flags rods colliding with shelves, drawers or the carcass, once", () => {
    const titles = (column: Partial<InteriorColumn>) =>
      analyzeRedFlags([item(column)]).map((flag) => flag.title);
    expect(titles({ rods: 1, rodsHeights: [1900] })).toEqual([]);
    expect(titles({ rods: 1, rodsHeights: [1000], shelves: 1, shelvesHeights: [995] })).toEqual([
      "Drążek koliduje z półką",
    ]);
    expect(titles({ rods: 1, rodsHeights: [300], drawers: 2 })).toEqual([
      "Drążek koliduje z szufladami",
    ]);
    expect(titles({ rods: 1, rodsHeights: [2400] })).toEqual(["Drążek poza wysokością mebla"]);
  });

  it("keeps only spoken rod heights", () => {
    const after = [item({ rods: 2, rodsHeights: [1100, 1500] })];
    const [guarded] = dropUnspoken([item({})], after, "dwa drążki na 1100 i 2100");
    expect(guarded?.interior?.columns[0]?.rodsHeights).toEqual([1100, null]);
  });

  it("gives marking heights from the floor and from the side bottom, also for auto", () => {
    const groups = getMarkingGroups(unitOf({ shelves: 1, rods: 0 }));
    expect(groups[0]?.lines).toEqual([
      "Sztuka 1: 1241 mm od podłogi / 1141 mm od dołu boku (auto)",
    ]);

    const project = projectWith({ shelves: 1, drawers: 2 });
    const text = (mode: "workshop" | "client") =>
      buildReport(project, [], mode)
        .blocks.flatMap((block) => block.lines.map((entry) => entry.text))
        .join("\n");
    expect(text("workshop")).toContain("od dołu boku (auto)");
    expect(text("workshop")).toContain("Prześwity w świetle");
    expect(text("client")).toContain("Wyposażenie: 1 półka, 2 szuflady, cokół");
    expect(text("client")).not.toMatch(/od dołu boku|świetle|cokół \d/);
  });

  it("toggles marking details in the table", () => {
    render(
      <CabinetPartRows unit={unitOf({ shelves: 1 })} onChange={() => true} onRestore={() => {}} />,
    );
    expect(screen.queryByText(/od dołu boku/)).toBeNull();
    fireEvent.click(screen.getByLabelText(/^Trasowanie:/));
    expect(screen.getByText(/od dołu boku/)).toBeTruthy();
  });

  it("restores a piece deleted inside the editor within 6 seconds", () => {
    vi.useFakeTimers();
    const onChange = vi.fn((_interior: CabinetInterior) => true);
    const column = { rods: 2, rodsHeights: [1100, 2100], rodsSizes: ["Ø 25", "Ø 16"] };
    render(<CabinetPartRows unit={unitOf(column)} onChange={onChange} onRestore={() => {}} />);
    fireEvent.click(screen.getByLabelText(/^Edytuj Drążki/));
    fireEvent.click(screen.getByLabelText("Usuń sztukę 1"));
    expect(screen.getByText("Usunięto: Sztuka 1")).toBeTruthy();
    fireEvent.click(screen.getByText("Cofnij"));
    fireEvent.click(screen.getByLabelText("Usuń sztukę 2"));
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.queryByText("Cofnij")).toBeNull();
    fireEvent.click(screen.getByText("Zapisz"));
    expect(onChange.mock.calls[0]![0].columns[0]).toMatchObject({
      rods: 1,
      rodsHeights: [1100],
      rodsSizes: ["Ø 25"],
    });
  });

  it("builds a valid multi-page PDF", () => {
    const page = { jpeg: new Uint8Array([255, 216, 255, 217]), width: 10, height: 10 };
    const text = new TextDecoder("latin1").decode(buildPdf([page, page]));
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Count 2");
    const xref = Number(text.match(/startxref\n(\d+)/)![1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
    const first = Number(text.slice(xref).split("\n")[3]!.slice(0, 10));
    expect(text.slice(first, first + 7)).toBe("1 0 obj");
  });

  it("switches report mode and shares a prepared file", async () => {
    vi.useFakeTimers();
    const project = projectWith({ shelves: 1 });
    render(<PdfSummaryModal open onOpenChange={() => {}} project={project} warnings={[]} />);
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByText(/od dołu boku/)).toBeTruthy();
    fireEvent.click(screen.getByText("Dla klienta"));
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.queryByText(/od dołu boku/)).toBeNull();
    expect(vi.mocked(createReportPdf).mock.lastCall?.[0].subtitle).toContain("dla klienta");
    await act(async () => {
      fireEvent.click(screen.getByText("Udostępnij"));
    });
    expect(shareOrDownload).toHaveBeenCalled();
  });
});
