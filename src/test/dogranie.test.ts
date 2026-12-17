import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "./dogranie/kuchnia-dogranie-nad-plyta-i-zmywarka.json";
import { getRoomLayout } from "@/lib/layout";
import { toLayoutPatch, type LayoutPatch } from "@/lib/layout-voice";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { placeFurniture } from "@/lib/layout-placement";
import { missingDimensions } from "@/lib/layout-checklist";
import { analyzeRedFlags, type MeasurementProject } from "@/lib/measurements";

const e = fixture as unknown as {
  spoken: string;
  before: MeasurementProject;
  parsed: { data: MeasurementProject["measurements"] };
  layoutPatch: LayoutPatch;
};
const append = (spoken: string, items = e.parsed.data, patch = e.layoutPatch) => {
  const transcript = [e.before.transcript, spoken].join(" ");
  return mergeVoiceResult(
    { ...e.before, transcript, parsedTranscript: transcript },
    [...e.before.measurements, ...items],
    toLayoutPatch(patch),
    spoken,
  );
};
const run = (project: MeasurementProject) =>
  placeFurniture(project, getRoomLayout(project)!).placed.map(
    (u) =>
      `${u.unit.label.slice(0, 9)} ${u.level} ${u.alongMm}${u.level === "upper" ? ` na ${u.bottomMm}` : ""}`,
  );

describe("dogranie z odwołaniem do mebli, które już stoją", () => {
  it("„górne nad płytą i zmywarką”: dolne zostają w swojej kolejności", () => {
    const after = run(append(e.spoken));
    expect(after.filter((x) => x.includes("floor"))).toEqual([
      "Lodówka w floor 0",
      "Szafka do floor 600",
      "Zlew floor 1200",
      "Zmywarka floor 2000",
      "Płyta ind floor 2600",
    ]);
    expect(after.filter((x) => x.includes("upper")).sort()).toEqual([
      "Szafka gó upper 2000 na 1158",
      "Szafka gó upper 2600 na 1158",
    ]);
  });

  it("nowa informacja o miejscu nadal działa (położenie podane wprost)", () => {
    const moved = append("Płyta indukcyjna 3000 od lewej.", [], {
      ...e.layoutPatch,
      installations: [],
      placements: [{ ...e.layoutPatch.placements[1]!, alongMm: 3000 }],
    } as never);
    expect(run(moved).find((x) => x.startsWith("Płyta"))).toBe("Płyta ind floor 3000");
  });
});

describe("szafka górna zasłania okno", () => {
  it("górne szafki przed oknem (1300–2700, 950–2300) dają krytyczną flagę", () => {
    const project = append(e.spoken);
    const flags = analyzeRedFlags(project.measurements, project.layout);
    const covering = flags.filter((f) => f.title === "Szafka górna zasłania okno");
    expect(covering).toHaveLength(2);
    expect(covering.every((f) => f.severity === "critical")).toBe(true);
  });

  it("bez górnych szafek albo poza oknem flagi nie ma", () => {
    const flags = analyzeRedFlags(e.before.measurements, e.before.layout).map((f) => f.title);
    expect(flags).not.toContain("Szafka górna zasłania okno");
    const elsewhere = append("Górna szafka 600, 100 od lewej, wysokość 700.", e.parsed.data, {
      ...e.layoutPatch,
      installations: [],
      placements: [{ ...e.layoutPatch.placements[0]!, alongMm: 100, widthMm: 600 }],
    } as never);
    expect(
      analyzeRedFlags(elsewhere.measurements, elsewhere.layout).map((f) => f.title),
    ).not.toContain("Szafka górna zasłania okno");
  });
});

