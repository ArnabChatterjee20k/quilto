import type { CollageText } from "@quilto/engine";
import { expect, test } from "vitest";
import { canvasOf, textsForName } from "../src/collage-choices.ts";
import type { ChosenSize } from "../src/collage-choices.ts";
import { pictureName, textsForAll, videoName } from "../src/picture-name.ts";
import { pictureScales } from "../src/picture.ts";

const day = new Date(2026, 0, 5, 23, 59);
const nameOf = (size: ChosenSize, ...words: string[]) => pictureName(size, "full-quality", 1, words.map((words, i) => ({ words, size: 0.1 - i / 100 }) as CollageText), day);

test("without a text, a picture is named after its size and the day", () => {
  expect(nameOf("Story 9:16")).toBe("Quilto story 2026-01-05");
  expect(nameOf("A4 print", " \n ")).toBe("Quilto A4 portrait 2026-01-05");
  expect(nameOf("40 × 30 cm", "?/:")).toBe("Quilto 40 x 30 cm 2026-01-05");
  expect(nameOf({ width: 1200, height: 800, unit: "px" })).toBe("Quilto 1200 x 800 px 2026-01-05");
});

test("with texts, it is named after the largest one that says something, and its size", () => {
  expect(nameOf("40 × 30 cm", "", "Summer by\nthe lake 2026", "Anna")).toBe("Summer by the lake 2026, 40 x 30 cm");
  expect(nameOf("Square", "مرحبا بكم 👨‍👩‍👧‍👦")).toBe("مرحبا بكم 👨‍👩‍👧‍👦, square");
});

test("the small, the full and the large picture have different names, and only the prints say a size in cm or inches", () => {
  const namesOf = (size: ChosenSize, texts: CollageText[] = [{ words: "Summer" } as CollageText]) =>
    (["quick-share", "full-quality", "large-print"] as const).map((choice) => pictureName(size, choice, pictureScales[choice](canvasOf(size)), texts, day));
  expect(namesOf("40 × 30 cm")).toEqual(["Summer, small", "Summer, 40 x 30 cm", "Summer, 80 x 60 cm"]);
  expect(namesOf("A4 print")).toEqual(["Summer, small", "Summer, A4 portrait", "Summer, 42 x 59.4 cm"]);
  expect(namesOf({ width: 8, height: 10, unit: "in" })).toEqual(["Summer, small", "Summer, 8 x 10 in", "Summer, 16 x 20 in"]);
  expect(namesOf("Story 9:16")).toEqual(["Summer, small", "Summer, story", "Summer, story large print"]);
  expect(namesOf({ width: 1501, height: 1201, unit: "px" })).toEqual(["Summer, small", "Summer, 1501 x 1201 px", "Summer, 3002 x 2402 px"]);
  expect(pictureName("Photo 3:2", "smaller-print", 1, [], day)).toMatch(/^Quilto photo smaller \d/);
  const half = (size: ChosenSize) => pictureName(size, "smaller-print", pictureScales["smaller-print"](canvasOf(size)), [{ words: "Summer" } as CollageText], day);
  expect(half("70 × 100 cm")).toBe("Summer, 35 x 50 cm");
  expect(half({ width: 10_000, height: 8000, unit: "px" })).toBe("Summer, 5000 x 4000 px");
  expect(namesOf("Square", [])).toEqual(["Quilto small 2026-01-05", "Quilto square 2026-01-05", "Quilto square large print 2026-01-05"]);
});

test("the title comes before all other texts, unless it says nothing", () => {
  const texts = (title: string) => [{ words: "Anna", size: 0.2 }, { words: title, titleAt: "bottom", size: 0.1 }] as CollageText[];
  expect(pictureName("Square", "full-quality", 1, texts("Mira & Jonas"), day)).toBe("Mira & Jonas, square");
  expect(pictureName("Square", "full-quality", 1, texts("?"), day)).toBe("Anna, square");
});

test("the order of the texts doesn't change the name, also when they are equally large", () => {
  const texts = [{ id: "c", words: "Low", size: 0.1, y: 0.9 }, { id: "a", words: "Anna", size: 0.1, y: 0.1 }, { id: "b", words: "Ben", size: 0.1, y: 0.1 }, { id: "d", words: "Small", size: 0.05, y: 0 }] as CollageText[];
  for (const order of [texts, texts.toReversed(), [texts[2]!, texts[3]!, texts[0]!, texts[1]!]]) {
    expect(pictureName("Square", "full-quality", 1, order, day)).toBe("Anna, square");
    expect(textsForName(order).map(({ words }) => words)).toEqual(["Anna", "Ben", "Low", "Small"]);
  }
});

test("what a system doesn't allow in a name is left out", () => {
  expect(nameOf("Square", "../AC/DC: \"live\"\t24\\12?")).toBe("AC DC live 24 12, square");
  expect(nameOf("Square", "a\u202egnp.exe")).toBe("agnp.exe, square");
});

test("a text that can't be seen is none", () => {
  for (const unseen of ["\u200b", "\u200d\u2060", "\u3164", "\u2800 \u00ad", "\ufe0f"]) expect(nameOf("Square", unseen, "Anna")).toBe("Anna, square");
});

test("no name of a device in Windows is before the first dot", () => {
  expect(nameOf("Square", "con.")).toBe("con, square");
  expect(nameOf("Square", "COM1 .txt")).toBe("COM1 txt, square");
  expect(nameOf("Square", "Con. Smith")).toBe("Con Smith, square");
  expect(nameOf("Square", "con")).toBe("con, square");
  expect(nameOf("Square", "Consul. 1")).toBe("Consul. 1, square");
});

test("a long title ends after a whole word, and never inside a sign", () => {
  const long = nameOf("Desktop 16:10", "The summer we spent at the lake ".repeat(9));
  expect(long).toMatch(/^(The summer we spent at the lake )+The.*(summer|we|spent|at|the|lake), desktop$/);
  const family = "👨‍👩‍👧‍👦";
  const signs = nameOf("Square", family.repeat(50));
  expect(signs.replaceAll(family, "")).toBe(", square");
  for (const name of [long, signs]) expect(new TextEncoder().encode(name).length).toBeLessThan(200);
});

test("a page has its number in front, so that folders show the pages in their order", () => {
  const named = (number: number, count: number, ...words: string[]) => pictureName("Story 9:16", "full-quality", 1, words.map((words) => ({ words, size: 0.1 }) as CollageText), day, { number, count });
  expect(named(2, 3, "Summer")).toBe("2 Summer, story");
  expect(named(2, 12, "Summer")).toBe("02 Summer, story");
  expect(videoName([{ words: "Summer", size: 0.1 } as CollageText], day, { number: 2, count: 12 })).toBe("02 Summer");
  expect(named(2, 3)).toMatch(/^2 Quilto story \d{4}-\d\d-\d\d$/);
});

test("all pages together are named after the first title, however large the later ones are", () => {
  const page = (...words: string[]) => words.map((words, i) => ({ id: `${i}`, words, size: words.length / 100, y: 0 }) as CollageText);
  expect(pictureName("Story 9:16", "full-quality", 1, textsForAll([page(), page("?"), page("Day 1"), page("A much longer day")]), day)).toBe("Day 1, story");
  expect(textsForAll([page(), page("?")])).toEqual([]);
});
