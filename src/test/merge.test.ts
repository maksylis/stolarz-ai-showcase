import { afterEach, describe, expect, it, vi } from "vitest";
import { diffMeasurements, mergeMeasurements } from "@/lib/ai-measurements";
import { describeUnitDetails, getCabinetUnits } from "@/lib/furniture";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";
import { updateWithGpt } from "@/lib/openai.server";

const none = {
  valueMm: null,
  heightMm: null,
  widthMm: null,
  depthMm: null,
  interior: null,
  room: null,
};
const column = { widthMm: null, shelves: 1, rods: 0, drawers: 2, drawerHeightMm: null };
const current: MeasurementItem[] = [
  {
    id: "szafa",
    label: "Szafa",
    valueMm: 2400,
    dimensions: { heightMm: 2400, widthMm: 936, depthMm: 600 },
    interior: {
      plinthMm: 100,
      columns: [{ widthMm: null, shelves: 1, rods: 1, drawers: 2 }],
    },
  },
  { id: "gniazdko", label: "Gniazdko", valueMm: 420 },
];

describe("voice update merge", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("keeps everything that the new recording does not mention", () => {
    expect(mergeMeasurements(current, { changes: [], removeIds: [] }, "furniture")).toEqual(
      current,
    );
  });

  it("adds, patches and removes only what was asked", () => {
    const merged = mergeMeasurements(
      current,
      {
        changes: [
          { ...none, id: "szafa", label: "Szafa", widthMm: 1000 },
          { ...none, id: null, label: "Gniazdko", valueMm: 900 },
        ],
        removeIds: ["nie-istnieje"],
      },
      "furniture",
    );
    expect(merged.map((item) => item.id)).toEqual(["szafa", "gniazdko", "gniazdko-2"]);
    expect(merged[0]?.dimensions).toEqual({ heightMm: 2400, widthMm: 1000, depthMm: 600 });
    // Zmiana szerokości nie gubi wyposażenia.
    expect(merged[0]?.interior).toEqual(current[0]?.interior);

    const diff = diffMeasurements(current, merged);
    expect([diff.added.length, diff.changed.length, diff.removed.length]).toEqual([1, 1, 0]);
    const removed = mergeMeasurements(current, { removeIds: ["gniazdko"] }, "furniture");
    expect(removed.map((item) => item.id)).toEqual(["szafa"]);
  });

  it("never drops a stored row as a duplicate", () => {
    const stored = [...current, { id: "w", label: "Wysokość", valueMm: 2400 }];
    expect(mergeMeasurements(stored, {}, "furniture")).toEqual(stored);
  });

  it("sends the stored state to gpt-4o-mini and merges the answer", async () => {
    const content = JSON.stringify({
      changes: [
        {
          ...none,
          id: "szafa",
          label: "Szafa",
          interior: { plinthMm: 100, columns: [{ ...column, shelves: 3, drawerHeightMm: 150 }] },
        },
      ],
      removeIds: [],
    });
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ choices: [{ finish_reason: "stop", message: { content } }] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("OPENAI_API_KEY", "test-key");

    const merged = await updateWithGpt("dodaj dwie półki", "furniture", current);
    expect(merged).toHaveLength(2);
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
    expect(body.messages[1].content).toContain('"id":"gniazdko"');
    // Liczebniki słownie trafiają do modelu jako cyfry.
    expect(body.messages[1].content).toContain("dodaj 2 półki");

    const project = createMeasurementProject("Meble", "Test", "t", "furniture");
    project.measurements = merged;
    expect(describeUnitDetails(getCabinetUnits(project)[0]!)).toEqual([
      "Cokół 100 mm",
      "2× szuflada 150 × 900 mm",
    ]);
  });

  it("marks drawer heights that were not dictated", () => {
    const project = createMeasurementProject("Meble", "Test", "t", "furniture");
    project.measurements = current;
    expect(describeUnitDetails(getCabinetUnits(project)[0]!)[1]).toBe(
      "2× szuflada 200 × 900 mm (auto)",
    );
  });
});
