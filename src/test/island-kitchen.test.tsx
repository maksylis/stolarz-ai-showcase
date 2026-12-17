import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { layoutData, LayoutPlanView, WallView } from "@/components/layout/LayoutViews";
import { instrumental } from "@/lib/layout-audit-runs";
import { missingDimensions } from "@/lib/layout-checklist";
import { placeFurniture } from "@/lib/layout-placement";
import { buildLayoutScene } from "@/lib/layout-scene";
import { guardLayoutPatch, toLayoutPatch } from "@/lib/layout-voice";
import { planVoiceResult } from "@/lib/layout-voice-apply";
import {
  analyzeRedFlags,
  createMeasurementProject,
  flagValue,
  type MeasurementItem,
  type MeasurementProject,
} from "@/lib/measurements";

export const ISLAND_KITCHEN =
  "Kuchnia z wyspą, wysokość pomieszczenia 2650. Ściana A ma 3800, ściana B ma 3000. Na ścianie A od lewej: " +
  "słupek 600 wysoki na 2100, potem szafka dolna 800, szafka dolna 600, szafka dolna 800 i słupek 600 wysoki " +
  "na 2100. Nad szafkami dolnymi od 600 do 2800 ciąg szafek wiszących. Instalacje na ścianie A: zawór gazu na " +
  "1600 od lewej na wysokości 750, gniazdko 400 V na 1000 od lewej na wysokości 400, kratka wentylacyjna na 1000 " +
  "od lewej na wysokości 2300, dwa gniazdka 230 V na 1800 i 2400 od lewej na wysokości 1100. Na ścianie B: drzwi " +
  "wejściowe na 400 od lewej o szerokości 900 i wysokości 2050. Wyspa na środku pomieszczenia: długość 2000, " +
  "głębokość 900, ustawiona 1050 od ściany A i 800 od lewej ściany.";

const cabinet = (id: string, label: string, [h, w, d]: number[]): MeasurementItem => ({
  id,
  label,
  valueMm: h!,
  dimensions: { heightMm: h!, widthMm: w!, depthMm: d! },
});

/** Model od mebli: dwa słupki i trzy szafki dolne. */
const ITEMS = [
  cabinet("m-s1", "Słupek", [2100, 600, 560]),
  cabinet("m-1", "Szafka dolna", [820, 800, 560]),
  cabinet("m-2", "Szafka dolna", [820, 600, 560]),
  cabinet("m-3", "Szafka dolna", [820, 800, 560]),
  cabinet("m-s2", "Słupek", [2100, 600, 560]),
];

