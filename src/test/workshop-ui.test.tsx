import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuditBadge } from "@/components/AuditBadge";
import { ProjectTile } from "@/components/icons/FurnitureIcons";
import { furnitureIconKind, plural } from "@/lib/project-icon";

describe("workshop UI", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("matches the icon to the project name, case-insensitively", () => {
    const kinds = [
      "KUCHNIA Mokotowska",
      "Zabudowa kuchenna",
      "Szafa Wilanów",
      "Garderoba",
      "Komoda",
      "Szafka RTV",
      "Szafa pod SKOS",
      "Poddasze",
      "Salon",
    ].map((title) => furnitureIconKind(title));
    expect(kinds).toEqual([
      "kitchen",
      "kitchen",
      "wardrobe",
      "wardrobe",
      "cabinet",
      "living",
      "slope",
      "slope",
      "living",
    ]);
    // Salon ze słupkami RTV to nie kuchnia, choć słupek jest meblem kuchennym.
    const column = {
      id: "s",
      label: "Słupek",
      valueMm: 2600,
      dimensions: { heightMm: 2600, widthMm: 600, depthMm: 560 },
    };
    expect(furnitureIconKind("Salon", [column, { ...column, id: "s2" }])).toBe("living");
    expect(furnitureIconKind("Wnęka")).toBe("measure");
  });

  it("uses the first piece of furniture when the project name is generic", () => {
    const item = (label: string, rods = 0) => ({
      id: label,
      label,
      valueMm: 800,
      dimensions: { heightMm: 800, widthMm: 600, depthMm: 500 },
      interior: { plinthMm: null, columns: [{ widthMm: null, shelves: 0, rods, drawers: 0 }] },
    });
    const wall = { id: "s", label: "Ściana", valueMm: 3000 };
    const kind = (...items: Parameters<typeof furnitureIconKind>[1] & object) =>
      furnitureIconKind("Pan Nowak", items);
    expect(kind(wall, item("Szafa przesuwna"))).toBe("wardrobe");
    expect(kind(item("Komoda"), item("Szafa"))).toBe("cabinet");
    // Jedna szafka to szafka; ciąg dwóch kuchennych to kuchnia.
    expect(kind(item("Szafka dolna zlewowa"))).toBe("cabinet");
    expect(kind(item("Szafka dolna"), item("Zmywarka"))).toBe("kitchen");
    expect(kind(item("Korpus", 1))).toBe("wardrobe");
    expect(kind(item("Korpus"))).toBe("measure");
    expect(kind(wall)).toBe("measure");
    // Nazwa zlecenia ma pierwszeństwo.
    expect(furnitureIconKind("Garderoba", [item("Komoda")])).toBe("wardrobe");
  });

  it("draws own 24px line icons that inherit the colour", () => {
    const { container } = render(<ProjectTile title="Komoda" />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg.getAttribute("stroke")).toBe("currentColor");
    expect(svg.getAttribute("stroke-width")).toBe("1.6");
    expect(svg.getAttribute("fill")).toBe("none");
  });

  it("shows the audit status as a readable badge", () => {
    const warning = {
      id: "a",
      severity: "warning" as const,
      title: "t",
      description: "d",
      elementId: "e",
      elementLabel: "E",
      valueMm: 1,
    };
    render(<AuditBadge warnings={[warning, { ...warning, id: "b" }]} hasMeasurements />);
    expect(screen.getByText("2 uwagi")).toBeTruthy();
    render(<AuditBadge warnings={[]} hasMeasurements />);
    expect(screen.getByText("Czysto")).toBeTruthy();
    render(<AuditBadge warnings={[]} hasMeasurements={false} />);
    expect(screen.getByText("Brak pomiarów")).toBeTruthy();
    expect(plural(12, "uwaga", "uwagi", "uwag")).toBe("12 uwag");
  });

  it("plays a 110 ms C5-G5 tone on start and G5-C5 on stop, after resuming", async () => {
    const notes: Array<{ frequency: number; start: number; stop: number }> = [];
    class FakeContext {
      state = "suspended";
      resume = vi.fn(async () => {
        this.state = "running";
      });
      currentTime = 0;
      destination = {};
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        };
      }
      createOscillator() {
        const note = { frequency: 0, start: 0, stop: 0 };
        notes.push(note);
        return {
          type: "",
          frequency: {
            set value(frequency: number) {
              note.frequency = frequency;
            },
          },
          connect: <T,>(node: T) => node,
          start: (at: number) => (note.start = at),
          stop: (at: number) => (note.stop = at),
        };
      }
    }
    vi.stubGlobal("AudioContext", FakeContext);
    const { playCue } = await import("@/lib/audio");
    await playCue("start");
    await playCue("stop");
    expect(notes.map((note) => note.frequency)).toEqual([523.25, 783.99, 783.99, 523.25]);
    expect(notes[1]!.stop - notes[0]!.start).toBeCloseTo(0.11);
  });
});
