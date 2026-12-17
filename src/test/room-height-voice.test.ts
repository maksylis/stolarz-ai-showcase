import { describe, expect, it } from "vitest";
import { spokenRoomHeight } from "@/lib/layout-voice";

/** Wysokość pomieszczenia ze zdania (model potrafi wpisać wysokość szafki albo ją zgubić). */
describe("room height read from the sentence", () => {
  it.each([
    ["Kuchnia w L, ściana A 3100, ściana B 2200, wysokość 2500. Na A szafka dolna 600.", 2500],
    ["Przedpokój, ściana A 3 metry, wysokość 270, szafa do sufitu", 2700],
    ["Poddasze, ściana A, 3,10 m, wysokość 2 m, skos na ścianę A", 2000],
    ["Garderoba L, ściana A 2100, ściana B 1700, wysokość 2650", 2650],
    ["Wysokość pomieszczenia 2600. Ściana A 3000.", 2600],
    ["Ściana A 3000, wysokość 2,55 m.", 2550],
  ])("%s → %i", (text, mm) => {
    expect(spokenRoomHeight(text)).toBe(mm);
  });

  it.each([
    // Wysokość mebla, instalacji albo liczba za mała na pokój.
    "Dalej 3 dolne po 60, nad dolnymi wiszące, wysokość 72",
    "Słupek 600, wysokość 2100, ściana A 3000",
    "Odpływ na metr od lewej na wysokości 55, woda na 90, wysokość 60",
    "Gniazdko na ścianie A na 140 od lewej na wysokości 300",
    // Wnęka ze skosem: dwie wysokości, nie wysokość pokoju.
    "Wnęka szerokość 2460, wysokość od lewej 2600, od prawej 2200 bo jest skos",
    // Dwie różne — nie zgadujemy.
    "Ściana A 3000, wysokość 2500. Ściana B 2000, wysokość 2700.",
  ])("not a room height: %s", (text) => {
    expect(spokenRoomHeight(text)).toBeNull();
  });
});

describe("room height next to a radiator height", () => {
  it("'grzejnik …, szerokość 1000, wysokość 600' is not a second room height", () => {
    expect(
      spokenRoomHeight(
        "Ściana A 3400, wysokość 2600. Na B grzejnik na 400 od lewej, szerokość 1000, wysokość 600.",
      ),
    ).toBe(2600);
  });
});
