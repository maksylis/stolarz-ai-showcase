import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VoiceUpdateDialog } from "@/components/VoiceUpdateDialog";
import type { MeasurementProject } from "@/lib/measurements";
import { spokenAdditions, spokenUnknownAdditions } from "@/lib/spoken-additions";
import { parseLayoutTranscript, parseTranscript } from "@/lib/voice.functions";
import { previewVoiceResult } from "@/lib/voice-preview";

vi.mock("@/lib/voice.functions", () => ({
  parseTranscript: vi.fn(),
  parseLayoutTranscript: vi.fn(),
  transcribeAudio: vi.fn(),
}));

/**
 * Test 9.1: "Dodaj łóżko 1600 na B" — łóżka aplikacja nie zna jako mebla, więc go nie dodaje.
 * Podgląd ma to powiedzieć ("Nie rozpoznano: łóżko"), a nie pominąć po cichu.
 */
const e = JSON.parse(readFileSync("src/test/dogranie/sypialnia-usun-komode.json", "utf8")) as {
  before: MeasurementProject;
};
const spoken = "Dodaj łóżko 1600 na B, na środku ściany. Komoda ma 1000 szerokości.";

describe("nierozpoznany mebel w Dograj (test 9.1)", () => {
  afterEach(cleanup);

  it.each([
    ["Dodaj łóżko 1600 na B, na środku ściany.", ["łóżko"]],
    ["Dołóż fotel na A, 200 od lewej. Wstaw kanapę 2000 na B.", ["fotel", "kanapa"]],
    ["Dodaj wieszak 400 na B, 100 od lewej.", []],
    ["Dodaj komodę 1000 na A.", []],
    ["Dodaj półkę w szafie.", []],
    ["Dodaj gniazdko na B 300 od lewej.", []],
    ["Komoda ma 1000 szerokości.", []],
  ])("%s → %j", (sentence, names) => {
    expect(spokenUnknownAdditions(sentence)).toEqual(names);
  });

  it("rozpoznane dodania bez zmian", () => {
    expect(spokenAdditions("Dodaj łóżko 1600 na B. Dodaj wieszak 400 na B.")).toEqual([
      { label: "Wieszak", widthMm: 400, wallId: "B", alongMm: null },
    ]);
  });

  it("podgląd: model nic nie dodał → Nie rozpoznano: łóżko", () => {
    const preview = previewVoiceResult(e.before, e.before.measurements, null, spoken);
    expect(preview.unrecognized).toEqual(["łóżko"]);
  });

  it("model jednak dodał łóżko → bez ostrzeżenia", () => {
    const bed = {
      id: "lozko-glos",
      label: "Łóżko",
      valueMm: 450,
      dimensions: { heightMm: 450, widthMm: 1600, depthMm: 2000 },
    };
    const preview = previewVoiceResult(e.before, [...e.before.measurements, bed], null, spoken);
    expect(preview.items.some((item) => item.id === bed.id)).toBe(true);
    expect(preview.unrecognized).toEqual([]);
  });

  it("okno Dograj pokazuje komunikat", async () => {
    vi.mocked(parseTranscript).mockResolvedValue({ ok: true, data: e.before.measurements });
    vi.mocked(parseLayoutTranscript).mockResolvedValue({ ok: true, data: null } as never);
    render(<VoiceUpdateDialog project={e.before} onClose={() => {}} onApply={() => true} />);
    fireEvent.change(screen.getByLabelText("Tekst zmian"), {
      target: { value: "Dodaj łóżko 1600 na B, na środku ściany." },
    });
    fireEvent.click(screen.getByText("Pokaż zmiany"));
    const note = await screen.findByLabelText("Nie rozpoznano");
    expect(note.textContent).toMatch(/Nie rozpoznano: łóżko/u);
    expect(screen.queryByText(/Nie rozpoznano żadnych zmian/u)).toBeNull();
  });
});
