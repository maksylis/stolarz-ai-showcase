import { describe, expect, it } from "vitest";
import { toLayoutPatch } from "@/lib/layout-voice";
import { missingDimensions } from "@/lib/layout-checklist";
import { createMeasurementProject } from "@/lib/measurements";
import { spokenDistances } from "@/lib/spoken-distance";
import { resolveRecording } from "@/lib/voice-recording";

/** Nagranie, w którym model nie podał żadnego położenia (bywa, że je gubi). */
function projectOf(spoken: string, patch: Record<string, unknown>) {
  const before = createMeasurementProject("Test", "ul. Testowa 1", "pomiar-test");
  const outcome = resolveRecording({
    before,
    current: before,
    latest: before,
    text: spoken,
    spoken,
    isAppended: false,
    parsed: { ok: true, data: [] },
    layoutPatch: toLayoutPatch({
      walls: [{ id: "A", lengthMm: 4000 }],
      heightMm: 2600,
      ...patch,
    }),
  } as never);
  if (outcome.kind !== "save") throw new Error(`nie zapisano: ${outcome.kind}`);
  return outcome.project;
}

const unit = (label: string, widthMm: number) => ({
  label,
  widthMm,
  wallId: "A",
  alongMm: null,
  side: null,
  heightMm: null,
  depthMm: null,
});
const opening = (kind: string, widthMm: number, alongMm: number | null) => ({
  kind,
  wallId: "A",
  widthMm,
  alongMm,
});
const socket = { kind: "socket", wallId: "A", alongMm: null, heightMm: 300 };

type Ref = "od lewej" | "od prawej" | "od rogu" | "od okna" | "od drzwi";
const AMOUNTS = [
  "500",
  "50 cm",
  "500 mm",
  "pięćset",
  "pięćdziesiąt centymetrów",
  "pięćset milimetrów",
];
const variants = (ref: Ref) =>
  AMOUNTS.flatMap((amount) => [`${amount} ${ref}`, `${ref} ${amount}`]);

/** Ściana 4000: komoda 800, gniazdko i okno 900 w tej odległości od lewej albo od prawej ściany. */
const FROM_WALL = {
  "od lewej": { unit: 500, socket: 500, opening: 500 },
  "od prawej": { unit: 4000 - 500 - 800, socket: 3500, opening: 4000 - 500 - 900 },
  "od rogu": { unit: 500, socket: 500, opening: 500 },
} as const;

describe("odległość od ściany: liczba przed i po, cyframi i słownie, z cm/mm i bez", () => {
  for (const ref of ["od lewej", "od prawej", "od rogu"] as const) {
    it.each(variants(ref))("%s", (phrase) => {
      const expected = FROM_WALL[ref];
      const furniture = projectOf(`Ściana A 4000. Na A komoda 800, ${phrase}.`, {
        placements: [unit("Komoda", 800)],
      });
      const fitting = projectOf(`Ściana A 4000. Na A gniazdko ${phrase} na wysokości 300.`, {
        installations: [socket],
      });
      const window = projectOf(`Ściana A 4000. Na A okno 900, ${phrase}.`, {
        openings: [opening("window", 900, null)],
      });
      expect([
        furniture.measurements[0]!.placement!.alongMm,
        fitting.layout!.installations[0]!.alongMm,
        window.layout!.openings[0]!.alongMm,
      ]).toEqual([expected.unit, expected.socket, expected.opening]);
    });
  }
});

