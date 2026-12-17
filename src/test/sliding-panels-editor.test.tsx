import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MeasurementEditor } from "@/components/furniture/MeasurementEditor";
import type { MeasurementItem } from "@/lib/measurements";

afterEach(cleanup);

/** Test 14 (16.12): liczbę skrzydeł przesuwnych da się ustawić ręcznie w edycji mebla. */
const wardrobe: MeasurementItem = {
  id: "szafa",
  label: "Szafa",
  valueMm: 2600,
  dimensions: { heightMm: 2600, widthMm: 1200, depthMm: 600 },
  slidingDoors: true,
};

describe("edycja mebla: skrzydła przesuwne", () => {
  it("wybór 3 zapisuje slidingPanels 3, „Auto” usuwa wybór", () => {
    const onSave = vi.fn((_item: MeasurementItem) => true);
    render(
      <MeasurementEditor item={wardrobe} furnitureDefault onClose={() => {}} onSave={onSave} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    fireEvent.click(screen.getByText("Zapisz wymiar"));
    expect(onSave.mock.calls[0]![0].slidingPanels).toBe(3);
    cleanup();
    render(
      <MeasurementEditor
        item={{ ...wardrobe, slidingPanels: 3 }}
        furnitureDefault
        onClose={() => {}}
        onSave={onSave}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Auto" }));
    fireEvent.click(screen.getByText("Zapisz wymiar"));
    expect(onSave.mock.calls[1]![0].slidingPanels).toBeUndefined();
  });

  it("przy drzwiach uchylnych nie ma wyboru skrzydeł", () => {
    render(
      <MeasurementEditor
        item={{ ...wardrobe, slidingDoors: false }}
        furnitureDefault
        onClose={() => {}}
        onSave={() => true}
      />,
    );
    expect(screen.queryByRole("group", { name: "Skrzydła przesuwne" })).toBeNull();
  });
});
