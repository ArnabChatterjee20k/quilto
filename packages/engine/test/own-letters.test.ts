import { describe, expect, it } from "vitest";
import { addSticker, addText, changeSticker, changeText, hasScripts, parseStickers, parseTexts } from "../src/index.ts";
import type { CollageSticker, CollageText } from "../src/index.ts";

const text = (words: string, more: Partial<CollageText> = {}): CollageText => ({
  id: "a", words, x: 0.5, y: 0.5, width: 0.8, size: 0.08, angle: 0, font: "caveat", color: [0, 0, 0, 1], align: "center", backing: { kind: "none" }, ...more,
});
const isOwn = ([text]: readonly CollageText[]) => text!.ownLetters;

describe("Hindi and Bengali letters that go with the font", () => {
  it("knows which words have such letters", () => {
    expect(["प्यार", "ভালোবাসা", "Mia ও Tom"].map(hasScripts)).toEqual([true, true, true]);
    expect(["Mia", "Привет", "爱", "50", ""].map(hasScripts)).toEqual([false, false, false, false, false]);
  });

  it("gives them to a new text, and marks no other", () => {
    expect(isOwn(addText([], text("प्यार")))).toBe(true);
    expect(addText([], text("Mia"))[0]).not.toHaveProperty("ownLetters");
  });

  it("leaves a kept text as it is until its font or its words change", () => {
    const kept = [text("প্যার")];
    expect(isOwn(changeText(kept, "a", { x: 0.2, size: 0.1, angle: 10, color: [1, 0, 0, 1] }))).toBeUndefined();
    expect(changeText(kept, "a", { words: "প্যার", font: "caveat" })).toBe(kept);
    expect(isOwn(changeText(kept, "a", { font: "anton" }))).toBe(true);
    expect(isOwn(changeText(kept, "a", { words: "ভালোবাসা" }))).toBe(true);
  });

  it("keeps the mark while such letters are there, and takes it away with the last one", () => {
    const own = [text("प्यार", { ownLetters: true })];
    expect(isOwn(changeText(own, "a", { x: 0.2 }))).toBe(true);
    expect(changeText(own, "a", { words: "Mia" })[0]).not.toHaveProperty("ownLetters");
  });

  it("can go back to a kept text as it was", () => {
    const typed = changeText([text("প্যার")], "a", { words: "প্যার গান" });
    expect(changeText(typed, "a", { words: "প্যার", ownLetters: undefined })).toEqual([text("প্যার")]);
  });

  it("reads the mark, and only where it can mean something", () => {
    expect(isOwn(parseTexts([text("प्यार", { ownLetters: true })]).texts)).toBe(true);
    expect(isOwn(parseTexts([text("प्यार")]).texts)).toBeUndefined();
    expect(isOwn(parseTexts([text("Mia", { ownLetters: true })]).texts)).toBeUndefined();
    expect(isOwn(parseTexts([{ ...text("प्यार"), ownLetters: "yes" }]).texts)).toBeUndefined();
  });

  it("marks the words on a sticker in the same way", () => {
    const old: CollageSticker = { id: "a", drawing: "bubble", x: 0.5, y: 0.5, size: 0.2, angle: 0, color: [1, 0, 0, 1], words: { text: "प्यार", font: "caveat" } };
    const own = { ...old, words: { ...old.words!, ownLetters: true } };
    expect(addSticker([], old)).toEqual([own]);
    const kept = parseStickers([old]).stickers;
    expect(kept).toEqual([old]);
    expect(changeSticker(kept, "a", { x: 0.2 })[0]!.words).toEqual(old.words);
    expect(changeSticker(kept, "a", { words: { text: "प्यार", font: "caveat" } })).toBe(kept);
    expect(changeSticker(kept, "a", { words: { text: "प्यार", font: "anton" } })[0]!.words).toEqual({ text: "प्यार", font: "anton", ownLetters: true });
    expect(changeSticker([own as CollageSticker], "a", { x: 0.2, words: { text: "प्यार", font: "caveat" } })[0]!.words).toEqual(own.words);
    expect(changeSticker([own as CollageSticker], "a", { words: { text: "Mia", font: "caveat" } })[0]!.words).toEqual({ text: "Mia", font: "caveat" });
    expect(parseStickers([own]).stickers).toEqual([own]);
    expect(parseStickers([{ ...own, words: { ...own.words, text: "Mia" } }]).stickers[0]!.words).toEqual({ text: "Mia", font: "caveat" });
  });
});
