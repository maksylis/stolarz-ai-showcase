import { beforeEach, describe, expect, it } from "vitest";
import { missingDimensions } from "@/lib/layout-checklist";
import { toLayoutPatch } from "@/lib/layout-voice";
import { createMeasurementProject, type MeasurementProject } from "@/lib/measurements";
import { logVoiceResponse, readVoiceLog } from "@/lib/voice-log";
import { resolveRecording } from "@/lib/voice-recording";

type Place = {
  label: string;
  widthMm: number | null;
  wallId?: string;
  alongMm?: number | null;
  heightMm?: number | null;
};

/** Nagranie jak z ekranu pomiaru: pusta lista mebli, ustawienie w zmianach układu. */
const recording = (
  spoken: string,
  placements: Place[],
  extra: { walls?: Record<string, number>; installations?: object[] } = {},
) => {
  const before = createMeasurementProject("Test", "ul. Testowa 1", "pomiar-test");
  const walls = Object.entries(extra.walls ?? { A: 3600 });
  return {
    screen: "pomiar" as const,
    text: spoken,
    spoken,
    isAppended: false,
    before,
    parsed: { ok: true as const, data: [] },
    layoutPatch: toLayoutPatch({
      walls: walls.map(([id, lengthMm]) => ({ id, lengthMm })),
      heightMm: 2600,
      installations: extra.installations ?? [],
      placements: placements.map((p) => ({
        wallId: "A",
        alongMm: null,
        side: null,
        heightMm: null,
        depthMm: null,
        ...p,
      })),
    }),
  };
};

const projectOf = (input: ReturnType<typeof recording>): MeasurementProject => {
  const outcome = resolveRecording({ ...input, current: input.before, latest: input.before });
  if (outcome.kind !== "save") throw new Error(`nagranie nie zapisało projektu: ${outcome.kind}`);
  return outcome.project;
};
const linesOf = (project: MeasurementProject, kind: string) =>
  missingDimensions(project)
    .filter((line) => line.id.startsWith(`auto-${kind}`))
    .map((line) => `${line.where}: ${line.text}`);
const lines = (spoken: string, placements: Place[], kind: string, extra = {}) =>
  linesOf(projectOf(recording(spoken, placements, extra)), kind);

const base = (widthMm = 600): Place => ({ label: "Szafka dolna", widthMm });

