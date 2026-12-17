import { describe, expect, it } from "vitest";
import kitchen from "./recordings/tata-kuchnia-u-slupek-wysokosc-205.json";
import wardrobe from "./recordings/tata-szafa-dwie-sekcje-po-131.json";
import chestLive from "./recordings/tata-komoda-sama-szerokosc.json";
import bedroom from "./recordings/tata-sypialnia-szuflady-w-lewej.json";
import parte1 from "./recordings/tata-parte1-szafa-408.json";
import chest from "./tata-komoda-pusta-odpowiedz.json";
import { resolveRecording } from "@/lib/voice-recording";
import { createMeasurementProject, normalizeInterior, type MeasurementProject } from "@/lib/measurements";
import { buildReport } from "@/lib/report";

/** Zapiski taty (prawdziwe zlecenia), puszczone przez model 2026-12-17. */
const play = (entry: unknown) => {
  const e = entry as Parameters<typeof resolveRecording>[0] & { before: MeasurementProject };
  return resolveRecording({ ...e, current: e.before, latest: e.before });
};

describe("zapiski taty", () => {
  it("kuchnia U: '…słupek z lodówką 60, wysokość 205' to wysokość słupka, nie kuchni", () => {
    const out = play(kitchen);
    if (out.kind !== "save") throw new Error(out.kind);
    expect(out.project.layout?.heightMm ?? null).toBeNull();
    const post = out.project.measurements.find((m) => /lod[óo]wk/i.test(m.label))!;
    expect(post.dimensions?.heightMm).toBe(2050);
  });

  it("szafa 262,3 z dwiema sekcjami po 131,1 (szerokości modułów): bez uwagi o szerokościach sekcji", () => {
    const out = play(wardrobe);
    if (out.kind !== "save") throw new Error(out.kind);
    expect(out.project.redFlags.map((f) => f.title)).not.toContain("Szerokości sekcji nie pasują do mebla");
  });

  it("komoda w cm, model nic nie oddał: prośba o powtórzenie zamiast pociętych pozycji 'Komoda 178', 'I 31'", () => {
    expect(play(chest).kind).toBe("empty");
  });

  it("komoda: 'trzy szuflady 15,7, 23,8 i 31,8 cm od góry' — różne wysokości (od dołu 318, 238, 157)", () => {
    const out = play(chestLive);
    if (out.kind !== "save") throw new Error(out.kind);
    const columns = out.project.measurements[0]!.interior!.columns;
    expect(columns.map((c) => c.drawersHeights)).toEqual([
      [318, 238, 157],
      [318, 238, 157],
    ]);
  });

  it("sypialnia: 'W lewej półki…, a w środku cztery małe szuflady' — szuflady w lewej, nie w prawej", () => {
    const out = play(bedroom);
    if (out.kind !== "save") throw new Error(out.kind);
    const columns = out.project.measurements[0]!.interior!.columns;
    expect(columns.map((c) => c.drawers)).toEqual([4, 0]);
    expect(columns[1]!.rods).toBe(1);
  });

  it("Parte 1: odstępy półek od modelu jako wymiary ('20 × 30', '31,4 × 31,4') wypadają przy wczytaniu", () => {
    const raw = (parte1 as unknown as { parsed: { data: Array<{ interior?: unknown }> } }).parsed.data[0]!.interior;
    const interior = normalizeInterior(raw)!;
    const sizes = interior.columns.flatMap((c) => c.shelvesSizes ?? []);
    expect(sizes.filter((size) => /\d/.test(size))).toEqual([]);
    expect(interior.columns.map((c) => c.shelves)).toEqual([5, 2, 2]);
  });
});

describe("zapiski taty: Parte 1", () => {
  it("drążek '175 na wieszaki' w środkowej sekcji, nie w lewej (tam same półki)", () => {
    const out = play(parte1);
    if (out.kind !== "save") throw new Error(out.kind);
    const columns = out.project.measurements[0]!.interior!.columns;
    expect(columns.map((c) => c.rods)).toEqual([0, 1, 1]);
    expect(columns[1]!.rodsHeights).toEqual([1750]);
    expect(columns[0]!.rodsHeights).toBeUndefined();
  });
});

describe("PDF dla klienta: kod płyty z zapisków", () => {
  it("'płyta PF 8031 SG' zostaje z wielkimi literami", () => {
    const project = createMeasurementProject("Pokój", "", "p", "furniture");
    project.measurements = [
      {
        id: "s",
        label: "Szafa",
        valueMm: 2550,
        dimensions: { heightMm: 2550, widthMm: 2460, depthMm: 580 },
        interior: {
          plinthMm: null,
          columns: [{ widthMm: null, shelves: 2, rods: 0, drawers: 0 }],
          details: [{ name: "płyta PF 8031 SG", column: null, count: 1, size: "" }],
        },
      },
    ];
    expect(JSON.stringify(buildReport(project, [], "client"))).toContain("płyta PF 8031 SG");
  });
});
