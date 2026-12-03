import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CabinetPartRows } from "@/components/furniture/CabinetPartRows";
import {
  addCabinetPart,
  composeRodSize,
  parseRodSize,
  removeCabinetPart,
  restoreCabinetPart,
  type CabinetPartRef,
  type PartResult,
} from "@/lib/cabinet-parts";
import { getCabinetUnits } from "@/lib/furniture";
import {
  createMeasurementProject,
  normalizeInterior,
  type CabinetInterior,
} from "@/lib/measurements";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const interior: CabinetInterior = {
  plinthMm: 100,
  plinthSize: "regulowany",
  columns: [
    { widthMm: null, shelves: 0, rods: 1, drawers: 0, rodsSizes: ["Ø 25, dł. 873"] },
    {
      widthMm: null,
      shelves: 2,
      rods: 0,
      drawers: 2,
      drawerHeightMm: 150,
      shelvesSizes: ["873 × 560", "873 × 500"],
    },
  ],
  details: [{ name: "Blenda", column: 1, count: 1, size: "50" }],
};

function unitOf(value: CabinetInterior) {
  const project = createMeasurementProject("Meble", "Test", "t", "furniture");
  project.measurements = [
    {
      id: "szafa",
      label: "Szafa",
      valueMm: 2400,
      dimensions: { heightMm: 2400, widthMm: 1800, depthMm: 600 },
      interior: value,
    },
  ];
  return getCabinetUnits(project)[0]!;
}

function unwrap(result: PartResult) {
  if (!("interior" in result)) throw new Error(result.error);
  return result.interior;
}

describe("undo and type-specific fields", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("restores every kind of removed part with sizes and section", () => {
    const parts: CabinetPartRef[] = [
      { kind: "plinth" },
      { kind: "rods", column: 0 },
      { kind: "shelves", column: 1 },
      { kind: "drawers", column: 1 },
      { kind: "detail", index: 0 },
    ];
    for (const part of parts) {
      // Zapis i odczyt, jak w aplikacji.
      const removed = normalizeInterior(removeCabinetPart(interior, part)) ?? undefined;
      expect(unwrap(restoreCabinetPart(removed, interior, part))).toEqual(interior);
    }
    expect(restoreCabinetPart(interior, interior, { kind: "plinth" })).toHaveProperty("error");
  });

  it("offers a 6 second undo after deleting with one click", () => {
    const onRestore = vi.fn();
    render(<CabinetPartRows unit={unitOf(interior)} onChange={() => true} onRestore={onRestore} />);
    fireEvent.click(screen.getByLabelText("Usuń Cokół — Szafa"));
    const [message, options] = vi.mocked(toast.success).mock.calls[0]!;
    expect(message).toBe("Usunięto: Cokół");
    expect(options).toMatchObject({ duration: 6000, action: { label: "Cofnij" } });
    (options!.action as unknown as { onClick: () => void }).onClick();
    const restore = onRestore.mock.calls[0]![0] as (c: CabinetInterior) => PartResult;
    expect(unwrap(restore(removeCabinetPart(interior, { kind: "plinth" })))).toEqual(interior);
  });

  it("shows hints matching the selected type, without a universal placeholder", () => {
    render(<CabinetPartRows unit={unitOf(interior)} onChange={() => true} onRestore={() => {}} />);
    fireEvent.click(screen.getByText("Dodaj wyposażenie"));
    const placeholders = (type: string) => {
      fireEvent.change(screen.getByLabelText("Rodzaj elementu"), { target: { value: type } });
      return [...document.querySelectorAll("[role=dialog] input")]
        .map((input) => input.getAttribute("placeholder"))
        .filter(Boolean);
    };
    expect(placeholders("shelves")).toEqual(["np. 873 × 560"]);
    expect(placeholders("rods")).toEqual(["auto", "Ø 25", "dł. 873"]);
    expect(placeholders("drawers")).toEqual(["np. 873 × 500"]);
    expect(placeholders("plinth")).toEqual(["np. 100"]);
    expect(placeholders("fronts")).toEqual(["np. 2280 × 446"]);
  });

  it("adds fronts and keeps extra rod text", () => {
    const added = unwrap(
      addCabinetPart(unitOf(interior), "fronts", { value: "2", size: "596 × 713", column: null }),
    );
    expect(added.details?.[1]).toEqual({
      name: "Fronty",
      count: 2,
      size: "596 × 713",
      column: null,
    });
    const rod = parseRodSize("Ø 25, dł. 873, chrom");
    expect(composeRodSize({ ...rod, length: "dł. 900" })).toBe("Ø 25, dł. 900, chrom");
    expect(composeRodSize(parseRodSize("18,5"))).toBe("18,5");
  });
});
