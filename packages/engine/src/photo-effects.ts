/** What lies over a photo besides its colors: light, dust, paper. All are calculated from the place in the photo. */
export type PhotoEffectKind = "warm-light" | "corner-light" | "leaves" | "dust" | "glow" | "old-paper" | "dots" | "two-colors" | "rainbow" | "old-tv" | "lights";

/** Where a pixel is: in half short sides from the middle of the photo, which is not turned. */
interface Spot {
  readonly x: number;
  readonly y: number;
  /** Half the photo's sides, in the same measure. */
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** How large a pixel is. */
  readonly pixel: number;
  /** A fixed whole number of the photo, so that light doesn't fall on all in the same way. */
  readonly seed: number;
}

type Rgb = readonly [number, number, number];
export type LightAround = (x: number, y: number) => Rgb;

const clamp = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
const mix = (from: number, to: number, part: number) => from + (to - from) * part;
const smooth = (from: number, to: number, value: number) => {
  const part = clamp((value - from) / (to - from));
  return part * part * (3 - 2 * part);
};
const blend = (from: Rgb, to: Rgb, part: number): Rgb => [mix(from[0], to[0], part), mix(from[1], to[1], part), mix(from[2], to[2], part)];
/** Light on top: never too light for the screen. */
const lit = (color: Rgb, light: Rgb, much: number): Rgb => [1 - (1 - color[0]) * (1 - clamp(light[0] * much)), 1 - (1 - color[1]) * (1 - clamp(light[1] * much)), 1 - (1 - color[2]) * (1 - clamp(light[2] * much))];
/** Light that also colors what is white already, as on film. */
const leaked = (color: Rgb, light: Rgb, much: number): Rgb => lit(blend(color, light, 0.42 * much), light, 0.8 * much);
const shaded = (color: Rgb, by: Rgb): Rgb => [color[0] * by[0], color[1] * by[1], color[2] * by[2]];
const lightOf = ([red, green, blue]: Rgb) => 0.299 * red + 0.587 * green + 0.114 * blue;

