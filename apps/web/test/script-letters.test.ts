import { textFonts } from "@quilto/engine";
import { describe, expect, it } from "vitest";
import { fontInScript, partsIn } from "../src/script-letters.ts";

const parts = (words: string, font: Parameters<typeof partsIn>[1] = "montserrat") => partsIn(words, font).map(({ words, letters }) => [words, letters?.name]);

describe("letters of Hindi and Bengali words", () => {
  it("go with the font, and leave the others to it", () => {
    expect(parts("Mia প্রেম 50")).toEqual([["Mia ", undefined], ["প্রেম", "plain-bengali"], [" 50", undefined]]);
    expect(parts("प्यार ও ভালোবাসা", "caveat")).toEqual([["प्यार", "hand-devanagari"], [" ", undefined], ["ও", "hand-bengali"], [" ", undefined], ["ভালোবাসা", "hand-bengali"]]);
    expect(parts("Mia")).toEqual([["Mia", undefined]]);
  });

  it("keep joining signs and the end of a sentence with their word", () => {
    expect(parts("क्\u200dष है।")).toEqual([["क्\u200dष", "plain-devanagari"], [" ", undefined], ["है।", "plain-devanagari"]]);
    expect(parts("আছে।")).toEqual([["আছে।", "plain-bengali"]]);
    expect(parts("আছে ।")).toEqual([["আছে", "plain-bengali"], [" ", undefined], ["।", "plain-bengali"]]);
  });

  it("split a word in two scripts between them", () => {
    expect(parts("2026में")).toEqual([["2026", undefined], ["में", "plain-devanagari"]]);
  });

  it("come from the device for a whole word when its face lacks one of them", () => {
    expect(parts("ऒम नमः")).toEqual([["ऒम ", undefined], ["नमः", "plain-devanagari"]]);
    expect(parts("ऒम नमः", "anton")).toEqual([["ऒम", "round-devanagari"], [" ", undefined], ["नमः", "round-devanagari"]]);
  });

  it("have a face in every font, and at least four of them", () => {
    for (const script of ["devanagari", "bengali"] as const) expect(new Set(textFonts.map((font) => fontInScript(font, script).name)).size).toBe(4);
  });

  it("are a little bolder only beside the two heavy fonts with serifs", () => {
    expect(textFonts.filter((font) => fontInScript(font, "bengali").bolder > 0)).toEqual(["fraunces", "abril-fatface"]);
  });

  it("give back all words, whatever stands in them", () => {
    for (const words of ["", " ", "।", "a।b", "নমস্কার\u200c।। ok", "ऒ।"]) expect(partsIn(words, "kalam").map(({ words }) => words).join("")).toBe(words);
  });
});
