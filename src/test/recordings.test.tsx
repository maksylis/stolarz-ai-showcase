import { describe, expect, it } from "vitest";
import { buildBom } from "@/lib/bom";
import { detectRuns } from "@/lib/cabinet-run";
import { getCabinetSolids } from "@/lib/cabinet-geometry";
import { describeUnitDetails, getCabinetUnits, getFronts } from "@/lib/furniture";
import { missingDimensions } from "@/lib/layout-checklist";
import { placeFurniture } from "@/lib/layout-placement";
import {
  guardLayoutPatch,
  mergeModulePlacements,
  spokenModuleCount,
  toLayoutPatch,
} from "@/lib/layout-voice";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type MeasurementItem,
} from "@/lib/measurements";
import { logVoiceResponse, VOICE_LOG_KEY, type VoiceLogEntry } from "@/lib/voice-log";
import { resolveRecording } from "@/lib/voice-recording";
import { cabinet } from "./scenarios/play";
import { recordingResult, type ExpectedResult } from "./scenarios/recording-result";

/**
 * Prawdziwe nagrania z dziennika odpowiedzi modeli (tryb deweloperski, klucz
 * "stolarz_voice_log_v1"): każdy wpis zapisany jako ./recordings/<nazwa>.json przechodzi przez
 * resolveRecording — tę samą funkcję, której używa ekran nagrania. Opcjonalne `expect` w pliku.
 */
type Recording = VoiceLogEntry & {
  title?: string;
  expect?: ExpectedResult & {
    /** Klucz "ściana:poziom" → szerokości szafek od lewej. */
    widths?: Record<string, number[]>;
    labels?: string[];
    flags?: string[];
    noFlags?: string[];
    /** Pozycje listy "Do zmierzenia" (tekst). */
    todo?: string[];
    noTodo?: string[];
    /** Instalacje i otwory układu: każdy wpis musi mieć odpowiednik o tych polach. */
    installations?: Record<string, unknown>[];
    openings?: Record<string, unknown>[];
  };
};

const replay = (entry: Recording) => {
  const outcome = resolveRecording({
    current: entry.before,
    latest: entry.before,
    text: entry.text,
    spoken: entry.spoken,
    isAppended: entry.isAppended,
    parsed: entry.parsed,
    layoutPatch: entry.layoutPatch,
  });
  if (outcome.kind !== "save") {
    return {
      outcome,
      widths: {} as Record<string, number[]>,
      flags: [] as string[],
      labels: [] as string[],
      todo: [] as string[],
    };
  }
  const project = outcome.project;
  const widths: Record<string, number[]> = {};
  if (project.layout) {
    const placed = [...placeFurniture(project, project.layout).placed];
    for (const unit of placed.sort((a, b) => a.alongMm - b.alongMm)) {
      (widths[`${unit.wallId}:${unit.level}`] ??= []).push(unit.widthMm);
    }
  }
  return {
    outcome,
    widths,
    flags: analyzeRedFlags(project.measurements, project.layout).map((flag) => flag.title),
    labels: project.measurements.map((item) => item.label),
    todo: missingDimensions(project).map((item) => item.text),
  };
};

const files = import.meta.glob<Recording>("./recordings/*.json", {
  eager: true,
  import: "default",
});

