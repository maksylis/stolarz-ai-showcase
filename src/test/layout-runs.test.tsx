import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MeasurementEditor } from "@/components/furniture/MeasurementEditor";
import { layoutData, LayoutPlanView, WallView } from "@/components/layout/LayoutViews";
import { createLayout, type RoomLayout } from "@/lib/layout";
import type { Installation, Opening } from "@/lib/layout-items";
import { counterTop, placeFurniture } from "@/lib/layout-placement";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type FurniturePlacement,
  type MeasurementItem,
} from "@/lib/measurements";

const cabinet = (
  id: string,
  label: string,
  [h, w, d]: [number, number, number],
  placement?: Partial<FurniturePlacement>,
  drawers = 0,
): MeasurementItem => ({
  id,
  label,
  valueMm: h,
  dimensions: { heightMm: h, widthMm: w, depthMm: d },
  interior: {
    plinthMm: 100,
    columns: drawers ? [{ widthMm: null, shelves: 0, rods: 0, drawers }] : [],
  },
  ...(placement ? { placement: { wallId: "A", alongMm: null, ...placement } } : {}),
});

const window = (patch: Partial<Opening> = {}): Opening => ({
  id: "okno",
  kind: "window",
  wallId: "B",
  alongMm: 700,
  widthMm: 900,
  heightMm: 1200,
  bottomMm: 900,
  hinge: "left",
  opensInward: true,
  frameMm: 0,
  sill: { topMm: 900, thicknessMm: 20, projectionMm: 50, sideOverhangMm: 0 },
  revealMm: 150,
  counterInNiche: false,
  ...patch,
});
const install = (patch: Partial<Installation>): Installation => ({
  id: "i",
  kind: "socket",
  wallId: "A",
  alongMm: 0,
  heightMm: null,
  floorFromWallMm: null,
  protrudeMm: null,
  widthMm: null,
  sizeHeightMm: null,
  diameterMm: null,
  toAlongMm: null,
  toHeightMm: null,
  ...patch,
});

const kitchen = (extra: Partial<RoomLayout> = {}, items: MeasurementItem[] = []) => {
  const project = createMeasurementProject("Kuchnia", "Test", "k", "furniture");
  project.layout = { ...createLayout("L", [1600, 3600]), heightMm: 2600, ...extra };
  project.measurements = items.length
    ? items
    : [
        cabinet("a1", "Szafka dolna", [820, 800, 560], { wallId: "A" }),
        cabinet("a2", "Szafka dolna zmywarka", [820, 600, 560], { wallId: "A" }),
        cabinet("b1", "Szafka dolna zlewowa", [820, 900, 560], { wallId: "B" }),
        cabinet("b2", "Szafka dolna", [820, 600, 560], { wallId: "B" }, 3),
        cabinet("u1", "Szafka wisząca", [720, 800, 320], { wallId: "B" }),
        cabinet("x", "Komoda", [900, 1200, 450]),
      ];
  return project;
};
const titles = (project: ReturnType<typeof kitchen>) =>
  analyzeRedFlags(project.measurements, project.layout).map((flag) => flag.title);

describe("runs of cabinets on walls", () => {
  it("lines cabinets up, starts the next wall after the corner and a 50 mm filler", () => {
    const project = kitchen();
    const placement = placeFurniture(project, project.layout!);
    const at = (id: string) => placement.placed.find((unit) => unit.unit.id === id)!;
    expect([at("a1").alongMm, at("a2").alongMm]).toEqual([0, 800]);
    // Ściana B: za głębokością ciągu A (560 + front 18) i blendą 50 mm.
    expect([at("b1").alongMm, at("b2").alongMm]).toEqual([628, 1528]);
    // Szafki wiszące mają własny ciąg (na A nie ma wiszących — od narożnika).
    expect(at("u1")).toMatchObject({ alongMm: 0, level: "upper", bottomMm: 1400 });
    expect(placement.unassigned.map((unit) => unit.id)).toEqual(["x"]);
    expect(placement.blendas).toEqual([
      expect.objectContaining({
        wallId: "B",
        alongMm: 578,
        widthMm: 50,
        distMm: 560,
        level: "floor",
      }),
    ]);
    // Blat ściany A zajmuje narożnik, blat ściany B zaczyna się za nim.
    expect(
      placement.counters.map((piece) => [piece.wallId, piece.fromMm, piece.toMm, piece.depthMm]),
    ).toEqual([
      ["A", 0, 1600, 598],
      ["B", 598, 2128, 598],
    ]);
    expect(counterTop(placement.counters[0]!)).toBe(858);
  });

  it("puts the countertop into the window niche when chosen", () => {
    const project = kitchen({ openings: [window({ counterInNiche: true, sill: null })] });
    const [, b] = placeFurniture(project, project.layout!).counters;
    expect(b!.niches).toEqual([{ fromMm: 700, toMm: 1600, depthMm: 150 }]);
  });
});

