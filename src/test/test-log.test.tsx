import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TestLogDialog } from "@/components/TestLogDialog";
import { createMeasurementProject, saveProjects } from "@/lib/measurements";
import {
  VOICE_LOG_KEY,
  buildVoiceLogExport,
  logVoiceResponse,
  readVoiceLog,
  shareVoiceLog,
  voiceLogFileName,
} from "@/lib/voice-log";

const project = createMeasurementProject("Pokój", "ul. Testowa 1", "pomiar-test");
const entry = (text: string) => ({
  screen: "pomiar" as const,
  text,
  spoken: text,
  isAppended: false,
  before: {
    ...project,
    photos: [{ id: "p", name: "zdjecie", dataUrl: "data:image/png;base64,AAAA" }],
  },
  parsed: { ok: true as const, data: [] },
  layoutPatch: null,
});

const readFile = (file: File) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(file);
  });

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("dziennik nagrań w wersji opublikowanej", () => {
  it("zapisuje się także poza trybem deweloperskim, bez zdjęć, i trzyma ostatnie 20 wpisów", () => {
    vi.stubEnv("DEV", false);
    for (let i = 0; i < 22; i += 1) logVoiceResponse(entry(`zdanie ${i}`));
    const log = readVoiceLog();
    expect(log).toHaveLength(20);
    expect(log[0]!.text).toBe("zdanie 2");
    expect(log.at(-1)!.text).toBe("zdanie 21");
    expect(log.every((item) => item.before.photos.length === 0)).toBe(true);
  });

  it("uszkodzony zapis nie psuje odczytu", () => {
    localStorage.setItem(VOICE_LOG_KEY, "{nie json");
    expect(readVoiceLog()).toEqual([]);
    localStorage.setItem(VOICE_LOG_KEY, '{"a":1}');
    expect(readVoiceLog()).toEqual([]);
  });

  it("plik zawiera wpisy, uwagi i datę; nazwa pliku ma datę i rozszerzenie .txt", () => {
    logVoiceResponse(entry("Pokój dziecka, ściana A 3200"));
    const now = new Date("2026-12-08T10:00:00Z");
    const file = buildVoiceLogExport("  biurko stanęło w rogu  ", now);
    expect(file.format).toBe("stolarz-ai-dziennik-testu-v1");
    expect(file.exportedAt).toBe("2026-12-08T10:00:00.000Z");
    expect(file.note).toBe("biurko stanęło w rogu");
    expect(file.entries).toHaveLength(1);
    expect(file.entries[0]!.spoken).toBe("Pokój dziecka, ściana A 3200");
    expect(voiceLogFileName(now)).toBe("stolarz-dziennik-testu-2026-12-08.txt");
  });
});

describe("pomiary po poprawkach w pliku", () => {
  it("dołącza obecny stan tylko nagranych pomiarów, bez zdjęć", () => {
    logVoiceResponse(entry("zdanie"));
    const corrected = {
      ...entry("").before,
      measurements: [{ id: "m", label: "Szafka", valueMm: 600 }],
    };
    saveProjects([corrected, createMeasurementProject("Inny klient", "ul. Obca 2", "inny")]);
    const file = buildVoiceLogExport("");
    expect(file.projects.map((p) => p.id)).toEqual(["pomiar-test"]);
    expect(file.projects[0]!.measurements[0]!.valueMm).toBe(600);
    expect(file.projects[0]!.photos).toEqual([]);
  });
});

describe("wysyłanie dziennika", () => {
  it("udostępnia plik systemowym oknem, gdy telefon to umie", async () => {
    logVoiceResponse(entry("zdanie"));
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { canShare: () => true, share });
    expect(await shareVoiceLog("uwaga")).toBe("shared");
    const sent = share.mock.calls[0]![0] as { files: File[] };
    expect(sent.files).toHaveLength(1);
    expect(sent.files[0]!.type).toBe("text/plain");
    const body = JSON.parse(await readFile(sent.files[0]!));
    expect(body.note).toBe("uwaga");
    expect(body.entries[0].text).toBe("zdanie");
  });

  it("zamknięcie okna udostępniania to anulowanie, nie błąd ani pobranie", async () => {
    logVoiceResponse(entry("zdanie"));
    const share = vi.fn().mockRejectedValue(new DOMException("zamknięto", "AbortError"));
    Object.assign(navigator, { canShare: () => true, share });
    const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    expect(await shareVoiceLog("")).toBe("cancelled");
    expect(download).not.toHaveBeenCalled();
  });

  it("bez udostępniania plików zapisuje plik w pobranych", async () => {
    logVoiceResponse(entry("zdanie"));
    Object.assign(navigator, { canShare: undefined, share: undefined });
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    expect(await shareVoiceLog("")).toBe("downloaded");
    expect(download).toHaveBeenCalledTimes(1);
  });
});

describe("okno „Wyślij dziennik testu”", () => {
  it("„Wyczyść dziennik” po potwierdzeniu usuwa stare nagrania", async () => {
    logVoiceResponse(entry("zdanie 1"));
    logVoiceResponse(entry("zdanie 2"));
    render(<TestLogDialog open onOpenChange={() => {}} />);
    expect(await screen.findByText("Do wysłania: 2 nagrania")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Wyczyść dziennik" }));
    expect(readVoiceLog()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Na pewno wyczyścić 2?" }));
    expect(readVoiceLog()).toHaveLength(0);
    expect(await screen.findByText("Nie ma jeszcze żadnych nagrań do wysłania.")).toBeTruthy();
  });

  it("bez nagrań nie pozwala wysłać, z nagraniami pokazuje liczbę i wysyła z uwagami", async () => {
    const { rerender } = render(<TestLogDialog open onOpenChange={() => {}} />);
    expect(screen.getByText("Nie ma jeszcze żadnych nagrań do wysłania.")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Wyślij plik" }) as HTMLButtonElement).disabled,
    ).toBe(true);

    logVoiceResponse(entry("zdanie 1"));
    logVoiceResponse(entry("zdanie 2"));
    rerender(<TestLogDialog open={false} onOpenChange={() => {}} />);
    const close = vi.fn();
    rerender(<TestLogDialog open onOpenChange={close} />);
    expect(await screen.findByText("Do wysłania: 2 nagrania")).toBeTruthy();

    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { canShare: () => true, share });
    fireEvent.change(screen.getByLabelText(/Twoje uwagi/), { target: { value: "wszystko ok" } });
    fireEvent.click(screen.getByRole("button", { name: "Wyślij plik" }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const body = JSON.parse(
      await readFile((share.mock.calls[0]![0] as { files: File[] }).files[0]!),
    );
    expect(body.note).toBe("wszystko ok");
    await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  });
});