describe("odległość od okna i od drzwi", () => {
  // Otwór-punkt odniesienia stoi na 2000–2900. Mebel 800 i drugi otwór 800 nie mieszczą się
  // z prawej (2900 + 500 + 800 > 4000), więc stają z lewej; gniazdko (punkt) — z prawej.
  for (const [ref, kind, word, other, otherWord] of [
    ["od okna", "window", "okno", "door", "drzwi"],
    ["od drzwi", "door", "drzwi", "window", "okno"],
  ] as const) {
    it.each(variants(ref))("%s", (phrase) => {
      const base = `Ściana A 4000. Na A ${word} 900, 2000 od lewej.`;
      const anchor = opening(kind, 900, 2000);
      const furniture = projectOf(`${base} Na A komoda 800, ${phrase}.`, {
        openings: [anchor],
        placements: [unit("Komoda", 800)],
      });
      const fitting = projectOf(`${base} Na A gniazdko ${phrase} na wysokości 300.`, {
        openings: [anchor],
        installations: [socket],
      });
      const second = projectOf(`${base} Na A ${otherWord} 800, ${phrase}.`, {
        openings: [anchor, opening(other, 800, null)],
      });
      expect([
        furniture.measurements[0]!.placement!.alongMm,
        fitting.layout!.installations[0]!.alongMm,
        second.layout!.openings.find((o) => o.kind === other)!.alongMm,
      ]).toEqual([700, 3400, 700]);
    });
  }

  it("strona powiedziana w zdaniu wygrywa; bez niej aplikacja mówi, że ją przyjęła", () => {
    const patch = {
      openings: [opening("window", 900, 1500)],
      placements: [unit("Komoda", 600)],
    };
    const guessed = projectOf(
      "Ściana A 4000. Na A okno 900, 1500 od lewej. Na A komoda 600, 300 od okna.",
      patch,
    );
    expect(guessed.measurements[0]!.placement!.alongMm).toBe(2700);
    expect(missingDimensions(guessed).map((line) => line.text)).toContain(
      "Stronę od okna przyjęła aplikacja — sprawdź",
    );
    const said = projectOf(
      "Ściana A 4000. Na A okno 900, 1500 od lewej. Na A komoda 600, w lewo od okna 300.",
      patch,
    );
    expect(said.measurements[0]!.placement!.alongMm).toBe(600);
    expect(missingDimensions(said).map((line) => line.text)).not.toContain(
      "Stronę od okna przyjęła aplikacja — sprawdź",
    );
  });
});

describe("inne zapisy i fałszywe trafienia", () => {
  it.each([
    ["od lewej strony 500", 500, "left"],
    ["od lewego rogu 500", 500, "left"],
    ["od prawego rogu 1,20 m", 1200, "right"],
    ["1,5 metra od narożnika", 1500, "left"],
  ])("%s", (text, mm, ref) => {
    expect(spokenDistances(text)).toMatchObject([{ mm, ref }]);
  });

  it.each([
    "Na A od lewej szafki dolne 600, 600.",
    "Na A od lewej 600, 800 pod zlew, 600.",
    "Na A od lewej 600 szerokości szafka.",
    "Dwa gniazdka na 1500 i 2100 od lewej.",
    "Zlew od lewej, obok zmywarka 600.",
  ])("to nie jest odległość: %s", (text) => {
    expect(spokenDistances(text)).toEqual([]);
  });

  it("dwie komody: każda bierze swoją odległość", () => {
    const project = projectOf(
      "Ściana A 4000. Na A komoda 800, od lewej 100, komoda 600, od prawej 200.",
      {
        placements: [unit("Komoda", 800), unit("Komoda", 600)],
      },
    );
    expect(project.measurements.map((m) => m.placement!.alongMm)).toEqual([100, 3200]);
  });
});

describe("liczby obok „od lewej”, które nie są odległością", () => {
  it("szerokość przed i położenie po: liczy się ta po", () => {
    expect(spokenDistances("Okno 1200 od lewej 1800.")).toMatchObject([{ mm: 1800 }]);
  });

  it("„od lewej na 800” to wysokość, nie druga odległość", () => {
    expect(spokenDistances("Gniazdko na A 900 od lewej na 800.")).toMatchObject([{ mm: 900 }]);
  });

  it("dwa okna wyliczone po jednym słowie: nic nie nadpisuje się nawzajem", () => {
    const project = projectOf(
      "Ściana A 4000. Na A dwa okna: pierwsze na 500 od lewej, szerokość 900, drugie na 2600 od lewej, szerokość 1200.",
      { openings: [opening("window", 900, null), opening("window", 1200, null)] },
    );
    expect(project.layout!.openings.map((o) => o.alongMm)).toEqual([500, 2600]);
  });
});
