import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MeasurementEditor } from "@/components/furniture/MeasurementEditor";
import { mergeMeasurements, toMeasurementItems } from "@/lib/ai-measurements";
import { describeChanges } from "@/lib/changes";
import { parseDictatedMeasurements, type MeasurementItem } from "@/lib/measurements";
import { dropUnspoken, spokenSide } from "@/lib/spoken-guard";

const NONE = {
  valueMm: null,
  heightMm: null,
  widthMm: null,
  depthMm: null,
  slopeLowHeightMm: null,
  slopeAngleDeg: null,
  slopeSide: null,
  slopeFlatWidthMm: null,
  size: null,
  interior: null,
  room: null,
};

const wardrobe: MeasurementItem = {
  id: "szafa",
  label: "Szafa ze skosem",
  valueMm: 2400,
  dimensions: {
    heightMm: 2400,
    widthMm: 2000,
    depthMm: 600,
    slope: { lowHeightMm: 1100, side: "right", flatWidthMm: 0, input: "heights" },
  },
};

describe("dictating a wardrobe under a slope", () => {
  it("reads both phrasings without the model", () => {
    const [heights] = parseDictatedMeasurements(
      "Szafa ze skosem, wysokość 2400 na 1100 mm, szerokość 2000 mm",
      [],
    );
    expect(heights).toMatchObject({
      label: "Szafa ze skosem",
      valueMm: 2400,
      assumedDepth: true,
      dimensions: {
        heightMm: 2400,
        widthMm: 2000,
        depthMm: 600,
        slope: { lowHeightMm: 1100, side: "right", input: "heights", sideAssumed: true },
      },
    });

    const [angle] = parseDictatedMeasurements(
      "Szafa ze skosem, ścianka kolankowa 1100 mm, kąt 35 stopni, szerokość 2000 mm, skos opada w lewo",
      [],
    );
    expect(angle?.label).toBe("Szafa ze skosem");
    expect(angle?.dimensions).toMatchObject({
      heightMm: 2488,
      widthMm: 2000,
      slope: { lowHeightMm: 1100, side: "left", input: "angle", angleDeg: 35 },
    });
    expect(angle?.dimensions?.slope?.sideAssumed).toBeUndefined();
  });

  it("computes W max from the knee wall and the angle in the model's answer", () => {
    const [item] = toMeasurementItems(
      {
        items: [
          {
            ...NONE,
            label: "Szafa ze skosem",
            widthMm: 2000,
            slopeLowHeightMm: 1100,
            slopeAngleDeg: 35,
          },
        ],
      },
      "furniture",
    );
    expect(item?.dimensions).toEqual({
      heightMm: 2488,
      widthMm: 2000,
      depthMm: 600,
      slope: {
        lowHeightMm: 1100,
        side: "right",
        flatWidthMm: 0,
        input: "angle",
        angleDeg: 35,
        sideAssumed: true,
      },
    });
    // Zwykła szafa nie dostaje skosu.
    const [plain] = toMeasurementItems(
      { items: [{ ...NONE, label: "Szafa", heightMm: 2400, widthMm: 1800, depthMm: 600 }] },
      "furniture",
    );
    expect(plain?.dimensions?.slope).toBeUndefined();
  });

  it("updates only what was said about the slope", () => {
    const change = (patch: object) =>
      mergeMeasurements(
        [wardrobe],
        { changes: [{ ...NONE, id: "szafa", label: "Szafa ze skosem", ...patch }], removeIds: [] },
        "furniture",
      )[0]!.dimensions!;
    expect(change({ slopeSide: "left" })).toEqual({
      ...wardrobe.dimensions,
      slope: { ...wardrobe.dimensions!.slope, side: "left" },
    });
    // Nowy kąt: ścianka kolankowa zostaje, W max się przelicza.
    expect(change({ slopeAngleDeg: 40 })).toMatchObject({
      heightMm: 2763,
      slope: { lowHeightMm: 1100, input: "angle", angleDeg: 40 },
    });
    // Zmiana głębokości nie rusza skosu.
    expect(change({ depthMm: 550 }).slope).toEqual(wardrobe.dimensions!.slope);
  });

  it("drops an invented angle and marks an unspoken side as assumed", () => {
    const answer = toMeasurementItems(
      {
        items: [
          {
            ...NONE,
            label: "Szafa ze skosem",
            widthMm: 2000,
            slopeLowHeightMm: 1100,
            slopeAngleDeg: 35,
            slopeSide: "left",
          },
        ],
      },
      "furniture",
    );
    const said = (text: string) => dropUnspoken([], answer, text)[0]!.dimensions!.slope;
    expect(said("szafa ze skosem, ścianka kolankowa 1100, szerokość 2000")).toBeUndefined();
    expect(said("ścianka kolankowa 1100, kąt 35 stopni, szerokość 2000")).toMatchObject({
      side: "right",
      sideAssumed: true,
    });
    expect(said("kąt 35 stopni, skos opada w lewo, szerokość 2000, kolankowa 1100")).toMatchObject({
      side: "left",
    });
    // "Opada w prawo" to strona skosu, nie prawa sekcja.
    expect(spokenSide("skos opada w prawo, dodaj półkę")).toBeNull();
    expect(spokenSide("dodaj półkę w prawej sekcji")).toBe("prawa");
  });

  it("describes a slope change in the voice update preview", () => {
    const after = {
      ...wardrobe,
      dimensions: {
        ...wardrobe.dimensions!,
        slope: { ...wardrobe.dimensions!.slope!, side: "left" as const },
      },
    };
    expect(describeChanges([wardrobe], [after]).map((line) => line.text)).toEqual([
      "Skos: opada w prawo, W min 1100 mm → opada w lewo, W min 1100 mm",
    ]);
  });
});

