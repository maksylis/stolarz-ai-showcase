import { describe, expect, it } from "vitest";
import { withApplianceDefaults } from "@/lib/appliance-defaults";
import { placeFurniture, type PlacedUnit } from "@/lib/layout-placement";
import { guardLayoutPatch, type LayoutPatch } from "@/lib/layout-voice";
import { analyzeRedFlags } from "@/lib/measurements";
import { resolveRecording } from "@/lib/voice-recording";
import recording from "./recordings/kuchnia-wyspa-zlew-pierwszy.json";

/**
 * Domyślne miejsca urządzeń: to samo zdanie, różne odpowiedzi modelu (kolejność, nazwy,
 * duplikaty) — zawsze ten sam, stolarsko sensowny plan.
 */
type Placement = LayoutPatch["placements"][number];
type Entry = Parameters<typeof resolveRecording>[0] & {
  before: Parameters<typeof resolveRecording>[0]["current"];
  layoutPatch: LayoutPatch;
};
const entry = recording as unknown as Entry;
const column = entry.layoutPatch.placements[0]!;
const base = (label: string, widthMm = 600): Placement => ({
  ...entry.layoutPatch.placements[1]!,
  label,
  widthMm,
});

const play = (
  spoken: string,
  placements: Placement[],
  window: Record<string, string | number | boolean | null> = {},
) => {
  const outcome = resolveRecording({
    ...entry,
    text: spoken,
    spoken,
    current: entry.before,
    latest: entry.before,
    layoutPatch: {
      ...entry.layoutPatch,
      openings: [{ ...entry.layoutPatch.openings[0]!, ...window }],
      placements: [column, ...placements],
    },
  });
  if (outcome.kind !== "save") throw new Error(outcome.kind);
  const project = outcome.project;
  const units = [...placeFurniture(project, project.layout!).placed]
    .filter((u) => u.wallId === "A" && u.level === "floor")
    .sort((a, b) => a.alongMm - b.alongMm);
  const win = project.layout!.openings.find((o) => o.kind === "window")!;
  const find = (re: RegExp) => units.filter((u) => re.test(u.unit.label));
  const one = (re: RegExp) => {
    const found = find(re);
    expect(found.map((u) => u.unit.label)).toHaveLength(1);
    return found[0]!;
  };
  const underWindow = (u: PlacedUnit) =>
    u.alongMm < win.alongMm + win.widthMm && u.alongMm + u.widthMm > win.alongMm;
  const gap = (a: PlacedUnit, b: PlacedUnit) => Math.abs(units.indexOf(a) - units.indexOf(b));
  const flags = analyzeRedFlags(project.measurements, project.layout);
  return { units, win, find, one, underWindow, gap, flags };
};

const FULL =
  "Kuchnia jednorzędowa, ściana A 3600, wyspa równolegle, 2000 długości, przejście 1200, na A słupek 600, dolne 4 po 600: zlew, zmywarka, płyta indukcyjna, piekarnik pod płytą, okno 1200 nad zlewem.";

const ORDERS: Record<string, Placement[]> = {
  "po kolei jak w zdaniu": [
    base("Zlew"),
    base("Zmywarka"),
    base("Płyta indukcyjna"),
    base("Piekarnik"),
  ],
  odwrotnie: [base("Piekarnik"), base("Płyta indukcyjna"), base("Zmywarka"), base("Zlew")],
  "płyta bez rodzaju, jedna zwykła szafka": [
    base("Szafka dolna"),
    base("Zlew"),
    base("Płyta"),
    base("Zmywarka"),
  ],
  "dwa zlewy i dwie płyty": [base("Zlew"), base("Zlew"), base("Płyta"), base("Płyta")],
  "nazwy odwrócone przez model": [
    base("Dolna szafka zlewowa"),
    base("Zmywarka"),
    base("Szafka pod płytę"),
    base("Dolna szafka"),
  ],
  "piekarnik jako 'Piekarnik pod płytą' (test 10)": [
    base("Zlew"),
    base("Zmywarka"),
    base("Płyta indukcyjna"),
    base("Piekarnik pod płytą"),
  ],
};

// Okno od modelu: zwykłe albo z dopisanym przez model "na środku" i "od podłogi" (test 10).
const WINDOWS: Record<string, Record<string, string | number | boolean | null>> = {
  "": {},
  ", okno z wymyślonym 'na środku, od podłogi'": { centered: true, fromFloor: true },
};