/** 0 to 1, by whole numbers. */
function chance(x: number, y: number, seed: number): number {
  let hash = Math.imul(x + seed * 7919, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return (hash >>> 16) / 65536;
}

/** Soft hills between 0 and 1, about one in each unit. */
function hills(x: number, y: number, seed: number): number {
  const column = Math.floor(x), line = Math.floor(y);
  const across = x - column, down = y - line;
  const u = across * across * (3 - 2 * across), v = down * down * (3 - 2 * down);
  return mix(mix(chance(column, line, seed), chance(column + 1, line, seed), u), mix(chance(column, line + 1, seed), chance(column + 1, line + 1, seed), u), v);
}

const rough = (x: number, y: number, seed: number) => 0.55 * hills(x, y, seed) + 0.29 * hills(x * 2.1 + 5, y * 2.1, seed + 1) + 0.16 * hills(x * 4.3, y * 4.3 + 7, seed + 2);

/** Fine structure that a pixel can't show goes away, or it would flicker while somebody zooms. */
const seenAt = (size: number, pixel: number) => smooth(0.8, 2.4, size / pixel);

/** Four ways to turn or mirror what falls in from one side. */
const mirrored = ({ x, y, seed }: Spot): readonly [number, number] => [chance(1, 0, seed) < 0.5 ? -x : x, chance(2, 0, seed) < 0.5 ? -y : y];

function warmLight(color: Rgb, spot: Spot): Rgb {
  const [x, y] = mirrored(spot);
  const along = y / spot.halfHeight, inside = (x + spot.halfWidth) / (2 * spot.halfWidth);
  const reach = 0.3 + 0.2 * hills(along * 1.1 + 3, 0, spot.seed) + 0.1 * along;
  const near = Math.exp(-((inside / reach) ** 2) * 1.6), core = Math.exp(-((inside / (reach * 0.45)) ** 2) * 1.6);
  const streak = Math.exp(-(((inside - reach * 1.5) / 0.05) ** 2)) * 0.22 * hills(along * 1.6, 9, spot.seed);
  return leaked(leaked(color, [1, 0.33, 0.12], Math.min(1, near * 0.95 + streak)), [1, 0.72, 0.3], core * 0.8);
}

function cornerLight(color: Rgb, spot: Spot): Rgb {
  const [x, y] = mirrored(spot);
  const across = (x + spot.halfWidth) / 2, down = (y + spot.halfHeight) / 2;
  const away = Math.hypot(across * 0.9, down * 1.15) * (0.86 + 0.28 * hills(Math.atan2(down, across + 0.001) * 2.4, 4, spot.seed));
  const outer = Math.exp(-((away / 0.86) ** 2) * 1.5), middle = Math.exp(-((away / 0.58) ** 2) * 1.5), core = Math.exp(-((away / 0.3) ** 2) * 1.5);
  return leaked(leaked(leaked(color, [0.62, 0.2, 0.78], outer * 0.7), [1, 0.3, 0.36], middle * 0.8), [1, 0.78, 0.5], core * 0.95);
}

function leaves(color: Rgb, spot: Spot): Rgb {
  const [mirroredX, mirroredY] = mirrored(spot);
  const x = mirroredX * 0.87 + mirroredY * 0.5, y = mirroredY * 0.87 - mirroredX * 0.5;
  const bent = x + 0.35 * hills(x * 1.3, y * 1.3, spot.seed + 3);
  const crown = 0.62 * rough(bent * 1.5 + 20, y * 2.6 + 20, spot.seed + 5) + 0.38 * rough(bent * 3.4, y * 5.2, spot.seed + 6);
  const sun = smooth(0.42, 0.58, crown + 0.07 * (hills(x * 0.8, y * 0.8, spot.seed + 7) - 0.5));
  return lit(shaded(color, blend([0.62, 0.66, 0.74], [1, 1, 1], sun)), [0.3, 0.22, 0.06], sun * 0.75);
}

function dust(color: Rgb, spot: Spot): Rgb {
  let white = 0;
  for (const [size, part, wide, seed] of [[0.11, 0.3, 0.011, 1], [0.05, 0.2, 0.006, 2]] as const) {
    const column = Math.floor(spot.x / size), line = Math.floor(spot.y / size);
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) {
      const [at, down] = [column + i, line + j], here = spot.seed * 11 + seed;
      if (chance(at, down, here) > part) continue;
      const away = Math.hypot(spot.x / size - at - chance(at, down, here + 3), spot.y / size - down - chance(at, down, here + 4)) * size;
      const radius = Math.max(wide * (0.3 + chance(at, down, here + 5) ** 2), spot.pixel * 0.5);
      white += (1 - smooth(radius - spot.pixel * 0.5, radius + spot.pixel * 0.8, away)) * (0.4 + 0.6 * chance(at, down, here + 6)) * Math.min(1, wide / spot.pixel);
    }
  }
  // Hairs: parts of rings.
  for (let i = 0; i < 5; i++) {
    const here = spot.seed * 13 + i;
    const x = (chance(3, i, here) * 2 - 1) * spot.halfWidth, y = (chance(4, i, here) * 2 - 1) * spot.halfHeight, radius = 0.07 + 0.16 * chance(5, i, here);
    const [fromX, fromY] = [spot.x - x, spot.y - y];
    const turned = Math.abs(((Math.atan2(fromY, fromX) / 6.2832 + chance(6, i, here) + 1) % 1) - 0.5) * 2;
    const line = 1 - smooth(0.002, 0.002 + spot.pixel * 1.4, Math.abs(Math.hypot(fromX, fromY * (1 + 0.5 * chance(7, i, here))) - radius));
    white += line * (1 - smooth(0.3, 0.42, turned)) * 0.75;
  }
  // Scratches run down, as the film did.
  for (let i = 0; i < 4; i++) {
    const here = spot.seed * 17 + i;
    const x = (chance(8, i, here) * 2 - 1) * spot.halfWidth + 0.012 * hills(spot.y * 1.4, i, here);
    const line = 1 - smooth(0.001, 0.001 + spot.pixel * 1.3, Math.abs(spot.x - x));
    white += line * smooth(0.35, 0.6, hills(spot.y * 1.7 + i * 9, 2, here)) * 0.5;
  }
  const soft = blend(color, [0.09 + color[0] * 0.86, 0.085 + color[1] * 0.85, 0.08 + color[2] * 0.83], 1);
  return lit(soft, [1, 0.97, 0.9], Math.min(0.92, white));
}

