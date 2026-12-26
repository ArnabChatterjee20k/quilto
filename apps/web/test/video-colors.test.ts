import { describe, expect, it } from "vitest";
import { videoBytes, videoColors } from "../src/video-colors.ts";

function converted(pixels: readonly (readonly [number, number, number])[], width: number, height: number): Uint8Array {
  const into = new Uint8Array(videoBytes({ width, height }));
  videoColors(Uint8ClampedArray.from(pixels.flatMap((color) => [...color, 255])), { width, height }, into);
  return into;
}

describe("videoColors", () => {
  // As in ITU-R BT.709, in limited range.
  it.each([
    [[0, 0, 0], [16, 128, 128]], [[255, 255, 255], [235, 128, 128]], [[128, 128, 128], [126, 128, 128]],
    [[255, 0, 0], [63, 102, 240]], [[0, 255, 0], [173, 42, 26]], [[0, 0, 255], [32, 240, 118]],
  ] as const)("gives %j as %j", (color, [light, blue, red]) => {
    expect([...converted([color, color, color, color], 2, 2)]).toEqual([light, light, light, light, blue, red]);
  });

  it("keeps the light of each pixel in its place and gives four pixels the color between theirs", () => {
    const [black, white, red] = [[0, 0, 0], [255, 255, 255], [255, 0, 0]] as const;
    const all = [...converted([black, white, red, red, white, black, red, red], 4, 2)];
    expect(all.slice(0, 8)).toEqual([16, 235, 63, 63, 235, 16, 63, 63]);
    expect(all.slice(8)).toEqual([128, 102, 128, 240]);
  });
});
