import type { CollageSticker, CollageText } from "@quilto/engine";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { canvasOf, ownOf, startingChoices, textsOf } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { createOtherCanvas } from "../src/other-canvas.ts";
import { stickerFrame } from "../src/sticker-drawing.ts";
import { textFrame } from "../src/text-drawing.ts";
import { noteUnmoved, unmovedText } from "../src/unmoved-texts.ts";

// Every letter is half as wide as high.
const letters = { measureText: (words: string) => ({ width: words.length * 50, actualBoundingBoxLeft: 0, actualBoundingBoxRight: words.length * 50, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 20 }) };
beforeAll(() => void vi.stubGlobal("OffscreenCanvas", class { getContext() { return letters; } }));
afterAll(() => void vi.unstubAllGlobals());

/** One large photo, with this much free at the top and little at the other sides. */
const photoBelow = (top: (width: number, height: number) => number) => (choices: CollageChoices) => {
  const { width, height } = canvasOf(choices.size);
  const free = top(width, height);
  return { placements: [width * 0.01, free, width * 0.98, height * 0.99 - free], angles: [0] };
};
const [wide, square] = [{ width: 3000, height: 2000, unit: "px" }, { width: 2000, height: 2000, unit: "px" }] as const;
const heart: CollageSticker = { id: "a", drawing: "heart", x: 0.2, y: 0.15, size: 0.15, angle: 0, color: [1, 0, 0, 1] };
const collage = (stickers: readonly CollageSticker[], size: CollageChoices["size"] = wide): CollageChoices => ({ ...startingChoices, size, stickers });
const middle = ({ x, y }: CollageSticker, { width, height }: { width: number; height: number }) => ({ x: x * width, y: y * height });

test("a sticker beside the photos stays beside them where there is room", () => {
  // The strip has the same share of the width, so it is a smaller part of the height in a square.
  const canvas = createOtherCanvas(photoBelow((width) => width * 0.2));
  const low = { ...heart, y: 0.19 };
  const [moved] = canvas.move(collage([low]), square).stickers;
  const { y } = middle(moved!, square);
  expect(y + (0.15 * 2000 * 80) / 90 / 2).toBeLessThan(0.2 * 2000);
  expect(moved!.x).toBeCloseTo(0.2, 1);
});

test("two of them don't come to lie on each other when the strip gets lower", () => {
  const canvas = createOtherCanvas(photoBelow((width, height) => (width === height ? 210 : 600)));
  const small = { ...heart, size: 0.08 };
  const { stickers } = canvas.move(collage([{ ...small, y: 0.24 }, { ...small, id: "b", y: 0.08 }]), square);
  const [one, other] = stickers.map((sticker) => middle(sticker, square));
  expect(Math.max(one!.y, other!.y) + 142 / 2).toBeLessThan(211);
  expect(Math.abs(one!.x - other!.x)).toBeGreaterThan(150);
});

test("without room it goes to the nearest corner", () => {
  const canvas = createOtherCanvas(photoBelow((width, height) => (width === height ? 5 : width * 0.2)));
  const [left, right] = canvas.move(collage([heart, { ...heart, id: "b", x: 0.8 }]), square).stickers;
  expect(left!.x).toBeCloseTo(0.075 + 0.015, 3);
  expect(right!.x).toBeCloseTo(1 - 0.075 - 0.015, 3);
  expect(left!.y).toBeCloseTo((0.15 * 80) / 90 / 2 + 0.015, 3);
  const photoAbove = createOtherCanvas(({ size }) => {
    const { width, height } = canvasOf(size);
    return { placements: [0, 0, width, width === height ? height - 5 : height * 0.7], angles: [0] };
  });
  expect(photoAbove.move(collage([{ ...heart, y: 0.84 }]), square).stickers[0]!.y).toBeGreaterThan(0.9);
});

test("one on a photo keeps its share", () => {
  const canvas = createOtherCanvas(photoBelow(() => 20));
  expect(canvas.move(collage([{ ...heart, x: 0.4, y: 0.6 }]), square).stickers[0]).toMatchObject({ x: 0.4, y: 0.6 });
  // Also with a third of it beside.
  const other = createOtherCanvas(photoBelow((width, height) => (width === height ? 400 : 600)));
  expect(other.move(collage([{ ...heart, x: 0.4, y: 0.35 }]), square).stickers[0]).toMatchObject({ x: 0.4, y: 0.35 });
});

test("the first size gives back the first places, also over several sizes and after another color", () => {
  const canvas = createOtherCanvas(photoBelow((width, height) => (width === height ? 5 : width * 0.2)));
  const sizes = [square, { width: 4000, height: 1000, unit: "px" }, { width: 1000, height: 3000, unit: "px" }, wide] as const;
  let choices = collage([heart, { ...heart, id: "b", x: 0.97, y: 0.97 }]);
  const first = choices.stickers.map(({ x, y }) => ({ x, y }));
  for (const size of sizes) {
    choices = { ...choices, size, ...canvas.move(choices, size) };
    choices = { ...choices, stickers: choices.stickers.map((sticker) => ({ ...sticker, color: [0, 0, 1, 1] })) };
  }
  expect(choices.stickers.map(({ x, y }) => ({ x, y }))).toEqual(first);
});

