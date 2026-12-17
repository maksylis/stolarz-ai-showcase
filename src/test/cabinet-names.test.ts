import { describe, expect, it } from "vitest";
import { fullCabinetLabel, singularCabinet } from "@/lib/layout-voice";

/** Nazwy szafek w liczbie mnogiej z wyliczenia ("szafki dolne 600, 600, 800") to jedna szafka. */
describe("one cabinet per spoken item", () => {
  it.each([
    ["szafki dolne", "szafka dolna"],
    ["Szafki dolne", "Szafka dolna"],
    ["szafki wiszące", "szafka wisząca"],
    ["szafki górne", "szafka górna"],
    ["Szafka górne", "Szafka górna"],
    ["szafek dolnych", "szafka dolna"],
    ["dolne", "dolna"],
    ["szafki dolne pod zlew", "szafka dolna pod zlew"],
    ["Szafka dolna", "Szafka dolna"],
    ["zlew", "zlew"],
    ["Słupek", "Słupek"],
  ])("%s → %s", (said, singular) => {
    expect(singularCabinet(said)).toBe(singular);
  });

  it("the full name is a single cabinet", () => {
    expect(fullCabinetLabel("szafki dolne")).toBe("Szafka dolna");
    expect(fullCabinetLabel("dolne")).toBe("Szafka dolna");
    expect(fullCabinetLabel("szafki wiszące")).toBe("Szafka wisząca");
  });
});
