import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { bomSections, buildBom } from "@/lib/bom";
import { detectRuns } from "@/lib/cabinet-run";
import { placeFurniture } from "@/lib/layout-placement";
import { detectPlinths, withSpokenPlinths } from "@/lib/plinth-voice";
import type { MeasurementItem } from "@/lib/measurements";
import { play } from "./scenarios/play";

afterEach(cleanup);

const COMMAND = "Na ścianie A dodaj cokół na całą szerokość szafek dolnych o wysokości 100 mm.";

describe("plinth command", () => {
  it("is a plinth under the wall's cabinets, not a run of new cabinets", () => {
    expect(detectPlinths(COMMAND)).toEqual([{ wallId: "A", heightMm: 100 }]);
    expect(detectRuns(COMMAND)).toEqual([]);
  });

  it("reads centimetres, a bare number and the default height", () => {
    expect(detectPlinths("Cokół 12 cm pod wszystkimi szafkami.")).toEqual([
      { wallId: null, heightMm: 120 },
    ]);
    expect(detectPlinths("Na ścianie B cokół 80.")).toEqual([{ wallId: "B", heightMm: 80 }]);
    expect(detectPlinths("Dodaj cokół na ścianie C.")).toEqual([{ wallId: "C", heightMm: 100 }]);
  });

  it("ignores one cabinet's own plinth ('szafka z cokołem 100')", () => {
    expect(detectPlinths("Szafka dolna 600 z cokołem 100.")).toEqual([]);
  });

  it("sets the plinth on floor cabinets and columns of that wall only and drops a 'Cokół' item", () => {
    const at = (id: string, label: string, h: number, wallId: string): MeasurementItem => ({
      id,
      label,
      valueMm: h,
      dimensions: { heightMm: h, widthMm: 600, depthMm: 560 },
      placement: { wallId, alongMm: null },
    });
    const { items, message } = withSpokenPlinths(
      [
        at("a", "Słupek", 2100, "A"),
        at("b", "Szafka dolna", 820, "A"),
        at("c", "Szafka wisząca", 720, "A"),
        at("d", "Szafka dolna", 820, "B"),
        at("e", "Cokół", 100, "A"),
      ],
      COMMAND,
    );
    expect(items.map((item) => [item.id, item.interior?.plinthMm ?? null])).toEqual([
      ["a", 100],
      ["b", 100],
      ["c", null],
      ["d", null],
    ]);
    expect(message).toBe("Cokół 100 mm pod szafkami na ścianie A: 2 szt., razem 1200 mm.");
  });
});

describe("room outline", () => {
  it("a cabinet that does not fit is not drawn past the wall end: it is listed and flagged", () => {
    const played = play({
      title: "Za długa",
      source: "simulated",
      text: "Aneks przy jednej ścianie, ściana A 2000. Szafka dolna 800, szafka dolna 800, szafka dolna 800.",
      items: [
        ["Szafka dolna", 820, 800, 560],
        ["Szafka dolna", 820, 800, 560],
        ["Szafka dolna", 820, 800, 560],
      ],
      patch: {
        shape: "line",
        walls: [{ id: "A", lengthMm: 2000 }],
        placements: [
          { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
          { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
          { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
        ],
      },
    });
    const placement = placeFurniture(played.project, played.project.layout!);
    expect(placement.placed.map((unit) => unit.alongMm)).toEqual([0, 800]);
    expect(placement.overflow.map((unit) => unit.alongMm)).toEqual([1600]);
    expect(placement.unassigned).toHaveLength(1);
    expect(placement.counters.every((piece) => piece.toMm <= 2000)).toBe(true);
    const flag = played.flags.find((item) => item.title === "Zabudowa dłuższa niż ściana A")!;
    expect(flag.description).toContain("kończyłaby się na 2400 mm");
    expect(played.todo.some((text) => text.startsWith("Nie mieści się na ścianie A"))).toBe(true);
    // Mebel bez miejsca jest dalej w zestawieniu materiałów.
    expect(buildBom(played.project).hardware.legs).toBe(12);
  });
});

describe("plinth in the bill of materials", () => {
  it("is a plinth strip per wall: 'Cokół · ściana A · 100 × 2800 mm'", () => {
    const played = play({
      title: "Cokół",
      source: "simulated",
      text: "Aneks przy jednej ścianie, ściana A 2800. Słupek 600, szafka dolna 800, zmywarka 600, szafka pod zlew 800. Pod wszystkimi szafkami cokół 100.",
      items: [
        ["Słupek", 2100, 600, 560],
        ["Szafka dolna", 820, 800, 560],
        ["Zmywarka", 820, 600, 560],
        ["Szafka pod zlew", 820, 800, 560],
      ],
      patch: {
        shape: "line",
        walls: [{ id: "A", lengthMm: 2800 }],
        placements: ["Słupek", "Szafka dolna", "Zmywarka", "Szafka pod zlew"].map((label) => ({
          label,
          wallId: "A",
          alongMm: null,
          side: null,
        })),
      },
    });
    const bom = buildBom(played.project);
    expect(bom.plinths).toEqual([{ wallId: "A", heightMm: 100, lengthMm: 2800 }]);
    const lines = bomSections(bom).flatMap((section) => section.lines);
    expect(lines).toContain("Cokół · ściana A · 100 × 2800 mm");
  });
});
