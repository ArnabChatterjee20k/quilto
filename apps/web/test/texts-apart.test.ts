import { changeText, parseTexts, textLimits } from "@quilto/engine";
import type { CanvasSize, CollageText } from "@quilto/engine";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { insideOf, startingChoices, textsOf } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { createOtherCanvas } from "../src/other-canvas.ts";
import { textFrame } from "../src/text-drawing.ts";
import { textsApart } from "../src/texts-apart.ts";
import { smallestToRead } from "../src/title-strip.ts";
import { noteUnmoved } from "../src/unmoved-texts.ts";

// Every letter is half as wide as high.
const letters = { measureText: (words: string) => ({ width: words.length * 50, actualBoundingBoxLeft: 0, actualBoundingBoxRight: words.length * 50, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 20 }) };
beforeAll(() => void vi.stubGlobal("OffscreenCanvas", class { getContext() { return letters; } }));
afterAll(() => void vi.unstubAllGlobals());

const [tall, low, square] = [{ width: 2000, height: 3000, unit: "px" }, { width: 3000, height: 1000, unit: "px" }, { width: 2000, height: 2000, unit: "px" }] as const;
const strip = { width: 3000, height: 400, unit: "px" } as const;
const text = (id: string, y: number, size: number, words = "12 June"): CollageText => ({ id, words, x: 0.5, y, width: 0.9, size, angle: 0, font: "montserrat", color: [0, 0, 0, 1], align: "center", backing: { kind: "none" } });

/** The app with these texts. Each `go` is another size, with whether it said that there is no room. */
function app(texts: readonly CollageText[], size: CollageChoices["size"] = tall, isBesidePhotos = (_canvas: CanvasSize) => false) {
  let [now, isCrowded]: [CollageChoices, boolean] = [{ ...startingChoices, size, texts }, false];
  const canvas = createOtherCanvas(() => ({ placements: [], angles: [] }));
  return {
    go(size: CanvasSize & { readonly unit: "px" }) {
      const moved = { ...now, size, ...canvas.move(now, size) };
      isCrowded = false;
      now = { ...moved, texts: textsApart(moved, now, { faces: [], largePhoto: undefined, isBesidePhotos: () => isBesidePhotos(size) }, canvas, () => (isCrowded = true)) };
      return { texts: now.texts, isCrowded };
    },
    change: (id: string, changes: Partial<CollageText>) => void (now = { ...now, texts: changeText(now.texts, id, changes) }),
    add: (text: CollageText) => void (now = { ...now, texts: [...now.texts, text] }),
    texts: () => now.texts,
    drawn: () => textsOf(now),
    canvas: () => insideOf(now),
  };
}

function expectApart(texts: readonly CollageText[], canvas: CanvasSize): void {
  const frames = texts.map((one) => textFrame(one, canvas)).sort((one, other) => one.y - other.y);
  for (const [i, { y, height }] of frames.slice(1).entries()) expect(y - frames[i]!.y).toBeGreaterThanOrEqual((height + frames[i]!.height) / 2 - 0.5);
  expect(frames[0]!.y - frames[0]!.height / 2).toBeGreaterThan(-1);
  expect(frames.at(-1)!.y + frames.at(-1)!.height / 2).toBeLessThan(canvas.height + 1);
}

test("without room for all, they get smaller together until there is, and each size goes by the first one", () => {
  const first = [text("a", 0.2, 0.12), text("b", 0.5, 0.06), text("c", 0.8, 0.12)];
  const { go, canvas } = app(first);
  const there = go(low);
  expectApart(there.texts, canvas());
  expect(there.isCrowded).toBe(false);
  const [a, b, c] = there.texts;
  expect(a!.size).toBeLessThan(0.12);
  expect(b!.size / 0.06).toBeCloseTo(a!.size / 0.12, 5);
  expect(c!.size).toBe(a!.size);
  expect(a!.width / 0.9).toBeCloseTo(a!.size / 0.12, 5); // So the lines stay the same.
  expect(go(square).texts.map(({ size }) => size)).toEqual([0.12, 0.06, 0.12]); // It has room for them.
  go(low);
  expect(go(tall).texts).toEqual(first);
});

test("letters that could hardly be read get no smaller: then the smaller texts are in front, and it is said", () => {
  const first = [text("small", 0.1, 0.02), ...Array.from({ length: 49 }, (_, i) => text(`${i}`, 0.1 + i * 0.018, 0.05, "With all our love from everybody at the lake, also from the dog"))];
  const { go, canvas } = app(first);
  const { texts, isCrowded } = go(strip);
  expect(isCrowded).toBe(true);
  const smallest = Math.max(textLimits.minSize, smallestToRead(canvas()));
  for (const { size, id } of texts) expect(size, id).toBeGreaterThanOrEqual(smallest - 1e-9);
  const frames = texts.map((one) => textFrame(one, canvas()));
  for (const [i, frame] of frames.entries()) for (const later of frames.slice(i + 1)) {
    expect(later.height).toBeLessThanOrEqual(frame.height + 1e-6);
    expect(Math.abs(later.y - frame.y) > 1 || later.height < frame.height).toBe(true); // Something of each can be seen.
  }
  expect(go(tall).texts).toEqual(first); // Also one on the other as before.
  expect(go(strip)).toEqual({ texts, isCrowded: true }); // And there again as it was.
  const reloaded = app(keptAndRead(texts), strip);
  expect(reloaded.go(tall).texts).toEqual(first);
  expect(reloaded.go(strip)).toEqual({ texts, isCrowded: true });
});

function keptAndRead(texts: readonly CollageText[]): readonly CollageText[] {
  const { texts: read, problems } = parseTexts(JSON.parse(JSON.stringify(texts)));
  expect(problems).toEqual([]);
  return read;
}

