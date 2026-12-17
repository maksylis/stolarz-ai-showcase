import { describe, expect, it } from "vitest";
import { spokenInstallations, spokenOpenings } from "@/lib/installation-speech";

const first = (text: string) => spokenInstallations(text)[0]!;

describe("miejsce instalacji ze zdania", () => {
  it.each([
    "Gniazdko na ścianie A na wysokości 300 w prawym rogu.",
    "Gniazdko na ścianie A na wysokości 300 w prawym narożniku.",
    "Przy prawym rogu gniazdko na ścianie A na wysokości 300.",
  ])("prawy róg: %s", (text) => {
    expect(first(text).cornerRight).toBe(true);
    expect(first(text).corner).toBe(false);
  });

  it.each([
    "Gniazdko na ścianie A na wysokości 300 w rogu.",
    "Gniazdko na ścianie A na wysokości 300 przy rogu.",
    "Gniazdko na ścianie A na wysokości 300 w lewym rogu.",
  ])("lewy róg: %s", (text) => {
    expect(first(text).corner).toBe(true);
    expect(first(text).cornerRight).toBe(false);
  });

  it.each([
    "Obok drzwi włącznik na wysokości 1050.",
    "Włącznik na wysokości 1050 obok drzwi.",
    "Włącznik na wysokości 1050 przy drzwiach.",
    "Włącznik na wysokości 1050 koło drzwi.",
    "Włącznik na wysokości 1050 za drzwiami.",
  ])("przy drzwiach: %s", (text) => {
    expect(first(text).afterDoor).toBe(true);
  });

  it("bez słów o rogu i drzwiach nic nie zmienia", () => {
    const said = first("Włącznik na wysokości 1050.");
    expect([said.corner, said.cornerRight, said.afterDoor]).toEqual([false, false, false]);
  });
});

describe("położenie otworu po przecinku", () => {
  it.each([
    ["Na ścianie B drzwi 900, od lewej 400.", 400],
    ["Na ścianie B okno 1200, od 900.", 900],
    ["Na ścianie B okno 1200, 900 od lewej.", 900],
  ])("%s", (text, along) => {
    expect(spokenOpenings(text)[0]!.alongMm).toBe(along);
  });
});
