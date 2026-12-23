/**
 * OKLab: lightness 0 to 1, then a (green to red) and b (blue to yellow). Equal steps look equal,
 * which sRGB doesn't offer. Chroma is the length of (a, b), hue its direction.
 * Conversion by Björn Ottosson, https://bottosson.github.io/posts/oklab/ (public domain).
 */
export type Oklab = readonly [lightness: number, a: number, b: number];
export type Rgb = readonly [red: number, green: number, blue: number];

export function oklabFromSrgb(red: number, green: number, blue: number): Oklab {
  const r = linearFromSrgb(red);
  const g = linearFromSrgb(green);
  const b = linearFromSrgb(blue);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Colors that sRGB can't show are clipped per channel, which never makes neighboring colors jump apart. */
export function srgbFromOklab([lightness, a, b]: Oklab): Rgb {
  const [red, green, blue] = linearFromOklab(lightness, a, b);
  return [srgbFromLinear(red), srgbFromLinear(green), srgbFromLinear(blue)];
}

function linearFromOklab(lightness: number, a: number, b: number): Rgb {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function linearFromSrgb(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function srgbFromLinear(channel: number): number {
  if (channel <= 0) return 0;
  if (channel >= 1) return 1;
  return channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
}
