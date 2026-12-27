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
    expect(parseTexts(JSON.parse(JSON.stringify(texts)))).toEqual({ texts, problems: [] });
    expect(parseTexts([])).toEqual({ texts: [], problems: [] });
    for (const font of textFonts) expect(parseTexts([{ ...title, font }]).problems).toEqual([]);
  });

  it("leaves out only the text with a damaged part, and says what is wrong without repeating it", () => {
    for (const replacement of [undefined, null, NaN, Infinity, -1e9, 1e9, "<b>text</b>", true, {}, [[]], Symbol("s"), 1n]) {
      for (const value of damaged(caption, replacement)) {
        const { texts: read, problems } = parseTexts([title, value, texts[2]]);
        if (problems.length === 0) {
          // An id and the words may be any text.
          expect(JSON.stringify(read[1])).toMatch(/"(id|words)":"<b>text/);
          continue;
        }
        expect(read).toEqual([title, texts[2]]);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/^[\w\s[\].,:-]+\.$/);
        expect(problems[0]).not.toContain("<b>");
      }
    }
  });

  it("refuses what isn't a list, and never throws", () => {
    const hostile = new Proxy([], { get() { throw new Error("no"); } });
    for (const value of [undefined, null, "texts", {}, { length: 2 }, 5, hostile]) {
      const { texts: read, problems } = parseTexts(value);
      expect(read).toEqual([]);
      expect(problems).toHaveLength(1);
    }
    expect(parseTexts([{ ...title, get words() { throw new Error("no"); } }, caption])).toEqual({ texts: [caption], problems: ["A text could not be read."] });
  });

  it("leaves out a used id, more texts than fit, long words, long ids and see-through letters", () => {
    expect(parseTexts([title, { ...caption, id: "a" }])).toEqual({ texts: [title], problems: ["texts[1].id is used by another text."] });
    const many = Array.from({ length: textLimits.texts + 1 }, (_, i) => ({ ...title, id: `${i}` }));
    expect(parseTexts(many)).toEqual({ texts: many.slice(0, -1), problems: ["Only the first 50 texts can be kept."] });
    for (const bad of [
      { words: "a".repeat(textLimits.length + 1) }, { id: "a".repeat(257) }, { id: "" }, { color: [1, 1, 1, 0.5] },
      { backing: { kind: "outline", color: [1, 1, 1, 0.5] } },
    ]) expect(parseTexts([{ ...title, ...bad }]).texts, JSON.stringify(bad).slice(0, 60)).toEqual([]);
    expect(parseTexts([{ ...title, id: "a".repeat(256) }]).problems).toEqual([]);
  });

  it("copies only what it knows, and cleans the words", () => {
    expect(parseTexts([{ ...title, more: 1, words: "a\u0000b\r\nc\td" }]).texts).toEqual([{ ...title, words: "ab\nc d" }]);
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
    expect(parseTexts(all)).toEqual({ texts: all, problems: [] });
  });

  it("only give texts that can be read back, whatever is asked for", () => {
    const numbers = [NaN, Infinity, -Infinity, -1e9, 1e9, 0, 181, -180];
    const changes: Partial<CollageText>[] = numbers.flatMap((value) => [
      ...(["x", "y", "width", "size", "angle"] as const).map((key) => ({ [key]: value })),
      { color: [value, 1, 0, 1] }, { color: [1, 1, 1, value] },
      ...(["shadow", "outline", "box"] as const).map((kind) => ({ backing: { kind, color: [0, value, 0, value] } as const })),
    ]);
    for (const change of changes) {
      const changed = changeText(texts, "b", change);
      expect(parseTexts(changed)).toEqual({ texts: changed, problems: [] });
      expect([changed[0], changed[2]]).toEqual([texts[0], texts[2]]);
      const added = addText(texts, { ...title, ...change, id: "new" });
      expect(added).toHaveLength(4);
      expect(parseTexts(added)).toEqual({ texts: added, problems: [] });
    }
    expect(changeText(texts, "b", { x: NaN, y: undefined, size: 0.2 })[1]).toEqual({ ...caption, size: 0.2 });
    expect(addText([], { ...title, x: NaN })[0]).toEqual({ ...title, x: 0.5 });
  });

  it("give the same list when there is nothing to do", () => {
    expect(changeText(texts, "gone", { x: 0 })).toBe(texts);
    expect(changeText(texts, "a", { size: title.size, color: [1, 1, 1, 1], backing: { ...title.backing } })).toBe(texts);
    expect(changeText(texts, "a", { x: NaN })).toBe(texts);
    for (const id of ["a", "", "a".repeat(257)]) expect(addText(texts, { ...title, id })).toBe(texts);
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

describe("the collage's title", () => {
  const top: CollageText = { ...caption, titleAt: "top", followsBackground: true, withShadow: true, clearOfApps: true };

  it("is read back, however many there are", () => {
    expect(parseTexts([title, top])).toEqual({ texts: [title, top], problems: [] });
    const { withShadow: _, ...older } = top;
    expect(parseTexts([older]).texts).toEqual([older]);
    const chosen: CollageText = { ...older, followsBackground: false };
    expect(parseTexts([chosen]).texts).toEqual([chosen]);
    expect(changeText([chosen], "b", { size: 0.2 })[0]).toHaveProperty("followsBackground", false);
    expect(parseTexts([{ ...older, hasUsualColor: true, clearOfPattern: true }]).texts).toEqual([{ ...older, hasUsualColor: true, clearOfPattern: true }]);
    const others = [{ ...title, titleAt: "bottom" }, { ...title, id: "c", titleAt: "top" }];
    expect(parseTexts([top, ...others])).toEqual({ texts: [top, ...others], problems: [] });
    expect(parseTexts([{ ...title, titleAt: "left" }]).texts).toEqual([]);
    expect(parseTexts([{ ...title, followsBackground: "yes", withShadow: true, clearOfApps: 1 }]).texts).toEqual([title]);
  });

  it("has no shadow of its own any more once it doesn't follow the background", () => {
    expect(changeText([top], "b", { followsBackground: undefined })[0]).not.toHaveProperty("withShadow");
    expect(changeText([top], "b", { size: 0.2 })[0]).toHaveProperty("withShadow", true);
  });

  it("keeps written down whether its color was chosen or only what is behind it", () => {
    const { withShadow: _, ...older } = top;
    const bare: CollageText = { ...older, followsBackground: false, hasUsualColor: true };
    expect(parseTexts([bare]).texts).toEqual([bare]);
    expect(changeText([bare], "b", { size: 0.2 })[0]).toHaveProperty("hasUsualColor", true);
    expect(changeText([bare], "b", { color: [1, 0, 0, 1], followsBackground: false })[0]).not.toHaveProperty("hasUsualColor");
    expect(parseTexts([{ ...title, hasUsualColor: true }, { ...older, id: "c", hasUsualColor: "yes" }]).texts).toEqual([title, { ...older, id: "c" }]);
  });

  it("keeps written down what it was like before it got smaller, as far as a person hasn't changed that", () => {
    const first = { x: 0.1, y: 0.2, size: 0.1, width: 0.8, canvas: { width: 1080, height: 1920 } };
    const madeSmaller = { part: 0.5, first, order: 3 };
    const smaller: CollageText = { ...caption, madeSmaller };
    expect(parseTexts([smaller])).toEqual({ texts: [smaller], problems: [] });
    expect(changeText([smaller], "b", { size: 0.2 })[0]!.madeSmaller).toEqual(madeSmaller);
    const [changed] = changeText([smaller], "b", { words: "Tom and the dog" });
    expect(changed!.madeSmaller).toEqual({ ...madeSmaller, isChanged: true });
    expect(parseTexts([changed]).texts).toEqual([changed]);
    expect(changeText([smaller], "b", { x: smaller.x })[0]!.madeSmaller).toEqual(madeSmaller);
    expect(changeText([smaller], "b", { x: smaller.x / 2 })[0]!.madeSmaller).toEqual({ part: 0.5, order: 3 });
    expect(changeText([smaller], "b", { madeSmaller: undefined })[0]).not.toHaveProperty("madeSmaller");
    for (const broken of ["half", null, {}, { part: 0 }, { part: 2 }, { part: Number.NaN }, { part: "0.5", first }]) expect(parseTexts([{ ...caption, madeSmaller: broken }])).toEqual({ texts: [caption], problems: [] });
    for (const broken of [null, { ...first, x: 2 }, { ...first, size: 9 }, { ...first, width: "1" }, { ...first, canvas: null }, { ...first, canvas: { width: 0, height: 9 } }])
      expect(parseTexts([{ ...caption, madeSmaller: { part: 0.5, first: broken, order: -1 } }]).texts).toEqual([{ ...caption, madeSmaller: { part: 0.5 } }]);
  });

  it("stays the title until that is taken away", () => {
    expect(changeText([top], "b", { size: 0.2, titleAt: "bottom" })).toEqual([{ ...top, size: 0.2, titleAt: "bottom" }]);
    expect(Object.keys(changeText([top], "b", { titleAt: undefined, followsBackground: undefined, clearOfApps: undefined })[0]!)).toEqual(Object.keys(caption));
    const same = [top];
    expect(changeText(same, "b", { titleAt: "top" })).toBe(same);
  });
});
