import { afterEach, describe, expect, it, vi } from "vitest";
import { toMeasurementItems } from "@/lib/ai-measurements";
import { getCabinetUnits, getFronts, getInteriorLayout } from "@/lib/furniture";
import {
  createMeasurementProject,
  loadProjects,
  saveProjects,
  type MeasurementItem,
} from "@/lib/measurements";
import { parseWithGpt, transcribeWithWhisper } from "@/lib/openai.server";
import { buildRoomPlan } from "@/lib/room-plan";

const empty = {
  valueMm: null,
  heightMm: null,
  widthMm: null,
  depthMm: null,
  interior: null,
  room: null,
};
const wardrobe = { ...empty, label: "Szafa", heightMm: 2400, widthMm: 1800, depthMm: 600 };

function stubOpenAi(body: unknown, status = 200) {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json(body, { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  return fetchMock;
}

function unitFrom(items: MeasurementItem[]) {
  const project = createMeasurementProject("Meble", "Test", "test", "furniture");
  project.measurements = items;
  return getCabinetUnits(project)[0]!;
}

describe("voice measurements", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("produces data that the furniture geometry understands", () => {
    const cabinet = { ...empty, heightMm: 720, widthMm: 800, depthMm: 320 };
    const items = toMeasurementItems(
      {
        items: [
          { ...cabinet, label: "Szafka wisząca" },
          { ...cabinet, label: "Szafka wisząca" },
          { ...empty, label: "Błędna", valueMm: -5 },
        ],
      },
      "furniture",
    );
    // Duplikaty dostają unikalne id, a wymiar poza zakresem odpada.
    expect(items.map((item) => item.id)).toEqual(["szafka-wiszaca", "szafka-wiszaca-2"]);
    const project = createMeasurementProject("Kuchnia", "Test", "test", "furniture");
    project.measurements = items;
    expect(getCabinetUnits(project).map((unit) => [unit.kind, unit.xMm])).toEqual([
      ["upper", 0],
      ["upper", 800],
    ]);
  });

  it("drops repeated cabinet axes but keeps differing and unrelated values", () => {
    const items = toMeasurementItems(
      {
        items: [
          wardrobe,
          { ...empty, label: "Szafa — szerokość", valueMm: 1800 },
          { ...empty, label: "Wysokość", valueMm: 2400 },
          { ...empty, label: "Szafa — głębokość", valueMm: 580 },
          { ...empty, label: "Szerokość blendy", valueMm: 50 },
          { ...empty, label: "Cokół", valueMm: 100 },
        ],
      },
      "furniture",
    );
    expect(items.map((item) => item.label)).toEqual([
      "Szafa",
      "Szafa — głębokość",
      "Szerokość blendy",
    ]);
    expect(items[0]?.interior?.plinthMm).toBe(100);
  });

  it("builds the interior only from the dictated equipment and persists it", () => {
    const columns = [
      { widthMm: null, shelves: 1, rods: 1, drawers: 0 },
      { widthMm: null, shelves: 4, rods: 0, drawers: 2 },
    ];
    const items = toMeasurementItems(
      { items: [{ ...wardrobe, interior: { plinthMm: 100, columns } }] },
      "furniture",
    );
    const unit = unitFrom(items);
    const layout = getInteriorLayout(unit);
    const count = (type: string) => layout.filter((part) => part.type === type).length;
    expect(["plinth", "divider", "shelf", "rod", "drawer"].map(count)).toEqual([1, 1, 5, 1, 2]);
    for (const part of layout) {
      expect(part.yMm).toBeGreaterThanOrEqual(0);
      expect(part.yMm + part.heightMm).toBeLessThanOrEqual(2400);
    }
    // Szuflady leżą na dnie, nad cokołem.
    expect(Math.min(...layout.filter((p) => p.type === "drawer").map((p) => p.yMm))).toBe(118);
    expect(getFronts(unit).filter((front) => front.type === "drawer")).toHaveLength(2);
    expect(
      getInteriorLayout(unitFrom(toMeasurementItems({ items: [wardrobe] }, "furniture"))),
    ).toEqual([]);

    window.localStorage.clear();
    const project = createMeasurementProject("Szafa", "Test", "zapis", "furniture");
    project.measurements = items;
    saveProjects([project]);
    const loaded = loadProjects().find((item) => item.id === "zapis");
    expect(loaded?.measurements[0]?.interior).toEqual(items[0]?.interior);
  });

  it("draws a niche as three walls using width and depth, never height", () => {
    const plan = buildRoomPlan([
      { id: "s", label: "Szerokość wnęki", valueMm: 1440 },
      { id: "g", label: "Głębokość", valueMm: 580 },
      { id: "w", label: "Wysokość", valueMm: 2620 },
    ]);
    expect(plan.walls).toEqual([
      { side: "tylna", lengthMm: 1440 },
      { side: "lewa", lengthMm: 580 },
      { side: "prawa", lengthMm: 580 },
    ]);
    expect(plan.nicheHeightMm).toBe(2620);
    expect(plan.features).toEqual([]);
  });

  it("draws only declared walls and openings, listing what cannot be placed", () => {
    const meta = (kind: "sciana" | "okno" | "grzejnik", wall: "lewa" | "tylna" | null) => ({
      kind,
      wall,
      element: `${kind}-${wall}`,
      role: "szerokosc" as const,
    });
    const plan = buildRoomPlan([
      { id: "a", label: "Ściana lewa", valueMm: 2600, room: meta("sciana", "lewa") },
      { id: "b", label: "Ściana tylna", valueMm: 3200, room: meta("sciana", "tylna") },
      { id: "c", label: "Okno", valueMm: 900, room: meta("okno", "tylna") },
      { id: "d", label: "Grzejnik", valueMm: 600, room: meta("grzejnik", null) },
    ]);
    expect(plan.walls.map((wall) => wall.side)).toEqual(["lewa", "tylna"]);
    expect(plan.features.map((feature) => feature.kind)).toEqual(["okno"]);
    expect(plan.unplaced).toEqual(["Grzejnik 600 mm"]);
  });

  it("sends Polish whisper-1 request with bare-number examples", async () => {
    const fetchMock = stubOpenAi({ text: "wysokość 2400 m, blat 3 m, cokół 100m, 600 młotków" });
    const audio = new Blob(["x"], { type: "audio/webm" });
    await expect(transcribeWithWhisper(audio, "nagranie.webm")).resolves.toBe(
      "wysokość 2400, blat 3 m, cokół 100, 600 młotków",
    );
    const form = fetchMock.mock.calls[0]![1].body as FormData;
    expect(form.get("model")).toBe("whisper-1");
    expect(form.get("language")).toBe("pl");
    expect(form.get("prompt")).toContain("wysokość 2400, szerokość 1800");
    expect(form.get("prompt")).not.toMatch(/\d\s?mm?\b/);
  });

  it("requests strict structured output from gpt-4o-mini", async () => {
    const content = JSON.stringify({ items: [{ ...empty, label: "Okno", valueMm: 820 }] });
    const fetchMock = stubOpenAi({ choices: [{ finish_reason: "stop", message: { content } }] });
    await expect(parseWithGpt("okno 820", "room")).resolves.toEqual([
      { id: "okno", label: "Okno", valueMm: 820 },
    ]);
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body as string);
    expect(body.model).toBe("gpt-4o-mini");
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.messages[0].content).toContain("ZAWSZE milimetry");
  });

  it("rejects truncated answers and a missing key", async () => {
    stubOpenAi({ choices: [{ finish_reason: "length", message: { content: "{" } }] });
    await expect(parseWithGpt("okno", "room")).rejects.toThrow("kompletnych");
    vi.stubEnv("OPENAI_API_KEY", "");
    await expect(parseWithGpt("okno", "room")).rejects.toThrow("OPENAI_API_KEY");
  });
});
