import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildBom } from "@/lib/bom";
import { splitRun } from "@/lib/cabinet-run";
import { getFronts } from "@/lib/furniture";
import { placeFurniture } from "@/lib/layout-placement";
import { reconcileInstallations, spokenInstallations } from "@/lib/installation-speech";
import { installationName } from "@/lib/layout-items";
import { guardLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import { play, type Scenario } from "./scenarios/play";

afterEach(cleanup);

describe("installation wall comes from the words after the point", () => {
  it("'woda na ścianie A …, włącznik na ścianie B' puts the switch on B", () => {
    const said = spokenInstallations(
      "Na ścianie A woda na 1500 od lewej na wysokości 550, włącznik na ścianie B na 300 od lewej na wysokości 1100.",
    );
    expect(said.map((s) => [s.kind, s.wallId, s.alongMm, s.heightMm])).toEqual([
      ["water", "A", 1500, 550],
      ["switch", "B", 300, 1100],
    ]);
  });

  it("without its own wall a point keeps the last wall named before it", () => {
    const [said] = spokenInstallations("Ściana B, gniazdko na 400 od lewej na wysokości 1100.");
    expect(said!.wallId).toBe("B");
  });
});

describe("gas riser", () => {
  it("'pion gazowy' stays a gas riser, named so in the audit", () => {
    const [said] = spokenInstallations("W rogu ściany A pion gazowy na 150 od lewej.");
    expect(said).toMatchObject({ kind: "riser", gas: true, alongMm: 150 });
    const [item] = reconcileInstallations(
      [{ kind: "riser", wallId: "A", alongMm: 150, heightMm: null }],
      "W rogu ściany A pion gazowy na 150 od lewej.",
    );
    expect(item!["gas"]).toBe(true);
    expect(installationName({ kind: "riser", gas: true } as never)).toBe("Pion gazowy");
    expect(installationName({ kind: "riser" } as never)).toBe("Pion");
  });

  it("a plain 'pion' and 'pion ściany' are not gas", () => {
    expect(spokenInstallations("Pion kanalizacyjny na 200 od lewej.")[0]).toMatchObject({
      kind: "riser",
      gas: false,
    });
    expect(spokenInstallations("Pion ściany krzywy o 5 mm.")).toEqual([]);
  });
});

describe("radiator dimensions after commas", () => {
  const text = "Pod oknem grzejnik na 400 od lewej, szerokość 1000, wysokość 600.";

  it("belong to the radiator, not to the hanging height", () => {
    expect(spokenInstallations(text)[0]).toMatchObject({
      kind: "radiator",
      alongMm: 400,
      heightMm: null,
      widthWordMm: 1000,
      heightWordMm: 600,
    });
    const [item] = reconcileInstallations(
      [{ kind: "radiator", wallId: "B", alongMm: 400, heightMm: 600, widthMm: 1000 }],
      text,
    );
    expect(item).toMatchObject({ widthMm: 1000, sizeHeightMm: 600, heightMm: null });
  });
});

describe("'kuchnia prosta' with wall B named", () => {
  it("keeps wall B instead of collapsing to one wall", () => {
    const patch = guardLayoutPatch(
      toLayoutPatch({
        shape: "line",
        walls: [
          { id: "A", lengthMm: 3400 },
          { id: "B", lengthMm: 2400 },
        ],
      }),
      "Kuchnia prosta, ściana A 3400, ściana B 2400. Na ścianie B okno 1200 i grzejnik.",
    );
    expect(patch.shape).toBeNull();
    expect(patch.walls?.map((w) => w.id)).toEqual(["A", "B"]);
  });

  it("a real one-wall kitchen keeps its shape", () => {
    const patch = guardLayoutPatch(
      toLayoutPatch({ shape: "line", walls: [{ id: "A", lengthMm: 3400 }] }),
      "Kuchnia prosta, ściana A 3400.",
    );
    expect(patch.shape).toBe("line");
  });
});

describe("upper run widths are rounded", () => {
  const upper = { min: 400, max: 600, ideal: 600 };
  it("wall cabinets: 1400 → 2 × 700 (not 467/467/466), 2200 → 4 × 550", () => {
    expect(splitRun(1400, null, true, upper)).toEqual([700, 700]);
    expect(splitRun(2200, null, true, upper)).toEqual([550, 550, 550, 550]);
  });
  it("floor cabinets never stretch to 1100", () => {
    expect(Math.max(...splitRun(2200, null, true))).toBeLessThanOrEqual(1000);
    expect(splitRun(2400, null, true)).toEqual([800, 800, 800]);
  });
});

const kitchen = (
  text: string,
  items: NonNullable<Scenario["items"]>,
  placements: Array<{ label: string; wallId: string; alongMm: number | null }>,
  lengthA: number,
): Scenario => ({
  title: "Kuchnia",
  source: "simulated",
  text,
  items,
  patch: {
    shape: "L",
    walls: [
      { id: "A", lengthMm: lengthA },
      { id: "B", lengthMm: 2500 },
    ],
    placements: placements.map((p) => ({ ...p, side: null })),
  },
});

describe("corner cabinets", () => {
  it("an L corner 900 × 900 gets an arm on the next wall and no false collision", () => {
    const played = play(
      kitchen(
        "Kuchnia w L, ściana A 1500, ściana B 2500. Szafka dolna 600, szafka narożna 900 na 900, szafka dolna 600.",
        [
          ["Szafka dolna", 820, 600, 560],
          ["Szafka narożna", 820, 900, 900],
          ["Szafka dolna", 820, 600, 560],
        ],
        [
          { label: "Szafka dolna", wallId: "A", alongMm: null },
          { label: "Szafka narożna", wallId: "A", alongMm: null },
          { label: "Szafka dolna", wallId: "B", alongMm: null },
        ],
        1500,
      ),
    );
    const titles = played.flags.map((f) => f.title);
    expect(titles.filter((t) => /naro[żz]n|Front szafki/iu.test(t))).toEqual([]);
    expect(played.placed["A:floor"]!.at(-1)).toEqual(["Szafka narożna", 600, 900, 820]);
    const onB = played.placed["B:floor"]!;
    // Ramię narożnika na ścianie B zaczyna się za szafkami ściany A (głębokość 560 + front).
    expect(onB[0]).toEqual(["Szafka narożna", 578, 322, 820]);
    expect(onB[1]![1]).toBe(900);
  });

  it("a blind corner too narrow for its door raises 'Front szafki ślepej zasłonięty'", () => {
    const played = play(
      kitchen(
        "Kuchnia w L, ściana A 1300, ściana B 2500. Szafka dolna 600, szafka narożna ślepa 700, szafka dolna 600.",
        [
          ["Szafka dolna", 820, 600, 560],
          ["Szafka narożna ślepa", 820, 700, 560],
          ["Szafka dolna", 820, 600, 560],
        ],
        [
          { label: "Szafka dolna", wallId: "A", alongMm: null },
          { label: "Szafka narożna ślepa", wallId: "A", alongMm: null },
          { label: "Szafka dolna", wallId: "B", alongMm: null },
        ],
        1300,
      ),
    );
    const titles = played.flags.map((f) => f.title);
    expect(titles).toContain("Front szafki ślepej zasłonięty");
    expect(titles).not.toContain("Front szafki się nie otworzy");
  });
});

describe("riser in the corner of a full wall", () => {
  it("keeps the run inside the wall and reports the collision instead", () => {
    const played = play({
      title: "Pion",
      source: "simulated",
      text: "Kuchnia prosta, ściana A 2000. Pion gazowy w rogu na 150 od lewej. Słupek 600, szafka dolna 700, szafka dolna 700.",
      items: [
        ["Słupek", 2100, 600, 560],
        ["Szafka dolna", 820, 700, 560],
        ["Szafka dolna", 820, 700, 560],
      ],
      patch: {
        shape: "line",
        walls: [{ id: "A", lengthMm: 2000 }],
        installations: [{ kind: "riser", wallId: "A", alongMm: 150, heightMm: null }],
        placements: [
          { label: "Słupek", wallId: "A", alongMm: null, side: null },
          { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
          { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
        ],
      },
    });
    const titles = played.flags.map((f) => f.title);
    expect(played.placed["A:floor"]!.map(([, along]) => along)).toEqual([0, 600, 1300]);
    expect(titles).toContain("Pion gazowy koliduje z korpusem");
    expect(titles).not.toContain("Zabudowa dłuższa niż ściana A");
  });
});

describe("blind corner front", () => {
  const blindKitchen = (withNeighbour: boolean) =>
    play(
      kitchen(
        "Kuchnia w L, ściana A 1700, ściana B 2500. Szafka dolna 600, szafka narożna ślepa 1050.",
        [
          ["Szafka dolna", 820, 600, 560],
          ["Szafka narożna ślepa", 820, 1050, 560],
          ...(withNeighbour
            ? ([["Szafka dolna", 820, 800, 560]] as Array<[string, number, number, number]>)
            : []),
        ],
        [
          { label: "Szafka dolna", wallId: "A", alongMm: null },
          { label: "Szafka narożna ślepa", wallId: "A", alongMm: null },
          ...(withNeighbour ? [{ label: "Szafka dolna", wallId: "B", alongMm: null }] : []),
        ],
        1700,
      ),
    );

  it("has one door on the accessible part only; the hidden part has no door", () => {
    const played = blindKitchen(true);
    const placement = placeFurniture(played.project, played.project.layout!);
    const blind = placement.placed.find((unit) => unit.corner === "blind")!;
    // 1700 − 560 (korpus ciągu B) − 18 (front) − 600 (początek szafki) = 522 mm.
    expect(blind.unit.blindFrontMm).toBe(522);
    const fronts = getFronts(blind.unit);
    expect(fronts).toHaveLength(1);
    expect(fronts[0]).toMatchObject({ xMm: 0, widthMm: 522 });
    // Dolna 600 → 1 skrzydło, ślepa → 1 (a nie 2), dolna 800 na ścianie B → 2 (razem 4, nie 5).
    const bom = buildBom(played.project);
    expect(bom.fronts.doors).toBe(4);
    expect(
      bom.notes.some((note) => note.includes("front tylko na części dostępnej (522 mm)")),
    ).toBe(true);
  });

  it("a tall cabinet (słupek) on the neighbouring wall hides the front the same way", () => {
    const played = play(
      kitchen(
        "Kuchnia w L, ściana A 1700, ściana B 2500. Szafka dolna 600, szafka narożna ślepa 1050, słupek 600.",
        [
          ["Szafka dolna", 820, 600, 560],
          ["Szafka narożna ślepa", 820, 1050, 560],
          ["Słupek", 2100, 600, 560],
        ],
        [
          { label: "Szafka dolna", wallId: "A", alongMm: null },
          { label: "Szafka narożna ślepa", wallId: "A", alongMm: null },
          { label: "Słupek", wallId: "B", alongMm: null },
        ],
        1700,
      ),
    );
    const placement = placeFurniture(played.project, played.project.layout!);
    const blind = placement.placed.find((unit) => unit.corner === "blind")!;
    expect(blind.unit.blindFrontMm).toBe(522);
    expect(getFronts(blind.unit)).toHaveLength(1);
  });

  it("a radiator on the neighbouring wall does not hide anything", () => {
    const played = blindKitchen(false);
    played.project.layout!.installations.push({
      id: "rad",
      kind: "radiator",
      wallId: "B",
      alongMm: 0,
      heightMm: 150,
      widthMm: 600,
      protrudeMm: 120,
    } as never);
    const placement = placeFurniture(played.project, played.project.layout!);
    const blind = placement.placed.find((unit) => unit.corner === "blind")!;
    expect(blind.unit.blindFrontMm).toBeUndefined();
    expect(getFronts(blind.unit)).toHaveLength(2);
  });

  it("an ordinary cabinet at a blocked corner keeps its doors and gets the critical note", () => {
    const played = play(
      kitchen(
        "Kuchnia w L, ściana A 1700, ściana B 2500. Szafka dolna 600, szafka dolna 600, szafka dolna 500. Na B szafka dolna 800 od 600.",
        [
          ["Szafka dolna", 820, 600, 560],
          ["Szafka dolna", 820, 600, 560],
          ["Szafka dolna", 820, 500, 560],
          ["Szafka dolna", 820, 800, 560],
        ],
        [
          { label: "Szafka dolna", wallId: "A", alongMm: null },
          { label: "Szafka dolna", wallId: "A", alongMm: null },
          { label: "Szafka dolna", wallId: "A", alongMm: null },
          { label: "Szafka dolna", wallId: "B", alongMm: 600 },
        ],
        1700,
      ),
    );
    const placement = placeFurniture(played.project, played.project.layout!);
    const last = placement.placed.find((unit) => unit.wallId === "A" && unit.widthMm === 500)!;
    expect(last.unit.blindFrontMm).toBeUndefined();
    expect(getFronts(last.unit).length).toBeGreaterThan(0);
    expect(played.flags.map((flag) => flag.title)).toContain(
      "Front szafki w narożniku się nie otworzy",
    );
  });

  it("without a run on the neighbouring wall the whole cabinet is open", () => {
    const played = blindKitchen(false);
    const placement = placeFurniture(played.project, played.project.layout!);
    const blind = placement.placed.find((unit) => unit.corner === "blind")!;
    expect(blind.unit.blindFrontMm).toBeUndefined();
    expect(getFronts(blind.unit)).toHaveLength(2);
  });
});