describe("run audit", () => {
  it("checks corners, filler strips and long countertops", () => {
    const moved = (along: number) =>
      kitchen({}, [
        cabinet("a1", "Szafka dolna", [820, 1400, 560], { wallId: "A" }),
        cabinet("b1", "Szafka dolna", [820, 800, 560], { wallId: "B", alongMm: along }),
      ]);
    expect(titles(moved(300))).toContain("Szafki kolidują w narożniku");
    // Ciąg B tuż przed frontem szafki A (22 mm): jej drzwi uderzą w bok szafki z B.
    expect(titles(moved(600))).toContain("Front szafki w narożniku się nie otworzy");
    expect(titles(moved(628))).toEqual([]);

    // Ściana B ma 3600 mm: 2000 + 1500 mieści się, ale blat 3500 mm trzeba łączyć.
    const long = kitchen({}, [
      cabinet("b1", "Szafka dolna", [820, 2000, 560], { wallId: "B" }),
      cabinet("b2", "Szafka dolna", [820, 1500, 560], { wallId: "B" }),
    ]);
    expect(titles(long)).toContain("Blat dłuższy niż 3000 mm");
    // 2000 + 2000 się nie mieści: druga szafka nie stoi za ścianą (ani jej blat), audyt to zgłasza.
    const tooLong = kitchen({}, [
      cabinet("b1", "Szafka dolna", [820, 2000, 560], { wallId: "B" }),
      cabinet("b2", "Szafka dolna", [820, 2000, 560], { wallId: "B" }),
    ]);
    expect(titles(tooLong)).toContain("Zabudowa dłuższa niż ściana B");
    expect(titles(tooLong)).not.toContain("Blat dłuższy niż 3000 mm");
  });

  it("checks that a cabinet door swings past furniture on the next wall", () => {
    // Słupek 1200 (dwa skrzydła po 600) kończy się w narożniku; na ścianie B, 400 mm przed jego
    // frontem, regał. Prawe skrzydło ma zawiasy od narożnika.
    const project = (rackDepth: number, sliding = false) => {
      const tall = cabinet("t", "Słupek", [2000, 1200, 560], { wallId: "A", alongMm: 400 });
      return kitchen({}, [
        sliding ? { ...tall, slidingDoors: true } : tall,
        cabinet("r", "Regał", [2000, 600, rackDepth], { wallId: "B", alongMm: 978 }),
      ]);
    };
    const flags = (p: ReturnType<typeof kitchen>) =>
      analyzeRedFlags(p.measurements, p.layout).filter(
        (flag) => flag.title === "Drzwi mebla uderzą w inny mebel",
      );
    // Płytki regał (100) przy samym narożniku: skrzydło z zawiasami z lewej go mija, dwa po 300 też.
    const shallow = flags(project(100));
    expect(shallow).toHaveLength(1);
    expect(shallow[0]!.description).toMatch(/prawe skrzydło \(2\. z 2, 600 mm, zawiasy z prawej\)/);
    expect(shallow[0]!.description).toMatch(
      /Rozwiązanie: zawiasy z lewej, dwa węższe skrzydła \(po 300 mm\), drzwi przesuwne albo odsunięcie regału 02\./,
    );
    // Regał 300: zawiasy z lewej też go nie miną — nie doradzamy ich.
    const deep = flags(project(300));
    expect(deep).toHaveLength(1);
    expect(deep[0]!.description).not.toMatch(/zawiasy z lewej,/);
    expect(flags(project(300, true))).toEqual([]);
  });

  it("checks the window sill, the faucet and an inward window sash", () => {
    // Wisząca szafka stoi częściowo przed oknem; ta flaga ma osobny test niżej.
    const sillTitles = (project: ReturnType<typeof kitchen>) =>
      // Zmywarka w tej kuchni kończy się 200 mm przed narożnikiem (osobna reguła, test narożników).
      titles(project).filter(
        (title) => title !== "Szafka górna zasłania okno" && title !== "Narożnik zasłonięty",
      );
    expect(titles(kitchen({ openings: [window()] }))).toContain("Szafka górna zasłania okno");
    const high = { topMm: 1200, thicknessMm: 20, projectionMm: 50, sideOverhangMm: 0 };
    // Wysokie okno nie ma kolizji z blatem ani baterią, ale wisząca szafka stoi przed nim.
    expect(sillTitles(kitchen({ openings: [window({ bottomMm: 1200, sill: high })] }))).toEqual([]);
    // Okno nisko nad zlewem: blat mieści się pod parapetem, ale bateria zahaczy o skrzydło.
    expect(sillTitles(kitchen({ openings: [window()] }))).toEqual([
      "Bateria może blokować skrzydło okna",
    ]);
    const low = kitchen({
      openings: [
        window({ sill: { topMm: 860, thicknessMm: 20, projectionMm: 50, sideOverhangMm: 0 } }),
      ],
    });
    expect(sillTitles(low)).toContain("Blat wyżej niż spód parapetu");
    const niche = kitchen({
      openings: [
        window({
          counterInNiche: true,
          sill: { topMm: 860, thicknessMm: 20, projectionMm: 50, sideOverhangMm: 0 },
        }),
      ],
    });
    expect(sillTitles(niche)).not.toContain("Blat wyżej niż spód parapetu");
    expect(sillTitles(kitchen({ openings: [window({ bottomMm: 1000 })] }))).toContain(
      "Bateria może blokować skrzydło okna",
    );
  });

  it("checks doors, sockets, risers, valves and vents behind the cabinets", () => {
    const door: Opening = {
      ...window(),
      id: "drzwi",
      kind: "door",
      wallId: "A",
      alongMm: 2000,
      widthMm: 900,
      bottomMm: 0,
      heightMm: 2050,
      sill: null,
      revealMm: null,
    };
    // Szafka z podaną odległością stoi, gdzie kazano — w otworze drzwi.
    const fixed = [cabinet("a1", "Szafka dolna", [820, 800, 560], { wallId: "A", alongMm: 600 })];
    expect(titles(kitchen({ openings: [{ ...door, alongMm: 300 }] }, fixed))).toContain(
      "Szafka zasłania drzwi",
    );
    // Bez podanej odległości szafka sama staje za drzwiami.
    const free = kitchen({ openings: [{ ...door, alongMm: 0, widthMm: 700 }] });
    expect(titles(free)).not.toContain("Szafka zasłania drzwi");
    expect(
      placeFurniture(free, free.layout!).placed.find((unit) => unit.unit.id === "a1")!.alongMm,
    ).toBe(700);
    // Skrzydło otwierane do środka zahacza o szafki stojące w jego zasięgu.
    expect(titles(kitchen({ openings: [{ ...door, alongMm: 700, hinge: "right" }] }))).toContain(
      "Kolizja ze skrzydłem drzwi",
    );

    const checks = (installation: Partial<Installation>) =>
      titles(kitchen({ installations: [install(installation)] }));
    expect(checks({ alongMm: 1100, heightMm: 300 })).toContain(
      "Gniazdko za urządzeniem do zabudowy",
    );
    expect(checks({ alongMm: 400, heightMm: 840 })).toContain("Gniazdko na wysokości blatu");
    expect(checks({ alongMm: 805, heightMm: 600 })).toContain("Gniazdko trafia w bok szafki");
    const riser = (patch: Partial<Installation>) =>
      titles(kitchen({ installations: [install({ kind: "riser", ...patch })] }, fixed));
    expect(riser({ alongMm: 700, diameterMm: 110 })).toContain("Pion koliduje z korpusem");
    // Obudowa pionu 250 × 250 od 500 mm zachodzi na szafkę od 600.
    expect(riser({ alongMm: 500, widthMm: 250, protrudeMm: 250 })).toContain(
      "Pion koliduje z korpusem",
    );
    expect(riser({ alongMm: 300, widthMm: 250, protrudeMm: 250 })).not.toContain(
      "Pion koliduje z korpusem",
    );
    expect(
      checks({ kind: "pipe", alongMm: 100, toAlongMm: 1000, heightMm: 500, protrudeMm: 30 }),
    ).toContain("Rura koliduje z korpusem");
    expect(
      checks({ kind: "water", wallId: "B", alongMm: 1700, heightMm: 400, protrudeMm: 60 }),
    ).toContain("Szuflady kolidują z przyłączem");
    expect(
      checks({ kind: "vent", alongMm: 100, heightMm: 300, widthMm: 150, sizeHeightMm: 150 }),
    ).toContain("Szafka zasłania kratkę wentylacyjną");
    expect(
      checks({ kind: "radiator", alongMm: 100, heightMm: 150, widthMm: 600, sizeHeightMm: 500 }),
    ).toContain("Szafka zasłania grzejnik");
  });
});

