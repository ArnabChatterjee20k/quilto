import { textLimits } from "@quilto/engine";
import type { CanvasSize, CollageText } from "@quilto/engine";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { insideOf, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { createOtherCanvas } from "../src/other-canvas.ts";
import { textFrame } from "../src/text-drawing.ts";
import { textsApart } from "../src/texts-apart.ts";
import { smallestToRead } from "../src/title-strip.ts";

// Every letter is half as wide as high.
const letters = { measureText: (words: string) => ({ width: words.length * 50, actualBoundingBoxLeft: 0, actualBoundingBoxRight: words.length * 50, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 20 }) };
beforeAll(() => void vi.stubGlobal("OffscreenCanvas", class { getContext() { return letters; } }));
afterAll(() => void vi.unstubAllGlobals());

const [tall, low, square] = [{ width: 2000, height: 3000, unit: "px" }, { width: 3000, height: 1000, unit: "px" }, { width: 2000, height: 2000, unit: "px" }] as const;
const strip = { width: 3000, height: 400, unit: "px" } as const;
const text = (id: string, y: number, size: number, words = "12 June"): CollageText => ({ id, words, x: 0.5, y, width: 0.9, size, angle: 0, font: "montserrat", color: [0, 0, 0, 1], align: "center", backing: { kind: "none" } });

/** The app with these texts. Each `go` is another size, with whether it said that there is no room. */
function app(texts: readonly CollageText[], size: CollageChoices["size"] = tall) {
  let [now, isCrowded]: [CollageChoices, boolean] = [{ ...startingChoices, size, texts }, false];
  const canvas = createOtherCanvas(() => ({ placements: [], angles: [] }));
  return {
    go(size: typeof tall | typeof low | typeof square | typeof strip) {
      const moved = { ...now, size, ...canvas.move(now, size) };
      isCrowded = false;
      now = { ...moved, texts: textsApart(moved, now, { faces: [], largePhoto: undefined, isBesidePhotos: () => false }, canvas, () => (isCrowded = true)) };
      return { texts: now.texts, isCrowded };
    },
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
  const reloaded = app(texts, strip); // Nothing is known about the first size any more.
  reloaded.go(tall);
  expect(reloaded.go(strip)).toEqual({ texts, isCrowded: true });
});

test("one that a person has put on another stays on it, while both get smaller", () => {
  const { go, canvas } = app([text("below", 0.3, 0.12), text("on it", 0.31, 0.04), text("other", 0.8, 0.14)]);
  const { texts } = go(low);
  const [below, onIt, other] = texts.map((one) => textFrame(one, canvas()));
  expect(Math.abs(below!.y - onIt!.y)).toBeLessThan(below!.height / 2);
  expect(other!.y - below!.y).toBeGreaterThan((other!.height + below!.height) / 2 - 1);
});
