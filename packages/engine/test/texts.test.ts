import { describe, expect, it } from "vitest";
import {
  addText, beginGesture, changeText, endGesture, parseTexts, recordEdit, startHistory, textFonts, textLimits, undo, usableWords,
} from "../src/index.ts";
import type { CollageText } from "../src/index.ts";

const title: CollageText = {
  id: "a", words: "Summer 2026", x: 0.5, y: 0.2, width: 0.8, size: 0.1, angle: -12, font: "oswald",
  color: [1, 1, 1, 1], align: "center", backing: { kind: "shadow", color: [0, 0, 0, 0.8] },
};
const caption: CollageText = { ...title, id: "b", words: "לילה טוב\n🏖️ 海辺", font: "caveat", align: "left", backing: { kind: "none" } };
const texts = [title, caption, { ...title, id: "c", backing: { kind: "outline", color: [0, 0, 0, 1] } }] as const satisfies CollageText[];

/** Every copy of a value in which one nested part is removed or replaced. */
function* damaged(value: unknown, replacement: unknown): Generator<unknown> {
  yield replacement;
  if (typeof value !== "object" || value === null) return;
  for (const key of Object.keys(value)) {
    for (const part of damaged((value as Record<string, unknown>)[key], replacement)) {
      const copy = structuredClone(value) as Record<string, unknown>;
      copy[key] = part;
      yield copy;
    }
  }
}

describe("parseTexts", () => {
  it("reads back texts unchanged, in their order", () => {
    expect(parseTexts(JSON.parse(JSON.stringify(texts)))).toEqual({ ok: true, texts });
    expect(parseTexts([])).toEqual({ ok: true, texts: [] });
    for (const font of textFonts) expect(parseTexts([{ ...title, font }]).ok).toBe(true);
  });

  it("refuses texts with any one part damaged, and says what is wrong without repeating it", () => {
    for (const replacement of [undefined, null, NaN, Infinity, -1e9, 1e9, "<b>text</b>", true, {}, [[]], Symbol("s"), 1n]) {
      for (const value of damaged(texts, replacement)) {
        const result = parseTexts(value);
        if (result.ok) {
          // An id and the words may be any text.
          expect(JSON.stringify(result.texts)).toMatch(/"(id|words)":"<b>text/);
          continue;
        }
        expect(result.error).toMatch(/^[\w\s[\].,:-]+\.$/);
        expect(result.error).not.toContain("<b>");
      }
    }
  });

  it("refuses two texts with the same id, too many texts, too many words and see-through letters", () => {
    expect(parseTexts([title, { ...caption, id: "a" }])).toEqual({ ok: false, error: "Every text must have an id of its own." });
    const many = Array.from({ length: textLimits.texts + 1 }, (_, i) => ({ ...title, id: `${i}` }));
    expect(parseTexts(many).ok).toBe(false);
    expect(parseTexts(many.slice(1)).ok).toBe(true);
    expect(parseTexts([{ ...title, words: "a".repeat(textLimits.length + 1) }]).ok).toBe(false);
    expect(parseTexts([{ ...title, color: [1, 1, 1, 0.5] }]).ok).toBe(false);
    expect(parseTexts([{ ...title, backing: { kind: "outline", color: [1, 1, 1, 0.5] } }]).ok).toBe(false);
  });

  it("copies only what it knows, survives getters that throw, and cleans the words", () => {
    expect(parseTexts([{ ...title, more: 1, words: "a\u0000b\r\nc\td" }])).toEqual({ ok: true, texts: [{ ...title, words: "ab\nc d" }] });
    expect(parseTexts([{ ...title, get words() { throw new Error("no"); } }])).toEqual({ ok: false, error: "The texts could not be read." });
  });
});

describe("usableWords", () => {
  it("keeps every language, emoji and line ends", () => {
    for (const { words } of texts) expect(usableWords(words)).toBe(words);
    expect(usableWords("a\rb\u2028c")).toBe("a\nb\nc");
  });

  it("never leaves half a character", () => {
    expect(usableWords("a\ud83d")).toBe("a\ufffd");
    const family = "👨‍👩‍👧‍👦";
    for (let before = textLimits.length - 12; before <= textLimits.length + 1; before++) {
      const words = usableWords("a".repeat(before) + family);
      expect(words.length).toBeLessThanOrEqual(textLimits.length);
      expect(words.replace(/^a*/, "")).toBe(before + family.length <= textLimits.length ? family : "");
    }
    // One endless character is cut after all.
    expect(usableWords(`e${"\u0301".repeat(2000)}`)).toHaveLength(textLimits.length);
  });
});

describe("addText and changeText", () => {
  it("put new texts on top, up to the most that can be read back", () => {
    let all: readonly CollageText[] = [];
    for (let i = 0; i < textLimits.texts + 3; i++) all = addText(all, { ...title, id: `${i}` });
    expect(all.map(({ id }) => id)).toEqual(Array.from({ length: textLimits.texts }, (_, i) => `${i}`));
    expect(parseTexts(all)).toEqual({ ok: true, texts: all });
  });

  it("only give texts that can be read back, whatever is asked for", () => {
    for (const value of [NaN, Infinity, -Infinity, -1e9, 1e9, 0, 181, -180, undefined]) {
      for (const key of ["x", "y", "width", "size", "angle"] as const) {
        const changed = changeText(texts, "b", { [key]: value });
        expect(parseTexts(changed), `${key} ${value}`).toEqual({ ok: true, texts: changed });
        expect([changed[0], changed[2]]).toEqual([texts[0], texts[2]]);
      }
    }
    expect(changeText(texts, "b", { x: NaN, y: undefined, size: 0.2 })[1]).toEqual({ ...caption, size: 0.2 });
    expect(changeText(texts, "gone", { x: 0 })).toBe(texts);
  });

  it("are one undo step per action: a whole drag, and none when nothing changed", () => {
    let history = startHistory<readonly CollageText[]>([]);
    history = recordEdit(history, addText(history.current, title), "Add text");
    history = beginGesture(history, "Move text");
    for (let i = 1; i <= 20; i++) history = recordEdit(history, changeText(history.current, "a", { x: 0.5 + i / 100 }), "Move text");
    history = endGesture(history);
    history = recordEdit(history, changeText(history.current, "a", { font: "oswald" }), "Font");
    expect(history.undoSteps.map(({ label }) => label)).toEqual(["Add text", "Move text"]);
    expect(undo(history).current).toEqual([title]);
    expect(undo(undo(history)).current).toEqual([]);
  });
});
