import { describe, expect, it } from "vitest";
import { getCabinetUnits } from "@/lib/furniture";
import { getRoomLayout } from "@/lib/layout";
import { missingDimensions } from "@/lib/layout-checklist";
import { toLayoutPatch } from "@/lib/layout-voice";
import { createMeasurementProject, type MeasurementProject } from "@/lib/measurements";
import { inCentimetres, toMillimetres } from "@/lib/spoken-units";
import { resolveRecording } from "@/lib/voice-recording";

function projectOf(spoken: string, patch: Record<string, unknown>): MeasurementProject {
  const before = createMeasurementProject("Test", "ul. Testowa 1", "pomiar-test");
  const outcome = resolveRecording({
    before,
    current: before,
    latest: before,
    text: spoken,
    spoken,
    isAppended: false,
    parsed: { ok: true, data: [] },
    layoutPatch: toLayoutPatch(patch),
  } as never);
  if (outcome.kind !== "save") throw new Error(`nie zapisano: ${outcome.kind}`);
  return outcome.project;
}

const unit = (label: string, widthMm: number, wallId = "A") => ({
  label,
  widthMm,
  wallId,
  alongMm: null,
  side: null,
  heightMm: null,
  depthMm: null,
});
/** Model oddaje surowe liczby ze zdania: ściany 400 i 320, komoda 80, okno 90. */
const L_CM = [
  { id: "A", lengthMm: 400 },
  { id: "B", lengthMm: 320 },
];
const socket = { kind: "socket", wallId: "A", alongMm: null, heightMm: 110 };

const place = (project: MeasurementProject) => project.measurements[0]!.placement!.alongMm;
const width = (project: MeasurementProject) => getCabinetUnits(project)[0]!.dimensions.widthMm;
const socketAt = (project: MeasurementProject) =>
  getRoomLayout(project)!.installations.map((i) => [i.alongMm, i.heightMm]);
const unitLines = (project: MeasurementProject) =>
  missingDimensions(project)
    .filter((line) => line.id.startsWith("auto-unit"))
    .map((line) => `${line.text} | ${line.where}`);

/** [co powiedziano, ile to milimetrów] */
const NEAR: Array<[string, number]> = [
  ["120", 1200],
  ["120 cm", 1200],
  ["sto dwadzieścia centymetrów", 1200],
  ["1200 mm", 1200],
  ["1,2 m", 1200],
  ["1,20 m", 1200],
  ["metr dwadzieścia", 1200],
  ["1 m 20 cm", 1200],
  ["jeden metr i dwadzieścia centymetrów", 1200],
  ["pół metra", 500],
  ["półtora metra", 1500],
];
const FAR: Array<[string, number]> = [
  ["dwa metry sześćdziesiąt", 2600],
  ["2,6", 2600],
  ["2,60 m", 2600],
  ["2 metry i 60 centymetrów", 2600],
];
const phrases = (ref: string, amounts: Array<[string, number]>) =>
  amounts.flatMap(([said, mm]) => [
    [`${said} ${ref}`, mm] as const,
    [`${ref} ${said}`, mm] as const,
  ]);

describe("układ L w centymetrach: jednostki przy odległości od ściany", () => {
  for (const ref of ["od lewej", "od prawej", "od rogu"] as const) {
    it.each(phrases(ref, [...NEAR, ...FAR]))("%s", (phrase, mm) => {
      const spoken = `Pokój, ściana A 400, ściana B 320. Na A komoda 80, ${phrase}. Gniazdko na A ${phrase} na wysokości 110.`;
      const project = projectOf(spoken, {
        walls: L_CM,
        installations: [socket],
        placements: [unit("Komoda", 80)],
      });
      const right = ref === "od prawej";
      expect(width(project)).toBe(800);
      expect(place(project)).toBe(right ? 4000 - mm - 800 : mm);
      expect(socketAt(project)).toEqual([[right ? 4000 - mm : mm, 1100]]);
    });
  }
});

describe("układ L w centymetrach: jednostki przy odległości od okna i od drzwi", () => {
  // Otwór 90 cm stoi 20 cm od lewej (200–1100 mm): rzeczy stają za nim.
  for (const [ref, kind, word] of [
    ["od okna", "window", "okno"],
    ["od drzwi", "door", "drzwi"],
  ] as const) {
    it.each(phrases(ref, NEAR))("%s", (phrase, mm) => {
      const spoken = `Pokój, ściana A 400, ściana B 320. Na A ${word} 90, 20 od lewej. Na A komoda 80, ${phrase}. Gniazdko na A ${phrase} na wysokości 110.`;
      const project = projectOf(spoken, {
        walls: L_CM,
        openings: [{ kind, wallId: "A", widthMm: 90, alongMm: 20 }],
        installations: [socket],
        placements: [unit("Komoda", 80)],
      });
      expect(getRoomLayout(project)!.openings[0]).toMatchObject({ alongMm: 200, widthMm: 900 });
      expect(place(project)).toBe(1100 + mm);
      expect(socketAt(project)).toEqual([[1100 + mm, 1100]]);
    });
  }
});

