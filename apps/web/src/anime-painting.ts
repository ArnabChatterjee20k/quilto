import type { AnimeStyle } from "./anime-filter.ts";

const lightOf = (red: number, green: number, blue: number) => 0.299 * red + 0.587 * green + 0.114 * blue;

/** Paints everything as flat areas with ink lines, in place. `pixels` is as `getImageData` gives it. */
export function paintFlat(pixels: Uint8ClampedArray, width: number, height: number): void {
  const reach = Math.max(2, Math.round(Math.max(width, height) / 250));
  smoothIntoAreas(pixels, width, height, reach);
  smoothIntoAreas(pixels, width, height, Math.max(2, Math.round(reach * 0.6)));
  const ink = inkLines(pixels, width, height);
  for (let i = 0, at = 0; i < width * height; i++, at += 4) {
    const [red, green, blue] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
    const light = lightOf(red, green, blue) / 255;
    // A few steps of light with short ways between them, and a little brighter in the middle, as painted backgrounds are.
    const steps = light * 7, whole = Math.floor(steps), part = steps - whole;
    const stepped = (whole + Math.min(1, Math.max(0, (part - 0.3) / 0.4))) / 7;
    const aim = Math.pow(0.35 * light + 0.65 * stepped, 0.84);
    const shade = (1 - ink[i]! * 0.72) * 255;
    for (let channel = 0; channel < 3; channel++) pixels[at + channel] = (aim + (pixels[at + channel]! / 255 - light) * 1.4) * shade;
  }
}

/** Each pixel takes the mean of the calmest of the four squares around it, so areas get flat and their edges stay sharp. */
function smoothIntoAreas(pixels: Uint8ClampedArray, width: number, height: number, reach: number): void {
  const across = width + 1;
  // Sums of all that is above and to the left. They run over, and differences between them are right all the same.
  const sums = Array.from({ length: 4 }, () => new Uint32Array(across * (height + 1)));
  for (let y = 0, at = 0; y < height; y++) {
    const row = [0, 0, 0, 0];
    for (let x = 0; x < width; x++, at += 4) {
      const [red, green, blue] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
      const light = Math.round(lightOf(red, green, blue));
      row[0]! += red; row[1]! += green; row[2]! += blue; row[3]! += light * light;
      const here = (y + 1) * across + x + 1;
      for (let i = 0; i < 4; i++) sums[i]![here] = sums[i]![here - across]! + row[i]!;
    }
  }
  const [reds, greens, blues, squares] = sums as [Uint32Array, Uint32Array, Uint32Array, Uint32Array];
  for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at += 4) {
    let calmest = Infinity;
    for (let square = 0; square < 4; square++) {
      const left = square & 1 ? x : Math.max(0, x - reach), right = square & 1 ? Math.min(width, x + reach + 1) : x + 1;
      const top = square & 2 ? y : Math.max(0, y - reach), bottom = square & 2 ? Math.min(height, y + reach + 1) : y + 1;
      const a = top * across + left, b = top * across + right, c = bottom * across + left, d = bottom * across + right;
      const count = (right - left) * (bottom - top);
      const red = ((reds[d]! - reds[b]! - reds[c]! + reds[a]!) >>> 0) / count;
      const green = ((greens[d]! - greens[b]! - greens[c]! + greens[a]!) >>> 0) / count;
      const blue = ((blues[d]! - blues[b]! - blues[c]! + blues[a]!) >>> 0) / count;
      const unrest = ((squares[d]! - squares[b]! - squares[c]! + squares[a]!) >>> 0) / count - lightOf(red, green, blue) ** 2;
      if (unrest >= calmest) continue;
      calmest = unrest;
      pixels[at] = red; pixels[at + 1] = green; pixels[at + 2] = blue;
    }
  }
}

/** From 0 to 1, where something darker begins. */
function inkLines(pixels: Uint8ClampedArray, width: number, height: number): Float32Array {
  const light = new Float32Array(width * height);
  for (let i = 0; i < light.length; i++) light[i] = lightOf(pixels[i * 4]!, pixels[i * 4 + 1]!, pixels[i * 4 + 2]!);
  const near = blurred(light, width, height, 1), far = blurred(light, width, height, Math.max(2, Math.round(Math.max(width, height) / 420)));
  for (let i = 0; i < light.length; i++) light[i] = Math.min(1, Math.max(0, (far[i]! - near[i]! - 5) / 14));
  return light;
}

function blurred(values: Float32Array, width: number, height: number, reach: number): Float32Array {
  let from = values;
  for (const [step, length, next, lines] of [[1, width, width, height], [width, height, 1, width]] as const) {
    const to = new Float32Array(values.length);
    for (let line = 0; line < lines; line++) {
      const start = line * next, valueAt = (i: number) => from[start + Math.min(length - 1, Math.max(0, i)) * step]!;
      let sum = 0;
      for (let i = -reach; i <= reach; i++) sum += valueAt(i);
      for (let i = 0; i < length; i++) {
        to[start + i * step] = sum / (2 * reach + 1);
        sum += valueAt(i + reach + 1) - valueAt(i - reach);
      }
    }
    from = to;
  }
  return from;
}

/** What tells the styles apart when they are all painted flat: warmer and stronger for the 90s, black and white for Manga. */
export function colorFlat(data: Uint8ClampedArray, style: AnimeStyle): void {
  if (style === "soft") return;
  for (let i = 0; i < data.length; i += 4) {
    const [red, green, blue] = [data[i]!, data[i + 1]!, data[i + 2]!], light = 0.3 * red + 0.59 * green + 0.11 * blue;
    if (style === "manga") data[i] = data[i + 1] = data[i + 2] = (light - 128) * 1.5 + 150;
    else {
      data[i] = (light + (red - light) * 1.25) * 1.04;
      data[i + 1] = light + (green - light) * 1.25;
      data[i + 2] = (light + (blue - light) * 1.25) * 0.9;
    }
  }
}
