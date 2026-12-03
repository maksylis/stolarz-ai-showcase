import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RedFlagsDrawer } from "@/components/ResultModals";
import { toMeasurementItems } from "@/lib/ai-measurements";
import { cabinetMm, fixCabinetCentimetres, fromSpokenCm } from "@/lib/centimetres";
import { createLayout } from "@/lib/layout";
import { missingDimensions } from "@/lib/layout-checklist";
import { placeFurniture } from "@/lib/layout-placement";
import { applyLayoutPatch, guardLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import { analyzeRedFlags, type MeasurementItem } from "@/lib/measurements";

const item = (
  id: string,
  label: string,
  heightMm: number,
  widthMm: number,
  depthMm: number,
  wallId = "A",
): MeasurementItem => ({
  id,
  label,
  valueMm: heightMm,
  dimensions: { heightMm, widthMm, depthMm },
  placement: { wallId, alongMm: null },
});

const layout = createLayout("L", [3600, 2400]);

describe("centimetres in dictated cabinet dimensions", () => {
  it("turns small cabinet values into millimetres", () => {
    expect(cabinetMm(72, "szafka wisząca wysokości 72")).toBe(720);
    expect(cabinetMm(72, "wysokość 72 centymetry")).toBe(720);
    expect(cabinetMm(200, "szafa 200 cm")).toBe(2000);
    expect(cabinetMm(720, "wysokość 72 centymetry")).toBe(720);
    expect(cabinetMm(100, "szerokość 100 mm")).toBe(100);
    expect(fromSpokenCm(4, "parapet wysunięty 4 cm")).toBe(40);
    expect(fromSpokenCm(40, "parapet wysunięty 40 mm")).toBe(40);
  });

  it("fixes what the model left in centimetres, but not saved values", () => {
    const text = "Szafka wisząca 72 na 60 centymetrów";
    const parsed = toMeasurementItems(
      { items: [{ label: "Szafka wisząca", heightMm: 72, widthMm: 60, depthMm: null }] },
      "furniture",
    );
    const [upper] = fixCabinetCentimetres([], parsed, text);
    // Bez podanej głębokości szafka wisząca ma 320 mm.
    expect(upper!.dimensions).toEqual({ heightMm: 720, widthMm: 600, depthMm: 320 });
    expect(upper!.valueMm).toBe(720);
    expect(upper!.assumedDepth).toBe(true);

    const saved = [item("x", "Szafka cargo", 820, 100, 560)];
    expect(fixCabinetCentimetres(saved, saved, "dodaj półkę")).toEqual(saved);
  });

  it("applies the same rule to cabinets dictated with the layout", () => {
    const text = "Szafka wisząca na ścianie A, wysokości 72";
    const guarded = guardLayoutPatch(
      toLayoutPatch({
        placements: [
          { label: "szafka wisząca", wallId: "A", alongMm: null, side: null, heightMm: 72 },
        ],
      }),
      text,
    );
    const { measurements } = applyLayoutPatch(layout, guarded, []);
    expect(measurements[0]!.dimensions).toEqual({ heightMm: 720, widthMm: 600, depthMm: 320 });
  });
});

describe("hanging height of wall cabinets", () => {
  const top = (items: MeasurementItem[]) =>
    placeFurniture({ measurements: items }, layout).placed.find((unit) => unit.level === "upper")!
      .topMm;
  const upper = item("u", "Szafka wisząca", 720, 600, 320);

  it("lines the top up with the tallest column on the same wall", () => {
    const fridge = item("l", "Słupek na lodówkę", 2200, 600, 560);
    const oven = item("p", "Słupek piekarnikowy", 2150, 600, 560);
    expect(top([upper, fridge, oven])).toBe(2200);
  });

  it("hangs at 1400 mm without a column, also when the column is on another wall", () => {
    expect(top([upper])).toBe(1400 + 720);
    expect(top([upper, item("l", "Słupek", 2300, 600, 560, "B")])).toBe(2120);
    // Szafa to nie słupek kuchenny.
    expect(top([upper, item("s", "Szafa", 2500, 600, 600)])).toBe(2120);
  });
});

describe("countertop along a run of base cabinets", () => {
  it("covers the drawer cabinet, the dishwasher and the sink cabinet", () => {
    const run = [
      item("a", "Szafka z szufladami", 820, 600, 560),
      item("b", "Zmywarka", 820, 600, 560),
      item("c", "Szafka pod zlewozmywak", 820, 800, 560),
      item("d", "Szafka", 820, 400, 560),
    ];
    const { counters } = placeFurniture({ measurements: run }, layout);
    expect(counters.map((piece) => [piece.fromMm, piece.toMm])).toEqual([[0, 2400]]);
  });

  it("gives no countertop to plain cabinets without a kitchen unit among them", () => {
    const plain = [item("a", "Szafka", 820, 600, 450), item("b", "Komoda", 900, 800, 450)];
    expect(placeFurniture({ measurements: plain }, layout).counters).toEqual([]);
  });
});

describe("audit without duplicated missing dimensions", () => {
  afterEach(cleanup);
  const items = [
    { ...item("z", "Zlewozmywak", 820, 800, 560), assumedDepth: true, assumedSize: true },
    { ...item("m", "Zmywarka", 820, 600, 560), assumedDepth: true },
  ];

  it("keeps them only on the list to measure", () => {
    expect(analyzeRedFlags(items, layout).filter((f) => /domyśln/i.test(f.title))).toEqual([]);
    const toMeasure = missingDimensions({ measurements: items, layout });
    expect(toMeasure.filter((entry) => entry.text.startsWith("Głębokość"))).toHaveLength(2);

    render(
      <RedFlagsDrawer
        open
        onOpenChange={() => {}}
        warnings={[]}
        projectName="Kuchnia"
        checklist={toMeasure}
      />,
    );
    expect(screen.getByText(/Przed cięciem uzupełnij/)).toBeTruthy();
  });
});
