import { describe, expect, it } from "vitest";
import { applyRun, detectRun, splitRun } from "@/lib/cabinet-run";
import { cabinetMm, fixCabinetCentimetres } from "@/lib/centimetres";
import { createLayout } from "@/lib/layout";
import { toLayoutPatch } from "@/lib/layout-voice";
import { missingDimensions } from "@/lib/layout-checklist";
import { dropUnspoken } from "@/lib/spoken-guard";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { placeFurniture, wallRect } from "@/lib/layout-placement";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";
import { collides } from "@/lib/wall-fit";

const item = (
  id: string,
  label: string,
  widthMm: number,
  heightMm = 820,
  depthMm = 560,
): MeasurementItem => ({
  id,
  label,
  valueMm: heightMm,
  dimensions: { heightMm, widthMm, depthMm },
  placement: { wallId: "A", alongMm: null },
});

function kitchen(lengthMm: number, measurements: MeasurementItem[] = []): MeasurementProject {
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  project.layout = createLayout("line", [lengthMm]);
  project.measurements = measurements;
  return project;
}

const run = (project: MeasurementProject, text: string) => applyRun(project, detectRun(text)!);
const row = (project: MeasurementProject, label: string) =>
  project.measurements
    .filter((entry) => entry.label === label)
    .map((entry) => [entry.placement!.alongMm, entry.dimensions!.widthMm]);

describe("splitting a run", () => {
  it("fills 4000 mm with four 1000 mm modules", () => {
    expect(splitRun(4000, 1000, false)).toEqual([1000, 1000, 1000, 1000]);
  });

  it("evens out 3800 mm to the closest equal width", () => {
    expect(splitRun(3800, 1000, true)).toEqual([950, 950, 950, 950]);
    // Bez "równych długości" zostaje reszta.
    expect(splitRun(3800, 1000, false)).toEqual([1000, 1000, 1000]);
    // Ułamki rozchodzą się po milimetrze, suma zgadza się dokładnie.
    const widths = splitRun(2500, 800, true);
    expect(widths.reduce((a, b) => a + b, 0)).toBe(2500);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  });

  it("chooses an ergonomic width when none is given", () => {
    expect(splitRun(4000, null, true)).toEqual(Array(5).fill(800));
    expect(splitRun(3200, null, true)).toEqual(Array(4).fill(800));
    expect(splitRun(2700, null, true)).toEqual(Array(3).fill(900));
    expect(splitRun(2500, null, true)).toEqual(Array(4).fill(625));
  });
});