describe("Dograj: model nie zmienia mebli, o których zdanie nie mówi", () => {
  const fixture2 = JSON.parse(
    // Drugi przebieg z komputera: model w liście dał Szafce dolnej 700 mm i dwie sekcje.
    readFileSync("src/test/dogranie/kuchnia-dogranie-model-zmienil-dolna.json", "utf8"),
  ) as typeof e;
  const merge = (
    spoken: string,
    items: MeasurementProject["measurements"],
    patch = fixture2.layoutPatch,
  ) => {
    const transcript = [fixture2.before.transcript, spoken].join(" ");
    return mergeVoiceResult(
      { ...fixture2.before, transcript, parsedTranscript: transcript },
      items,
      toLayoutPatch(patch),
      spoken,
    );
  };
  const lower = (project: MeasurementProject) =>
    project.measurements.find((item) => item.id === "szafka-dolna")!;

  it("„wysokość 700” przy górnych szafkach nie zmienia dolnej ani jej sekcji", () => {
    const project = merge(fixture2.spoken, fixture2.parsed.data);
    expect(lower(project).dimensions).toMatchObject({ heightMm: 820, widthMm: 600 });
    expect(lower(project).interior).toBeUndefined();
    // Górne szafki i tak powstają ze zdania.
    expect(project.measurements.filter((m) => /górn/iu.test(m.label))).toHaveLength(2);
  });

  it("zmiana o istniejącym meblu, powiedziana wprost, przechodzi", () => {
    const changed = fixture2.parsed.data.map((item) =>
      item.id === "szafka-dolna"
        ? { ...item, dimensions: { ...item.dimensions!, heightMm: 700 } }
        : item,
    );
    const project = merge("Szafka dolna 700 wysokości.", changed, {
      ...fixture2.layoutPatch,
      installations: [],
      placements: [],
    });
    expect(lower(project).dimensions!.heightMm).toBe(700);
  });

  it("sekcje, o których zdanie mówi, przechodzą", () => {
    const project = merge("Szafka dolna z dwiema szufladami.", fixture2.parsed.data, {
      ...fixture2.layoutPatch,
      installations: [],
      placements: [],
    });
    expect(lower(project).interior?.columns).toHaveLength(2);
  });

  it.each(["Szafka dolna cokół 120.", "Cokół 120.", "Szafka dolna na nóżkach 120."])(
    "wyposażenie, o którym zdanie mówi, przechodzi: %s",
    (spoken) => {
      const items = fixture2.parsed.data.map((item) =>
        item.id === "szafka-dolna" ? { ...item, interior: { plinthMm: 120, columns: [] } } : item,
      );
      const project = merge(spoken, items, {
        ...fixture2.layoutPatch,
        installations: [],
        placements: [],
      });
      expect(lower(project).interior?.plinthMm).toBe(120);
    },
  );
});

describe("Dograj: liczba należy do mebla, o którym jest zdanie", () => {
  const fixture3 = JSON.parse(
    // Trzeci przebieg z komputera: model zmienił na 700 i szafkę dolną, i zmywarkę.
    readFileSync("src/test/dogranie/kuchnia-dogranie-model-zmienil-zmywarke.json", "utf8"),
  ) as typeof e;
  const merge = (
    spoken: string,
    items: MeasurementProject["measurements"],
    patch = fixture3.layoutPatch,
  ) => {
    const transcript = [fixture3.before.transcript, spoken].join(" ");
    return mergeVoiceResult(
      { ...fixture3.before, transcript, parsedTranscript: transcript },
      items,
      toLayoutPatch(patch),
      spoken,
    );
  };
  const height = (project: MeasurementProject, label: string) =>
    project.measurements.find((item) => item.label === label)!.dimensions!.heightMm;
  const none = { ...fixture3.layoutPatch, installations: [], placements: [] };
  const withHeight = (label: string, heightMm: number) =>
    fixture3.parsed.data.map((item) =>
      item.label === label ? { ...item, dimensions: { ...item.dimensions!, heightMm } } : item,
    );

  it("„nad płytą i zmywarką …, wysokość 700”: zmywarka i szafka dolna zostają 820", () => {
    const project = merge(fixture3.spoken, fixture3.parsed.data);
    expect(height(project, "Zmywarka")).toBe(820);
    expect(height(project, "Szafka dolna")).toBe(820);
    expect(height(project, "Płyta indukcyjna")).toBe(820);
  });

  it.each([
    ["Zmywarka 700.", "Zmywarka"],
    ["Zmywarka wysokość 700.", "Zmywarka"],
    ["Wysokość zmywarki 700.", "Zmywarka"],
    ["Szafka dolna 700 wysokości.", "Szafka dolna"],
    ["Dolna 700.", "Szafka dolna"],
    ["Płyta 700.", "Płyta indukcyjna"],
    ["Pod oknem zlew wysokość 700.", "Zlew"],
  ])("powiedziane o meblu: %s", (spoken, label) => {
    expect(height(merge(spoken, withHeight(label, 700), none), label)).toBe(700);
  });

  it.each([
    ["Górna szafka nad zmywarką, wysokość 700.", "Zmywarka"],
    ["Nad dolnymi szafkami półka, wysokość 700.", "Szafka dolna"],
    ["Okap nad płytą 700.", "Płyta indukcyjna"],
    ["Zlew 800, zmywarka 600, wysokość pokoju 700.", "Zlew"],
  ])("liczba innego mebla: %s", (spoken, label) => {
    expect(height(merge(spoken, withHeight(label, 700), none), label)).toBe(820);
  });
});

