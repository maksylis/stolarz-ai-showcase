import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CabinetPartRows } from "@/components/furniture/CabinetPartRows";
import { FurniturePlan } from "@/components/furniture/FurniturePlan";
import { mergeMeasurements } from "@/lib/ai-measurements";
import { getCabinetParts } from "@/lib/cabinet-parts";
import { getCabinetUnits, getDrawerGroups, getFronts } from "@/lib/furniture";
import {
  createMeasurementProject,
  normalizeInterior,
  type CabinetInterior,
  type MeasurementItem,
} from "@/lib/measurements";

const interior: CabinetInterior = {
  plinthMm: 100,
  columns: [
    {
      widthMm: null,
      shelves: 3,
      rods: 0,
      drawers: 2,
      shelvesLayout: "from_top",
      shelvesSpacingMm: 250,
      shelvesSizes: ["a", "b", "c"],
      shelvesHeights: [null, 1100, null],
    },
  ],
  details: [{ name: "Fronty", column: null, count: 2, size: "2280 × 446" }],
};

function item(value: CabinetInterior = interior): MeasurementItem {
  return {
    id: "szafa",
    label: "Szafa",
    valueMm: 2400,
    dimensions: { heightMm: 2400, widthMm: 1000, depthMm: 600 },
    interior: value,
  };
}

function unitOf(value: CabinetInterior = interior) {
  const project = createMeasurementProject("Meble", "Test", "t", "furniture");
  project.measurements = [item(value)];
  return getCabinetUnits(project)[0]!;
}

function open(label: RegExp) {
  const onChange = vi.fn((_interior: CabinetInterior) => true);
  render(<CabinetPartRows unit={unitOf()} onChange={onChange} onRestore={() => {}} />);
  fireEvent.click(screen.getByLabelText(label));
  const type = (field: string, value: string) =>
    fireEvent.change(screen.getByLabelText(field), { target: { value } });
  const save = () => {
    fireEvent.click(screen.getByText("Zapisz"));
    return onChange.mock.calls[0]![0];
  };
  return { type, save };
}

describe("piece cards", () => {
  afterEach(cleanup);

  it("removes exactly the chosen shelf and adds a new one", () => {
    const { save } = open(/^Edytuj Półki/);
    expect(document.querySelectorAll("[data-piece]")).toHaveLength(3);
    expect(document.getElementById("part-value")).toBeNull();
    expect(screen.getByText("1100 mm od podłogi")).toBeTruthy();
    expect(screen.getByLabelText("Wszystkie sztuki: wymiar płyty")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Usuń sztukę 1"));
    fireEvent.click(screen.getByText("Dodaj kolejną sztukę"));
    expect(save().columns[0]).toMatchObject({
      shelves: 3,
      shelvesSizes: ["b", "c", ""],
      shelvesHeights: [1100, null, null],
    });
  });

  it("sets individual and common drawer heights with a live caption", () => {
    const { type, save } = open(/^Edytuj Szuflady/);
    type("Sztuka 1: wysokość modułu w świetle (mm)", "150");
    expect(screen.getByText("w świetle: 150 mm")).toBeTruthy();
    type("Wszystkie sztuki: wymiar", "873 × 500");
    const saved = save();
    expect(saved.columns[0]?.drawersHeights).toEqual([150, null]);
    expect(saved.columns[0]?.drawersSizes).toEqual(["873 × 500", "873 × 500"]);

    const unit = unitOf(normalizeInterior(saved)!);
    expect(getDrawerGroups(unit)[0]).toMatchObject({ heightText: "150/200", note: "część auto" });
    expect(
      getFronts(unit)
        .filter((f) => f.type === "drawer")
        .map((f) => f.heightMm),
    ).toEqual([168, 200]);
  });

  it("keeps separate front sizes, also after a voice update that does not change them", () => {
    const { type, save } = open(/^Edytuj Fronty/);
    type("Sztuka 2: wymiar frontu", "2280 × 500");
    const saved = save();
    expect(saved.details?.[0]).toMatchObject({
      count: 2,
      size: "",
      sizes: ["2280 × 446", "2280 × 500"],
    });
    const merged = mergeMeasurements(
      [item(saved)],
      {
        changes: [
          {
            id: "szafa",
            interior: {
              plinthMm: 100,
              columns: null,
              details: [{ name: "Fronty", column: null, count: 2, size: null }],
            },
          },
        ],
      },
      "furniture",
    );
    expect(merged[0]?.interior?.details?.[0]?.sizes).toEqual(saved.details?.[0]?.sizes);
  });

  it("shortens the table text, keeps details for the PDF and marks manual heights in 2D", () => {
    const shelves = getCabinetParts(unitOf()).find((part) => part.kind === "shelves")!;
    expect(shelves.value).toBe("3 szt. (od góry co 250 mm) · H 1100 · różne wymiary");
    expect(shelves.lines).toEqual(["Sztuka 1: a", "Sztuka 2: H 1100 · b", "Sztuka 3: c"]);

    const { container } = render(<FurniturePlan units={[unitOf()]} />);
    const marks = container.querySelectorAll('[data-label="floor-height"]');
    expect([...marks].map((mark) => mark.textContent)).toEqual(["H 1100"]);
    expect(container.querySelectorAll('[data-label="clearance"]').length).toBeGreaterThan(1);
  });

  it("meble bez przypisania mają numer z listy mebli (04), nie kolejny w wycinku (01)", () => {
    const unit = unitOf();
    const texts = (numbers?: Map<string, string>) =>
      [
        ...render(<FurniturePlan units={[unit]} numbers={numbers} />).container.querySelectorAll(
          "text",
        ),
      ].map((text) => text.textContent);
    expect(texts(new Map([[unit.id, "04"]]))).toContain("04");
    expect(texts(new Map([[unit.id, "04"]]))).not.toContain("01");
    expect(texts()).toContain("01");
  });
});
