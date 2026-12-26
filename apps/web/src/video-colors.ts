import type { PictureSize } from "./picture.ts";

/** Fixed-point numbers with 16 bits after the point. */
const ONE = 65536;
const [RED, GREEN, BLUE] = [0.2126, 0.7152, 0.0722];
const LIGHT = 219 / 255;
const COLOR = 224 / 255 / 2;
const fixed = (value: number) => Math.round(value * ONE);
const [lightRed, lightGreen, lightBlue] = [fixed(RED * LIGHT), fixed(GREEN * LIGHT), fixed(BLUE * LIGHT)];
const [bluishRed, bluishGreen, bluishBlue] = [-fixed((RED / (1 - BLUE)) * COLOR), -fixed((GREEN / (1 - BLUE)) * COLOR), fixed(COLOR)];
const [reddishRed, reddishGreen, reddishBlue] = [fixed(COLOR), -fixed((GREEN / (1 - RED)) * COLOR), -fixed((BLUE / (1 - RED)) * COLOR)];

/** Bytes of one picture as `videoColors` writes it. */
export const videoBytes = ({ width, height }: PictureSize) => (width * height * 3) / 2;

/**
 * Opaque RGBA pixels as I420 in the colors of BT.709 and in limited range, as phones and social apps expect them: the light of each pixel, then two
 * colors for each four pixels. Browsers do this in different ways of their own, some with a range that other apps show too dark. Both sides have to be even.
 */
export function videoColors(rgba: Uint8ClampedArray, { width, height }: PictureSize, into: Uint8Array): void {
  let blueAt = width * height, redAt = blueAt + blueAt / 4;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const at = y * width + x;
      let red = 0, green = 0, blue = 0;
      for (let i = 0; i < 4; i++) {
        const pixel = at + (i & 1) + (i >> 1) * width, from = pixel * 4;
        const r = rgba[from]!, g = rgba[from + 1]!, b = rgba[from + 2]!;
        into[pixel] = 16 + ((r * lightRed + g * lightGreen + b * lightBlue + ONE / 2) >> 16);
        red += r;
        green += g;
        blue += b;
      }
      into[blueAt++] = 128 + ((red * bluishRed + green * bluishGreen + blue * bluishBlue + ONE * 2) >> 18);
      into[redAt++] = 128 + ((red * reddishRed + green * reddishGreen + blue * reddishBlue + ONE * 2) >> 18);
    }
  }
}
