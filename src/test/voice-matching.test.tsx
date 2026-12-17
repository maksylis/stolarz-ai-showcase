import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { placeFurniture } from "@/lib/layout-placement";
import { guardLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import { play, type Scenario } from "./scenarios/play";

afterEach(cleanup);

/**
 * Prawdziwe nagranie (2026-12-03): lista mebli od modelu ma inne nazwy niż ustawienia od układu
 * ("Szafka dolna pod zlew" i "Zlew", "Szafka dolna narożna" i "Narożna" + "Ślepa").
 * Odtworzone z zapisu projektu; każde ustawienie musi trafić w swoją szafkę, bez duplikatów.
 */
const recorded = (): Scenario => ({
  title: "Kuchnia L z oknem i grzejnikiem (nagranie)",
  source: "simulated",
  text: "Kuchnia w L, ściana A 3100, ściana B 2200, wysokość 250. Na A szafka dolna 600, pod zlew 800. Zmywarka 600, potem narożna, ślepa 1050. Na B dwie dolne po 800.",
  items: [
    ["Szafka dolna", 820, 600, 560],
    ["Szafka dolna pod zlew", 820, 800, 560],
    ["Szafka dolna narożna", 820, 1050, 560],
    ["Szafka dolna", 820, 800, 560],
  ],
  patch: {
    shape: "L",
    walls: [
      { id: "A", lengthMm: 3100 },
      { id: "B", lengthMm: 2200 },
    ],
    heightMm: 2500,
    placements: [
      { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
      { label: "Zlew", wallId: "A", alongMm: null, side: null, widthMm: 800 },
      { label: "Zmywarka", wallId: "A", alongMm: null, side: null, widthMm: 600 },
      { label: "Narożna", wallId: "A", alongMm: null, side: null },
      { label: "Ślepa", wallId: "A", alongMm: null, side: null, widthMm: 1050 },
      { label: "Dolna", wallId: "B", alongMm: null, side: null, widthMm: 800 },
      { label: "Dolna", wallId: "B", alongMm: null, side: null, widthMm: 800 },
    ],
  },
});

describe("placements from the layout model match the furniture list", () => {
  it("no duplicates: every spoken cabinet exists once", () => {
    const played = play(recorded());
    const names = played.project.measurements.map((item) => item.label);
    // 4 z listy + zmywarka i druga dolna na B (których lista nie miała) = 6 szafek, nie 10.
    expect(names).toHaveLength(6);
    expect(played.project.measurements.every((item) => item.placement)).toBe(true);
  });

  it("'narożna, ślepa 1050' is one blind cabinet, so the run fits wall A", () => {
    const played = play(recorded());
    const onA = played.placed["A:floor"]!;
    expect(onA.map((unit) => unit[2])).toEqual([600, 800, 600, 1050]);
    expect(played.flags.map((flag) => flag.title)).not.toContain("Zabudowa dłuższa niż ściana A");
    const blind = played.project.measurements.find((item) => /ślep/iu.test(item.label));
    expect(blind?.dimensions?.widthMm).toBe(1050);
  });
});

describe("window range 'od 900 do 2300'", () => {
  const withWindow = (opening: Record<string, unknown>): Scenario => ({
    title: "Okno",
    source: "simulated",
    text: "Kuchnia w L, ściana A 3100, ściana B 2200, wysokość 2500. Okno 1200 szerokości od 900 do 2300.",
    items: [["Szafka dolna", 820, 600, 560]],
    patch: {
      shape: "L",
      walls: [
        { id: "A", lengthMm: 3100 },
        { id: "B", lengthMm: 2200 },
      ],
      heightMm: 2500,
      openings: [{ kind: "window", wallId: "B", widthMm: 1200, ...opening }],
      placements: [{ label: "Szafka dolna", wallId: "A", alongMm: null, side: null }],
    },
  });

  it("2300 is the top of the window, not a sill above its bottom edge", () => {
    const played = play(withWindow({ bottomMm: 900, sillTopMm: 2300 }));
    const window = played.project.layout!.openings[0]!;
    // "Od 900 do 2300" padło w zdaniu, a rozpiętość (1400) nie jest szerokością okna (1200):
    // to dół i góra okna z pomiaru, nie przyjęte.
    expect(window).toMatchObject({ bottomMm: 900, heightMm: 1400 });
    expect(window.assumedHeights).toBeUndefined();
    expect(window.sill).toBeNull();
  });

  it("a range the sentence does not contain stays to be confirmed", () => {
    const played = play({
      ...withWindow({ bottomMm: 900, sillTopMm: 2300 }),
      text: "Kuchnia w L, ściana A 3100, ściana B 2200, wysokość 2500. Okno 1200 szerokości.",
    });
    expect(played.project.layout!.openings[0]).toMatchObject({ assumedHeights: true });
  });
});

describe("overflow message explains the corner", () => {
  it("names the corner share of the start of the wall (bodies + front + corner blenda)", () => {
    const played = play({
      title: "Kuchnia",
      source: "simulated",
      text: "Kuchnia w L, ściana A 1700, ściana B 2200. Szafka dolna 600, 600, 500 na A. Dwie dolne po 800 na B.",
      items: [
        ["Szafka dolna", 820, 600, 560],
        ["Szafka dolna", 820, 600, 560],
        ["Szafka dolna", 820, 500, 560],
        ["Szafka dolna", 820, 800, 560],
        ["Szafka dolna", 820, 800, 560],
      ],
      patch: {
        shape: "L",
        walls: [
          { id: "A", lengthMm: 1700 },
          { id: "B", lengthMm: 2200 },
        ],
        placements: [
          { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
          { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
          { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
          { label: "Szafka dolna", wallId: "B", alongMm: null, side: null },
          { label: "Szafka dolna", wallId: "B", alongMm: null, side: null },
        ],
      },
    });
    const flag = played.flags.find((f) => f.title === "Zabudowa dłuższa niż ściana B");
    expect(flag?.description).toMatch(
      /zajmuje narożnik: korpusy ściany A 560 mm \+ front 18 mm \+ blenda narożna 50 mm/,
    );
  });
});

describe("second recording: short names and a lost 'ślepa'", () => {
  // Odtworzone z zapisu projektu "test" (2026-12-03): lista mebli ma tylko "Szafka dolna", resztę
  // dało ustawienie od układu skrótami, a "ślepa" zginęła ("Narożna" 1050).
  const second = (): Scenario => ({
    title: "Kuchnia L (drugie nagranie)",
    source: "simulated",
    text: "Kuchnia w L, ściana A 3100, ściana B 2200, wysokość 250. Na A szafka dolna 600, pod zlew 800. Zmywarka 600, potem narożna, ślepa 1050. Na B dwie dolne po 800.",
    items: [["Szafka dolna", 820, 600, 560]],
    patch: {
      shape: "L",
      walls: [
        { id: "A", lengthMm: 3100 },
        { id: "B", lengthMm: 2200 },
      ],
      heightMm: 2500,
      placements: [
        { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
        { label: "Zlew", wallId: "A", alongMm: null, side: null, widthMm: 800 },
        { label: "Zmywarka", wallId: "A", alongMm: null, side: null, widthMm: 600 },
        { label: "Narożna", wallId: "A", alongMm: null, side: null, widthMm: 1050 },
        { label: "Dolna", wallId: "B", alongMm: null, side: null, widthMm: 800 },
        { label: "Dolna", wallId: "B", alongMm: null, side: null, widthMm: 800 },
      ],
    },
  });

  it("short names become kitchen cabinets with full names", () => {
    const labels = play(second()).project.measurements.map((item) => item.label);
    expect(labels).toEqual([
      "Szafka dolna",
      "Zlew",
      "Zmywarka",
      "Szafka narożna ślepa",
      "Szafka dolna",
      "Szafka dolna",
    ]);
  });

  it("every base cabinet gets a countertop, on both walls", () => {
    const played = play(second());
    const placement = placeFurniture(played.project, played.project.layout!);
    expect(placement.counters.map((c) => [c.wallId, c.fromMm, c.toMm])).toEqual([
      ["A", 0, 3100],
      ["B", 598, 2178],
    ]);
  });

  it("the spoken blind corner fits wall B without a false overflow", () => {
    const played = play(second());
    const titles = played.flags.map((flag) => flag.title);
    expect(titles).not.toContain("Zabudowa dłuższa niż ściana B");
    expect(played.placed["B:floor"]!.map((unit) => unit[1])).toEqual([578, 1378]);
  });
});

describe("window width is not its position", () => {
  const guarded = (text: string) =>
    guardLayoutPatch(
      toLayoutPatch({
        walls: [{ id: "B", lengthMm: 2200 }],
        openings: [{ kind: "window", wallId: "B", widthMm: 1200, alongMm: 1200 }],
      }),
      text,
    ).openings[0]!;

  it("'okno 1200 szerokości' said once: the window position stays unknown", () => {
    expect(guarded("Ściana B 2200, okno 1200 szerokości od 900 do 2300.")["alongMm"]).toBeNull();
  });

  it("said twice ('1200 od lewej, szerokość 1200'): both are kept", () => {
    expect(guarded("Ściana B 2200, okno 1200 od lewej, szerokość 1200.")["alongMm"]).toBe(1200);
  });
});
