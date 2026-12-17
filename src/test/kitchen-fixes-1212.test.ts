import { describe, expect, it } from "vitest";
import { getCabinetUnits } from "@/lib/furniture";
import { getRoomLayout } from "@/lib/layout";
import { hasLayoutCue, parseLayoutFallback, toLayoutPatch } from "@/lib/layout-voice";
import { placeFurniture } from "@/lib/layout-placement";
import {
  analyzeRedFlags,
  createMeasurementProject,
  type MeasurementProject,
} from "@/lib/measurements";
import { withDigits } from "@/lib/number-words";
import { resolveRecording } from "@/lib/voice-recording";

const empty = createMeasurementProject("Kuchnia", "ul. Testowa 1", "pomiar-test");
const unit = (label: string, widthMm: number, wallId = "A", extra: object = {}) => ({
  label,
  widthMm,
  wallId,
  alongMm: null,
  side: null,
  heightMm: null,
  depthMm: null,
  ...extra,
});
const item = (label: string, widthMm: number, heightMm = 820, depthMm = 560) => ({
  id: label.toLowerCase().replace(/\W+/g, "-"),
  label,
  valueMm: heightMm,
  dimensions: { heightMm, widthMm, depthMm },
  assumedDepth: true,
  assumedSize: true,
  confirmedSize: ["widthMm"],
});

function run(
  spoken: string,
  list: ReturnType<typeof item>[],
  patch: Record<string, unknown> | null,
): MeasurementProject {
  const outcome = resolveRecording({
    before: empty,
    current: empty,
    latest: empty,
    text: spoken,
    spoken,
    isAppended: false,
    parsed: { ok: true, data: list },
    layoutPatch: patch ? toLayoutPatch(patch) : null,
  } as never);
  if (outcome.kind !== "save") throw new Error(`nie zapisano: ${outcome.kind}`);
  return outcome.project;
}
const placed = (project: MeasurementProject) =>
  placeFurniture(project, getRoomLayout(project)!).placed.map(
    (u) =>
      `${u.wallId}:${u.level} ${u.alongMm}+${u.widthMm}${u.level === "upper" ? ` na ${u.bottomMm}` : ""}`,
  );

describe("zdanie z długością ściany bez litery", () => {
  it.each([
    "Ściana 4200, wysokość 2550, dolne szafki od lewej.",
    "Ściana ma 4200, wysokość 2550.",
    "Ściana 4,2 m, wysokość 2,55 m.",
  ])("pyta o układ: %s", (spoken) => {
    expect(hasLayoutCue(spoken)).toBe(true);
    expect(parseLayoutFallback(spoken)?.walls[0]).toMatchObject({ id: "A" });
  });

  it("dwie ściany bez liter to A i B", () => {
    expect(parseLayoutFallback("Ściana 4200, druga ściana 2700.")?.walls).toEqual([
      { id: "A", lengthMm: 4200 },
      { id: "B", lengthMm: 2700 },
    ]);
  });

  it("meble stoją na jedynej ścianie w kolejności listy, gdy model nie dał układu", () => {
    const project = run(
      "Ściana 4200, wysokość 2550, dolne szafki od lewej, zlew 800, zmywarka 600.",
      [item("Szafka dolna z zlewem", 800), item("Szafka dolna zmywarka", 600)],
      null,
    );
    expect(placed(project)).toEqual(["A:floor 0+800", "A:floor 800+600"]);
    expect(getRoomLayout(project)!.walls).toMatchObject([{ id: "A", lengthMm: 4200 }]);
  });

  it("w centymetrach też", () => {
    const project = run(
      "Ściana 420, wysokość 255, dolne 60 i 80.",
      [item("Szafka dolna", 60), item("Szafka dolna", 80)],
      null,
    );
    expect(getRoomLayout(project)!.walls[0]!.lengthMm).toBe(4200);
    expect(placed(project)).toEqual(["A:floor 0+600", "A:floor 600+800"]);
  });
});

describe("lodówka to wysoka zabudowa", () => {
  it.each(["Lodówka w zabudowie", "Lodówka", "Lodówka wolnostojąca", "Słupek z lodówką"])(
    "%s",
    (label) => {
      const project = run(`Ściana A 3000, wysokość 2550. Na A ${label} 600.`, [], {
        walls: [{ id: "A", lengthMm: 3000 }],
        heightMm: 2550,
        placements: [unit(label, 600)],
      });
      expect(getCabinetUnits(project)[0]!.dimensions).toMatchObject({
        heightMm: 2100,
        widthMm: 600,
      });
    },
  );

  it("lodówka podblatowa zostaje zwykłą szafką", () => {
    const project = run("Ściana A 3000, wysokość 2550. Na A lodówka podblatowa 600.", [], {
      walls: [{ id: "A", lengthMm: 3000 }],
      heightMm: 2550,
      placements: [unit("Lodówka podblatowa", 600)],
    });
    expect(getCabinetUnits(project)[0]!.dimensions.heightMm).toBe(820);
  });
});

