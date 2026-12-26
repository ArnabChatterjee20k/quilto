import type { Background, CollageText } from "@quilto/engine";
import { beforeAll, expect, test, vi } from "vitest";
import { colorOf, INK } from "../src/background-choices.ts";
import { startingChoices, textsOf } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { withCoveredTextsReadable } from "../src/covered-texts.ts";
import { createEditing } from "../src/editing.ts";
import { textLooks } from "../src/text-looks.ts";
import { noteUnmoved } from "../src/unmoved-texts.ts";

const letters = { font: "", measureText: (words: string) => ({ width: words.length * 50, actualBoundingBoxLeft: 0, actualBoundingBoxRight: words.length * 50, actualBoundingBoxAscent: 80, actualBoundingBoxDescent: 20 }) };
beforeAll(() => void vi.stubGlobal("OffscreenCanvas", class { getContext() { return letters; } }));

const solid = (hex: string): Background => ({ kind: "solid", color: colorOf(hex), grain: 0 });
const white = solid("#ffffff");
const plain: CollageText = { id: "a", words: "Our summer", x: 0.5, y: 0.9, width: 0.8, size: 0.05, angle: 0, font: "montserrat", color: colorOf("#1b1b1c"), align: "center", backing: { kind: "none" } };
const nobodys: CollageText = { ...plain, followsBackground: true, withShadow: true };
/** With margin 100 the photos leave the text free, otherwise they are under it. */
const placesOf = ({ margin }: CollageChoices) => ({ placements: margin === 100 ? [0, 0, 1080, 200] : [0, 0, 5000, 5000], angles: [0] });
const start = (text: CollageText): CollageChoices => ({ ...startingChoices, photoIds: ["p"], background: white, texts: [text], margin: 100 });
const editingWith = (text: CollageText) => createEditing(start(text), () => {}, (after, before) => withCoveredTextsReadable(after, before, placesOf));

test("photos that come under a text whose look nobody chose give it a box, in the same undo step", () => {
  const editing = editingWith(nobodys);
  editing.change("Shuffle", { margin: 0 });
  const [covered] = editing.choices.texts;
  expect(covered).toMatchObject({ color: INK, backing: { kind: "box", color: [1, 1, 1, 1] } });
  expect(covered!.followsBackground).toBeUndefined();
  editing.undo();
  expect(editing.choices).toMatchObject({ margin: 100, texts: [nobodys] });
  expect(editing.choices.texts[0]).toBe(nobodys);
});

test("beside the photos again, it looks as before, for the background that is there then", () => {
  const editing = editingWith(nobodys);
  editing.change("Shuffle", { margin: 0 });
  editing.change("Shuffle", { margin: 5 });
  expect(editing.choices.texts[0]!.backing.kind).toBe("box");
  editing.change("Shuffle", { margin: 100, background: solid("#101018") });
  expect(editing.choices.texts[0]).toBe(nobodys);
  expect(textsOf(editing.choices)[0]).toMatchObject({ color: [1, 1, 1, 1], backing: { kind: "none" } });
});

test("a look that somebody chose never changes, and neither does a text that was on photos before", () => {
  const { color, backing, font } = textLooks.magazine.on("light");
  for (const text of [plain, { ...plain, color, backing, font }]) {
    const editing = editingWith(text);
    editing.change("Shuffle", { margin: 0 });
    expect(editing.choices.texts[0]).toBe(text);
  }
  const editing = createEditing({ ...start(nobodys), margin: 0 }, () => {}, (after, before) => withCoveredTextsReadable(after, before, placesOf));
  editing.change("Shuffle", { margin: 5 });
  expect(editing.choices.texts[0]).toBe(nobodys);
});

test("a text that got the look of the last one keeps that look, as it is on photos", () => {
  const last = textLooks.magazine.on("light");
  const text = { ...plain, ...last };
  noteUnmoved(text, last);
  const editing = editingWith(text);
  editing.change("Grid layout", { margin: 0 });
  expect(editing.choices.texts[0]).toMatchObject(textLooks.magazine.on("photo"));
});