describe("linie o ustawieniu przyjętym przez aplikację", () => {
  it("ustawienie od lewej, gdy odległości nie padły, a na ścianie jest wolne miejsce", () => {
    const shelf = [{ label: "Regał", widthMm: 2400 }];
    expect(lines("Ściana A 3600. Na A regał 2400.", shelf, "start")).toEqual([
      "Ściana A: Regał: Brak odległości od narożnika — aplikacja ustawiła od lewej (wolne 1200 mm)",
    ]);
    // Zdanie mówi, skąd zaczyna się ściana.
    expect(lines("Ściana A 3600. Na A od lewej regał 2400.", shelf, "start")).toEqual([]);
    expect(lines("Ściana A 3600. Na A w rogu regał 2400.", shelf, "start")).toEqual([]);
    // "Przy rogu" o gniazdku nie mówi nic o meblach.
    expect(
      lines("Ściana A 3600. Na A regał 2400. Gniazdko na A przy rogu.", shelf, "start"),
    ).toHaveLength(1);
    // Mebel na całą ścianę nie ma gdzie indziej stać.
    expect(
      lines("Ściana A 2400. Na A regał 2400.", shelf, "start", { walls: { A: 2400 } }),
    ).toEqual([]);
  });

  it("miejsce urządzenia w ciągu, gdy nie padło", () => {
    const run = [base(), { label: "Zmywarka", widthMm: 600 }, base()];
    const device = (spoken: string) => lines(spoken, run, "device");
    expect(device("Ściana A 3600. Na A trzy dolne po 600, jedna to zmywarka.")).toEqual([
      "Zmywarka: Miejsce w ciągu ustaliła aplikacja — sprawdź",
    ]);
    expect(device("Ściana A 3600. Na A dolna 600, zmywarka 600, dolna 600.")).toEqual([]);
    expect(device("Ściana A 3600. Na A od lewej dolne i zmywarka.")).toEqual([]);
    // Liczby słownie dają to samo co cyfry.
    expect(device("Ściana A 3600. Na A dolna, zmywarka sześćset, dolna.")).toEqual([]);
  });

  it("piekarnik w szafce płyty, gdy tego nie powiedziano", () => {
    const run = [base(), { label: "Płyta indukcyjna z piekarnikiem", widthMm: 600 }, base()];
    expect(lines("Na A dolne 600, płyta 600, piekarnik.", run, "oven")).toHaveLength(1);
    expect(lines("Na A płyta 600, piekarnik pod płytą.", run, "oven")).toEqual([]);
  });

  it("wysokość zawieszenia wiszących, gdy nie padła", () => {
    const upper = [{ label: "Szafka wisząca", widthMm: 600 }];
    expect(lines("Na A szafka wisząca 600.", upper, "mount")).toEqual([
      "Ściana A: Szafka wisząca: Wysokość zawieszenia przyjęta (spód 1400) — sprawdź",
    ]);
    expect(lines("Na A szafka wisząca 600 na wysokości 1500.", upper, "mount")).toEqual([]);
  });

  it("szerokości wiszących wzięte z dolnych tylko, gdy ich nie podano", () => {
    const run = [
      base(),
      base(),
      { label: "Szafka wisząca", widthMm: null },
      { label: "Szafka wisząca", widthMm: null },
    ];
    expect(lines("Na A dwie dolne po 600, nad dolnymi wiszące.", run, "width")).toEqual([
      "Ściana A: Szerokości wiszących wzięte z szafek dolnych — sprawdź",
    ]);
    expect(lines("Na A dwie dolne po 600, nad dolnymi wiszące po 600.", run, "width")).toEqual([]);
  });

  it("blenda narożna dołożona przez aplikację", () => {
    const l = [
      base(800),
      base(800),
      base(800),
      { ...base(800), wallId: "B" },
      { ...base(800), wallId: "B" },
    ];
    expect(
      lines("Na A trzy dolne po 800, na B dwie po 800.", l, "blenda", {
        walls: { A: 2400, B: 2400 },
      }),
    ).toEqual(["Ściana B: Blendę narożną dodała aplikacja — sprawdź"]);
    expect(lines("Na A trzy dolne po 800.", l.slice(0, 3), "blenda")).toEqual([]);
  });

  it("szafka pod umywalkę dosunięta do odpływu", () => {
    const vanity = [{ label: "Szafka pod umywalkę", widthMm: 800 }];
    const waste = {
      installations: [{ kind: "waste", wallId: "A", alongMm: 1000, heightMm: 550 }],
    };
    expect(
      lines("Na A szafka pod umywalkę 800, odpływ 1000 od lewej.", vanity, "vanity", waste),
    ).toEqual(["Szafka pod umywalkę: Ustawiona w osi odpływu przez aplikację — sprawdź"]);
    expect(
      lines(
        "Na A szafka pod umywalkę 800 od lewej 600, odpływ 1000 od lewej.",
        [{ ...vanity[0]!, alongMm: 600 }],
        "vanity",
        waste,
      ),
    ).toEqual([]);
  });

  it("odległość z nagrania pominięta, bo meble zachodziły na siebie", () => {
    const clash = [
      { label: "Komoda", widthMm: 1000, alongMm: 500 },
      { label: "Regał", widthMm: 800, alongMm: 700 },
    ];
    const spoken = "Na A komoda 1000, 500 od lewej, regał 800, 700 od lewej.";
    expect(lines(spoken, clash, "dropped")).toEqual([
      "Regał: Podane 700 mm od lewej pominięte (zachodziło na inny mebel) — sprawdź miejsce",
    ]);
    const apart = "Na A komoda 1000, 500 od lewej, regał 800, 1600 od lewej.";
    expect(lines(apart, [clash[0]!, { ...clash[1]!, alongMm: 1600 }], "dropped")).toEqual([]);
  });

  it("po ręcznym ustawieniu odległości linia znika", () => {
    const project = projectOf(recording("Na A regał 2400.", [{ label: "Regał", widthMm: 2400 }]));
    const edited = {
      ...project,
      measurements: project.measurements.map((item) =>
        item.placement ? { ...item, placement: { ...item.placement, alongMm: 600 } } : item,
      ),
    };
    expect(linesOf(edited, "start")).toEqual([]);
  });
});

describe("liczba linii w dzienniku testu", () => {
  beforeEach(() => localStorage.clear());

  it("każde nagranie ma liczbę i treść linii", () => {
    logVoiceResponse(recording("Na A regał 2400.", [{ label: "Regał", widthMm: 2400 }]));
    logVoiceResponse(recording("Na A od lewej regał 2400.", [{ label: "Regał", widthMm: 2400 }]));
    const [guessed, said] = readVoiceLog();
    expect(guessed!.appLineCount).toBe(1);
    expect(guessed!.appLines![0]).toMatch(/^Ściana A: Regał: Brak odległości/);
    expect(said!.appLineCount).toBe(0);
  });

  it("dogrywanie liczy tak samo", () => {
    logVoiceResponse({
      ...recording("Na A regał 2400.", [{ label: "Regał", widthMm: 2400 }]),
      screen: "dogrywanie",
      isAppended: true,
    });
    expect(readVoiceLog()[0]!.appLineCount).toBe(1);
  });
});
