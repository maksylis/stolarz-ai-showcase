import { describe, expect, it } from "vitest";
import type { InteriorColumn, MeasurementItem } from "@/lib/measurements";
import { dropUnspoken } from "@/lib/spoken-guard";

const empty: InteriorColumn = { widthMm: null, shelves: 0, rods: 0, drawers: 0 };

function item(column: Partial<InteriorColumn>): MeasurementItem {
  return {
    id: "szafa",
    label: "Szafa",
    valueMm: 2400,
    dimensions: { heightMm: 2400, widthMm: 1000, depthMm: 600 },
    interior: { plinthMm: null, columns: [{ ...empty, ...column }] },
  };
}

const column = (items: MeasurementItem[]) => items[0]!.interior!.columns[0];

describe("guard against invented values", () => {
  it("drops the rod and height observed in the live test", () => {
    const answer = item({
      shelves: 3,
      rods: 1,
      shelvesLayout: "from_top",
      shelvesSpacingMm: 300,
      shelvesHeights: [1500, null, null],
    });
    expect(column(dropUnspoken([item({})], [answer], "trzy półki od góry co 300"))).toEqual({
      ...empty,
      shelves: 3,
      shelvesLayout: "from_top",
      shelvesSpacingMm: 300,
    });
  });

  it("keeps spoken values, stored values and centimetres", () => {
    const old = item({ shelves: 2, rods: 1, shelvesHeights: [500, null] });
    const answer = item({ shelves: 2, rods: 1, shelvesHeights: [500, 1800] });
    expect(column(dropUnspoken([old], [answer], "druga na wysokości 180 cm"))).toEqual(
      column([answer]),
    );
    const rod = item({ rods: 1 });
    expect(column(dropUnspoken([item({})], [rod], "dodaj drążek"))?.rods).toBe(1);
  });
});

describe("a bare carcass stays bare", () => {
  const answer = (interior: MeasurementItem["interior"]): MeasurementItem => ({
    ...item({}),
    interior: interior!,
  });
  const invented = {
    plinthMm: 100,
    columns: [
      { ...empty, shelves: 3 },
      { ...empty, rods: 1, drawers: 2 },
    ],
  };

  it("drops equipment invented for dimensions alone", () => {
    const [bare] = dropUnspoken(
      [],
      [answer(invented)],
      "Szafa ze skosem, 2400 na 1100, szerokość 2000",
    );
    expect(bare).not.toHaveProperty("interior");
    expect(bare?.dimensions).toEqual(item({}).dimensions);
  });

  it("keeps what was actually said", () => {
    const [shelves] = dropUnspoken([], [answer(invented)], "szafa 2400 na 1000, trzy półki");
    expect(shelves?.interior).toEqual({
      plinthMm: null,
      columns: [{ ...empty, shelves: 3 }],
    });
    const [sections] = dropUnspoken(
      [],
      [answer({ plinthMm: 100, columns: [empty, empty] })],
      "szafa, dwie sekcje, cokół 100",
    );
    expect(sections?.interior).toEqual({ plinthMm: 100, columns: [empty, empty] });
    const [all] = dropUnspoken(
      [],
      [answer(invented)],
      "cokół 100, w lewej sekcji półki, w prawej drążek i dwie szuflady",
    );
    expect(all?.interior).toEqual(invented);
  });
});
