import type { CollageSticker } from "@quilto/engine";
import { expect, test } from "vitest";
import { canvasOf, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { createOtherCanvas } from "../src/other-canvas.ts";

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
});

test("one on a photo keeps its share", () => {
  const canvas = createOtherCanvas(photoBelow(() => 20));
  expect(canvas.move(collage([{ ...heart, x: 0.4, y: 0.6 }]), square).stickers[0]).toMatchObject({ x: 0.4, y: 0.6 });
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

test("one that the person moved in another size starts from there", () => {
  const canvas = createOtherCanvas(photoBelow((width, height) => (width === height ? 5 : width * 0.2)));
  let choices: CollageChoices = { ...collage([heart]), size: square, ...canvas.move(collage([heart]), square) };
  choices = { ...choices, stickers: [{ ...choices.stickers[0]!, x: 0.6, y: 0.7 }] };
  expect(canvas.move(choices, wide).stickers[0]).toMatchObject({ x: 0.6, y: 0.7 });
});