test("each size goes by the first one also when the layout leaves other room around few photos in each", () => {
  const places = photoBelow((width, height) => (width === height ? 5 : width * 0.2));
  const canvas = createOtherCanvas(places);
  const first: CollageChoices = { ...collage([heart]), layout: { kind: "justified", rows: "auto" } };
  const there: CollageChoices = { ...first, size: square, ...canvas.move(first, square), layout: { kind: "justified", rows: "auto", fit: { photos: 1, shape: 1, width: 0.7, height: 1 } } };
  expect(there.stickers).not.toEqual(first.stickers);
  const next = { width: 3000, height: 2500, unit: "px" } as const;
  expect(canvas.move(there, next).stickers).toEqual(createOtherCanvas(places).move(first, next).stickers);
});

test("one that the person moved in another size starts from there", () => {
  const canvas = createOtherCanvas(photoBelow((width, height) => (width === height ? 5 : width * 0.2)));
  let choices: CollageChoices = { ...collage([heart]), size: square, ...canvas.move(collage([heart]), square) };
  choices = { ...choices, stickers: [{ ...choices.stickers[0]!, x: 0.6, y: 0.7 }] };
  expect(canvas.move(choices, wide).stickers[0]).toMatchObject({ x: 0.6, y: 0.7 });
});

const title: CollageText = {
  id: "title", words: "Mia", x: 0.5, y: 0.5, width: 0.5, size: 0.07, angle: 0, font: "montserrat", color: [0, 0, 0, 1], align: "center",
  backing: { kind: "none" }, titleAt: "top", followsBackground: true,
};
/** Whether the first sticker reaches into the title's frame. */
function isOnTitle(choices: CollageChoices): boolean {
  const canvas = canvasOf(choices.size);
  const [one, other] = [stickerFrame(choices.stickers[0]!, canvas), textFrame(textsOf(choices)[0]!, canvas)];
  return Math.abs(one.x - other.x) < (one.width + other.width) / 2 - 1 && Math.abs(one.y - other.y) < (one.height + other.height) / 2 - 1;
}
const flat = { width: 4000, height: 1000, unit: "px" } as const;
const tall = { width: 2000, height: 4000, unit: "px" } as const;

test("one in the middle of the lower edge stays there, though it covers a little more", () => {
  // A third of it is over the photo, and then two thirds.
  const canvas = createOtherCanvas(({ size }) => {
    const { width, height } = canvasOf(size);
    return { placements: [0, 0, width, height - (width === height ? 110 : 200)], angles: [0] };
  });
  const [moved] = canvas.move(collage([{ ...heart, x: 0.5, y: 0.94, size: 0.1 }]), square).stickers;
  expect(moved!.x).toBe(0.5);
  expect(moved!.y).toBeGreaterThan(0.9);
});

test("one goes only a few times its own size to stay beside the photos, and else to the corner on its side", () => {
  // In the square, only the strip below is free.
  const canvas = createOtherCanvas(({ size }) => {
    const { width, height } = canvasOf(size);
    return { placements: width === height ? [0, 0, width, height * 0.7] : [0, height * 0.3, width, height * 0.7], angles: [0] };
  });
  const [moved] = canvas.move(collage([{ ...heart, x: 0.3, size: 0.05, y: 0.1 }]), square).stickers;
  expect(moved!.x).toBeLessThan(0.05);
  expect(moved!.y).toBeLessThan(0.05);
});

test("a title that was added after a size was tried is gone by, as without that", () => {
  const places = photoBelow((width) => width * 0.2);
  const small = { ...heart, size: 0.05, y: 0.05 };
  const tried = createOtherCanvas(places);
  const there = { ...collage([small]), size: square, ...tried.move(collage([small]), square) };
  const back = { ...there, size: wide, ...tried.move(there, wide), texts: [title] };
  expect(back.stickers).toEqual([small]);
  const moved = tried.move(back, tall).stickers;
  expect(moved).toEqual(createOtherCanvas(places).move(back, tall).stickers);
  expect(moved[0]!.y).not.toBeCloseTo(0.05, 3); // It goes along with the title.
});

test("photos that are somewhere else after a size was tried are gone by, and the way back gives the first places", () => {
  let free = 600;
  const canvas = createOtherCanvas((choices) => photoBelow(() => free)(choices));
  const first = collage([{ ...heart, x: 0.4 }]);
  const there = { ...first, size: square, ...canvas.move(first, square) };
  const back = { ...there, size: wide, ...canvas.move(there, wide) };
  free = 5; // As with a preset that leaves no strip.
  const other = { ...back, margin: back.margin + 1 };
  const moved = canvas.move(other, square).stickers[0]!;
  expect(moved).toMatchObject({ x: 0.4, y: 0.15 }); // On a photo it keeps its share.
  expect(canvas.move({ ...other, size: square, stickers: [moved] }, wide).stickers).toEqual(first.stickers);
});

