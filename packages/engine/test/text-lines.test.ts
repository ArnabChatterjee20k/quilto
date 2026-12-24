import { describe, expect, it } from "vitest";
import { breakLines, widthsNeeded } from "../src/index.ts";
import { processorMs } from "./timing.ts";

/** Every character is 1 wide, however many parts it has. */
const count = (words: string) => [...new Intl.Segmenter("und", { granularity: "grapheme" }).segment(words)].length;
const lines = (words: string, room: number) => breakLines(words, room, count).map((line) => line.words);

describe("breakLines", () => {
  it("breaks at spaces and keeps the lines the person made", () => {
    expect(lines("one two", 7)).toEqual(["one two"]);
    expect(lines("one two", 6)).toEqual(["one", "two"]);
    expect(lines("one\n\ntwo\n", 9)).toEqual(["one", "", "two", ""]);
    expect(lines("", 9)).toEqual([""]);
    expect(lines("one   two", 5)).toEqual(["one", "two"]);
    expect(lines("  one", 5)).toEqual(["  one"]);
  });

  it("makes lines about as long as each other, without using more of them", () => {
    expect(lines("Two weeks by the sea with everyone we love", 34)).toEqual(["Two weeks by the sea", "with everyone we love"]);
    expect(lines("aa bb cc dd", 9)).toEqual(["aa bb", "cc dd"]);
    // Four lines are made even. A longer note fills its lines, although five times five words would fit too.
    const wordsIn = (count: number, room: number) => lines("word ".repeat(count).trim(), room).map((line) => line.split(" ").length);
    expect(wordsIn(16, 24)).toEqual([4, 4, 4, 4]);
    expect(wordsIn(25, 29)).toEqual([6, 6, 6, 6, 1]);
  });

  it("breaks after a hyphen inside a word, not before a number or a sign", () => {
    expect(lines("twenty-second", 8)).toEqual(["twenty-", "second"]);
    expect(lines("it is -5", 6)).toEqual(["it is", "-5"]);
    expect(lines("a -b", 3)).toEqual(["a", "-b"]);
    expect(lines("in 2020-2026", 9)).toEqual(["in", "2020-2026"]);
    expect(lines("so -big", 4)).toEqual(["so", "-big"]);
  });

  it("keeps words with a no-break space together", () => {
    expect(lines("on 14\u00a0July", 8)).toEqual(["on", "14\u00a0July"]);
    expect(lines("on a\u00a0🎂", 5)).toEqual(["on", "a\u00a0🎂"]);
    expect(lines("July\u00a0海 ab", 6)).toEqual(["July\u00a0海", "ab"]);
  });

  it("breaks Chinese and Japanese anywhere, but not before a full stop or after an opening bracket", () => {
    expect(lines("海辺の二週間", 3)).toEqual(["海辺の", "二週間"]);
    for (let room = 4; room < 12; room++)
      for (const line of lines("海辺で。「夏の思い出」と、きっぷ（二枚）。", room)) {
        expect(line).not.toMatch(/^[。、」）っ]/);
        expect(line).not.toMatch(/[「（]$/);
      }
  });

  it("breaks beside an emoji", () => {
    expect(lines("party🎂🎂", 5)).toEqual(["party", "🎂🎂"]);
    expect(lines("❤️❤️love", 4)).toEqual(["❤️❤️", "love"]);
  });

  it("starts no line with a mark that belongs to the word before, as after a space in French", () => {
    for (const words of ["Nos vacances : la mer", "Bonne année à tous !", "Bonjour ! Ça va ? Oui ; très (bien ) !"])
      for (let room = 10; room < 30; room++) for (const line of lines(words, room)) expect(line).not.toMatch(/^[!?:;)]/);
    expect(lines("Er sagte »Hallo«", 9)).toEqual(["Er sagte", "»Hallo«"]);
    expect(lines("about .5", 6)).toEqual(["about", ".5"]);
  });

  it("breaks Thai between words", () => {
    expect(lines("สองสัปดาห์ริมทะเล", 9).join("|")).toBe("สองสัปดาห์|ริมทะเล");
  });

  it("breaks a word that is too long anywhere, but never inside a character", () => {
    expect(lines("abcdefgh", 3)).toEqual(["abc", "def", "gh"]);
    expect(lines("a abcdefgh", 3)).toEqual(["a", "abc", "def", "gh"]);
    expect(lines("👨‍👩‍👧‍👦👨‍👩‍👧‍👦e\u0301", 1)).toEqual(["👨‍👩‍👧‍👦", "👨‍👩‍👧‍👦", "e\u0301"]);
    for (const room of [0, -1, NaN]) expect(lines("ab c", room)).toEqual(["a", "b", "c"]);
  });

  it("loses nothing but the spaces it breaks at, and no line is too wide", () => {
    let seed = 7;
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    const parts = ["a", "word", " ", " ", "-", "海", "。", "🎂", "ไทย", "(", ")", "\n", "שלום", "e\u0301", "\u00a0", "5", "👩‍🚀"];
    for (let i = 0; i < 400; i++) {
      const words = Array.from({ length: random(40) }, () => parts[random(parts.length)]).join("");
      const room = 1 + random(14);
      const result = breakLines(words, room, count);
      expect(result.map((line) => line.words).join("").replace(/[ \n]/g, "")).toBe(words.replace(/[ \n]/g, ""));
      for (const line of result) {
        expect(line.width).toBe(count(line.words));
        expect(line.width).toBeLessThanOrEqual(room);
      }
    }
  });

  it("takes each paragraph's direction from its first letter", () => {
    expect(breakLines("Hi שלום\n2026 שלום Hi\n!\nمرحبا", 50, count).map((line) => line.rightToLeft)).toEqual([false, true, false, true]);
  });

  it("is quick for the longest text, however narrow", () => {
    const time = processorMs(() => {
      for (const room of [1, 7, 40]) lines("lorem ipsum dolor ".repeat(28).slice(0, 500), room);
    });
    expect(time).toBeLessThan(1000);
  });
});

describe("widthsNeeded", () => {
  it("tells the room that breaks no word and the room that breaks no line", () => {
    expect(widthsNeeded("two weeks by the sea \nwith you", count)).toEqual({ word: 5, paragraph: 20 });
    expect(widthsNeeded("", count)).toEqual({ word: 0, paragraph: 0 });
    for (const words of ["Two weeks by the sea", "well-known sea-side", "春の海ひねもす", "a\nlonger one"]) {
      const { word, paragraph } = widthsNeeded(words, count);
      expect(lines(words, paragraph)).toEqual(words.split("\n"));
      expect(lines(words, paragraph - 1).length).toBeGreaterThan(words.split("\n").length);
      expect(lines(words, word).every((line) => count(line) <= word)).toBe(true);
    }
  });
});
