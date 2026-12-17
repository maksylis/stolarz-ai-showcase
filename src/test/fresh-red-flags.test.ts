import { describe, expect, it } from "vitest";
import { analyzeRedFlags } from "@/lib/measurements";
import { resolveRecording, type RecordingInput } from "@/lib/voice-recording";

const files = import.meta.glob<RecordingInput & { before: RecordingInput["current"] }>(
  "./recordings/*.json",
  { eager: true, import: "default" },
);

// Uwagi zapisane w projekcie po nagraniu muszą być tymi, które wynikają z ostatecznego ustawienia
// mebli: ekran wyników pokazuje zapisane uwagi, a nie liczy ich od nowa.
describe("uwagi audytu po nagraniu są aktualne", () => {
  for (const [path, entry] of Object.entries(files)) {
    it(path.replace("./recordings/", ""), () => {
      const outcome = resolveRecording({ ...entry, current: entry.before, latest: entry.before });
      if (outcome.kind !== "save") return;
      const { project } = outcome;
      expect(project.redFlags.map((f) => f.id)).toEqual(
        analyzeRedFlags(project.measurements, project.layout).map((f) => f.id),
      );
    });
  }
});