describe("dictated run along the whole wall", () => {
  it("recognises the phrases and leaves other sentences alone", () => {
    for (const text of [
      "ciąg szafek dolnych przez całą ścianę",
      "na całą ścianę szafki wiszące",
      "do końca ściany szafki dolne",
      "ciąg szafek w równych długościach",
    ]) {
      expect(detectRun(text), text).not.toBeNull();
    }
    expect(detectRun("szafa z półkami w równych odstępach")).toBeNull();
    expect(detectRun("ściana A 4000, dwie szafki dolne po 600")).toBeNull();
    expect(
      detectRun("Na ścianie B do końca ściany szafki dolne o szerokości 80 centymetrów"),
    ).toMatchObject({ wallId: "B", widthMm: 800, lower: true, upper: false });
  });

  it("adds separate modules after the existing cabinets", () => {
    const project = kitchen(4600, [item("s", "Słupek na lodówkę", 600, 2100)]);
    const result = run(project, "na całą ścianę ciąg szafek dolnych o szerokości 1000 mm");
    expect(result.added).toBe(4);
    expect(row(result.project, "Szafka dolna")).toEqual([
      [600, 1000],
      [1600, 1000],
      [2600, 1000],
      [3600, 1000],
    ]);
    expect(result.message).toContain("4 × 1000 mm");
    const placed = placeFurniture(result.project, result.project.layout!).placed;
    placed.forEach((unit, i) =>
      placed.slice(i + 1).forEach((other) => {
        expect(collides(wallRect(unit), wallRect(other))).toBe(false);
      }),
    );
  });

  it("uses the same split for base and wall cabinets", () => {
    const project = kitchen(3800);
    const { project: next } = run(
      project,
      "Przez całą ścianę ciąg szafek dolnych o takiej szerokości 1000 i nad nimi szafki wiszące, taka sama zasada, w równych długościach",
    );
    const expected = [
      [0, 950],
      [950, 950],
      [1900, 950],
      [2850, 950],
    ];
    expect(row(next, "Szafka dolna")).toEqual(expected);
    expect(row(next, "Szafka wisząca")).toEqual(expected);
    const upper = next.measurements.find((entry) => entry.label === "Szafka wisząca")!;
    expect(upper.dimensions).toMatchObject({ heightMm: 720, depthMm: 320 });
    expect(upper).toMatchObject({ assumedDepth: true, confirmedSize: ["widthMm"] });
  });

  it("copies the previous module for 'the same dimensions' and starts after it", () => {
    const project = kitchen(5000, [item("p", "Szafka dolna z szufladami", 1000, 850, 580)]);
    const { project: next } = run(
      project,
      "do końca ściany szafki dolne o takich samych wymiarach",
    );
    expect(row(next, "Szafka dolna")).toEqual([
      [1000, 1000],
      [2000, 1000],
      [3000, 1000],
      [4000, 1000],
    ]);
    expect(next.measurements.at(-1)!.dimensions).toMatchObject({ heightMm: 850, depthMm: 580 });
  });

  it("replaces whatever the model made of the sentence", () => {
    const project = kitchen(4000);
    const junk: MeasurementItem[] = [
      { id: "x", label: "Ciąg szafek dolnych", valueMm: 800 },
      { ...item("y", "Szafka dolna", 800) },
    ];
    const next = mergeVoiceResult(
      project,
      junk,
      toLayoutPatch({
        placements: [{ label: "szafki wiszące", wallId: "A", alongMm: null, side: null }],
      }),
      "na całą ścianę ciąg szafek dolnych i wiszących w równych długościach",
    );
    expect(row(next, "Szafka dolna")).toHaveLength(5);
    expect(row(next, "Szafka wisząca")).toHaveLength(5);
    expect(next.measurements).toHaveLength(10);
  });

  it("says why nothing was added", () => {
    const empty = createMeasurementProject("Meble", "Test", "m", "furniture");
    expect(run(empty, "ciąg szafek na całą ścianę").message).toContain("podaj długość ściany");
    expect(run(empty, "ściana 3200, na całą ścianę ciąg szafek dolnych").added).toBe(4);
    const full = kitchen(600, [item("a", "Zmywarka", 600)]);
    expect(run(full, "szafki do końca ściany").message).toContain("nie ma wolnego miejsca");
  });
});

describe("unrealistic cabinet depth", () => {
  it("converts only the dimension that was said in centimetres", () => {
    const text = "Szafka dolna wysokość 820, szerokość 600, głębokość 600 centymetrów.";
    const [fixed] = fixCabinetCentimetres([], [item("c", "Szafka dolna", 600, 820, 600)], text);
    expect(fixed!.dimensions).toEqual({ heightMm: 820, widthMm: 600, depthMm: 6000 });
    expect(cabinetMm(200, "szafa 200 cm", "widthMm")).toBe(2000);
    // Tak odpowiedział model na żywo: jednostki zamienione między osiami.
    const [swapped] = fixCabinetCentimetres([], [item("c", "Szafka dolna", 6000, 820, 600)], text);
    expect(swapped!.dimensions).toEqual({ heightMm: 820, widthMm: 600, depthMm: 6000 });
  });

  const flags = (label: string, depthMm: number) =>
    analyzeRedFlags([item("g", label, 600, 820, depthMm)]).filter((flag) =>
      flag.title.startsWith("Nietypowa głębokość"),
    );

  it("is a critical warning for kitchen and wall cabinets", () => {
    expect(flags("Szafka dolna", 6000)[0]!.severity).toBe("critical");
    expect(flags("Szafka wisząca", 1201)).toHaveLength(1);
    expect(flags("Szafka dolna", 1200)).toEqual([]);
    // Blat roboczy w warsztacie czy zabudowa wnęki mogą być głębsze.
    expect(flags("Zabudowa wnęki", 1500)).toEqual([]);
  });
});

