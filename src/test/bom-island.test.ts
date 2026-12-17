import { describe, expect, it } from "vitest";
import { buildBom } from "@/lib/bom";
import { resolveRecording, type RecordingInput } from "@/lib/voice-recording";
import recording from "./recordings/kuchnia-wyspa-odstep-jako-polozenie.json";

describe("zestawienie: korpus wyspy", () => {
  const entry = recording as unknown as RecordingInput & { before: RecordingInput["current"] };
  const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });

  it("wlicza przyjęty korpus, fronty i cokół wyspy", () => {
    expect(outcome.kind).toBe("save");
    if (outcome.kind !== "save") return;
    const bom = buildBom(outcome.project);
    const islandBoards = bom.boards.filter((p) => p.note === "korpus wyspy (przyjęty)");
    expect(islandBoards.length).toBeGreaterThan(0);
    expect(bom.fronts.panels.some((p) => p.name === "Front wyspy")).toBe(true);
    expect(bom.plinths.some((p) => p.wallId === "wyspa")).toBe(true);
    expect(bom.notes.join(" ")).not.toContain("dopełnień wyspy");
  });
});