describe("cm, mm i metry w jednym zdaniu", () => {
  it("każda liczba liczona według swojej jednostki", () => {
    const project = projectOf(
      "Pokój, ściana A 4 m, ściana B 320 cm. Na B komoda 80 cm, od prawej 0,5 m, głębokość 450 mm.",
      {
        walls: [
          { id: "A", lengthMm: 4 },
          { id: "B", lengthMm: 320 },
        ],
        placements: [{ ...unit("Komoda", 80, "B"), depthMm: 450 }],
      },
    );
    expect(getRoomLayout(project)!.walls.map((w) => w.lengthMm)).toEqual([4000, 3200]);
    expect(getCabinetUnits(project)[0]!.dimensions).toMatchObject({ widthMm: 800, depthMm: 450 });
    expect(place(project)).toBe(3200 - 500 - 800);
  });

  it("w milimetrach nic się nie zmienia: blendy po 30 to 30 mm, boki wnęki 700 mm", () => {
    expect(
      toMillimetres("Szafa z trzech modułów po 800, blendy po bokach po 30.").values.size,
    ).toBe(0);
    expect(inCentimetres("Ściana A ma 700, ściana B ma 3000, ściana C ma 700.")).toBe(false);
  });

  it("surowy mebel w pokoju w milimetrach to nadal centymetry", () => {
    const project = projectOf("Pokój, ściana A 4000. Na A komoda 80, od lewej 500.", {
      walls: [{ id: "A", lengthMm: 4000 }],
      placements: [unit("Komoda", 80)],
    });
    expect([width(project), place(project)]).toEqual([800, 500]);
  });
});

describe("skos i wnęka: „wysokość od lewej / od prawej” to wysokości, nie odległości", () => {
  const wardrobe = (spoken: string, walls = [{ id: "A", lengthMm: 4000 }], widthMm = 1200) =>
    projectOf(spoken, { walls, placements: [unit("Szafa", widthMm)] });

  it.each([
    "Ściana A 4000. Na A szafa 1200, wysokość od lewej 2600, od prawej 2200.",
    "Ściana A 4000. Na A szafa 1200, wysokość od lewej strony 2600, a od prawej 2200.",
    "Ściana A 4000. Na A szafa 1200, wysokość od lewej 2,6, od prawej 2,20 m.",
    "Ściana A 4000. Na A szafa 1200, wysokość od lewej dwa metry sześćdziesiąt i od prawej 2,2.",
  ])("%s", (spoken) => {
    expect(place(wardrobe(spoken))).toBeNull();
  });

  it("w centymetrach: szafa nie przesuwa się i ma pełne wymiary", () => {
    const project = wardrobe(
      "Ściana A 400. Na A szafa 120, wysokość od lewej 260, od prawej 220.",
      [{ id: "A", lengthMm: 400 }],
      120,
    );
    expect([width(project), place(project)]).toEqual([1200, null]);
  });

  it("wnęka ze skosem w centymetrach daje te same wysokości co w milimetrach", () => {
    const niche = (spoken: string) => {
      const project = projectOf(spoken, { walls: [], placements: [] });
      return getCabinetUnits(project)[0]!.dimensions;
    };
    const inCm = niche(
      "Wnęka szerokość 246, wysokość od lewej 260, od prawej 220 bo jest skos. Szafa z trzech modułów po 80.",
    );
    expect(inCm).toMatchObject({ widthMm: 2460, heightMm: 2600 });
    expect(inCm.slope).toMatchObject({ lowHeightMm: 2200, side: "right" });
  });
});

describe("linia o przyjętej jednostce", () => {
  it("dyktowanie w centymetrach: które liczby przyjęto", () => {
    const project = projectOf("Pokój, ściana A 400. Na A komoda 80, od lewej 120.", {
      walls: [{ id: "A", lengthMm: 400 }],
      placements: [unit("Komoda", 80)],
    });
    expect(unitLines(project)).toEqual(["Jednostka przyjęta: cm — sprawdź | Liczby 400; 80; 120"]);
  });

  it("metry bez słowa „metr”", () => {
    const project = projectOf("Pokój, ściana A 4000. Na A komoda 800, od lewej 2,6.", {
      walls: [{ id: "A", lengthMm: 4000 }],
      placements: [unit("Komoda", 800)],
    });
    expect(unitLines(project)).toEqual(["Jednostka przyjęta: m — sprawdź | Liczby 2,6"]);
  });

  it.each([
    "Pokój, ściana A 4000. Na A komoda 800, od lewej 500.",
    "Pokój, ściana A 400 cm. Na A komoda 80 cm, od lewej 50 cm.",
    "Pokój, ściana A 4 m. Na A komoda 800 mm, od lewej pół metra.",
  ])("bez zgadywania nie ma linii: %s", (spoken) => {
    const project = projectOf(spoken, {
      walls: [{ id: "A", lengthMm: 4000 }],
      placements: [unit("Komoda", 800)],
    });
    expect(unitLines(project)).toEqual([]);
  });
});