describe("a tall column dictated before the run", () => {
  const tall = (): MeasurementItem => ({
    id: "slupek",
    label: "Słupek",
    valueMm: 2000,
    dimensions: { heightMm: 2000, widthMm: 1000, depthMm: 600 },
    placement: { wallId: "A", alongMm: 0 },
  });
  const spoken =
    "Słupek o wysokości 200 cm, szerokości 100 cm i głębokości 60 cm, obok niego ciąg szafek dolnych i wiszących na całą ścianę.";

  it("does not hand its dimensions to the cabinets of the run", () => {
    const request = detectRun(spoken)!;
    expect(request).toMatchObject({ lower: true, upper: true });
    expect([request.heightMm, request.widthMm, request.depthMm]).toEqual([null, null, null]);

    const project = mergeVoiceResult(kitchen(4000, [tall()]), [tall()], null, spoken);
    const lower = project.measurements.filter((entry) => entry.label === "Szafka dolna");
    const upper = project.measurements.filter((entry) => entry.label === "Szafka wisząca");
    expect(lower.length).toBeGreaterThan(1);
    // Standard 820 / 720, nie 2000; głębokość standardowa.
    expect(lower.every((entry) => entry.dimensions!.heightMm === 820)).toBe(true);
    expect(lower.every((entry) => entry.dimensions!.depthMm === 560)).toBe(true);
    expect(upper.every((entry) => entry.dimensions!.heightMm === 720)).toBe(true);
    expect(project.measurements.find((entry) => entry.id === "slupek")!.dimensions).toEqual({
      heightMm: 2000,
      widthMm: 1000,
      depthMm: 600,
    });
    // Ciąg zaczyna się za słupkiem i dochodzi do końca ściany; wiszące mają ten sam podział.
    expect(lower[0]!.placement!.alongMm).toBe(1000);
    const end = (list: MeasurementItem[]) => {
      const last = list.at(-1)!;
      return last.placement!.alongMm! + last.dimensions!.widthMm;
    };
    expect(end(lower)).toBe(4000);
    expect(upper.map((entry) => entry.placement!.alongMm)).toEqual(
      lower.map((entry) => entry.placement!.alongMm),
    );
    // Żadnej kolizji ze słupkiem ani między dolnymi i wiszącymi.
    const flags = analyzeRedFlags(project.measurements, project.layout);
    expect(flags.filter((flag) => flag.title === "Szafki nachodzą na siebie")).toEqual([]);
    expect(flags.filter((flag) => flag.severity === "critical")).toEqual([]);
  });

  it("does not copy a column for 'the same dimensions' either", () => {
    const { project } = run(
      kitchen(4000, [tall()]),
      "obok niego do końca ściany szafki dolne o takich samych wymiarach",
    );
    const lower = project.measurements.filter((entry) => entry.label === "Szafka dolna");
    expect(lower.every((entry) => entry.dimensions!.heightMm === 820)).toBe(true);
    expect(lower[0]!.dimensions!.widthMm).not.toBe(1000);
  });

  it("still takes dimensions spoken for the run itself", () => {
    const text =
      "Słupek o wysokości 200 cm. Obok ciąg szafek dolnych o wysokości 85 cm, szerokości 80 cm na całą ścianę";
    expect(detectRun(text)).toMatchObject({ heightMm: 850, widthMm: 800 });
  });
});