/** Model od układu: bez zawiasów drzwi, gubi drugie gniazdko z "na 1800 i 2400". */
const patch = (island: Record<string, unknown> = {}) =>
  toLayoutPatch({
    walls: [
      { id: "A", lengthMm: 3800 },
      { id: "B", lengthMm: 3000 },
    ],
    heightMm: 2650,
    openings: [
      {
        kind: "door",
        wallId: "B",
        alongMm: 400,
        widthMm: 900,
        heightMm: 2050,
        bottomMm: null,
        hinge: null,
        opensInward: null,
      },
    ],
    installations: [
      { kind: "gas", wallId: "A", alongMm: 1600, heightMm: 750 },
      { kind: "socket400", wallId: "A", alongMm: 1000, heightMm: 400 },
      { kind: "vent", wallId: "A", alongMm: 1000, heightMm: 2300 },
      { kind: "socket", wallId: "A", alongMm: 1800, heightMm: 1100 },
    ],
    island: {
      wallId: "A",
      alongMm: 800,
      gapMm: 1050,
      rotationDeg: null,
      lengthMm: 2000,
      depthMm: 900,
      twoSided: null,
      overhangMm: null,
      ...island,
    },
    placements: [
      { label: "Słupek", wallId: "A", alongMm: 0, side: null },
      { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
      { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
      { label: "Szafka dolna", wallId: "A", alongMm: null, side: null },
      { label: "Słupek", wallId: "A", alongMm: null, side: null },
      { label: "Szafki wiszące", wallId: "A", alongMm: 600, side: null },
    ],
  });

export function dictateIslandKitchen(text = ISLAND_KITCHEN): MeasurementProject {
  const project = createMeasurementProject("Kuchnia z wyspą", "Test", "w", "furniture");
  return planVoiceResult(project, ITEMS, guardLayoutPatch(patch(), text), text).project;
}

const flags = (project: MeasurementProject) =>
  analyzeRedFlags(project.measurements, project.layout);
const flag = (project: MeasurementProject, title: string) =>
  flags(project).find((item) => item.title === title);

describe("island kitchen: island construction from dictation", () => {
  it("builds a full-depth island (no bar) when no seating was mentioned", () => {
    const project = dictateIslandKitchen();
    const island = project.layout!.island!;
    // 900 = nawis 20 + front 18 + korpus + plecy 18 + nawis 20 → korpus 824, blat nie wisi.
    expect(island).toMatchObject({ overhangMm: 20, kitchenDepthMm: 824, gapMm: 1050 });
    expect(placeFurniture(project, project.layout!).island!.layers.counterEnd).toBe(900);
    expect(island.toConfirm).toEqual(["build", "gap", "side"]);
  });

  it("builds a bar overhang only when the recording mentions seating", () => {
    for (const words of ["z barkiem", "z miejscem na hokery", "z siedziskami", "nawis blatu 300"]) {
      const text = ISLAND_KITCHEN.replace("Wyspa na środku", `Wyspa ${words} na środku`);
      const island = dictateIslandKitchen(text).layout!.island!;
      expect([words, island.kitchenDepthMm, island.overhangMm]).toEqual([
        words,
        560,
        900 - (20 + 18 + 560 + 18),
      ]);
    }
  });

  it("lists the assumed construction, gap and side reference under 'Do zmierzenia'", () => {
    const texts = missingDimensions(dictateIslandKitchen()).map((item) => item.text);
    expect(texts).toEqual(
      expect.arrayContaining([
        "Konstrukcja wyspy (przyjęto: pełna zabudowa — korpusy 824 mm pod całym blatem 900 mm, nawis 20 mm) — potwierdź",
        "Odstęp wyspy 1050 mm — potwierdzić, czy mierzone od frontów szafek, czy od gołej ściany",
        "Odniesienie boczne wyspy (800 mm) — potwierdzić punkt bazowy (otwarty koniec ściany A vs ściana B)",
        "Strona zawiasów i kierunek otwierania (przyjęto: zawiasy z lewej, do środka)",
        "Rodzaj płyty: gaz czy indukcja (jest zawór gazu i gniazdo 400 V)",
      ]),
    );
    const bar = ISLAND_KITCHEN.replace("Wyspa na środku", "Wyspa z barkiem na środku");
    expect(missingDimensions(dictateIslandKitchen(bar)).map((item) => item.text)).toContain(
      "Konstrukcja wyspy (przyjęto: korpus 560 mm + nawis barowy 284 mm na hokery, blat 900 mm) — potwierdź",
    );
  });
});

describe("island kitchen: audit", () => {
  it("reports the door swing against column 05 with the angle, the assumption and the fix", () => {
    const project = dictateIslandKitchen();
    const swing = flag(project, "Kolizja ze skrzydłem drzwi")!;
    expect(swing.severity).toBe("critical");
    expect(swing.description).toMatch(/^Słupek 05 wchodzi w zasięg skrzydła drzwi na ścianie B/);
    expect(swing.description).toContain("skrzydło otworzy się tylko na ok. 66°");
    expect(swing.description).toContain("przyjęto zawiasy z lewej, otwierane do środka");
    // Z prawej koniec skrzydła 900 też zahacza o narożnik słupka (ok. 26°) — zostaje kierunek.
    expect(swing.description).toContain(
      "Zmień kierunek otwierania na zewnątrz albo przesuń szafkę.",
    );
    expect(flagValue(swing)).toBe("66°");

    const door = (changes: Record<string, unknown>) => ({
      ...project,
      layout: {
        ...project.layout!,
        openings: project.layout!.openings.map((o) => ({ ...o, ...changes })),
      },
    });
    const right = flag(
      door({ hinge: "right", assumedSwing: false }),
      "Kolizja ze skrzydłem drzwi",
    )!;
    expect(right.description).toContain("skrzydło otworzy się tylko na ok. 26° (zawiasy z prawej");
    expect(flag(door({ opensInward: false }), "Kolizja ze skrzydłem drzwi")).toBeUndefined();
    // Drzwi od 500: z lewej skrzydło trafia w słupek, z prawej mija go — audyt to podpowiada.
    const moved = flag(door({ alongMm: 500 }), "Kolizja ze skrzydłem drzwi")!;
    expect(moved.description).toContain("Zawiasy z prawej usuwają kolizję.");
  });

  it("warns that column 05 narrows the entrance and leaves a dead 400 mm gap at wall B", () => {
    const project = dictateIslandKitchen();
    const entrance = flag(project, "Szafka zawęża wejście przez drzwi")!;
    expect(entrance.description).toBe(
      "Słupek 05 (ściana A) stoi 400 mm przed drzwiami na ścianie B i zasłania 178 mm ich szerokości — przy wejściu zostaje 722 mm przejścia. Odsuń szafkę od drzwi albo przesuń drzwi.",
    );
    const gap = flag(project, "Wolne miejsce przy narożniku")!;
    expect(gap.valueMm).toBe(400);
    expect(gap.description).toContain("Między słupkiem 05 a ścianą B zostaje 400 mm");
  });

  it("names the cabinet in front of the gas valve in Polish ('za szafką dolną 03')", () => {
    const gas = flag(dictateIslandKitchen(), "Zawór gazu za szafką — otwór w plecach")!;
    expect(gas.description).toContain("jest za szafką dolną 03 — wytnij otwór w plecach");
  });

  it("checks the passage to the run (1050: warning) and to the bare wall B (1000: fine)", () => {
    const titles = flags(dictateIslandKitchen()).map((item) => item.title);
    expect(titles.filter((t) => /przejście/i.test(t))).toEqual(["Wąskie przejście przy wyspie"]);
  });

  it("declines furniture names", () => {
    expect(instrumental("Szafka dolna")).toBe("szafką dolną");
    expect(instrumental("Słupek")).toBe("słupkiem");
    expect(instrumental("Szafka wisząca")).toBe("szafką wiszącą");
    expect(instrumental("Zlewozmywak")).toBe("zlewozmywakiem");
    expect(instrumental("Szafka pod zlew")).toBe("szafką pod zlew");
  });
});

describe("island kitchen: drawings", () => {
  afterEach(cleanup);

  type Box = [number, number, number, number];
  const textBox = (el: Element): Box => {
    const x = Number(el.getAttribute("x"));
    const y = Number(el.getAttribute("y"));
    const width = (el.textContent ?? "").length * 4.3;
    const anchor = el.getAttribute("text-anchor");
    const x0 = anchor === "end" ? x - width : anchor === "middle" ? x - width / 2 : x;
    return [x0, y - 6, x0 + width, y + 1];
  };
  const hit = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

  it("keeps point labels on wall A off the cabinet numbers and the vent label off its frame", () => {
    const data = layoutData(dictateIslandKitchen())!;
    const wall = render(<WallView data={data} wallId="A" />).container;
    const labels = [...wall.querySelectorAll("[data-installation] text")];
    const numbers = [...wall.querySelectorAll("[data-wall-furniture] text")].filter((t) =>
      /^\d\d$/.test(t.textContent ?? ""),
    );
    expect(numbers.length).toBe(9);
    for (const label of labels.filter((t) => t.getAttribute("font-weight") === "700")) {
      for (const number of numbers) {
        const n = textBox(number);
        const box: Box = [n[0] + 4, n[1], n[2] - 4, n[3]];
        expect([label.textContent, number.textContent, hit(textBox(label), box)]).toEqual([
          label.textContent,
          number.textContent,
          false,
        ]);
      }
    }
    const vent = wall.querySelector('[data-installation="vent"]')!;
    expect(vent.querySelector("text")!.textContent).toBe("Wen 2300");
    expect(Number(vent.querySelector("text")!.getAttribute("y"))).toBeLessThan(
      Number(wall.querySelector('[data-installation-body="vent"]')!.getAttribute("y")),
    );
  });

  it("puts the island label inside the island along its length", () => {
    const data = layoutData(dictateIslandKitchen())!;
    const plan = render(<LayoutPlanView data={data} />).container;
    const label = plan.querySelector("[data-island-label]")!;
    expect(label.textContent).toBe("Wyspa 2000 × 900");
    // Wyspa wzdłuż ściany A (pionowo na rzucie) — opis obrócony wzdłuż niej.
    expect(label.getAttribute("transform")).toMatch(/^rotate\((-?90|90)\b/);
  });

  it("draws the door swing in 3D from the same layout data", () => {
    const project = dictateIslandKitchen();
    const scene = buildLayoutScene(project.layout!, placeFurniture(project, project.layout!));
    expect(scene.doorSwings).toHaveLength(1);
    const { hinge, arc } = scene.doorSwings[0]!;
    // Zawias przy 400 mm na ścianie B; skrzydło otwarte (90°) wchodzi 900 mm w pokój.
    const open = arc[arc.length - 1]!;
    expect(Math.hypot(open[0] - hinge[0], open[2] - hinge[2])).toBeCloseTo(0.9, 6);
    expect(arc).toHaveLength(19);
  });
});