function glow(color: Rgb, { x, y }: Spot, around: LightAround): Rgb {
  const near = around(x, y);
  const strong = smooth(0.12, 0.95, lightOf(near));
  const soft = lit(blend(color, near, 0.34), near, 0.22 + 0.5 * strong);
  return [soft[0], soft[1] * 0.99, soft[2] * 0.97];
}

function oldPaper(color: Rgb, spot: Spot): Rgb {
  const grey = lightOf(color);
  const pale = blend(color, [grey, grey, grey], 0.38);
  const print: Rgb = [0.17 + pale[0] * 0.8, 0.15 + pale[1] * 0.78, 0.13 + pale[2] * 0.7];
  const { x, y, seed } = spot;
  const stains = rough(x * 1.6 + 8, y * 1.6, seed + 20);
  const edge = Math.min(spot.halfWidth - Math.abs(x), spot.halfHeight - Math.abs(y)) + 0.09 * (rough(x * 5, y * 5, seed + 21) - 0.5);
  const worn = 1 - smooth(-0.03, 0.2, edge);
  const fibres = (hills(x * 42, y * 11, seed + 22) - 0.5) * seenAt(0.024, spot.pixel) + (hills(x * 9, y * 36, seed + 23) - 0.5) * seenAt(0.028, spot.pixel);
  // Where it was folded once.
  const foldX = (chance(1, 1, seed) - 0.5) * 0.7 * spot.halfWidth + 0.012 * hills(y * 3, 1, seed), foldY = (chance(1, 2, seed) - 0.5) * 0.7 * spot.halfHeight + 0.012 * hills(x * 3, 2, seed);
  const crease = (from: number, along: number, line: number) => Math.exp(-((from / Math.max(0.007, spot.pixel)) ** 2)) * smooth(0.2, 0.7, hills(along * 4, line, seed + 24));
  const light = 1 - 0.14 * smooth(0.45, 0.75, stains) + 0.09 * fibres;
  const paper: Rgb = [light * mix(1, 0.8, worn), light * mix(0.98, 0.7, worn), light * mix(0.89, 0.54, worn)];
  return lit(shaded(print, paper), [0.9, 0.86, 0.76], 0.3 * Math.max(crease(x - foldX, y, 5), crease(y - foldY, x, 6)));
}

function dots(color: Rgb, { x, y, pixel }: Spot): Rgb {
  const pitch = Math.max(0.034, pixel * 2.6), light = lightOf(color);
  const across = (x + y) * 0.70711 / pitch, down = (y - x) * 0.70711 / pitch;
  const [u, v] = [across - Math.floor(across) - 0.5, down - Math.floor(down) - 0.5];
  // The share of a cell that is ink goes by the light.
  const away = 0.5 - 0.25 * (Math.cos(u * 6.2832) + Math.cos(v * 6.2832));
  const ink = 1 - clamp(0.05 + light * 1.02), soft = clamp(1.1 * pixel / pitch) + 0.05;
  const inked = smooth(ink + soft, ink - soft, 1 - away) * smooth(0, 0.08, ink);
  const strongest = Math.max(color[0], color[1], color[2], 0.001);
  // Next to black, the color is only noise.
  const vivid = smooth(0.03, 0.2, strongest), pure = blend([0.42, 0.4, 0.44], [(color[0] / strongest) ** 1.7, (color[1] / strongest) ** 1.7, (color[2] / strongest) ** 1.7], vivid);
  const dark: Rgb = shaded(pure, [0.5, 0.42, 0.5]), pale = blend([0.99, 0.97, 0.91], pure, 0.42);
  // On a small photo the dots are large beside a face, so more of the photo itself stays.
  return blend(color, blend(pale, dark, inked), mix(1, 0.55, smooth(0.034, 0.07, pitch)));
}

function twoColors(color: Rgb): Rgb {
  const light = lightOf(color), curved = light + 0.35 * light * (1 - light) * (2 * light - 1);
  const [dark, middle, pale]: [Rgb, Rgb, Rgb] = [[0.13, 0.08, 0.36], [0.86, 0.29, 0.46], [1, 0.9, 0.74]];
  return curved < 0.5 ? blend(dark, middle, curved * 2) : blend(middle, pale, curved * 2 - 1);
}

