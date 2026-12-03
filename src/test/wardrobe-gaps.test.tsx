import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildBom } from "@/lib/bom";
import { getFronts, getCabinetUnits } from "@/lib/furniture";
import { placeFurniture } from "@/lib/layout-placement";
import { guardLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import { isInteriorPart } from "@/lib/wardrobe-voice";
import { dropUnspoken } from "@/lib/spoken-guard";
import type { MeasurementItem } from "@/lib/measurements";
import { play } from "./scenarios/play";

afterEach(cleanup);

const column = (extra: Record<string, unknown> = {}) => ({
  widthMm: null,
  shelves: 0,
  rods: 0,
  drawers: 0,
  ...extra,
});

describe("interior parts are not furniture", () => {
  it("shelf, rod and drawer names are module equipment; real furniture stays", () => {
    expect(["Półka pawlaczowa", "Drążek", "Szuflady", "Wieszak"].map(isInteriorPart)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(
      ["Szafka z szufladami", "Regał z półkami", "Szafa", "Półka"].map(isInteriorPart),
    ).toEqual([false, false, false, false]);
  });

  it("the guard drops them from the placements", () => {
    const patch = guardLayoutPatch(
      toLayoutPatch({
        placements: [
          { label: "Zabudowa otwarta", wallId: "A", widthMm: 2100 },
          { label: "Półka pawlaczowa", wallId: "A", widthMm: 700 },
          { label: "Drążek", wallId: "A", heightMm: 2050 },
        ],
      }),
      "Zabudowa otwarta 2100, półka pawlaczowa na 2150, drążek na 2050.",
    );
    expect(patch.placements.map((p) => p.label)).toEqual(["Zabudowa otwarta"]);
  });
});

describe("wardrobe room (garderoba L)", () => {
  const room = () =>
    play({
      title: "Garderoba",
      source: "recorded",
      mode: "room",
      text: "Garderoba L, ściana A 2100, ściana B 1700, wysokość 2650. Na ścianie A zabudowa otwarta o głębokości 550, trzy moduły po 700, w każdym półka pawlaczowa na 2150 i drążek na 2050. Na ścianie B od 550 do końca ściany regał z półkami co 320 o głębokości 400.",
      payload: {
        items: [
          {
            label: "Garderoba",
            heightMm: 2650,
            widthMm: 2100,
            depthMm: null,
            interior: {
              plinthMm: null,
              columns: [
                column({
                  widthMm: 700,
                  shelves: 1,
                  rods: 1,
                  shelvesHeights: [2150],
                  rodsHeights: [2050],
                }),
                column(),
                column(),
              ],
            },
          },
        ],
      },
      patch: {
        shape: "L",
        walls: [
          { id: "A", lengthMm: 2100 },
          { id: "B", lengthMm: 1700 },
        ],
        heightMm: 2650,
        placements: [
          { label: "Zabudowa otwarta", wallId: "A", widthMm: 2100, depthMm: 550 },
          { label: "Półka pawlaczowa", wallId: "A", widthMm: 700, heightMm: 2150 },
          { label: "Regał z półkami", wallId: "B", alongMm: 550, depthMm: 400 },
        ],
      },
    });

  it("repeats the equipment in every module and keeps it as one open unit", () => {
    const played = room();
    const open = played.cabinets.find((c) => c.label === "Zabudowa otwarta")!;
    expect(open.columns).toEqual([
      [1, 1, 0],
      [1, 1, 0],
      [1, 1, 0],
    ]);
    expect(open.size).toEqual([2650, 2100, 550]);
    expect(open.open).toBe(true);
    expect(open.fronts).toBe(0);
  });

  it("flags a switch hidden behind the side of the neighbouring wall build-in", () => {
    const played = play({
      title: "Garderoba",
      source: "recorded",
      mode: "room",
      text: "Garderoba L, ściana A 2100, ściana B 1700, wysokość 2650. Na ścianie A zabudowa otwarta o głębokości 550. Włącznik na ścianie B na 250 od lewej na wysokości 1150.",
      payload: { items: [] },
      patch: {
        shape: "L",
        walls: [
          { id: "A", lengthMm: 2100 },
          { id: "B", lengthMm: 1700 },
        ],
        heightMm: 2650,
        installations: [{ kind: "switch", wallId: "B", alongMm: 250, heightMm: 1150 }],
        placements: [{ label: "Zabudowa otwarta", wallId: "A", widthMm: 2100, depthMm: 550 }],
      },
    });
    expect(played.flags.map((flag) => flag.title)).toContain(
      "Włącznik za zabudową sąsiedniej ściany",
    );
  });

  it("goes up to the ceiling and 'od 550 do końca ściany' is the rest of the wall", () => {
    const played = room();
    expect(played.placed["B:floor"]).toEqual([["Regał z półkami", 550, 1150, 2650]]);
  });

  it("an open build-in has no front, no corner blenda and no false collision", () => {
    const played = room();
    const titles = played.flags.map((flag) => flag.title);
    expect(titles).not.toContain("Szafki kolidują w narożniku");
    expect(titles).not.toContain("Zabudowa dłuższa niż ściana A");
    const bom = buildBom(played.project);
    expect(bom.fronts.doors).toBe(0);
  });
});

describe("shelves from 'co N'", () => {
  const cabinet = (spoken: string, columns: unknown[]) =>
    play({
      title: "Szafa",
      source: "recorded",
      text: spoken,
      payload: {
        items: [
          {
            label: "Szafa",
            heightMm: 2400,
            widthMm: 1800,
            depthMm: 600,
            interior: { plinthMm: null, columns },
          },
        ],
      },
    });

  it("counts the shelves that fit instead of leaving none or inventing heights", () => {
    const played = cabinet(
      "Szafa 2400 na 1800 na 600. W lewym module półki co 350 od dołu do góry, w prawym od dołu trzy szuflady i wyżej półki co 400.",
      [
        column({
          rods: 1,
          rodsHeights: [2100],
          shelvesSpacingMm: 350,
          shelvesLayout: "from_bottom",
        }),
        column({
          drawers: 3,
          shelves: 2,
          shelvesSpacingMm: 400,
          shelvesLayout: "from_bottom",
          shelvesHeights: [400, 800],
        }),
      ],
    );
    const [left, right] = played.cabinets[0]!.columns;
    // 2400 − 2 × 18 = 2364 wolnego; od dołu co 350 mieści 6 półek, bez drążka z "nie wiadomo skąd".
    expect(left).toEqual([6, 0, 0]);
    expect(right![0]).toBeGreaterThan(2);
    expect(right![2]).toBe(3);
    const titles = played.flags.map((flag) => flag.title);
    expect(titles).not.toContain("Półka koliduje z szufladami");
  });

  it("shelf heights count only when said as 'na wysokości N'", () => {
    const item = (heights: number[]): MeasurementItem => ({
      id: "m",
      label: "Szafa",
      valueMm: 2400,
      dimensions: { heightMm: 2400, widthMm: 800, depthMm: 600 },
      interior: {
        plinthMm: null,
        columns: [column({ shelves: heights.length, shelvesHeights: heights }) as never],
      },
    });
    const kept = dropUnspoken([], [item([400, 800])], "Szafa, półki na wysokości 400 i 800.");
    expect(kept[0]!.interior!.columns[0]!.shelvesHeights).toEqual([400, 800]);
    const dropped = dropUnspoken([], [item([400, 800])], "Szafa, półki co 400, szuflady 800.");
    expect(dropped[0]!.interior!.columns[0]!.shelvesHeights).toBeUndefined();
  });
});

describe("niche wardrobe with side blendas", () => {
  const niche = () =>
    play({
      title: "Szafa we wnęce",
      source: "recorded",
      text: "Szafa we wnęce 2460, wysokość 2620, głębokość 620. Po bokach blendy wyrównujące po 30, trzy równe moduły po 800. Na tylnej ścianie gniazdko 230 V na 350 od lewej na wysokości 450.",
      payload: {
        items: [
          {
            label: "Szafa we wnęce",
            heightMm: 2620,
            widthMm: 2460,
            depthMm: 620,
            interior: {
              plinthMm: null,
              columns: [
                column({ widthMm: 800, rods: 1 }),
                column({ widthMm: 800 }),
                column({ widthMm: 800 }),
              ],
            },
          },
        ],
      },
      patch: {
        installations: [{ kind: "socket", wallId: "A", alongMm: 350, heightMm: 450 }],
        placements: [{ label: "Szafa", wallId: "A", widthMm: 2460, heightMm: 2620, depthMm: 620 }],
      },
    });

  it("the body is niche − 2 × blenda, the blendas are two separate parts", () => {
    const played = niche();
    const cab = played.cabinets[0]!;
    expect(cab.size).toEqual([2620, 2400, 620]);
    expect(cab.details).toEqual([["Blenda boczna", 2, "30"]]);
    expect(played.flags.map((flag) => flag.title)).not.toContain(
      "Szerokości sekcji nie pasują do mebla",
    );
    // Szafa stoi między blendami: od lewej blendy.
    expect(played.placed["A:floor"]).toEqual([["Szafa we wnęce", 30, 2400, 2620]]);
  });

  it("the socket on the back wall stays in the layout and the audit shows it", () => {
    const played = niche();
    expect(played.project.layout?.installations).toHaveLength(1);
    expect(played.flags.map((flag) => flag.title)).toContain("Gniazdko za szafą");
  });

  it("the blendas stand on both sides of the body (2D, 3D) and are in the BOM", () => {
    const played = niche();
    const placement = placeFurniture(played.project, played.project.layout!);
    expect(placement.blendas.map((b) => [b.wallId, b.alongMm, b.widthMm])).toEqual([
      ["A", 0, 30],
      ["A", 2430, 30],
    ]);
    const bom = buildBom(played.project);
    expect(bom.boards).toContainEqual(
      expect.objectContaining({ name: "Blenda boczna", lengthMm: 2620, widthMm: 30, count: 2 }),
    );
  });

  it("closed wardrobes keep their doors", () => {
    const [unit] = getCabinetUnits(niche().project);
    expect(unit!.open).toBeUndefined();
    expect(getFronts(unit!).length).toBeGreaterThan(0);
  });
});
