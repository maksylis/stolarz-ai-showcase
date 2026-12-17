import { describe, expect, it } from "vitest";
import entry from "./recordings/kuchnia-l-gorne-nad-cala-sciana-okap-nad-plyta.json";
import { getRoomLayout } from "@/lib/layout";
import { toLayoutPatch, type LayoutPatch } from "@/lib/layout-voice";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { placeFurniture } from "@/lib/layout-placement";
import type { MeasurementProject } from "@/lib/measurements";
import { resolveRecording } from "@/lib/voice-recording";

/** Test użytkownika 2026-12-16 ("test"): kuchnia L, górne nad całą ścianą A, okap nad płytą na B. */
const first = (): MeasurementProject => {
  const e = entry as unknown as Parameters<typeof resolveRecording>[0] & { before: MeasurementProject };
  const out = resolveRecording({ ...e, current: e.before, latest: e.before });
  if (out.kind !== "save") throw new Error(out.kind);
  return out.project;
};
const placed = (project: MeasurementProject) =>
  placeFurniture(project, getRoomLayout(project)!).placed;
const empty: LayoutPatch = {
  shape: null, walls: [], cornersDeg: [], heightMm: null, ceilingSlope: null, openings: [],
  installations: [], island: null, deviations: [], placements: [],
} as unknown as LayoutPatch;
const dograj = (project: MeasurementProject, spoken: string, patch: Partial<LayoutPatch> = {}) => {
  const transcript = `${project.transcript} ${spoken}`;
  return mergeVoiceResult(
    { ...project, transcript, parsedTranscript: transcript },
    project.measurements,
    toLayoutPatch({ ...empty, ...patch }),
    spoken,
  );
};

describe("kuchnia L: górne nad całą ścianą, okap nad płytą", () => {
  it("'górne szafki nad całą ścianą A' = górna nad każdą dolną ściany A (bez słupka)", () => {
    const uppers = placed(first()).filter((u) => u.level === "upper" && u.wallId === "A");
    expect(uppers.map((u) => [u.alongMm, u.widthMm])).toEqual([
      [600, 600],
      [1200, 800],
      [2000, 600],
      [2600, 600],
    ]);
    expect(first().redFlags.filter((f) => f.title === "Szafka górna zasłania okno").length).toBeGreaterThan(0);
  });

  it("okap od modelu na ścianie A trafia nad płytę na ścianie B", () => {
    const hood = placed(first()).find((u) => /okap/i.test(u.unit.label))!;
    const hob = placed(first()).find((u) => /płyta/i.test(u.unit.label))!;
    expect(hood.wallId).toBe("B");
    expect(hood.alongMm).toBe(hob.alongMm);
  });

  it("Dograj 'gniazdko przesuń na 1100 od podłogi' przesuwa jedyne gniazdko, nie dodaje drugiego", () => {
    const after = dograj(first(), "Gniazdko przesuń na 1100 od podłogi.", {
      installations: [{ kind: "socket", wallId: null, alongMm: null, heightMm: 1100 }],
    } as never);
    const sockets = getRoomLayout(after)!.installations.filter((i) => i.kind === "socket");
    expect(sockets.map((s) => [s.wallId, s.alongMm, s.heightMm])).toEqual([["A", 1700, 1100]]);
    expect(after.redFlags.map((f) => f.title)).not.toContain("Gniazdko poniżej 450 mm");
  });

  it("bez słowa o przesunięciu nowe gniazdko bez miejsca dalej dochodzi jako nowe", () => {
    const after = dograj(first(), "Dodaj gniazdko na 1100 od podłogi.", {
      installations: [{ kind: "socket", wallId: null, alongMm: null, heightMm: 1100 }],
    } as never);
    expect(getRoomLayout(after)!.installations.filter((i) => i.kind === "socket")).toHaveLength(2);
  });

  it("Dograj 'górne szafki nad oknem usuń' zdejmuje górne zasłaniające okno", () => {
    const after = dograj(first(), "Górne szafki nad oknem usuń.");
    const uppers = placed(after).filter((u) => u.level === "upper" && u.wallId === "A");
    // Okno 1400–2400: zostają tylko górne poza nim.
    expect(uppers.every((u) => u.alongMm + u.widthMm <= 1400 || u.alongMm >= 2400)).toBe(true);
    expect(after.redFlags.map((f) => f.title)).not.toContain("Szafka górna zasłania okno");
  });

  it("okap kominowy nad płytą: góra równo z górnymi szafkami (nie wyżej), spód 650 nad blatem", () => {
    const hood = placed(first()).find((u) => /okap/i.test(u.unit.label))!;
    expect(hood.topMm).toBe(2078);
    expect(hood.bottomMm).toBe(820 + 38 + 650);
  });

  it("okap zamieniony na podszafkowy wisi jak górne szafki (ten sam spód i wysokość)", () => {
    const before = first();
    const renamed = before.measurements.map((i) => (/okap/i.test(i.label) ? { ...i, label: "Okap podszafkowy" } : i));
    const transcript = `${before.transcript} Okap zamień na okap podszafkowy.`;
    const after = mergeVoiceResult(
      { ...before, transcript, parsedTranscript: transcript },
      renamed,
      toLayoutPatch(empty),
      "Okap zamień na okap podszafkowy.",
    );
    const hood = placed(after).find((u) => /okap/i.test(u.unit.label))!;
    expect([hood.bottomMm, hood.topMm]).toEqual([1358, 2078]);
  });

  it("'gniazdko przesuń' przesuwa jedyne gniazdko także wtedy, gdy model podał złą ścianę", () => {
    const after = dograj(first(), "Gniazdko przesuń na 1100 od podłogi.", {
      installations: [{ kind: "socket", wallId: "B", alongMm: null, heightMm: 1100 }],
    } as never);
    const sockets = getRoomLayout(after)!.installations.filter((i) => i.kind === "socket");
    expect(sockets.map((x) => [x.wallId, x.alongMm, x.heightMm])).toEqual([["A", 1700, 1100]]);
  });

  it("bez blendy narożnej przy okapie kominowym (okap nie ma frontu, w który uderzą drzwi)", () => {
    const project = first();
    const blendas = placeFurniture(project, getRoomLayout(project)!).blendas;
    expect(blendas.filter((b) => b.wallId === "B" && b.level === "upper")).toEqual([]);
  });

  it("okap podszafkowy w osi płyty, z dala od narożnika: bez samotnej blendy narożnej górnej", () => {
    const before = first();
    const renamed = before.measurements.map((i) => (/okap/i.test(i.label) ? { ...i, label: "Okap podszafkowy" } : i));
    const transcript = `${before.transcript} Okap zamień na okap podszafkowy.`;
    const after = mergeVoiceResult({ ...before, transcript, parsedTranscript: transcript }, renamed, toLayoutPatch(empty), "Okap zamień na okap podszafkowy.");
    const blendas = placeFurniture(after, getRoomLayout(after)!).blendas;
    expect(blendas.filter((b) => b.wallId === "B" && b.level === "upper")).toEqual([]);
  });

  it("zwykła szafka z szufladami w narożniku (front zasłonięty ciągiem ściany B) daje krytyczne 'Narożnik zasłonięty'", () => {
    const flag = first().redFlags.find((f) => f.title === "Narożnik zasłonięty");
    expect(flag?.severity).toBe("critical");
    expect(flag?.elementLabel).toMatch(/szuflad/i);
  });
});