function rainbow(color: Rgb, spot: Spot): Rgb {
  const [x, y] = mirrored(spot);
  // Past the middle, where the faces are.
  const from = (x / spot.halfWidth) * 0.72 + (y / spot.halfHeight) * 0.42 + 0.1 * x * x - 0.62 - 0.22 * chance(5, 5, spot.seed);
  const band = from / 0.34 + 0.5;
  const hue = (at: number, wide: number) => Math.exp(-(((band - at) / wide) ** 2));
  const light: Rgb = [hue(0.12, 0.24) + 0.45 * hue(1.02, 0.14), 0.92 * hue(0.42, 0.24), hue(0.8, 0.24)];
  const fades = mix(0.45, 1, hills(y * 0.9 + 4, 3, spot.seed));
  return lit(lit(color, light, 0.72 * fades), [1, 0.97, 0.92], 0.2 * Math.exp(-(((band - 0.4) / 0.75) ** 2)) * fades);
}

function oldTv(color: Rgb, spot: Spot): Rgb {
  const { x, y, pixel } = spot;
  const pitch = Math.max(0.026, pixel * 2.6), line = 0.5 + 0.5 * Math.cos((y / pitch) * 6.2832);
  const across = x / spot.halfWidth, down = y / spot.halfHeight;
  const roll = Math.exp(-(((down - 1.4 * (chance(3, 3, spot.seed) - 0.5)) / 0.16) ** 2));
  const stripe = Math.floor(x / (pitch * 0.55)) - 3 * Math.floor(Math.floor(x / (pitch * 0.55)) / 3), seen = seenAt(pitch * 0.55, pixel) * 0.16;
  const light = lightOf(color);
  let tube: Rgb = [mix(light, color[0], 0.82) * 1.02 + 0.03, mix(light, color[1], 0.88) * 1.1 + 0.05, mix(light, color[2], 0.9) * 1.12 + 0.08];
  tube = shaded(tube, [1 - seen + (stripe === 0 ? 2 : 0) * seen, 1 - seen + (stripe === 1 ? 2 : 0) * seen, 1 - seen + (stripe === 2 ? 2 : 0) * seen]);
  const dim = (1.12 - 0.4 * line) * (1 - 0.42 * smooth(0.55, 1.75, across * across + down * down)) + 0.13 * roll;
  return [clamp(tube[0] * dim), clamp(tube[1] * dim), clamp(tube[2] * dim)];
}

function lights(color: Rgb, spot: Spot): Rgb {
  let result = color;
  for (const [size, much, seed] of [[0.62, 0.5, 1], [0.36, 0.44, 2]] as const) {
    const here = spot.seed * 19 + seed, column = Math.floor(spot.x / size), line = Math.floor(spot.y / size);
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) {
      const [at, down] = [column + i, line + j];
      if (chance(at, down, here) > 0.5) continue;
      const x = (at + chance(at, down, here + 1)) * size, y = (down + chance(at, down, here + 2)) * size;
      // Few in the middle, where the faces are.
      const outward = smooth(0.35, 1.05, Math.hypot(x / spot.halfWidth, y / spot.halfHeight));
      const radius = size * (0.22 + 0.24 * chance(at, down, here + 3)), away = Math.hypot(spot.x - x, spot.y - y);
      const disc = (1 - smooth(radius - 0.02 - spot.pixel, radius + 0.004 + spot.pixel, away)) * (0.7 + 0.45 * smooth(radius * 0.6, radius, away));
      const warm = chance(at, down, here + 4);
      result = leaked(result, blend([1, 0.62, 0.22], [1, 0.84, 0.6], warm), disc * much * outward * (0.5 + chance(at, down, here + 5)));
    }
  }
  return result;
}

/** One color with the effect, all from 0 to 1. */
export function effectColor(kind: PhotoEffectKind, color: Rgb, spot: Spot, strength: number, around: LightAround): Rgb {
  const changed = kind === "warm-light" ? warmLight(color, spot) : kind === "corner-light" ? cornerLight(color, spot) : kind === "leaves" ? leaves(color, spot)
    : kind === "dust" ? dust(color, spot) : kind === "glow" ? glow(color, spot, around) : kind === "old-paper" ? oldPaper(color, spot) : kind === "dots" ? dots(color, spot)
    : kind === "two-colors" ? twoColors(color) : kind === "rainbow" ? rainbow(color, spot) : kind === "old-tv" ? oldTv(color, spot) : lights(color, spot);
  return blend(color, changed, strength);
}
