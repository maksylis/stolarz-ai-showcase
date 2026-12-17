import { beforeEach, describe, expect, it } from "vitest";
import {
  analyzeRedFlags,
  createMeasurementProject,
  loadProjects,
  parseDictatedMeasurements,
  saveProjects,
  validateMeasurementMm,
} from "@/lib/measurements";

describe("measurement project state", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("starts with an empty list instead of sample projects", () => {
    expect(loadProjects()).toEqual([]);
    expect(window.localStorage.getItem("stolarz_pomiary_projects_v1")).toBeNull();
  });

  it("persists and reloads each project's own measurements and photos", () => {
    const wardrobe = createMeasurementProject("Szafa testowa", "ul. Testowa 4", "szafa-test");
    wardrobe.measurements = [{ id: "wysokosc", label: "Wysokość", valueMm: 2500 }];
    wardrobe.photos = [{ id: "photo-1", name: "wnęka.png", dataUrl: "data:image/png;base64,AA==" }];
    wardrobe.redFlags = analyzeRedFlags(wardrobe.measurements);

    expect(saveProjects([wardrobe])).toBe(true);
    const loaded = loadProjects();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.title).toBe("Szafa testowa");
    expect(loaded[0]?.floorPlanType).toBe("wardrobe");
    expect(loaded[0]?.measurements[0]?.valueMm).toBe(2500);
    expect(loaded[0]?.photos[0]?.dataUrl).toBe("data:image/png;base64,AA==");
  });

  it("creates an empty project instead of copying Kuchnia Mokotowska", () => {
    const project = createMeasurementProject("Kuchnia Żoliborz", "ul. Krasińskiego 10", "new-id");
    expect(project.title).toBe("Kuchnia Żoliborz");
    expect(project.address).toBe("ul. Krasińskiego 10");
    expect(project.measurements).toEqual([]);
    expect(project.photos).toEqual([]);
  });

  it("removes the old sample projects from storage and keeps the user's own", () => {
    const own = createMeasurementProject("Szafa testowa", "ul. Testowa 4", "szafa-test");
    window.localStorage.setItem(
      "stolarz_pomiary_projects_v1",
      JSON.stringify([
        { id: "kuchnia-mokotowska", title: "Kuchnia Mokotowska", measurements: [] },
        own,
        { id: "szafa-wilanow", title: "Szafa Wilanów", icon: "wardrobe", measurements: [] },
      ]),
    );
    expect(loadProjects().map((project) => project.id)).toEqual(["szafa-test"]);
    const stored = JSON.parse(window.localStorage.getItem("stolarz_pomiary_projects_v1") ?? "[]");
    expect(stored.map((project: { id: string }) => project.id)).toEqual(["szafa-test"]);
  });
});

describe("measurement parsing and validation", () => {
  it("parses Polish dictated measurements in millimeters", () => {
    const parsed = parseDictatedMeasurements(
      "„Ściana lewa 2645 mm, okno 820 mm, parapet 860 mm, gniazdko 420 mm”",
      [],
    );
    expect(parsed.map((item) => [item.label, item.valueMm])).toEqual([
      ["Ściana lewa", 2645],
      ["Okno", 820],
      ["Parapet", 860],
      ["Gniazdko", 420],
    ]);
  });

  it("parses continuous speech without commas", () => {
    const parsed = parseDictatedMeasurements("szerokość wnęki 2400 mm wysokość 2650 mm", []);
    expect(parsed.map((item) => [item.label, item.valueMm])).toEqual([
      ["Szerokość wnęki", 2400],
      ["Wysokość", 2650],
    ]);
  });

  it("rejects empty, negative, non-numeric, and out-of-range millimeter inputs", () => {
    expect(validateMeasurementMm("")).toBeNull();
    expect(validateMeasurementMm("-420")).toBeNull();
    expect(validateMeasurementMm("abc")).toBeNull();
    expect(validateMeasurementMm("5")).toBeNull();
    expect(validateMeasurementMm("25000")).toBeNull();
    expect(validateMeasurementMm("2645")).toBe(2645);
  });
});

describe("dynamic Red Flags audit", () => {
  it("flags a 420 mm outlet, non-modular 2645 mm wall, and 860 mm sill", () => {
    const warnings = analyzeRedFlags([
      { id: "sciana-lewa", label: "Ściana lewa", valueMm: 2645 },
      { id: "okno", label: "Okno", valueMm: 820 },
      { id: "parapet", label: "Parapet", valueMm: 860 },
      { id: "gniazdko", label: "Gniazdko", valueMm: 420 },
    ]);
    expect(
      warnings.some(
        // Gniazdko nisko to ostrzeżenie (pod płytę i piekarnik to normalne miejsce), nie błąd.
        (warning) => warning.elementLabel === "Gniazdko" && warning.severity === "warning",
      ),
    ).toBe(true);
    expect(warnings.some((warning) => warning.elementLabel === "Ściana lewa")).toBe(true);
    expect(warnings.some((warning) => warning.elementLabel === "Parapet")).toBe(true);
  });

  it("does not apply the below-450 outlet rule at exactly 450 mm", () => {
    const warnings = analyzeRedFlags([{ id: "socket", label: "Gniazdko", valueMm: 450 }]);
    expect(warnings.some((warning) => warning.id === "flag-socket-low-outlet")).toBe(false);
  });

  it("flags a recess wider than 2700 mm when no expansion joint exists", () => {
    const warnings = analyzeRedFlags([{ id: "width", label: "Szerokość wnęki", valueMm: 2800 }]);
    expect(warnings.some((warning) => warning.id === "flag-width-expansion")).toBe(true);
  });

  it("removes the wide-recess warning when an expansion joint is measured", () => {
    const warnings = analyzeRedFlags([
      { id: "width", label: "Szerokość wnęki", valueMm: 2800 },
      { id: "joint", label: "Szczelina dylatacyjna", valueMm: 20 },
    ]);
    expect(warnings.some((warning) => warning.id === "flag-width-expansion")).toBe(false);
  });
});
