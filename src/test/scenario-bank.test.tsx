import { afterEach, describe, expect, it } from "vitest";
import { cleanup } from "@testing-library/react";
import { checkCabinetInvariants, checkInvariants } from "./scenarios/invariants";
import { generateProject, generateWardrobe } from "./scenarios/generate";
import { play, type Scenario } from "./scenarios/play";
import { buildBom } from "@/lib/bom";
import { placeFurniture } from "@/lib/layout-placement";

/**
 * Bank scenariuszy z montaży: każdy plik w ./scenarios/data to jedno nagranie + odpowiedź modelu
 * + oczekiwania. Wszystkie scenariusze przechodzą też przez niezmienniki (nic się nie wywala,
 * dane 2D / 3D / raportu są spójne, opisy się nie nakładają, liczby wzięte z nagrania).
 */
const files = import.meta.glob<Scenario>("./scenarios/data/*.json", {
  eager: true,
  import: "default",
});

afterEach(cleanup);

describe("scenario bank", () => {
  for (const [path, scenario] of Object.entries(files)) {
    const id = path.replace(/^.*\//, "").replace(/\.json$/, "");
    it(`${id}: ${scenario.title}`, () => {
      const played = play(scenario);
      const want = scenario.expect ?? {};
      const layout = played.project.layout;

      if (want.openings)
        for (const opening of want.openings)
          expect(layout!.openings, `otwór ${JSON.stringify(opening)}`).toContainEqual(
            expect.objectContaining(opening),
          );
      if (want.openingCount !== undefined) expect(layout!.openings).toHaveLength(want.openingCount);
      if (want.installations) {
        const points = layout!.installations.map((i) => [i.wallId, i.kind, i.alongMm, i.heightMm]);
        for (const point of want.installations) expect(points).toContainEqual(point);
      }
      if (want.installationCount !== undefined)
        expect(layout!.installations).toHaveLength(want.installationCount);
      if (want.placed)
        for (const [key, rows] of Object.entries(want.placed))
          expect(played.placed[key], key).toEqual(rows);
      if (want.island) expect(layout!.island).toMatchObject(want.island);
      if (want.blendas)
        expect(
          placeFurniture(played.project, layout!).blendas.map((b) => [
            b.wallId,
            b.alongMm,
            b.widthMm,
          ]),
        ).toEqual(want.blendas);
      if (want.plinths)
        expect(
          buildBom(played.project).plinths.map((p) => [p.wallId, p.heightMm, p.lengthMm]),
        ).toEqual(want.plinths);
      for (const text of want.run ?? []) expect(played.run ?? "").toContain(text);
      for (const label of want.noLabels ?? [])
        expect(played.project.measurements.map((item) => item.label)).not.toContain(label);
      for (const cab of want.cabinets ?? []) {
        const found = played.cabinets.find((c) => c.label === cab.label);
        expect(found, `szafka ${cab.label}`).toBeDefined();
        if (cab.size) expect(found!.size).toEqual(cab.size);
        if (cab.columns) expect(found!.columns).toEqual(cab.columns);
        if (cab.open !== undefined) {
          expect(found!.open).toBe(cab.open);
          if (cab.open) expect(found!.fronts, `fronty ${cab.label}`).toBe(0);
        }
        if (cab.details) expect(found!.details).toEqual(cab.details);
      }

      const titles = played.flags.map((flag) => flag.title);
      for (const title of want.flags ?? []) expect(titles).toContain(title);
      for (const title of want.noFlags ?? []) expect(titles).not.toContain(title);
      for (const text of want.todo ?? [])
        expect(
          played.todo.some((item) => item.includes(text)),
          `do zmierzenia: ${text}`,
        ).toBe(true);

      // Pomiar bez układu (szafa, szafka) nie ma rysunków pomieszczenia — sprawdzamy tylko meble.
      if (layout) expect(checkInvariants(played.project, { spoken: scenario.text })).toEqual([]);
      expect(checkCabinetInvariants(played.project)).toEqual([]);
    });
  }
});

const SEEDS = Number(process.env["SCENARIO_SEEDS"] ?? 120);

/** Zbiera naruszenia z wielu losowych pomiarów; test wypisuje najczęstsze rodzaje. */
function sweep(make: (seed: number) => ReturnType<typeof generateProject>, kitchen: boolean) {
  const found = new Map<string, number[]>();
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const project = make(seed);
    const violations = [
      ...(kitchen ? checkInvariants(project, { labels: false }) : []),
      ...checkCabinetInvariants(project),
    ];
    cleanup();
    for (const violation of violations) {
      // Bez liczb: "szafka A: 3 półek zamiast 4" i "… 5 zamiast 6" to ten sam rodzaj.
      const kind = violation.replace(/-?\d+(?:[.,]\d+)?/g, "N");
      found.set(kind, [...(found.get(kind) ?? []), seed]);
    }
  }
  return [...found.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([kind, seeds]) => `${seeds.length}× ${kind}  (np. seed ${seeds.slice(0, 3).join(", ")})`);
}

describe("random measurements keep every invariant", () => {
  it("kitchens: L, U, niches and rooms with doors, windows, installations and an island", () => {
    expect(sweep(generateProject, true)).toEqual([]);
  }, 120_000);

  it("wardrobes and cabinets with drawer / shelf / rod combinations", () => {
    expect(sweep(generateWardrobe, false)).toEqual([]);
  }, 120_000);
});
