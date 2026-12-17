import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MeasurementEditor } from "@/components/furniture/MeasurementEditor";
import { buildBom } from "@/lib/bom";
import { getCabinetUnits, getFronts } from "@/lib/furniture";
import { withSpokenSliding } from "@/lib/layout-voice-apply";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";

afterEach(cleanup);

const column = (drawers: number) => ({
  widthMm: null,
  shelves: 2,
  rods: 0,
  drawers,
});

const wardrobe = (extra: Partial<MeasurementItem> = {}): MeasurementItem => ({
  id: "szafa",
  label: "Szafa",
  valueMm: 2400,
  dimensions: { heightMm: 2400, widthMm: 2000, depthMm: 600 },
  interior: { plinthMm: null, columns: [column(2), column(0)] },
  ...extra,
});

const bomOf = (items: MeasurementItem[]) =>
  buildBom({ ...createMeasurementProject("Szafa", "Test", "s-1", "furniture"), measurements: items });

describe("sliding doors", () => {
  it("drawers behind sliding doors are internal and still get slides", () => {
    const item = wardrobe({ slidingDoors: true });
    const [unit] = getCabinetUnits({
      ...createMeasurementProject("Szafa", "Test", "s-1", "furniture"),
      measurements: [item],
    });
    expect(getFronts(unit!).every((front) => front.type === "door")).toBe(true);
    const bom = bomOf([item]);
    expect(bom.fronts.drawerFronts).toBe(0);
    expect(bom.hardware.drawerSlides).toBe(2);
    expect(bom.notes.some((note) => note.startsWith("Szuflady wewnętrzne"))).toBe(true);
  });

  it("drawers with their own fronts are counted once", () => {
    const bom = bomOf([wardrobe()]);
    expect(bom.fronts.drawerFronts).toBe(2);
    expect(bom.hardware.drawerSlides).toBe(2);
    expect(bom.notes.some((note) => note.startsWith("Szuflady wewnętrzne"))).toBe(false);
  });

  it("the spoken phrase marks only a single new wardrobe, never an open one", () => {
    const spoken = "Szafa 2000, drzwi przesuwane";
    expect(withSpokenSliding([wardrobe()], new Set(), spoken)[0]!.slidingDoors).toBe(true);
    expect(withSpokenSliding([wardrobe({ open: true })], new Set(), spoken)[0]!.slidingDoors).toBeUndefined();
    expect(withSpokenSliding([wardrobe()], new Set(["szafa"]), spoken)[0]!.slidingDoors).toBeUndefined();
    expect(withSpokenSliding([wardrobe()], new Set(), "Szafa 2000")[0]!.slidingDoors).toBeUndefined();
  });

  it("the editor switches a wardrobe to sliding doors and back", () => {
    const onSave = vi.fn((_item: MeasurementItem) => true);
    render(<MeasurementEditor item={wardrobe()} furnitureDefault onClose={() => {}} onSave={onSave} />);
    fireEvent.click(screen.getByText("Drzwi przesuwne"));
    fireEvent.click(screen.getByText("Zapisz wymiar"));
    expect(onSave.mock.calls[0]![0].slidingDoors).toBe(true);
    cleanup();
    render(
      <MeasurementEditor item={wardrobe({ slidingDoors: true })} furnitureDefault onClose={() => {}} onSave={onSave} />,
    );
    fireEvent.click(screen.getByText("Drzwi uchylne"));
    fireEvent.click(screen.getByText("Zapisz wymiar"));
    expect(onSave.mock.calls[1]![0].slidingDoors).toBeUndefined();
  });

  it("the editor has no door choice for kitchen cabinets or open wardrobes", () => {
    const save = () => true;
    render(
      <MeasurementEditor
        item={{ ...wardrobe(), label: "Szafka dolna" }}
        furnitureDefault
        onClose={() => {}}
        onSave={save}
      />,
    );
    expect(screen.queryByText("Drzwi przesuwne")).toBeNull();
    cleanup();
    render(<MeasurementEditor item={wardrobe({ open: true })} furnitureDefault onClose={() => {}} onSave={save} />);
    expect(screen.queryByText("Drzwi przesuwne")).toBeNull();
  });

  it("editing dimensions keeps fields the form does not show", () => {
    const onSave = vi.fn((_item: MeasurementItem) => true);
    const upper: MeasurementItem = {
      id: "wisz",
      label: "Szafka wisząca",
      valueMm: 720,
      dimensions: { heightMm: 720, widthMm: 600, depthMm: 350 },
      mountHeightMm: 1450,
      assumedSize: true,
      confirmedSize: ["heightMm"],
    };
    render(<MeasurementEditor item={upper} furnitureDefault onClose={() => {}} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText("Głębokość (mm)"), { target: { value: "320" } });
    fireEvent.click(screen.getByText("Zapisz wymiar"));
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      mountHeightMm: 1450,
      assumedSize: true,
      confirmedSize: ["heightMm"],
    });
    cleanup();
    render(<MeasurementEditor item={wardrobe({ open: true })} furnitureDefault onClose={() => {}} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText("Szerokość (mm)"), { target: { value: "1800" } });
    fireEvent.click(screen.getByText("Zapisz wymiar"));
    expect(onSave.mock.calls[1]![0]).toMatchObject({ open: true });
    expect(onSave.mock.calls[1]![0].assumedSize).toBeUndefined();
  });
});
