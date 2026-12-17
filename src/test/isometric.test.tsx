import { describe, expect, it } from "vitest";
import { getCabinetUnits } from "@/lib/furniture";
import { getIsometricShapes, ISO_VIEW, type IsoShape } from "@/lib/isometric";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";
import { buildPdf } from "@/lib/pdf";
import { dropUnspoken } from "@/lib/spoken-guard";

const column = { widthMm: null, shelves: 0, rods: 0, drawers: 0 };

function item(columns = [{ ...column, shelves: 2, rods: 1, drawers: 2 }]): MeasurementItem {
  return {
    id: "szafa",
    label: "Szafa",
    valueMm: 2400,
    dimensions: { heightMm: 2400, widthMm: 1800, depthMm: 600 },
    interior: { plinthMm: 100, columns },
  };
}

function shapesFor(items: MeasurementItem[]) {
  const project = createMeasurementProject("Meble", "Test", "t", "furniture");
  project.measurements = items;
  return getIsometricShapes(getCabinetUnits(project));
}

const texts = (shapes: IsoShape[]) =>
  shapes.flatMap((shape) => (shape.type === "text" ? [shape.text] : []));

describe("isometric sketch", () => {
  it("labels outer dimensions and the plinth, and stays inside the view", () => {
    const shapes = shapesFor([item()]);
    expect(texts(shapes)).toEqual(["S 1800 mm", "G 600 mm", "W 2400 mm", "Cokół 100 mm"]);
    const points = shapes.flatMap((shape) =>
      shape.type === "polygon"
        ? shape.points
        : shape.type === "line"
          ? [shape.from, shape.to]
          : [shape.at],
    );
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(ISO_VIEW.width);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(ISO_VIEW.height);
    }
    // Półprzezroczysty bok i wieniec, żeby było widać wnętrze.
    expect(shapes.some((shape) => shape.type === "polygon" && shape.opacity < 0.5)).toBe(true);
  });

  it("draws only the equipment of the cabinet", () => {
    const count = (shapes: IsoShape[]) => shapes.filter((s) => s.type === "polygon").length;
    const bare = count(shapesFor([item([column])]));
    // Dwie półki i dwie szuflady to po trzy ściany każda.
    expect(count(shapesFor([item()])) - bare).toBe(12);
  });

  it("writes the drawing into the PDF as vectors with Polish characters", () => {
    const page = {
      jpeg: new Uint8Array([255, 216, 255, 217]),
      width: 1240,
      height: 1754,
      vectors: [{ shapes: shapesFor([item()]), x: 80, y: 100, scale: 2 }],
    };
    const text = new TextDecoder("latin1").decode(buildPdf([page]));
    expect(text).toContain("/BaseFont /Helvetica-Bold");
    expect(text).toContain("/Differences [129 /lslash]");
    expect(text).toContain("/ca 0.22");
    // "Cokół": ó = \363, ł = \201.
    expect(text).toContain("\\103\\157\\153\\363\\201");
    const xref = Number(text.match(/startxref\n(\d+)/)![1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
  });

  it("does not let a change land in a section that was not mentioned", () => {
    const old = item([column, column]);
    const wrong = item([{ ...column, rods: 1, rodsHeights: [1900] } as typeof column, column]);
    const said = "drążek w prawej sekcji na wysokości 1900";
    // Obie sekcje były puste: zmiana trafia na wymienioną stronę.
    expect(dropUnspoken([old], [wrong], said)[0]?.interior?.columns).toEqual([
      column,
      { ...column, rods: 1, rodsHeights: [1900] },
    ]);
    // Różny stan sekcji: pomylona zmiana jest odrzucana.
    const uneven = item([
      { ...column, shelves: 1 },
      { ...column, rods: 2 },
    ]);
    const mistake = item([
      { ...column, shelves: 1, rods: 1 },
      { ...column, rods: 2 },
    ]);
    expect(dropUnspoken([uneven], [mistake], said)[0]?.interior?.columns).toEqual(
      uneven.interior!.columns,
    );
    const right = item([column, { ...column, rods: 1 }]);
    expect(dropUnspoken([old], [right], said)[0]?.interior?.columns[1]?.rods).toBe(1);
    expect(dropUnspoken([old], [wrong], "sprawdź drążek 1900")[0]?.interior?.columns[0]?.rods).toBe(
      1,
    );
  });
});

describe("isometric sketch of a wall row in the report", () => {
  it("measures the cabinets, not the distance from the corner", async () => {
    const { resolveRecording } = await import("@/lib/voice-recording");
    const { placeFurniture, wallRowUnits } = await import("@/lib/layout-placement");
    const recording = (await import("./recordings/lazienka-umywalka-2.json"))
      .default as never as Parameters<typeof resolveRecording>[0] & {
      before: Parameters<typeof resolveRecording>[0]["current"];
    };
    const outcome = resolveRecording({
      ...recording,
      current: recording.before,
      latest: recording.before,
    });
    if (outcome.kind !== "save") throw new Error(outcome.kind);
    const placement = placeFurniture(outcome.project, outcome.project.layout!);
    expect(placement.placed[0]!.alongMm).toBe(600);
    const shapes = getIsometricShapes(wallRowUnits(placement, "A"));
    expect(texts(shapes)).toEqual(expect.arrayContaining(["S 800 mm", "G 450 mm", "W 650 mm"]));
    // Linia wymiaru wysokości stoi przy szafce: wszystkie kształty w kadrze.
    for (const shape of shapes) {
      const points =
        shape.type === "polygon"
          ? shape.points
          : shape.type === "line"
            ? [shape.from, shape.to]
            : [shape.at];
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(ISO_VIEW.width);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(ISO_VIEW.height);
      }
    }
  });
});