describe("the demo dictation, sentence by sentence", () => {
  it("does not turn the room description into a cabinet and the run then fits", () => {
    let project = createMeasurementProject("kuchnia test", "test", "k", "furniture");
    // Tak odpowiedział model od mebli na pierwsze zdanie (pokaz na telefonie).
    const roomAsCabinets: MeasurementItem[] = [
      {
        id: "kuchnia",
        label: "Kuchnia",
        valueMm: 2650,
        dimensions: { heightMm: 2650, widthMm: 3600, depthMm: 600 },
      },
      {
        id: "kuchnia-2",
        label: "Kuchnia",
        valueMm: 2650,
        dimensions: { heightMm: 2650, widthMm: 2400, depthMm: 600 },
      },
    ];
    project = mergeVoiceResult(
      project,
      roomAsCabinets,
      toLayoutPatch({
        shape: "L",
        walls: [
          { id: "A", lengthMm: 3600 },
          { id: "B", lengthMm: 2400 },
        ],
        heightMm: 2650,
      }),
      "Kuchnia otwarta w kształcie L, ściana A 3600 mm, ściana B 2400 mm, wysokość pomieszczenia 2650.",
    );
    expect(project.measurements).toEqual([]);
    expect(project.layout!.walls.map((wall) => wall.lengthMm)).toEqual([3600, 2400]);

    const fridge: MeasurementItem = {
      id: "slupek",
      label: "Słupek na lodówkę",
      valueMm: 2100,
      dimensions: { heightMm: 2100, widthMm: 600, depthMm: 560 },
    };
    project = mergeVoiceResult(
      project,
      [fridge],
      toLayoutPatch({
        placements: [{ label: "Słupek na lodówkę", wallId: "A", alongMm: null, side: null }],
      }),
      "Na ścianie A słupek na lodówkę, wysokość 210 cm, szerokość 60 cm, głębokość 56 cm.",
    );
    const spoken =
      "Na ścianie A do końca ściany ciąg szafek dolnych o szerokości 800 i nad nimi szafki wiszące, taka sama zasada, w równych długościach.";
    project = mergeVoiceResult(project, project.measurements, null, spoken);
    // Słupek od narożnika (za ciągiem ściany B, jeśli jest), dalej 4 × 750 do końca ściany.
    const lower = project.measurements.filter((entry) => entry.label === "Szafka dolna");
    expect(lower.map((entry) => entry.dimensions!.widthMm)).toEqual([750, 750, 750, 750]);
    expect(lower.at(-1)!.placement!.alongMm! + 750).toBe(3600);
    const flags = analyzeRedFlags(project.measurements, project.layout);
    expect(flags.filter((flag) => flag.severity === "critical")).toEqual([]);
  });

  it("keeps a named cabinet even if its width equals a wall", () => {
    const kept = mergeVoiceResult(
      createMeasurementProject("Kuchnia", "Test", "k", "furniture"),
      [
        {
          id: "z",
          label: "Zabudowa — szafka wnękowa",
          valueMm: 2400,
          dimensions: { heightMm: 2400, widthMm: 3600, depthMm: 600 },
        },
      ],
      toLayoutPatch({ walls: [{ id: "A", lengthMm: 3600 }] }),
      "ściana A 3600, szafka wnękowa 2400 na 3600 na 600",
    );
    expect(kept.measurements).toHaveLength(1);
  });
});

describe("a window dictated with the layout", () => {
  it("goes only to the layout, also when the model gives it dimensions", () => {
    const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
    project.layout = createLayout("L", [3600, 2400]);
    // Tak potrafi odpowiedzieć model od mebli: wysunięcie parapetu jako głębokość okna.
    const windowAsFurniture: MeasurementItem = {
      id: "okno",
      label: "Okno",
      valueMm: 900,
      dimensions: { heightMm: 900, widthMm: 900, depthMm: 40 },
    };
    const sill: MeasurementItem = { id: "parapet", label: "Parapet", valueMm: 20 };
    const next = mergeVoiceResult(
      project,
      [windowAsFurniture, sill],
      toLayoutPatch({
        openings: [
          {
            kind: "window",
            wallId: "B",
            alongMm: 1200,
            widthMm: 900,
            bottomMm: 900,
            sillThicknessMm: 20,
            sillProjectionMm: 40,
          },
        ],
      }),
      "Na ścianie B okno 1200 od lewego narożnika, szerokość 900, dół okna 900, parapet 20 mm wysunięty 40 mm.",
    );
    expect(next.measurements).toEqual([]);
    expect(next.layout!.openings[0]!.sill).toMatchObject({ projectionMm: 40, thicknessMm: 20 });
    // Szafka podyktowana w tym samym zdaniu zostaje.
    const withCabinet = mergeVoiceResult(
      project,
      [windowAsFurniture, { ...windowAsFurniture, id: "s", label: "Szafka pod oknem" }],
      toLayoutPatch({ openings: [{ kind: "window", wallId: "B", alongMm: 1200, widthMm: 900 }] }),
      "okno 900 i szafka pod oknem",
    );
    expect(withCabinet.measurements.map((item) => item.label)).toEqual(["Szafka pod oknem"]);
    const tv = mergeVoiceResult(
      project,
      [{ ...windowAsFurniture, id: "tv", label: "Zabudowa ściany TV" }],
      toLayoutPatch({ walls: [{ id: "A", lengthMm: 3600 }] }),
      "zabudowa ściany TV 900 na 900 na 400",
    );
    expect(tv.measurements).toHaveLength(1);
  });
});