describe("uwagi audytu są aktualne po każdym nagraniu i dograniu", () => {
  it.each([
    "kuchnia-dogranie-nad-plyta-i-zmywarka",
    "kuchnia-dogranie-model-zmienil-dolna",
    "kuchnia-dogranie-model-zmienil-zmywarke",
  ])("%s", (name) => {
    const data = JSON.parse(readFileSync(`src/test/dogranie/${name}.json`, "utf8")) as typeof e;
    const transcript = [data.before.transcript, data.spoken].join(" ");
    const project = mergeVoiceResult(
      { ...data.before, transcript, parsedTranscript: transcript },
      data.parsed.data,
      toLayoutPatch(data.layoutPatch),
      data.spoken,
    );
    expect(project.redFlags.map((f) => f.id)).toEqual(
      analyzeRedFlags(project.measurements, project.layout).map((f) => f.id),
    );
    expect(project.redFlags.map((f) => f.title)).toContain("Szafka górna zasłania okno");
  });
});

describe("górne szafki: numery od lewej i kropka przy szafce, która zasłania okno", () => {
  it("kolejność na liście od lewej, a uwaga przypięta do szafki", () => {
    const project = append(e.spoken);
    const uppers = project.measurements.filter((m) => /górn/iu.test(m.label));
    expect(uppers.map((m) => m.placement?.alongMm)).toEqual([2000, 2600]);
    const covering = project.redFlags.filter((f) => f.title === "Szafka górna zasłania okno");
    expect(covering.map((f) => f.elementId).sort()).toEqual(uppers.map((m) => m.id).sort());
    expect(covering.every((f) => f.relatedIds?.includes("window-mxn8c8v4-0"))).toBe(true);
  });
});

describe("Dograj: model nie zdejmuje znaczników „przyjęte domyślnie” z mebli, które już stoją", () => {
  const fixture4 = JSON.parse(
    // Test 2.1: dogranie ściany B; model oddał zlew i zmywarkę bez „głębokość przyjęta”.
    readFileSync("src/test/dogranie/kuchnia-l-dogranie-sciany-b.json", "utf8"),
  ) as typeof e;
  const merged = () => {
    const transcript = [fixture4.before.transcript, fixture4.spoken].join(" ");
    return mergeVoiceResult(
      { ...fixture4.before, transcript, parsedTranscript: transcript },
      fixture4.parsed.data,
      toLayoutPatch(fixture4.layoutPatch),
      fixture4.spoken,
    );
  };

  it("zlew i zmywarka dalej mają głębokość do zmierzenia", () => {
    const lines = missingDimensions(merged()).map((line) => `${line.where}: ${line.text}`);
    expect(lines).toContain("Zlew: Głębokość (przyjęta domyślna)");
    expect(lines).toContain("Zmywarka: Głębokość (przyjęta domyślna)");
  });

  it("reszta wyniku jak w teście: płyta na B za narożnikiem i uwaga o gazie pod oknem", () => {
    const project = merged();
    const b = placeFurniture(project, getRoomLayout(project)!).placed.filter(
      (u) => u.wallId === "B",
    );
    expect(b.map((u) => [u.unit.label, u.alongMm])).toEqual([
      ["Płyta gazowa", 628],
      ["Szafka z szufladami", 1228],
    ]);
    // 2026-12-17: zmywarka 04 kończy się 22 mm przed narożnikiem — ciąg B zasłania 360 z 564 mm
    // frontu, drzwi (otwierane w dół) uderzą w szafkę z płytą.
    expect(project.redFlags.map((f) => f.title)).toEqual(["Narożnik zasłonięty", "Płyta gazowa pod oknem"]);
  });
});