test("a preset chosen in another size leaves the way back to the first places", () => {
  const canvas = createOtherCanvas(photoBelow((width, height) => (width === height ? 5 : 600)));
  const first = collage([{ ...heart, x: 0.4 }]);
  const there = { ...first, size: square, ...canvas.move(first, square) };
  expect(there.stickers).not.toEqual(first.stickers);
  expect(canvas.move({ ...there, margin: there.margin + 1 }, wide).stickers).toEqual(first.stickers);
});

test("one that has to go where the title is doesn't cover it", () => {
  const canvas = createOtherCanvas(photoBelow((width, height) => (width === height ? 320 : 1000)));
  const before = { ...collage([{ ...heart, x: 0.4, y: 0.35 }]), texts: [title] };
  expect(isOnTitle(before)).toBe(false);
  const after = { ...before, size: square, ...canvas.move(before, square) };
  expect(after.stickers[0]!.y).toBeLessThan(0.12);
  expect(isOnTitle(after)).toBe(false);
});

test("on the way back it makes room for a title that came meanwhile", () => {
  const canvas = createOtherCanvas(photoBelow((width) => width * 0.2));
  const first = collage([{ ...heart, x: 0.5, y: 0.17, size: 0.05 }]);
  const there = { ...first, size: square, ...canvas.move(first, square), texts: [title] };
  expect(isOnTitle({ ...first, texts: [title] })).toBe(true);
  expect(isOnTitle(there)).toBe(false);
  expect(isOnTitle({ ...there, size: wide, ...canvas.move(there, wide) })).toBe(false);
});

test("two that the person put on each other are so again on the way back, and so is a text at the edge", () => {
  const canvas = createOtherCanvas(photoBelow((width, height) => (height === flat.height ? 5 : 600)));
  const { titleAt, ...withoutPlace } = title;
  const text: CollageText = { ...withoutPlace, id: "text", x: 0.8, y: 0.94 };
  const first = { ...collage([heart, { ...heart, id: "b", x: 0.22 }]), texts: [text] };
  const there = canvas.move(first, flat);
  expect(there.texts).not.toEqual(first.texts);
  expect(canvas.move({ ...first, size: flat, ...there }, wide)).toMatchObject({ texts: first.texts, stickers: first.stickers });
});

test("a text that nobody has moved stays one in every size, and goes by its first place also after it made room", () => {
  const canvas = createOtherCanvas(photoBelow(() => 20));
  const text = { id: "t", words: "12 June", x: 0.5, y: 0.8, width: 0.5, size: 0.06, angle: 0, font: "montserrat", color: [0, 0, 0, 1], align: "center", backing: { kind: "none" } } satisfies CollageText;
  noteUnmoved(text, undefined);
  let choices: CollageChoices = { ...collage([]), texts: [text] };
  choices = { ...choices, size: square, ...canvas.move(choices, square) };
  const [there] = choices.texts;
  expect(unmovedText(there!)).toBeDefined();
  const away = { ...there!, y: 0.6 };
  canvas.noteFound(there!, away, square);
  expect(canvas.move({ ...choices, texts: [away] }, wide).texts[0]!.y).toBe(0.8);
});

test("texts on pages that aren't open come along, are finished there, and go back to their first places", () => {
  const text = { id: "t", words: "12 June", x: 0.5, y: 0.98, width: 0.5, size: 0.06, angle: 0, font: "montserrat", color: [0, 0, 0, 1], align: "center", backing: { kind: "none" } } satisfies CollageText;
  const first: CollageChoices = { ...collage([]), pages: { before: [ownOf({ ...collage([]), texts: [text] })], after: [ownOf(collage([]))] } };
  const finished: string[] = [];
  const canvas = createOtherCanvas(photoBelow(() => 20), undefined, (after, before) => {
    finished.push(`${JSON.stringify(before.size)} ${JSON.stringify(after.size)} ${after.texts.length}`);
    return after;
  });
  const low = { width: 3000, height: 500, unit: "px" } as const;
  const there = { ...first, size: low, ...canvas.move(first, low) };
  expect(finished).toEqual([`${JSON.stringify(wide)} ${JSON.stringify(low)} 1`, `${JSON.stringify(wide)} ${JSON.stringify(low)} 0`]);
  expect(there.pages!.before[0]!.texts[0]!.y).toBeLessThan(0.9); // It would hang out.
  expect(there.pages!.after[0]).toBe(first.pages!.after[0]);
  expect(canvas.move(there, wide).pages!.before[0]!.texts).toEqual([text]);
});