describe("a crooked wall after the run", () => {
  it("does not give a cabinet a slope and groups the list to measure", () => {
    const cabinet = (id: string): MeasurementItem => ({
      id,
      label: "Szafka dolna",
      valueMm: 820,
      dimensions: { heightMm: 820, widthMm: 750, depthMm: 560 },
      placement: { wallId: "A", alongMm: null },
      assumedDepth: true,
    });
    const before = [cabinet("a"), cabinet("b")];
    // Tak odpowiedział model na żywo: szafka dostała skos z "ucieka 8 mm na wysokości 2200".
    const withSlope: MeasurementItem = {
      ...before[0]!,
      dimensions: {
        ...before[0]!.dimensions!,
        slope: { input: "heights", lowHeightMm: 8, side: "right", sideAssumed: true },
      } as NonNullable<MeasurementItem["dimensions"]>,
    };
    const [guarded] = dropUnspoken(
      before,
      [withSlope, before[1]!],
      "Ściana A ucieka 8 mm na wysokości 2200, 400 od lewej.",
    );
    expect(guarded!.dimensions!.slope).toBeUndefined();
    // Prawdziwy skos zostaje.
    const [kept] = dropUnspoken(before, [withSlope], "szafka ze skosem, ścianka kolankowa 8 cm");
    expect(kept!.dimensions!.slope).toBeDefined();

    const toMeasure = missingDimensions({ measurements: before }).map(
      (x) => `${x.text} — ${x.where}`,
    );
    expect(toMeasure).toEqual(["Głębokość (przyjęta domyślna) — Szafka dolna 01, 02"]);
  });
});

describe("the whole demo dictated at once", () => {
  // Dokładnie tak, jak rozpoznał to telefon (z "w równych odległościach").
  const spoken =
    "Na ścianie kuchnia otwarta w kształcie L, ściana A 3600 mm, ściana B 2400 mm, wysokość pomieszczenia 2650 mm. Na ścianie A słupek na lodówkę, wysokość 210 cm, szerokość 60 cm, głębokość 56 cm. Na ścianie A do końca ściany ciąg szafek dolnych o szerokości 800 i nad nimi szafki wiszące, taka sama zasada, w równych odległościach. Na ścianie B okno 1200 od lewego narożnika, szerokość 900, dół okna 900, parapet 20 mm, wysunięty 40 mm. Ściana A ucieka 8 mm na wysokości 2200 i 400 od lewej.";

  it("reads the run's own sentence only", () => {
    const request = detectRun(spoken)!;
    expect(request).toMatchObject({ lower: true, upper: true, equal: true, widthMm: 800 });
    // Ani 2200 z krzywej ściany, ani wymiary słupka.
    expect([request.heightMm, request.depthMm]).toEqual([null, null]);
  });

  it("builds standard cabinets next to the column without collisions", () => {
    const project = createMeasurementProject("test", "est", "k", "furniture");
    project.layout = createLayout("L", [3600, 2400]);
    project.layout.heightMm = 2650;
    const fridge: MeasurementItem = {
      id: "slupek",
      label: "Słupek na lodówkę",
      valueMm: 2100,
      dimensions: { heightMm: 2100, widthMm: 600, depthMm: 560 },
      placement: { wallId: "A", alongMm: null },
    };
    const next = mergeVoiceResult(project, [fridge], null, spoken);
    const lower = next.measurements.filter((entry) => entry.label === "Szafka dolna");
    const upper = next.measurements.filter((entry) => entry.label === "Szafka wisząca");
    expect(lower.map((entry) => entry.dimensions!.heightMm)).toEqual([820, 820, 820, 820]);
    expect(upper.map((entry) => entry.dimensions!.heightMm)).toEqual([720, 720, 720, 720]);
    const flags = analyzeRedFlags(next.measurements, next.layout);
    expect(flags.filter((flag) => flag.title === "Szafki nachodzą na siebie")).toEqual([]);
  });

  it("never takes a tall height for base or wall cabinets of a run", () => {
    const { project } = applyRun(
      kitchen(3200),
      detectRun("do końca ściany szafki dolne o wysokości 2200")!,
    );
    expect(project.measurements.every((entry) => entry.dimensions!.heightMm === 820)).toBe(true);
  });
});