describe("transkrypcja", () => {
  it.each([
    ["podzlew 800", "pod zlew 800"],
    ["szafka podzlewozmywak", "szafka pod zlew"],
    ["ściana A3000", "ściana A 3000"],
    ["ściana B2400, wysokość 2600", "ściana B 2400, wysokość 2600"],
  ])("%s", (said, fixed) => {
    expect(withDigits(said)).toContain(fixed);
  });

  it("„podzlew” od modelu jest szafką pod zlew", () => {
    const project = run("Ściana A 3000. Na A szafka dolna 600, podzlew 800.", [], {
      walls: [{ id: "A", lengthMm: 3000 }],
      placements: [unit("szafka dolna", 600), unit("podzlew", 800)],
    });
    expect(getCabinetUnits(project).map((u) => u.label)).toEqual([
      "Szafka dolna",
      "Szafka dolna pod zlew",
    ]);
  });
});

describe("niemożliwe wymiary otworów", () => {
  const room = (windowWidth: number, spoken: string) =>
    run(spoken, [], {
      walls: [{ id: "A", lengthMm: 3600 }],
      heightMm: 2550,
      openings: [{ kind: "window", wallId: "A", widthMm: windowWidth, alongMm: 1500 }],
    });

  it.each([
    "Ściana A 3600. Okno na A 120 szerokości, od lewej 1500.",
    "Ściana A 3600. Okno na A szerokość 120 cm, od lewej 1500.",
  ])("okno 120 to 1200: %s", (spoken) => {
    expect(getRoomLayout(room(120, spoken))!.openings[0]!.widthMm).toBe(1200);
  });

  it("ostrzeżenie o oknie węższym niż 300 mm, gdy wymiar wejdzie ręcznie", () => {
    const project = room(1200, "Ściana A 3600. Okno 1200, od lewej 1500.");
    const layout = getRoomLayout(project)!;
    const broken = {
      ...project,
      layout: { ...layout, openings: [{ ...layout.openings[0]!, widthMm: 120 }] },
    };
    expect(analyzeRedFlags(broken.measurements, broken.layout).map((f) => f.title)).toContain(
      "Okno o szerokości 120 mm",
    );
    expect(
      analyzeRedFlags(project.measurements, project.layout)
        .map((f) => f.title)
        .join(),
    ).not.toMatch(/o szerokości/);
  });
});

describe("górne szafki „nad … od blatu”", () => {
  const lowers = [
    item("Szafka dolna", 800),
    item("Szafka dolna", 600),
    item("Płyta", 600),
    item("Szafka z szufladami", 800),
  ];
  const upper = { ...item("Górna szafka", 600, 700, 320), confirmedSize: ["heightMm"] };
  const patch = {
    walls: [{ id: "A", lengthMm: 4200 }],
    heightMm: 2550,
    placements: [] as object[],
  };

  it("„nad nimi”: po jednej nad każdą dolną, na wysokości od blatu", () => {
    const project = run(
      "Ściana A 4200, wysokość 2550, dolne od lewej 800, 600, 600, 800, górne nad nimi 300 od blatu, wysokość 700.",
      [...lowers, upper],
      patch,
    );
    expect(placed(project).filter((p) => p.includes("upper"))).toEqual([
      "A:upper 0+800 na 1158",
      "A:upper 800+600 na 1158",
      "A:upper 1400+600 na 1158",
      "A:upper 2000+800 na 1158",
    ]);
  });

  it("„nad płytą i szufladami”: tylko nad wskazanymi", () => {
    const project = run(
      "Ściana A 4200, wysokość 2550, dolne od lewej 800, 600, 600, 800, górne szafki nad płytą i szufladami 300 od blatu, wysokość 700.",
      [...lowers, upper],
      patch,
    );
    expect(placed(project).filter((p) => p.includes("upper"))).toEqual([
      "A:upper 1400+600 na 1158",
      "A:upper 2000+800 na 1158",
    ]);
  });

  it("bez „od blatu” wysokość zawieszenia zostaje przyjęta (nic nie zgadujemy)", () => {
    const project = run(
      "Ściana A 4200, wysokość 2550, dolne od lewej 800, 600, 600, 800, górne nad nimi, wysokość 700.",
      [...lowers, upper],
      patch,
    );
    expect(placed(project).filter((p) => p.includes("upper")).length).toBe(4);
    expect(project.measurements.some((m) => m.mountHeightMm !== undefined)).toBe(false);
  });

  it("kilka różnych górnych od modelu: nie zgadujemy", () => {
    const project = run(
      "Ściana A 4200, wysokość 2550, dolne od lewej 800, 600, 600, 800, górne nad płytą i szufladami 300 od blatu.",
      [...lowers, { ...upper, id: "g1" }, { ...upper, id: "g2" }, { ...upper, id: "g3" }],
      patch,
    );
    expect(project.measurements.filter((m) => /górn/i.test(m.label))).toHaveLength(3);
  });
});

describe("biurko bez podanej wysokości", () => {
  it("ma 750 × 600 (blat biurka), nie wymiary szafki kuchennej 820 × 560", () => {
    const project = run("Ściana A 3600, wysokość 2600. Na A biurko 1200.", [], {
      walls: [{ id: "A", lengthMm: 3600 }],
      heightMm: 2600,
      placements: [unit("Biurko", 1200)],
    });
    expect(getCabinetUnits(project)[0]!.dimensions).toMatchObject({
      heightMm: 750,
      widthMm: 1200,
      depthMm: 600,
    });
  });
});
