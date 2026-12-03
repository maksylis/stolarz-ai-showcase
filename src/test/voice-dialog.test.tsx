import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VoiceUpdateDialog } from "@/components/VoiceUpdateDialog";
import { createMeasurementProject, type MeasurementItem } from "@/lib/measurements";
import { parseTranscript } from "@/lib/voice.functions";

vi.mock("@/lib/voice.functions", () => ({
  parseTranscript: vi.fn(),
  parseLayoutTranscript: vi.fn(),
  transcribeAudio: vi.fn(),
}));

const wardrobe: MeasurementItem = {
  id: "szafa",
  label: "Szafa",
  valueMm: 2400,
  dimensions: { heightMm: 2400, widthMm: 1800, depthMm: 600 },
  interior: { plinthMm: 100, columns: [] },
};

describe("voice update dialog", () => {
  afterEach(cleanup);

  it("shows only the differences and applies them after confirmation", async () => {
    const proposal = [{ ...wardrobe, interior: { plinthMm: 120, columns: [] } }];
    vi.mocked(parseTranscript).mockResolvedValue({ ok: true, data: proposal });
    const project = createMeasurementProject("Meble", "Test", "t", "furniture");
    project.measurements = [wardrobe];
    const onApply = vi.fn(() => true);
    render(<VoiceUpdateDialog project={project} onClose={() => {}} onApply={onApply} />);

    fireEvent.change(screen.getByLabelText("Tekst zmian"), { target: { value: "cokół 120" } });
    fireEvent.click(screen.getByText("Pokaż zmiany"));
    const list = await screen.findByLabelText("Lista zmian");
    expect(list.textContent).toBe("~Cokół: 100 mm → 120 mm");

    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Zastosuj zmiany"));
    expect(onApply).toHaveBeenCalledWith(proposal, "cokół 120", null);
  });
});
