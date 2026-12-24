import type { CollageText } from "@quilto/engine";
import { expect, test } from "vitest";
import type { ChosenSize } from "../src/collage-choices.ts";
import { pictureName } from "../src/picture-name.ts";

const day = new Date(2026, 0, 5, 23, 59);
const nameOf = (size: ChosenSize, ...words: string[]) => pictureName(size, words.map((words) => ({ words }) as CollageText), day);

test("without a text, a picture is named after its size and the day", () => {
  expect(nameOf("Story 9:16")).toBe("Quilto story 2026-01-05");
  expect(nameOf("A4 print", " \n ")).toBe("Quilto A4 print 2026-01-05");
  expect(nameOf("40 × 30 cm", "?/:")).toBe("Quilto 40 x 30 cm 2026-01-05");
  expect(nameOf({ width: 1200, height: 800, unit: "px" })).toBe("Quilto 1200 x 800 px 2026-01-05");
});

test("with texts, it is named after the first one that says something, and its size", () => {
  expect(nameOf("40 × 30 cm", "", "Summer by\nthe lake 2026", "Anna")).toBe("Summer by the lake 2026, 40 x 30 cm");
  expect(nameOf("Square", "مرحبا بكم 👨‍👩‍👧‍👦")).toBe("مرحبا بكم 👨‍👩‍👧‍👦, square");
});

test("the title comes before all other texts, unless it says nothing", () => {
  const texts = (title: string) => [{ words: "Anna" }, { words: title, titleAt: "bottom" }] as CollageText[];
  expect(pictureName("Square", texts("Mira & Jonas"), day)).toBe("Mira & Jonas, square");
  expect(pictureName("Square", texts("?"), day)).toBe("Anna, square");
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
