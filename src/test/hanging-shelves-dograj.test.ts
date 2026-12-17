import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getRoomLayout } from "@/lib/layout";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { placeFurniture } from "@/lib/layout-placement";
import type { MeasurementProject } from "@/lib/measurements";

/**
 * Test 11 (salon, 16.12): Dograj „Półki wiszące nad komodą i szafką RTV, 400 nad nimi. Regał ma
 * 1000 szerokości.” Model dołożył półki i sekcje we wnętrzu komody, szafki RTV i regału (słowo
 * „półki” przepuszczało każdą zmianę wnętrza), aplikacja postawiła szafki górne 720 zamiast półek
 * wiszących i nie wzięła „400 nad nimi” (spód na domyślnym 1400).
 */
const e = JSON.parse(
  readFileSync("src/test/dogranie/salon-polki-wiszace-nad-komoda-rtv.json", "utf8"),
) as {
  spoken: string;
  before: MeasurementProject;
  parsed: { data: MeasurementProject["measurements"] };
};
const transcript = [e.before.transcript, e.spoken].join(" ");
const project = mergeVoiceResult(
  { ...e.before, transcript, parsedTranscript: transcript },
  e.parsed.data,
  null,
  e.spoken,
);
const byLabel = (label: string) => project.measurements.filter((m) => m.label === label);

describe("Dograj: półki wiszące nad komodą i RTV (test 11)", () => {
  it("wnętrze komody, RTV i regału bez zmian (nikt o nie nie prosił)", () => {
    for (const label of ["Komoda", "Szafka RTV", "Regał"])
      expect(byLabel(label)[0]!.interior).toBeUndefined();
  });

  it("regał ma 1000 szerokości", () => {
    expect(byLabel("Regał")[0]!.dimensions!.widthMm).toBe(1000);
  });

  it("dwie półki wiszące (nie szafki górne), płytkie i otwarte, szerokości mebli pod spodem", () => {
    expect(byLabel("Szafka górna")).toHaveLength(0);
    const shelves = byLabel("Półka wisząca");
    expect(
      shelves.map((s) => [
        s.dimensions!.widthMm,
        s.dimensions!.heightMm,
        s.dimensions!.depthMm,
        s.open,
      ]),
    ).toEqual([
      [1200, 250, 250, true],
      [1800, 250, 250, true],
    ]);
  });

  it("„400 nad nimi”: spód 400 nad górą każdego mebla (komoda 850 → 1250, RTV 500 → 900)", () => {
    const placed = placeFurniture(project, getRoomLayout(project)!).placed;
    expect(
      placed
        .filter((u) => u.level === "upper")
        .map((u) => `${u.wallId} ${u.alongMm}+${u.widthMm} od ${u.bottomMm}`),
    ).toEqual(["B 0+1200 od 1250", "B 1200+1800 od 900"]);
  });

  it("„Do zmierzenia” bez fałszywej jednostki i bez „spód przyjęty”", async () => {
    const { missingDimensions } = await import("@/lib/layout-checklist");
    const texts = missingDimensions(project).map((x) => x.text);
    expect(texts.join("\n")).not.toMatch(/Jednostka przyjęta|zawieszenia przyjęta/u);
  });
});

describe("Dograj: zamierzone zmiany wnętrza przechodzą (test 12)", () => {
  const f = JSON.parse(
    readFileSync("src/test/dogranie/sypialnia-szafa-sekcje-komoda-szuflady.json", "utf8"),
  ) as typeof e;
  const text = [f.before.transcript, f.spoken].join(" ");
  const result = mergeVoiceResult(
    { ...f.before, transcript: text, parsedTranscript: text },
    f.parsed.data,
    null,
    f.spoken,
  );
  const get = (label: string) => result.measurements.find((m) => m.label === label)!;

  it("szafa: lewa drążek, prawa 5 półek; komoda: 3 szuflady", () => {
    expect(
      get("Szafa").interior!.columns.map((col) => [col.shelves, col.rods, col.drawers]),
    ).toEqual([
      [0, 1, 0],
      [5, 0, 0],
    ]);
    expect(get("Komoda").interior!.columns.map((col) => col.drawers)).toEqual([3]);
  });

  it("półka wisząca nad komodą, spód 850 + 300 = 1150", () => {
    const placed = placeFurniture(result, getRoomLayout(result)!).placed;
    expect(
      placed
        .filter((u) => u.level === "upper")
        .map((u) => `${u.unit.label} ${u.alongMm}+${u.widthMm} od ${u.bottomMm}`),
    ).toEqual(["Półka wisząca 2000+1000 od 1150"]);
  });
});