describe("drawings and editor", () => {
  afterEach(cleanup);

  it("draws placed cabinets, countertops and fillers on the plan and the walls", () => {
    const data = layoutData(kitchen())!;
    const plan = render(<LayoutPlanView data={data} />).container;
    expect(plan.querySelectorAll("[data-placed]")).toHaveLength(5);
    expect(plan.querySelectorAll("[data-counter]")).toHaveLength(2);
    expect(plan.querySelector('[data-blenda="B"]')).toBeTruthy();
    cleanup();
    const wall = render(<WallView data={data} wallId="B" />).container;
    expect(
      [...wall.querySelectorAll("[data-placed]")].map((el) => el.getAttribute("data-placed")),
    ).toEqual(["b1", "b2", "u1"]);
    expect(wall.querySelector('[data-counter="B"]')?.textContent).toBe(
      "blat 1530 × 598 · góra 858",
    );
  });

  it("assigns a cabinet to a wall in the editor", () => {
    const onSave = vi.fn((_item: MeasurementItem) => true);
    const item = cabinet("x", "Komoda", [900, 1200, 450]);
    render(
      <MeasurementEditor
        item={item}
        furnitureDefault
        walls={["A", "B"]}
        onClose={() => {}}
        onSave={onSave}
      />,
    );
    fireEvent.change(screen.getByLabelText("Ustawienie"), { target: { value: "B" } });
    fireEvent.change(screen.getByLabelText("Od lewego końca (mm)"), { target: { value: "1200" } });
    fireEvent.click(screen.getByText("Zapisz wymiar"));
    expect(onSave.mock.calls[0]![0].placement).toEqual({ wallId: "B", alongMm: 1200 });
  });
});

describe("corner only when the neighbouring run reaches it", () => {
  it("starts the next wall at the corner when the previous run ends far from it", () => {
    const project = kitchen(
      {
        walls: [
          { id: "A", lengthMm: 3000 },
          { id: "B", lengthMm: 3600 },
        ],
      },
      [
        cabinet("a1", "Szafka dolna", [820, 800, 560], { wallId: "A" }),
        cabinet("a2", "Słupek lodówka", [2100, 600, 580], { wallId: "A" }),
        cabinet("b1", "Szafka dolna", [820, 900, 560], { wallId: "B" }),
      ],
    );
    const placement = placeFurniture(project, project.layout!);
    expect(placement.placed.find((unit) => unit.unit.id === "b1")!.alongMm).toBe(0);
    expect(placement.blendas).toEqual([]);
    // Słupek bez blatu; blat ściany A nie przechodzi nad nim do narożnika.
    expect(placement.counters.map((piece) => [piece.wallId, piece.fromMm, piece.toMm])).toEqual([
      ["A", 0, 800],
      ["B", 0, 900],
    ]);
  });
});