for (const isReloaded of [false, true]) {
  test.each([
    ["other words", { words: "13 July" }, 1], ["another look", { color: [1, 0, 0, 1] }, 1], ["another place", { x: 0.4 }, 1], ["a larger size", {}, 1.2],
  ] as const)(`%s in the low size: in the first one it is as large again as the person wants it${isReloaded ? ", also when the collage was opened again" : ""}`, (_, changes, larger) => {
    const first = [text("a", 0.2, 0.12), text("b", 0.5, 0.06), text("c", 0.8, 0.12)];
    let opened = app(first);
    const { texts } = opened.go(low);
    if (isReloaded) opened = app(keptAndRead(texts), low);
    opened.change("a", { ...changes, ...(larger !== 1 && { size: texts[0]!.size * larger }) });
    const [a, b, c] = opened.go(tall).texts;
    expect(a!.size).toBeCloseTo(0.12 * larger, 9);
    expect(a!.width).toBeCloseTo(0.9, 9);
    expect([b, c]).toEqual(first.slice(1));
    expect(a!.madeSmaller).toBeUndefined();
  });
}

test("the first sizes and places come back in a collage that was opened again in the low size", () => {
  const first = [text("a", 0.2, 0.12), text("b", 0.5, 0.06), text("c", 0.8, 0.12)];
  const { texts } = app(first).go(low);
  const opened = app(keptAndRead(texts), low);
  expect(opened.go(tall).texts).toEqual(first);
  expect(opened.go(low).texts).toEqual(texts);
});

for (const isReloaded of [false, true]) test(`a text that got more words in the low size makes room for them in the first one${isReloaded ? ", also when the collage was opened again" : ""}`, () => {
  const first = [text("a", 0.2, 0.12), text("b", 0.4, 0.12), text("c", 0.8, 0.12)];
  let opened = app(first);
  const { texts } = opened.go(low);
  if (isReloaded) opened = app(keptAndRead(texts), low);
  opened.change("a", { words: "Come to the garden at three, and bring a chair" });
  if (isReloaded) opened = app(keptAndRead(opened.texts()), low);
  const there = opened.go(tall).texts;
  expectApart(there, opened.canvas());
  for (const { size } of there) expect(size).toBeCloseTo(0.12, 9);
});

test("a title that gets smaller to leave room for photos stays larger than the notes on them", () => {
  const first = [{ ...text("title", 0.5, 0.12, "Grandpa turns eighty"), titleAt: "top" as const }, { ...text("note", 0.8, 0.05), width: 0.3 }];
  const { go, drawn } = app(first);
  const before = drawn();
  expect(before[1]!.size).toBeLessThan(before[0]!.size);
  const { texts, isCrowded } = go({ width: 3000, height: 800, unit: "px" });
  const [title, note] = drawn();
  expect(title!.size).toBeLessThan(0.05);
  expect(note!.size / title!.size).toBeCloseTo(before[1]!.size / before[0]!.size, 1);
  expect(isCrowded).toBe(false);
  expect(go(tall).texts).toEqual(first);
  expect(texts[1]!.madeSmaller!.first).toMatchObject({ size: 0.05, width: 0.3 });
});

test("a size that wasn't the first one also gives back what was there, with a text that came later", () => {
  const [early, late] = [[text("a", 0.3, 0.12), text("b", 0.5, 0.12), text("c", 0.7, 0.12)], text("d", 0.51, 0.12)];
  for (const one of [...early, late]) noteUnmoved(one, undefined); // Where the app itself put them.
  const { go, add } = app(early, low);
  const left = [...go(tall).texts, late];
  add(late);
  go(low);
  expect(go(tall).texts).toEqual(left);
});

test("when texts that lie on each other cover much more of each other than before, it is said", () => {
  const { go } = app([{ ...text("a", 0.3, 0.1), angle: 1 }, { ...text("b", 0.34, 0.1), angle: 1 }]);
  expect(go(low).isCrowded).toBe(true);
  expect(go(tall).isCrowded).toBe(false);
  expect(go(low).isCrowded).toBe(true);
});

test("a box that the app itself gives a text in a third size is no change by a person", () => {
  const first = [text("below", 0.5, 0.12), text("on it", 0.51, 0.04), text("a", 0.2, 0.12), text("c", 0.8, 0.12)];
  const isBeside = ({ height }: CanvasSize) => height === square.height; // There it needs no box.
  for (const one of first) noteUnmoved(one, one);
  const { go } = app(first, tall, isBeside);
  go(low);
  expect(go(square).texts[0]!.backing.kind).toBe("none");
  const { texts } = go(low);
  expect(texts.map(({ backing }) => backing.kind)).toEqual(["box", "box", "box", "box"]);
  expect(texts.map(({ madeSmaller }) => madeSmaller?.isChanged)).toEqual([undefined, undefined, undefined, undefined]);
  const places = (all: readonly CollageText[]) => all.map(({ id, x, y, size, width }) => ({ id, x, y, size, width }));
  expect(places(app(keptAndRead(texts), low, isBeside).go(tall).texts)).toEqual(places(first));
});

test("one that a person has put on another stays on it, while both get smaller", () => {
  const { go, canvas } = app([text("below", 0.3, 0.12), text("on it", 0.31, 0.04), text("other", 0.8, 0.14)]);
  const { texts, isCrowded } = go(low);
  expect(isCrowded).toBe(false);
  const [below, onIt, other] = texts.map((one) => textFrame(one, canvas()));
  expect(Math.abs(below!.y - onIt!.y)).toBeLessThan(below!.height / 2);
  expect(other!.y - below!.y).toBeGreaterThan((other!.height + below!.height) / 2 - 1);
});