describe("slope in the manual editor", () => {
  afterEach(cleanup);

  it("keeps the slope when other values change", () => {
    const onSave = vi.fn((_item: MeasurementItem) => true);
    render(
      <MeasurementEditor item={wardrobe} furnitureDefault onClose={() => {}} onSave={onSave} />,
    );
    expect(screen.getByText(/α 33,3° · W max 2400 · W min 1100/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Głębokość (mm)"), { target: { value: "550" } });
    fireEvent.click(screen.getByText("Zapisz wymiar"));
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      dimensions: { depthMm: 550, slope: wardrobe.dimensions!.slope },
    });
  });

  it("switches to height + angle and computes the missing height", () => {
    const onSave = vi.fn((_item: MeasurementItem) => true);
    render(<MeasurementEditor item={null} furnitureDefault onClose={() => {}} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText("Element"), { target: { value: "Szafa ze skosem" } });
    expect(screen.getByText(/nazwa wskazuje skos/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Skos"));
    fireEvent.click(screen.getByText("Wysokość + kąt °"));
    fireEvent.change(screen.getByLabelText("Szerokość (mm)"), { target: { value: "2000" } });
    fireEvent.change(screen.getByLabelText("Głębokość (mm)"), { target: { value: "600" } });
    fireEvent.change(screen.getByLabelText(/W min/), { target: { value: "1100" } });
    fireEvent.change(screen.getByLabelText("Kąt skosu (°)"), { target: { value: "35" } });
    fireEvent.click(screen.getByText("Opada w lewo"));
    expect(screen.getByText(/W max 2488/)).toBeTruthy();
    fireEvent.click(screen.getByText("Dodaj"));
    expect(onSave.mock.calls[0]![0]).toMatchObject({
      label: "Szafa ze skosem",
      valueMm: 2488,
      dimensions: {
        heightMm: 2488,
        slope: { lowHeightMm: 1100, side: "left", input: "angle", angleDeg: 35 },
      },
    });
  });
});