describe("recorded voice sessions replay through the recording screen", () => {
  for (const [path, entry] of Object.entries(files)) {
    it(entry.title ?? path, () => {
      const played = replay(entry);
      expect(played.outcome.kind).toBe("save");
      const overflow = played.flags.filter((title) => title.startsWith("Zabudowa dłuższa niż"));
      expect(overflow.filter((title) => !entry.expect?.flags?.includes(title))).toEqual([]);
      if (entry.expect?.widths) expect(played.widths).toMatchObject(entry.expect.widths);
      if (entry.expect?.labels) expect(played.labels).toEqual(entry.expect.labels);
      for (const title of entry.expect?.flags ?? []) expect(played.flags).toContain(title);
      for (const title of entry.expect?.noFlags ?? []) expect(played.flags).not.toContain(title);
      for (const text of entry.expect?.todo ?? []) expect(played.todo).toContain(text);
      for (const text of entry.expect?.noTodo ?? []) expect(played.todo).not.toContain(text);
      const layout = played.outcome.kind === "save" ? played.outcome.project.layout : null;
      for (const wanted of entry.expect?.installations ?? [])
        expect(layout?.installations).toContainEqual(expect.objectContaining(wanted));
      for (const wanted of entry.expect?.openings ?? [])
        expect(layout?.openings).toContainEqual(expect.objectContaining(wanted));
      // Co ma wyjść z samego zdania: ściany, wysokość pokoju, skos, położenia szafek.
      if (played.outcome.kind === "save") {
        const result = recordingResult(played.outcome.project);
        const wanted = entry.expect ?? {};
        if (wanted.walls) expect(result.walls).toEqual(wanted.walls);
        if (wanted.roomHeightMm !== undefined)
          expect(result.roomHeightMm).toBe(wanted.roomHeightMm);
        if (wanted.ceilingSlope !== undefined)
          expect(result.ceilingSlope).toEqual(wanted.ceilingSlope);
        if (wanted.units) expect(result.units).toEqual(wanted.units);
        for (const upper of wanted.uppers ?? []) expect(result.uppers).toContain(upper);
        if (wanted.unassigned !== undefined) expect(result.unassigned).toBe(wanted.unassigned);
      }
    });
  }

  it("a log entry from the first kitchen recording gives the same result as the app", () => {
    const spoken =
      "Kuchnia w L, ściana A 3100, ściana B 2200, wysokość 250. Na A szafka dolna 600, pod zlew 800. Zmywarka 600, potem narożna, ślepa 1050. Na B dwie dolne po 800.";
    const before = createMeasurementProject("Kuchnia", "Test", "rec-1", "room");
    const items = (
      [
        ["Szafka dolna", 820, 600, 560],
        ["Szafka dolna pod zlew", 820, 800, 560],
        ["Szafka dolna narożna", 820, 1050, 560],
        ["Szafka dolna", 820, 800, 560],
      ] as const
    ).map((item, i) => cabinet(`m-${i}`, [...item]));
    const layoutPatch = guardLayoutPatch(
      toLayoutPatch({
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
      }),
      spoken,
    );
    const played = replay({
      at: "2026-12-03T00:00:00.000Z",
      screen: "pomiar",
      text: spoken,
      spoken,
      isAppended: false,
      before,
      parsed: { ok: true, data: items },
      layoutPatch,
    });
    expect(played.outcome.kind).toBe("save");
    expect(played.widths["A:floor"]).toEqual([600, 800, 600, 1050]);
    expect(played.widths["B:floor"]).toEqual([800, 800]);
    expect(played.labels).toHaveLength(6);
    expect(played.flags.filter((title) => title.startsWith("Zabudowa dłuższa"))).toEqual([]);
  });

  it("hallway: sliding wardrobe, bench as a shelf at 450, corner taken by the shoe cabinet (350), not the wardrobe (600)", () => {
    const entry = files["./recordings/przedpokoj-wieszak-z-lawka.json"]!;
    const played = replay(entry);
    if (played.outcome.kind !== "save") throw new Error("not saved");
    const items = played.outcome.project.measurements;
    expect(items.find((item) => item.label === "Szafa")?.slidingDoors).toBe(true);
    const rack = items.find((item) => item.label === "Wieszak otwarty z ławką")!;
    expect(rack.open).toBe(true);
    expect(rack.interior?.columns[0]?.shelvesHeights).toEqual([450]);
    const flag = analyzeRedFlags(items, played.outcome.project.layout).find((f) =>
      f.title.startsWith("Zabudowa dłuższa"),
    );
    expect(flag?.description).toContain("korpusy ściany A 350 mm + front 18 mm.");
  });

  it("a wardrobe run that ends before the corner is not blocked by the shelving", () => {
    // Garderoba z nagrania, ale na A tylko dwa moduły po 700: regał na B stoi obok, nie przed nimi.
    const entry = structuredClone(files["./recordings/garderoba-l-pawlacz.json"]!);
    const parsed = entry.parsed as { ok: true; data: MeasurementItem[] };
    const wardrobe = parsed.data[0]!;
    wardrobe.dimensions = { ...wardrobe.dimensions!, widthMm: 1400 };
    wardrobe.interior = { ...wardrobe.interior!, columns: wardrobe.interior!.columns.slice(0, 2) };
    entry.layoutPatch!.placements[0]!.widthMm = 1400;
    const played = replay(entry);
    expect(played.widths["A:floor"]).toEqual([1400]);
    expect(played.flags).not.toContain("Narożnik zasłonięty");
  });

  it("'gniazdko na 140 od lewej na wysokości 30' in a centimetre sentence is 1400 / 300 mm", () => {
    const entry = files["./recordings/przedpokoj-szafa-do-sufitu.json"]!;
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    if (outcome.kind !== "save") throw new Error("nagranie nie zapisało projektu");
    expect(outcome.project.layout?.installations[0]).toMatchObject({
      kind: "socket",
      alongMm: 1400,
      heightMm: 300,
    });
  });

  it("'drzwi przesuwane' gives one sliding panel per module, without hinges", () => {
    const entry = files["./recordings/przedpokoj-szafa-do-sufitu.json"]!;
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    if (outcome.kind !== "save") throw new Error("nagranie nie zapisało projektu");
    const [unit] = getCabinetUnits(outcome.project);
    expect(unit!.slidingDoors).toBe(true);
    const fronts = getFronts(unit!);
    expect(fronts).toHaveLength(3);
    expect(fronts.map((front) => front.track)).toEqual([0, 1, 0]);
    expect(fronts.every((front) => front.hinge === undefined)).toBe(true);
    // Skrzydła z zakładką pokrywają całą szerokość 3000.
    expect(fronts[0]!.xMm).toBe(0);
    expect(fronts[2]!.xMm + fronts[2]!.widthMm).toBeCloseTo(3000, 6);
    const bom = buildBom(outcome.project);
    expect(bom.hardware.hinges).toBe(0);
    expect(bom.hardware).toMatchObject({ slidingPanels: 3, slidingTrackMm: 3000 });
  });

  it("bedroom: 'parapet na 850' gives a sill, 'z trzema modułami' three sections, no kitchen socket advice", () => {
    const entry = files["./recordings/sypialnia-okno-parapet.json"]!;
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    if (outcome.kind !== "save") throw new Error("nagranie nie zapisało projektu");
    const [window] = outcome.project.layout!.openings;
    expect(window).toMatchObject({ bottomMm: 850, sill: { topMm: 850 } });
    const wardrobe = outcome.project.measurements.find((item) => item.label === "Szafa")!;
    expect(wardrobe.interior?.columns).toHaveLength(3);
    // Lewe skrzydło szafy (zawiasy w narożniku) przy otwieraniu zahacza o komodę spod okna.
    const door = analyzeRedFlags(outcome.project.measurements, outcome.project.layout).find(
      (flag) => flag.title === "Drzwi mebla uderzą w inny mebel",
    );
    expect(door?.description).toMatch(/lewe skrzydło \(1\. z 3, 670 mm, zawiasy z lewej\)/);
    expect(door?.description).toMatch(/uderzy w komodę 01/);
  });

  it("living room: shelving gets shelves and a divider, socket behind the TV unit without kitchen advice", () => {
    const entry = files["./recordings/salon-regal-rtv-polka.json"]!;
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    if (outcome.kind !== "save") throw new Error("nagranie nie zapisało projektu");
    const shelving = getCabinetUnits(outcome.project).find((unit) => unit.label === "Regał")!;
    // Regał 1600 × 2200: dwie sekcje (półka 18 mm nie ma 1600 mm rozpiętości), półki co ~350.
    expect(shelving.interior.columns).toHaveLength(2);
    expect(shelving.interior.columns.every((column) => column.shelves === 5)).toBe(true);
    const flags = analyzeRedFlags(outcome.project.measurements, outcome.project.layout);
    const socket = flags.find((flag) => flag.title === "Gniazdko za meblem");
    expect(socket?.description).toMatch(/za meblem Szafka RTV/);
    expect(socket?.description).not.toMatch(/zmywar|piekarn/);
  });

  it("office: the desk is a top on two sides (no doors, no kitchen countertop), socket above it is fine", () => {
    const entry = files["./recordings/gabinet-biurko-kontener-polki.json"]!;
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    if (outcome.kind !== "save") throw new Error("nagranie nie zapisało projektu");
    const units = getCabinetUnits(outcome.project);
    const desk = units.find((unit) => unit.label === "Biurko")!;
    expect(desk.type).toBe("desk");
    expect(getFronts(desk)).toEqual([]);
    expect(desk.countertop).toBe(false);
    const container = units.find((unit) => unit.label === "Kontener")!;
    expect(getFronts(container).filter((front) => front.type === "drawer")).toHaveLength(3);
    const bom = buildBom(outcome.project);
    expect(bom.counter.lengthMm).toBe(0);
    const names = bom.boards.map((board) => board.name);
    expect(names).toContain("Blat biurka");
    expect(names).toContain("Blenda tylna biurka");
    // Gniazdko na 800 nad blatem biurka 750 (puszka 760–840): bez uwag o szafkach dolnych.
    const flags = analyzeRedFlags(outcome.project.measurements, outcome.project.layout);
    expect(flags.filter((flag) => /Gniazdko/.test(flag.title))).toEqual([]);
    // To samo gniazdko na 740 trafia w blat biurka.
    const layout = outcome.project.layout!;
    const low = {
      ...layout,
      installations: layout.installations.map((item) => ({ ...item, heightMm: 740 })),
    };
    const lowFlags = analyzeRedFlags(outcome.project.measurements, low).map((flag) => flag.title);
    expect(lowFlags).toEqual(["Gniazdko na wysokości blatu biurka"]);
  });

  it("a desk 'z jedną szufladą' gets one drawer under its top, and the wardrobe doors are checked", () => {
    const entry = files["./recordings/pokoj-dziecka-biurko-szuflada.json"]!;
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    if (outcome.kind !== "save") throw new Error("nagranie nie zapisało projektu");
    const desk = getCabinetUnits(outcome.project).find((unit) => unit.label === "Biurko")!;
    const solids = getCabinetSolids(desk);
    // Szuflada podwieszona pod blatem przy prawym boku, czoło w licu blatu, obok przegroda wisząca.
    const front = solids.find((solid) => solid.type === "drawer-front")!;
    expect(front.x).toEqual([732, 1182]);
    expect(front.y).toEqual([602, 742]);
    expect(front.z).toEqual([0, 18]);
    expect(solids.filter((solid) => solid.type === "divider")).toHaveLength(1);
    expect(describeUnitDetails(desk)).toEqual(["1× szuflada 140 × 450 mm (pod blatem, auto)"]);
    const bom = buildBom(outcome.project);
    expect(bom.fronts.panels).toContainEqual(
      expect.objectContaining({ name: "Czoło szuflady", lengthMm: 450, widthMm: 140, count: 1 }),
    );
    expect(bom.boards).toContainEqual(
      expect.objectContaining({ name: "Przegroda", lengthMm: 300, widthMm: 582, count: 1 }),
    );
    expect(bom.hardware.drawerSlides).toBe(1);
    // Model podał szufladę sam: nie dochodzi druga.
    if (!entry.parsed.ok) throw new Error("nagranie bez odpowiedzi modelu");
    const given: typeof entry = {
      ...entry,
      parsed: {
        ok: true,
        data: entry.parsed.data.map((item) =>
          item.label === "Biurko"
            ? {
                ...item,
                interior: {
                  plinthMm: null,
                  columns: [{ widthMm: null, shelves: 0, rods: 0, drawers: 1 }],
                },
              }
            : item,
        ),
      },
    };
    const again = resolveRecording({ ...given, current: given.before, latest: given.before });
    if (again.kind !== "save") throw new Error("nagranie nie zapisało projektu");
    const drawers = again.project.measurements.flatMap((item) => item.interior?.columns ?? []);
    expect(drawers.reduce((sum, column) => sum + column.drawers, 0)).toBe(1);
    // Szafa w narożniku: lewe skrzydło ma zawiasy przy ścianie A i otwarte mija biurko o 32 mm.
    const titles = (sliding: boolean) =>
      analyzeRedFlags(
        outcome.project.measurements.map((item) =>
          item.label === "Szafa" ? { ...item, slidingDoors: sliding } : item,
        ),
        outcome.project.layout,
      ).map((flag) => `${flag.severity} ${flag.title}: ${flag.description}`);
    const hinged = titles(false);
    expect(hinged).toHaveLength(2);
    expect(hinged[0]).toMatch(
      /^warning Skrzydło mebla tuż przy innym meblu: .*lewe skrzydło \(1\. z 2, 500 mm, zawiasy z lewej\): otwarte na 90° mija biurko 03 \(ściana A\) o ok\. 32 mm.*odsunięcie biurka 03/,
    );
    expect(hinged[1]).toMatch(
      /^warning Skrzydło z zawiasami przy ścianie: .*lewe skrzydło .*ścianie A, bez blendy.*blenda 50 mm przy ścianie, zawiasy z prawej/,
    );
    expect(titles(true)).toEqual([]);
  });

  it("a hinged wardrobe door at the corner hits the coat rack on the next wall", () => {
    const entry = files["./recordings/przedpokoj-wieszak-od-prawej.json"]!;
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    if (outcome.kind !== "save") throw new Error("nagranie nie zapisało projektu");
    const doorFlags = (sliding: boolean) => {
      const items = outcome.project.measurements.map((item) =>
        /^szafa/i.test(item.label) ? { ...item, slidingDoors: sliding } : item,
      );
      return analyzeRedFlags(items, outcome.project.layout).filter(
        (flag) => flag.title === "Drzwi mebla uderzą w inny mebel",
      );
    };
    // Drzwi przesuwne: nic się nie obraca.
    expect(doorFlags(true)).toEqual([]);
    // Uchylne: prawe skrzydło przy narożniku uderza w wieszak ze ściany B (282 mm od frontu).
    const flags = doorFlags(false);
    expect(flags).toHaveLength(1);
    expect(flags[0]!.description).toMatch(/prawe skrzydło \(3\. z 3, 600 mm, zawiasy z prawej\)/);
    expect(flags[0]!.description).toMatch(/zawiasy z prawej/);
    expect(flags[0]!.description).toMatch(/uderzy w wieszak otwarty z ławką/);
    // Szafa kończy się w narożniku, wieszak stoi 282 mm przed jej frontem: ani zawiasy z lewej,
    // ani dwa skrzydła po 300 mm nie mijają wieszaka — doradzamy tylko to, co pomaga.
    expect(flags[0]!.description).toMatch(
      /Rozwiązanie: drzwi przesuwne albo odsunięcie wieszaka otwartego z ławką 02\.$/,
    );
    expect(flags[0]!.description).toMatch(/ściana B/);
    const degrees = Number.parseInt(flags[0]!.valueLabel!, 10);
    expect(degrees).toBeGreaterThan(20);
    expect(degrees).toBeLessThan(60);
  });

  it("the same wardrobe with hinged doors has a pair per module, ending on the dividers", () => {
    const entry = structuredClone(files["./recordings/przedpokoj-szafa-do-sufitu.json"]!);
    entry.spoken = entry.text = entry.text.replace(", drzwi przesuwane", "");
    const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
    if (outcome.kind !== "save") throw new Error("nagranie nie zapisało projektu");
    const [unit] = getCabinetUnits(outcome.project);
    expect(unit!.slidingDoors).toBeUndefined();
    const fronts = getFronts(unit!);
    expect(fronts).toHaveLength(6);
    // Krawędzie drzwi na przegrodach: co druga krawędź to granica modułu (ok. 1000 i 2000).
    const edges = fronts.map((front) => Math.round(front.xMm + front.widthMm));
    expect(edges[1]).toBeGreaterThan(990);
    expect(edges[1]).toBeLessThan(1010);
    expect(edges[3]).toBeGreaterThan(1990);
    expect(edges[3]).toBeLessThan(2010);
  });

  it("module placements merge only into a single listed wardrobe of their total width", () => {
    const place = (alongMm: number | null) => ({
      label: "Szafa",
      wallId: "A",
      alongMm,
      side: null,
      widthMm: 1000,
    });
    const wardrobe = (id: string, widthMm: number, columns: number): MeasurementItem => ({
      id,
      label: "Szafa",
      valueMm: 2700,
      dimensions: { heightMm: 2700, widthMm, depthMm: 600 },
      interior: {
        plinthMm: null,
        columns: Array.from({ length: columns }, () => ({
          widthMm: null,
          shelves: 0,
          rods: 0,
          drawers: 0,
        })),
      },
    });
    const three = [place(null), place(1000), place(null)] as never;
    expect(mergeModulePlacements(three, [wardrobe("s", 3000, 3)])).toEqual([
      { ...place(0), widthMm: 3000 },
    ]);
    // Trzy osobne szafy z listy zostają trzema ustawieniami.
    const separate = ["a", "b", "c"].map((id) => wardrobe(id, 1000, 1));
    expect(mergeModulePlacements(three, separate)).toHaveLength(3);
    // Szerokości się nie sumują: bez scalania.
    expect(mergeModulePlacements(three, [wardrobe("s", 2400, 3)])).toHaveLength(3);
  });

  it("without a listed wardrobe, as many wardrobe placements as spoken modules are one wardrobe", () => {
    const place = (label: string) => ({
      label,
      wallId: "A",
      alongMm: null,
      side: null,
      widthMm: 1000,
    });
    const three = [place("Szafa"), place("Szafa"), place("Szafa")] as never;
    const spoken = "Szafa na całą ścianę, 3 moduły po 1000";
    expect(mergeModulePlacements(three, [], spoken)).toEqual([
      { ...place("Szafa"), widthMm: 3000 },
    ]);
    // Inna liczba modułów albo szafki kuchenne: bez scalania.
    expect(mergeModulePlacements(three, [], "Szafa, 2 moduły")).toHaveLength(3);
    const bases = [place("Szafka dolna"), place("Szafka dolna"), place("Szafka dolna")] as never;
    expect(mergeModulePlacements(bases, [], "trzy moduły po 1000")).toHaveLength(3);
    expect(spokenModuleCount("szafa, trzy moduły po 1000")).toBe(3);
    expect(spokenModuleCount("pięć modułów")).toBe(5);
    expect(spokenModuleCount("szafa 1000")).toBe(0);
  });

  it("'szafa na całą ścianę' is one wardrobe, 'szafki na całą ścianę' is still a run", () => {
    expect(detectRuns("Ściana A 3000. Szafa do sufitu na całą ścianę, 3 moduły po 1000.")).toEqual(
      [],
    );
    expect(detectRuns("Ściana A 3000. Szafki dolne na całą ścianę po 600.")).toHaveLength(1);
  });

  it("a failed furniture call with a layout still saves the room", () => {
    const before = createMeasurementProject("Kuchnia", "Test", "rec-2", "room");
    const spoken = "Kuchnia w L, ściana A 3100, ściana B 2200.";
    const layoutPatch = guardLayoutPatch(
      toLayoutPatch({
        shape: "L",
        walls: [
          { id: "A", lengthMm: 3100 },
          { id: "B", lengthMm: 2200 },
        ],
      }),
      spoken,
    );
    const outcome = resolveRecording({
      current: before,
      latest: before,
      text: spoken,
      spoken,
      isAppended: false,
      parsed: { ok: false, error: "Usługa niedostępna" },
      layoutPatch,
    });
    expect(outcome.kind).toBe("save");
    if (outcome.kind === "save") {
      expect(outcome.project.layout?.walls.map((wall) => wall.lengthMm)).toEqual([3100, 2200]);
    }
  });

  it("the dev log keeps the raw responses without photos and only the last 20 entries", () => {
    window.localStorage.removeItem(VOICE_LOG_KEY);
    const before = {
      ...createMeasurementProject("Kuchnia", "Test", "rec-4", "room"),
      photos: [{ id: "p", name: "a.jpg", dataUrl: "data:image/jpeg;base64,AAAA" }],
    };
    for (let i = 0; i < 22; i += 1) {
      logVoiceResponse({
        screen: "pomiar",
        text: `tekst ${i}`,
        spoken: `tekst ${i}`,
        isAppended: false,
        before,
        parsed: { ok: true, data: [] },
        layoutPatch: null,
      });
    }
    const log = JSON.parse(window.localStorage.getItem(VOICE_LOG_KEY)!) as VoiceLogEntry[];
    expect(log).toHaveLength(20);
    expect(log.at(-1)?.text).toBe("tekst 21");
    expect(log[0]!.before.photos).toEqual([]);
    window.localStorage.removeItem(VOICE_LOG_KEY);
  });

  it("without a layout a failed call is an error that offers the simple parser", () => {
    const before = createMeasurementProject("Szafa", "Test", "rec-3", "furniture");
    const outcome = resolveRecording({
      current: before,
      latest: before,
      text: "Szafa 2400 na 1800",
      spoken: "Szafa 2400 na 1800",
      isAppended: false,
      parsed: { ok: false, error: "Usługa niedostępna" },
      layoutPatch: null,
    });
    expect(outcome).toEqual({ kind: "error", message: "Usługa niedostępna", offerSimple: true });
  });
});
