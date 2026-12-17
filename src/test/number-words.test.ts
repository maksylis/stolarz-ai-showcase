import { describe, expect, it } from "vitest";
import { withDigits } from "@/lib/number-words";

describe("number words in a transcript become digits", () => {
  it.each([
    ["ściana A trzy tysiące sto", "ściana A 3100"],
    ["ściana B dwa dwieście", "ściana B 2200"],
    ["wysokość dwa pięćdziesiąt.", "wysokość 2,50."],
    ["okno dwanaście set szerokości", "okno 1200 szerokości"],
    ["od dziewięciuset do dwóch tysięcy trzystu", "od 900 do 2300"],
    ["narożna ślepa tysiąc pięćdziesiąt", "narożna ślepa 1050"],
    ["Na B dwie dolne po osiemset", "Na B 2 dolne po 800"],
    ["grzejnik na czterysta od lewej", "grzejnik na 400 od lewej"],
    ["dwadzieścia pięć i trzysta czterdzieści dwa", "25 i 342"],
    ["szafa z trzech modułów po 800", "szafa z 3 modułów po 800"],
  ])("%s", (said, digits) => {
    expect(withDigits(said)).toBe(digits);
  });

  it("leaves digits, punctuation and other words alone", () => {
    const text = "Kuchnia w L, ściana A 3100, stopnie 90°, stół i szafka.";
    expect(withDigits(text)).toBe(text);
    // Przecinek kończy liczbę: "sześćset, pod zlew osiemset" to dwie liczby.
    expect(withDigits("sześćset, osiemset")).toBe("600, 800");
  });
});
