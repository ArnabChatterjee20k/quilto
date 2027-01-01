import { expect, test } from "vitest";
import { giveSkinToneBack } from "../src/skin-tone.ts";

const size = 60, face = { x: 15, y: 10, width: 30, height: 40 };
const filled = (color: readonly number[]) => Uint8ClampedArray.from({ length: size * size * 4 }, (_, i) => [...color, 255][i % 4]!);
const colorAt = (pixels: Uint8ClampedArray, x: number, y: number) => [...pixels.subarray((y * size + x) * 4, (y * size + x) * 4 + 3)];

for (const [name, skin] of [["light", [232, 190, 165]], ["medium", [190, 138, 105]], ["dark", [98, 64, 46]]] as const) {
  test(`a face with ${name} skin that was drawn pale gets its own tone back`, () => {
    const after = filled([250, 232, 226]);
    giveSkinToneBack(filled(skin), after, size, size, [face]);
    for (const [part, value] of colorAt(after, 30, 30).entries()) expect(Math.abs(value - skin[part]!)).toBeLessThan(6);
  });
}

test("what is no skin keeps its drawn color, and so does a photo in black and white", () => {
  const before = filled([190, 138, 105]), after = filled([250, 232, 226]);
  for (let y = 0; y < size; y++) before.set([40, 80, 200, 255], y * size * 4); // A blue wall at the left edge.
  giveSkinToneBack(before, after, size, size, [face]);
  expect(colorAt(after, 0, 58)).toEqual([250, 232, 226]);
  const gray = filled([250, 232, 226]);
  giveSkinToneBack(filled([120, 120, 120]), gray, size, size, [face]);
  expect(colorAt(gray, 30, 30)).toEqual([250, 232, 226]);
});
