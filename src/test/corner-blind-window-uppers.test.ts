import { describe, expect, it } from "vitest";
import narrowed from "./dogranie/kuchnia-l-narozna-1100-na-900.json";
import fixture from "./dogranie/kuchnia-l-gorne-nad-oknem-usun-okap-podszafkowy.json";
import { getRoomLayout } from "@/lib/layout";
import { toLayoutPatch, type LayoutPatch } from "@/lib/layout-voice";
import { mergeVoiceResult } from "@/lib/layout-voice-apply";
import { cornerKind, placeFurniture } from "@/lib/layout-placement";
import { analyzeRedFlags, type MeasurementProject } from "@/lib/measurements";
import { getCabinetUnits } from "@/lib/furniture";

const e = fixture as unknown as {
  spoken: string;
  before: MeasurementProject;
  parsed: { data: MeasurementProject["measurements"] };
  layoutPatch: LayoutPatch;
};
const after = () => {
  const transcript = `${e.before.transcript} ${e.spoken}`;
  return mergeVoiceResult(
    { ...e.before, transcript, parsedTranscript: transcript },
    e.parsed.data,
    toLayoutPatch(e.layoutPatch),
    e.spoken,
  );
};

describe("kuchnia L test 2 (2026-12-17): szafka narożna w rogu, górne nad oknem", () => {
  it("'Górne szafki nad oknem usuń': znikają tylko dwie przy oknie, górna nad szufladami zostaje", () => {
    const uppers = placeFurniture(after(), getRoomLayout(after())!)
      .placed.filter((u) => u.level === "upper" && u.wallId === "A")
      .map((u) => [u.alongMm, u.widthMm]);
    expect(uppers).toEqual([
      [600, 600],
      [2600, 600],
    ]);
  });

  it("'szafka narożna 600' (bez 'ślepa') to szafka ślepa: audyt mówi o froncie szafki ślepej", () => {
    const unit = getCabinetUnits(e.before).find((u) => /naro/i.test(u.label))!;
    expect(cornerKind(unit)).toBe("blind");
    const titles = analyzeRedFlags(e.before.measurements, e.before.layout).map((f) => f.title);
    expect(titles).toContain("Front szafki ślepej zasłonięty");
    expect(titles).not.toContain("Narożnik zasłonięty");
  });
});

describe("Dograj 'szafka narożna ma 900' (test 2026-12-17, ściana A 3700)", () => {
  const n = narrowed as unknown as typeof e;
  const result = () => {
    const transcript = `${n.before.transcript} ${n.spoken}`;
    return mergeVoiceResult(
      { ...n.before, transcript, parsedTranscript: transcript },
      n.parsed.data,
      toLayoutPatch(n.layoutPatch),
      n.spoken,
    );
  };
  it("narożna zostaje przy zmywarce (2600–3500): luka 200 mm w martwym narożniku, więcej frontu", () => {
    const corner = placeFurniture(result(), getRoomLayout(result())!).placed.find((u) => /naro/i.test(u.unit.label))!;
    expect([corner.alongMm, corner.widthMm]).toEqual([2600, 900]);
  });
  it("górna nad narożną zwęża się razem z nią", () => {
    const uppers = placeFurniture(result(), getRoomLayout(result())!)
      .placed.filter((u) => u.level === "upper" && u.wallId === "A")
      .map((u) => [u.alongMm, u.widthMm]);
    expect(uppers).toEqual([
      [600, 600],
      [2600, 900],
    ]);
  });
});
