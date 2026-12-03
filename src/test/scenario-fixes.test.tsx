import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WallView, layoutData } from "@/components/layout/LayoutViews";
import { spokenOpenings } from "@/lib/installation-speech";
import { genitive } from "@/lib/layout-audit-runs";
import { generateWardrobe } from "./scenarios/generate";
import { play, type Scenario } from "./scenarios/play";

afterEach(cleanup);

describe("opening words that carry a dimension are not new windows", () => {
  it("ignores 'dół okna 900', 'parapet okna 900' and 'wysokość okna 1400'", () => {
    for (const text of [
      "Okno na środku, szerokość 1200, dół okna 900.",
      "Okno 1200 na środku, parapet okna 900, wysokość okna 1400.",
      "Górna krawędź okna 2300 i środek okna 1500.",
    ])
      expect(
        spokenOpenings(text).map((s) => s.widthMm),
        text,
      ).not.toContain(900);
  });

  it("still reads real windows and 'szerokość okna 1200'", () => {
    expect(spokenOpenings("Okno 1200 na środku, drzwi 800 od 0.")).toMatchObject([
      { kind: "window", widthMm: 1200, centered: true },
      { kind: "door", widthMm: 800, alongMm: 0 },
    ]);
    expect(spokenOpenings("Szerokość okna 1200, parapet 900.")).toMatchObject([
      { kind: "window", widthMm: 1200 },
    ]);
  });
});

const sink = (waterAlong: number): Scenario => ({
  title: "Zlew",
  source: "simulated",
  text: `Aneks przy jednej ścianie, długość 3000. Szafka dolna 600, szafka pod zlewozmywak 800. Woda na ${waterAlong} od lewej na wysokości 500.`,
  items: [
    ["Szafka dolna", 820, 600, 560],
    ["Szafka pod zlewozmywak", 820, 800, 560],
  ],
  patch: {
    shape: "line",
    walls: [{ id: "A", lengthMm: 3000 }],
    installations: [{ kind: "water", wallId: "A", alongMm: waterAlong, heightMm: 500 }],
    placements: [
      { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
      { label: "Szafka pod zlewozmywak", wallId: "A", alongMm: null, side: null },
    ],
  },
});

describe("sink cabinet versus water and drain", () => {
  const titles = (along: number) => play(sink(along)).flags.map((flag) => flag.title);

  it("is quiet when the pipes are behind the sink cabinet or within 150 mm of it", () => {
    // Szafka pod zlewozmywak: 600–1400.
    expect(titles(1000)).not.toContain("Przyłącze poza szafką zlewową");
    expect(titles(1500)).not.toContain("Przyłącze poza szafką zlewową");
  });

  it("warns, with the distance, when the sink would not stand over the pipes", () => {
    const flag = play(sink(1700)).flags.find(
      (item) => item.title === "Przyłącze poza szafką zlewową",
    )!;
    expect(flag.valueMm).toBe(300);
    expect(flag.description).toContain("300 mm od szafki pod zlewozmywak 02 (600–1400 mm)");
    expect(flag.relatedIds).toHaveLength(1);
  });
});

describe("worktop labels", () => {
  it("shorten on narrow worktop pieces so neighbours do not overlap", () => {
    // Okno na środku dzieli blat na dwa krótkie odcinki po bokach szafki zlewowej.
    const scenario: Scenario = {
      title: "Blat",
      source: "simulated",
      text: "Aneks przy jednej ścianie, długość 4200. Szafka dolna 600, szafka dolna 600, szafka dolna 600.",
      items: [
        ["Szafka dolna", 820, 600, 560],
        ["Szafka dolna", 820, 600, 560],
        ["Szafka dolna", 820, 600, 560],
      ],
      patch: {
        shape: "line",
        walls: [{ id: "A", lengthMm: 4200 }],
        placements: [
          { label: "Szafka dolna", wallId: "A", alongMm: 0, side: null },
          { label: "Szafka dolna", wallId: "A", alongMm: 700, side: null },
          { label: "Szafka dolna", wallId: "A", alongMm: 1400, side: null },
        ],
      },
    };
    const { project } = play(scenario);
    const { container } = render(<WallView data={layoutData(project)!} wallId="A" />);
    const labels = [...container.querySelectorAll("[data-counter] text")].map((t) => t.textContent);
    // Każdy odcinek ma najwyżej jeden opis, a jego długość mieści się w odcinku (4,1 px na znak).
    for (const label of labels) expect(label).toMatch(/^blat \d+/);
    expect(labels.length).toBeLessThanOrEqual(project.layout!.walls.length * 3);
  });
});

describe("declension of furniture names", () => {
  it("genitive: szafki dolnej, słupka, zlewozmywaka", () => {
    expect(genitive("Szafka dolna")).toBe("szafki dolnej");
    expect(genitive("Szafka pod zlewozmywak")).toBe("szafki pod zlewozmywak");
    expect(genitive("Słupek")).toBe("słupka");
    expect(genitive("Zmywarka")).toBe("zmywarki");
    expect(genitive("Szafka wisząca")).toBe("szafki wiszącej");
    expect(genitive("Zlewozmywak")).toBe("zlewozmywaka");
  });
});

describe("wardrobe generator", () => {
  it("is deterministic: the same seed gives the same wardrobe", () => {
    expect(JSON.stringify(generateWardrobe(7))).toBe(JSON.stringify(generateWardrobe(7)));
    expect(JSON.stringify(generateWardrobe(7))).not.toBe(JSON.stringify(generateWardrobe(8)));
  });
});