describe("appliances in a run without dictated places", () => {
  for (const [name, placements] of Object.entries(ORDERS))
    for (const [windowName, window] of Object.entries(WINDOWS)) {
      it(name + windowName, () => {
        const plan = play(FULL, placements, window);
        expect(plan.win.bottomMm).toBe(900);
        expect(plan.units.map((u) => u.widthMm)).toEqual([600, 600, 600, 600, 600]);
        const sink = plan.one(/zlew/iu);
        const cooktop = plan.one(/p[łl]yt|indukc/iu);
        // Zlew w środkowej szafce dolnej (druga z czterech), okno nad nim.
        expect(plan.units.indexOf(sink)).toBe(2);
        expect(plan.underWindow(sink)).toBe(true);
        expect(plan.win.alongMm + plan.win.widthMm / 2).toBe(sink.alongMm + sink.widthMm / 2);
        // Płyta: nie obok zlewu, nie przy słupku, nie pod oknem; rodzaj płyty ze zdania.
        expect(plan.gap(sink, cooktop)).toBeGreaterThan(1);
        expect(plan.units[plan.units.indexOf(cooktop) - 1]?.unit.label ?? "").not.toMatch(
          /s[łl]up/iu,
        );
        expect(plan.underWindow(cooktop)).toBe(false);
        expect(cooktop.unit.label).toMatch(/indukc/iu);
        // Zmywarka (gdy ją podano) tuż obok zlewu; piekarnik w szafce płyty.
        for (const dishwasher of plan.find(/zmywar/iu)) expect(plan.gap(sink, dishwasher)).toBe(1);
        expect(plan.find(/zmywar/iu).length).toBeLessThanOrEqual(1);
        if (placements.some((p) => /piekarn/iu.test(p.label)))
          expect(cooktop.unit.label).toMatch(/piekarn/iu);
        expect(plan.flags.map((f) => f.title)).not.toContain("Płyta pod oknem");
        expect(plan.flags.map((f) => f.title)).not.toContain("Parapet blokuje dosunięcie szafki");
      });
    }

  it("puts the sink under a window with a given position", () => {
    const spoken =
      "Kuchnia jednorzędowa, ściana A 3600, na A słupek 600, dolne 4 po 600: zlew, zmywarka, płyta. Okno 1200 od lewej 1800.";
    for (const placements of [
      [base("Zlew"), base("Zmywarka"), base("Płyta"), base("Szafka dolna")],
      [base("Płyta"), base("Szafka dolna"), base("Zmywarka"), base("Zlew")],
    ]) {
      const plan = play(spoken, placements, { alongMm: 1800 });
      expect(plan.win.alongMm).toBe(1800);
      const sink = plan.one(/zlew/iu);
      expect(plan.underWindow(sink)).toBe(true);
      expect(plan.underWindow(plan.one(/p[łl]yt/iu))).toBe(false);
      expect(plan.gap(sink, plan.one(/zmywar/iu))).toBe(1);
    }
  });
});

describe("window over the cooktop", () => {
  const spoken = (type: string) =>
    `Kuchnia jednorzędowa, ściana A 3600, na A słupek 600, dolne 4 po 600: zlew, zmywarka, płyta ${type}, okno 1200 nad płytą.`;
  const run = [base("Zlew"), base("Zmywarka"), base("Płyta"), base("Szafka dolna")];

  it("gas: the window goes over the cooktop as said, with a critical flag", () => {
    const plan = play(spoken("gazowa"), run);
    const cooktop = plan.one(/p[łl]yt/iu);
    expect(plan.underWindow(cooktop)).toBe(true);
    expect(plan.gap(plan.one(/zlew/iu), cooktop)).toBeGreaterThan(1);
    const flag = plan.flags.find((f) => f.title === "Płyta gazowa pod oknem")!;
    expect(flag.severity).toBe("critical");
  });

  it("induction: a warning, not an error", () => {
    const plan = play(spoken("indukcyjna"), run);
    const flag = plan.flags.find((f) => f.title === "Płyta pod oknem")!;
    expect(flag.severity).toBe("warning");
    expect(flag.description).toContain("okapu");
    expect(flag.description).not.toContain("gazowa");
  });

  it("type not given: a warning that asks to check for gas", () => {
    const plan = play(
      "Kuchnia jednorzędowa, ściana A 3600, na A słupek 600, dolne 4 po 600: zlew, zmywarka, płyta, okno 1200 nad płytą.",
      run,
    );
    const flag = plan.flags.find((f) => f.title === "Płyta pod oknem")!;
    expect(flag.severity).toBe("warning");
    expect(flag.description).toContain("gazowa");
  });
});

describe("what the recording dictated stays", () => {
  const patch = (labels: string[]): LayoutPatch => ({
    ...entry.layoutPatch,
    placements: labels.map((label) => base(label)),
  });

  it("keeps appliances given with a size in the dictated order", () => {
    const run = patch(["Zlew", "Zmywarka", "Płyta", "Szafka dolna"]);
    expect(
      withApplianceDefaults(run, "szafka 600, zlew 600, zmywarka 600, płyta 600, okno nad zlewem"),
    ).toBe(run);
  });

  it("keeps an appliance given with a place ('płyta na końcu')", () => {
    const run = patch(["Szafka dolna", "Zlew", "Szafka dolna", "Płyta"]);
    const result = withApplianceDefaults(run, "dolne 4 po 600, zlew, płyta na końcu");
    expect(result.placements.map((p) => p.label)).toEqual([
      "Szafka dolna",
      "Szafka dolna pod zlew",
      "Szafka dolna",
      "Płyta",
    ]);
  });

  it("keeps two dishwashers when two were said", () => {
    const run = patch(["Zmywarka", "Zmywarka", "Szafka dolna", "Szafka dolna"]);
    const labels = withApplianceDefaults(run, "dolne 4 po 600, dwie zmywarki").placements.map(
      (p) => p.label,
    );
    expect(labels.filter((label) => label === "Zmywarka")).toHaveLength(2);
  });
});

describe("server guard: window flags the recording did not say", () => {
  const patch = (): LayoutPatch => ({
    ...entry.layoutPatch,
    openings: [{ ...entry.layoutPatch.openings[0]!, centered: true, fromFloor: true }],
  });

  it("drops 'na środku' and 'od podłogi' made up by the model", () => {
    const [window] = guardLayoutPatch(patch(), FULL).openings;
    expect(window!["centered"]).toBeNull();
    expect(window!["fromFloor"]).toBeNull();
  });

  it("keeps them when they were said", () => {
    const [window] = guardLayoutPatch(
      patch(),
      "Ściana A 3600, okno balkonowe 1200 na środku ściany.",
    ).openings;
    expect(window!["centered"]).toBe(true);
    expect(window!["fromFloor"]).toBe(true);
  });
});
