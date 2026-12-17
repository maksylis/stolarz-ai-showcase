import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { layoutWarnings } from "@/lib/layout-audit";
import type { MeasurementItem, MeasurementProject } from "@/lib/measurements";
import { resolveRecording } from "@/lib/voice-recording";

/**
 * Test 6.1: szafa do sufitu w prawym rogu ściany A (1200–2400, głęboka 600) zajmuje początek
 * ściany B, a lustro na B wisi na 500–1100 — chowa się za bokiem szafy. Audyt porównywał
 * w narożniku tylko meble z tego samego poziomu (stojące ze stojącymi, wiszące z wiszącymi).
 */
const entry = JSON.parse(
  readFileSync("src/test/recordings/przedpokoj-lustro-szafa-od-prawej.json", "utf8"),
);
const project = (() => {
  const outcome = resolveRecording({
    current: entry.before,
    latest: entry.before,
    text: entry.text,
    spoken: entry.spoken,
    isAppended: false,
    parsed: entry.parsed,
    layoutPatch: entry.layoutPatch,
  });
  if (outcome.kind !== "save") throw new Error(outcome.kind);
  return outcome.project as MeasurementProject;
})();
const TITLE = "Wchodzi za bok mebla w narożniku";
const flags = (change: (items: MeasurementItem[]) => MeasurementItem[]) =>
  layoutWarnings(project.layout ?? null, change(structuredClone(project.measurements))).filter(
    (f) => f.title === TITLE,
  );
const set = (label: string, patch: Partial<MeasurementItem>) => (items: MeasurementItem[]) =>
  items.map((item) => (item.label === label ? { ...item, ...patch } : item));

describe("wiszące za bokiem wysokiego mebla w narożniku (test 6.1)", () => {
  it("lustro 500–1100 na B za szafą z rogu A → uwaga krytyczna", () => {
    const found = flags((items) => items);
    expect(found).toHaveLength(1);
    expect(found[0]!.severity).toBe("critical");
    expect(found[0]!.elementLabel).toBe("Lustro");
    expect(found[0]!.description).toMatch(/Lustro.*ściana B.*Szaf/u);
  });

  it("lustro odsunięte poza bok szafy (od 700) → bez uwagi", () => {
    expect(flags(set("Lustro", { placement: { wallId: "B", alongMm: 700 } }))).toEqual([]);
  });

  it("szafka wisząca zamiast lustra → też uwaga", () => {
    const found = flags(
      set("Lustro", {
        label: "Szafka wisząca",
        dimensions: { heightMm: 720, widthMm: 600, depthMm: 320 },
        valueMm: 720,
        mountHeightMm: 1400,
      }),
    );
    expect(found.map((f) => f.elementLabel)).toEqual(["Szafka wisząca"]);
  });

  it("zamiast szafy niska komoda (850) pod lustrem na 600 → nakłada się w pionie, uwaga", () => {
    expect(
      flags(
        set("Szafa", {
          label: "Komoda",
          dimensions: { heightMm: 850, widthMm: 1200, depthMm: 600 },
        }),
      ),
    ).toHaveLength(1);
  });

  it("lustro wysoko nad niską komodą → bez uwagi", () => {
    const low = flags((items) =>
      set("Lustro", { mountHeightMm: 1000 })(
        set("Szafa", {
          label: "Komoda",
          dimensions: { heightMm: 850, widthMm: 1200, depthMm: 600 },
        })(items),
      ),
    );
    expect(low).toEqual([]);
  });

  it("szafa nie w rogu (od lewej 0) → bez uwagi", () => {
    expect(flags(set("Szafa", { placement: { wallId: "A", alongMm: 0 } }))).toEqual([]);
  });
});
