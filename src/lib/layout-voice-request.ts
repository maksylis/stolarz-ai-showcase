import { getRoomLayout } from "./layout";
import { hasLayoutCue, isEmptyPatch, parseLayoutFallback, type LayoutPatch } from "./layout-voice";
import type { MeasurementProject } from "./measurements";
import { accessCode } from "./access-code";
import { parseLayoutTranscript } from "./voice.functions";

/**
 * Zmiany układu z nagrania. Model pytamy tylko, gdy w tekście padają ściany, otwory, instalacje,
 * wyspa lub krzywizny; przy błędzie usługi zostaje prosty parser (kształt, ściany, wyspa).
 */
export async function requestLayoutPatch(
  transcript: string,
  project: MeasurementProject,
): Promise<LayoutPatch | null> {
  if (!hasLayoutCue(transcript)) return parseLayoutFallback(transcript);
  const current = getRoomLayout(project);
  try {
    const result = await parseLayoutTranscript({
      data: {
        transcript,
        ...(current ? { current } : {}),
        labels: project.measurements.filter((item) => item.dimensions).map((item) => item.label),
        access: accessCode(),
      },
    });
    if (result.ok) return isEmptyPatch(result.data) ? parseLayoutFallback(transcript) : result.data;
  } catch (error) {
    console.error(error);
  }
  return parseLayoutFallback(transcript);
}
