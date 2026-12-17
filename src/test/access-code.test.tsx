import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  ACCESS_DENIED,
  ACCESS_NOT_CONFIGURED,
  accessCode,
  handleAccessError,
  saveAccessCode,
  sameCode,
} from "@/lib/access-code";

const verify = vi.fn();
vi.mock("@/lib/voice.functions", async (original) => ({
  ...(await original<typeof import("@/lib/voice.functions")>()),
  verifyAccess: (input: unknown) => verify(input),
}));

const { accessProblem } = await import("@/lib/voice.functions");
const { AccessGate } = await import("@/components/AccessGate");

afterEach(() => {
  vi.unstubAllEnvs();
  verify.mockReset();
  localStorage.clear();
});

describe("kod dostępu na serwerze: bez kodu nie ma wywołania OpenAI", () => {
  it("porównuje kod (spacje na końcach bez znaczenia, pusty sekret niczego nie otwiera)", () => {
    expect(sameCode(" tata2026 ", "tata2026")).toBe(true);
    expect(sameCode("tata2025", "tata2026")).toBe(false);
    expect(sameCode("tata", "tata2026")).toBe(false);
    expect(sameCode("", "")).toBe(false);
  });

  it("z sekretem ACCESS_CODE wpuszcza tylko zgodny kod", () => {
    vi.stubEnv("ACCESS_CODE", "tata2026");
    expect(accessProblem("tata2026")).toBeNull();
    expect(accessProblem("zly")).toBe(ACCESS_DENIED);
    expect(accessProblem(undefined)).toBe(ACCESS_DENIED);
  });

  it("bez sekretu: wersja opublikowana nikogo nie wpuszcza, lokalna każdego", () => {
    vi.stubEnv("ACCESS_CODE", "");
    vi.stubEnv("PROD", true);
    expect(accessProblem("cokolwiek")).toBe(ACCESS_NOT_CONFIGURED);
    vi.stubEnv("PROD", false);
    expect(accessProblem(undefined)).toBeNull();
  });
});

describe("ekran kodu dostępu", () => {
  it("pyta o kod, gdy serwer go nie zna, i zapamiętuje dobry kod", async () => {
    verify.mockImplementation(({ data }: { data: { access: string } }) =>
      Promise.resolve(
        data.access === "tata2026"
          ? { ok: true, error: null }
          : { ok: false, error: ACCESS_DENIED },
      ),
    );
    render(<AccessGate />);
    const input = await screen.findByRole("textbox", { name: "Kod dostępu" });
    fireEvent.change(input, { target: { value: "zly" } });
    fireEvent.click(screen.getByRole("button", { name: "Wejdź" }));
    expect(await screen.findByText("Nieprawidłowy kod.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "tata2026" } });
    fireEvent.click(screen.getByRole("button", { name: "Wejdź" }));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Kod dostępu" })).toBeNull());
    expect(accessCode()).toBe("tata2026");
  });

  it("z zapamiętanym dobrym kodem nic nie zasłania aplikacji; zły kod z serwera pokazuje ekran", async () => {
    saveAccessCode("tata2026");
    verify.mockResolvedValue({ ok: true, error: null });
    render(<AccessGate />);
    await waitFor(() => expect(verify).toHaveBeenCalled());
    expect(screen.queryByRole("textbox", { name: "Kod dostępu" })).toBeNull();
    act(() => handleAccessError(ACCESS_DENIED));
    expect(await screen.findByRole("textbox", { name: "Kod dostępu" })).toBeTruthy();
    expect(accessCode()).toBe("");
  });

  it("bez połączenia nie blokuje aplikacji (pomiary są w telefonie)", async () => {
    verify.mockRejectedValue(new Error("offline"));
    render(<AccessGate />);
    await waitFor(() => expect(verify).toHaveBeenCalled());
    expect(screen.queryByRole("textbox", { name: "Kod dostępu" })).toBeNull();
  });
});
