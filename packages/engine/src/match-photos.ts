import type { FaceBox } from "./collage.ts";
import { oklabFromSrgb } from "./oklab.ts";
import type { AdjustmentAmounts } from "./photo-adjustments.ts";

/** The light and colors of one photo, as far as others can come closer to them. Lightness is OKLab's, from 0 to 1. */
export interface PhotoLight {
  /** How light it is from its darkest to its lightest parts, at `PARTS`. Without the faces, so that nobody gets lighter or darker for their skin. */
  readonly lights: readonly number[];
  /** The color of the light it was taken in, as a share of the lightness: what grey things have, or what skin has more than skin can. */
  readonly castA: number;
  readonly castB: number;
  /** From 0, where hardly anything tells the color of the light, to 1. Black and white has 0. */
  readonly sureness: number;
  /** From 0 to 1. A night stays one. */
  readonly night: number;
  /** How light its lightest parts are, such as a shirt or teeth. This tells a photo with too little light from one of dark skin. */
  readonly lightest: number;
  /** The middle color of the faces, `a` and `b` as shares of the lightness. */
  readonly skin?: { readonly lightness: number; readonly a: number; readonly b: number } | undefined;
}

const PARTS = [0.1, 0.3, 0.5, 0.7, 0.9] as const;
/** Colors measured per photo, about. */
const MOST_COLORS = 2500;
/** The hue that skin of all people has in even light, from red to yellow, and how colorful it can be. */
const SKIN_HUE = 0.9, PALEST_SKIN = 0.105, STRONGEST_SKIN = 0.165;
/** How much of the way to the others at full strength. */
const WAY = 0.9;

/** How much darker something nearly white may get: hardly at all where most of the photo is white, like snow or a wall. Else a hard photo couldn't get softer. */
const MOST_OFF_WHITE = 0.08, MOST_OFF_ALL_WHITE = 0.03;

/** How light the lightest parts are at least when there was enough light, and how many times lighter a face gets at most. More would bring out noise. */
const ENOUGH_LIGHT = 0.7, MOST_LIFTED = 1.5;

/** Measures a small copy of a photo, straight RGBA. */
export function photoLight(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number, faces: readonly FaceBox[] = []): PhotoLight {
  const lights: number[] = [], withFaces: number[] = [], greyA: number[] = [], greyB: number[] = [];
  const skinLights: number[] = [], skinA: number[] = [], skinB: number[] = [];
  const step = Math.max(1, Math.round(Math.sqrt((width * height) / MOST_COLORS)));
  let colorfulness = 0;
  for (let y = 0; y < height; y += step)
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      if (pixels[i + 3]! < 128) continue;
      const [lightness, a, b] = oklabFromSrgb(pixels[i]! / 255, pixels[i + 1]! / 255, pixels[i + 2]! / 255);
      const chroma = Math.hypot(a, b);
      withFaces.push(lightness);
      colorfulness += chroma;
      let away = Infinity;
      for (const face of faces) away = Math.min(away, Math.hypot(((x + 0.5) / width - face.x) / face.width - 0.5, ((y + 0.5) / height - face.y) / face.height - 0.55));
      if (away < 0.3 && lightness > 0.12 && lightness < 0.97) {
        skinLights.push(lightness);
        skinA.push(a / lightness);
        skinB.push(b / lightness);
      }
      if (away < 0.5) continue;
      lights.push(lightness);
      if (lightness > 0.25 && lightness < 0.97 && chroma < 0.09 * lightness) {
        greyA.push(a / lightness);
        greyB.push(b / lightness);
      }
    }
  const count = withFaces.length;
  if (count === 0) return { lights: PARTS.map(() => 0.5), castA: 0, castB: 0, sureness: 0, night: 0, lightest: 0.5 };
  const own = sorted(lights.length > 0 ? lights : withFaces);
  const all = sorted(withFaces), isGrey = colorfulness / count < 0.006;
  // A face of a few pixels says nothing.
  const skin = skinLights.length >= 12 ? { lightness: at(sorted(skinLights), 0.5), a: at(sorted(skinA), 0.5), b: at(sorted(skinB), 0.5) } : undefined;
  const measured = { lights: PARTS.map((part) => at(own, part)), night: skin ? 0 : between((0.56 - at(all, 0.8)) / 0.1),
    lightest: at(all, 0.98),
    skin: isGrey ? skin && { ...skin, a: 0, b: 0 } : skin };
  if (isGrey) return { ...measured, castA: 0, castB: 0, sureness: 0 };
  if (skin) {
    const [castA, castB] = fromNaturalSkin(skin.a, skin.b);
    return { ...measured, castA, castB, sureness: 1 };
  }
  return { ...measured, castA: at(sorted(greyA), 0.5), castB: at(sorted(greyB), 0.5), sureness: between(greyA.length / count / 0.2) };
}

/** What a color of skin has more or less than skin in even light. */
function fromNaturalSkin(a: number, b: number): readonly [number, number] {
  const [towardA, towardB] = [Math.cos(SKIN_HUE), Math.sin(SKIN_HUE)];
  const along = a * towardA + b * towardB, across = b * towardA - a * towardB;
  const beyond = along > STRONGEST_SKIN ? along - STRONGEST_SKIN : Math.min(0, along - PALEST_SKIN);
  return [beyond * towardA - across * towardB, beyond * towardB + across * towardA];
}

/** The middle of all photos, which half of them are above and half below. Nights don't count, and the color of the light counts by how sure it is. */
export function middleLight(photos: readonly PhotoLight[]): PhotoLight | undefined {
  const byDay = photos.filter(({ night }) => night < 0.5);
  const among = byDay.length > 0 ? byDay : photos;
  if (among.length === 0) return undefined;
  return {
    lights: PARTS.map((_, part) => middle(among, ({ lights }) => lights[part]!, () => 1)),
    castA: middle(among, ({ castA }) => castA, ({ sureness }) => sureness), castB: middle(among, ({ castB }) => castB, ({ sureness }) => sureness),
    sureness: 1, night: 0, lightest: middle(among, ({ lightest }) => lightest, () => 1),
  };
}

/** What brings a photo closer to others at full strength, on top of its filter. */
export interface PhotoMatch extends PhotoMatchAtFull {
  /** From 0 to 1. */
  readonly strength: number;
}

export interface PhotoMatchAtFull {
  readonly warmth: number;
  readonly tint: number;
  readonly curve: Curve;
  readonly skin?: PhotoLight["skin"];
}

/** Night, black and white and skin stay what they are, white stays white, and the noise in the dark stays there. Takes a while for many photos, so a worker does it. */
export function matchTo(photo: PhotoLight, aim: PhotoLight): PhotoMatchAtFull {
  const reach = photo.sureness * (1 - photo.night), ofAim = photo.skin ? 0.35 : 1; // Natural skin stays nearly as it is.
  const [a, b] = [(aim.castA * ofAim - photo.castA) * reach, (aim.castB * ofAim - photo.castB) * reach];
  // `adjustPixels` makes these two of warmth and tint: 0.018 w + 0.045 t, and 0.055 w - 0.015 t.
  return { warmth: limited((0.015 * a + 0.045 * b) / 0.002745, 1), tint: limited((0.055 * a - 0.018 * b) / 0.002745, 1), curve: lightTo(photo, aim), skin: photo.skin };
}

/** The amounts of a filter and of a match together. Skin gets no further from natural than the filter alone brings it. */
export function withMatch(ofFilter: AdjustmentAmounts | undefined, match: PhotoMatch | undefined): AdjustmentAmounts | undefined {
  if (!match || !(match.strength > 0)) return ofFilter;
  const { strength, warmth, tint, curve: [brightness, contrast, highlights, shadows], skin } = match, own = ofFilter ?? NONE;
  const added = (colors: number): AdjustmentAmounts => {
    const all = [...own];
    for (const [i, amount] of [[0, warmth * colors], [1, brightness], [2, contrast], [5, highlights], [6, shadows], [7, tint * colors]] as const) all[i] = limited(all[i]! + amount * strength, 1);
    return all as unknown as AdjustmentAmounts;
  };
  if (!skin) return added(1);
  const far = (amounts: AdjustmentAmounts) => {
    const [tonesA, tonesB] = tonesAt(skin.lightness, amounts);
    return Math.hypot(...fromNaturalSkin(skin.a + 0.018 * amounts[0] + 0.045 * amounts[7] + tonesA, skin.b + 0.055 * amounts[0] - 0.015 * amounts[7] + tonesB));
  };
  const alone = far(own);
  for (let colors = 1; colors > 0; colors -= 0.125) {
    const all = added(colors);
    if (far(all) <= alone + 1e-6) return all;
  }
  return added(0);
}

const NONE: AdjustmentAmounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

/** What the colors of the shade and of the light add at this lightness, as a share of it. As in `adjustPixels`. */
function tonesAt(light: number, [, , , , , , , , shadowTint, shadowWarmth, highlightTint, highlightWarmth]: AdjustmentAmounts): readonly [number, number] {
  const dark = 1 - light, shade = 15000 * light ** 4 * dark ** 16, bright = 2.2 * light ** 4 * dark;
  return [
    shade * (0.12 * shadowWarmth + 0.3 * shadowTint) + bright * (0.12 * highlightWarmth + 0.3 * highlightTint),
    shade * (0.37 * shadowWarmth - 0.1 * shadowTint) + bright * (0.37 * highlightWarmth - 0.1 * highlightTint),
  ];
}

/** Values of `adjustPixels`. */
type Curve = readonly [brightness: number, contrast: number, highlights: number, shadows: number];

/** The lightness after these amounts, as `adjustPixels` does it. */
export function lightAfter(light: number, [brightness, contrast, highlights, shadows]: Curve): number {
  const lift = 1.7 ** brightness;
  light = (light * lift) / (1 + (lift - 1) * light);
  light += contrast * 1.6 * light * (1 - light) * (light - 0.55);
  return light + light * light * (1 - light) * (3 * shadows * (1 - light) * (1 - light) + 0.8 * highlights * light);
}

/** The amounts that bring the parts of the photo closest to those of the aim. Tries ever smaller steps from no change. */
function lightTo({ lights, night, skin, lightest }: PhotoLight, aim: PhotoLight): Curve {
  const missingLight = Math.max(1, Math.min(MOST_LIFTED, Math.min(ENOUGH_LIGHT, aim.lightest) / Math.max(0.01, lightest)));
  const way = WAY * (1 - 0.9 * night);
  let moves = lights.map((light, part) => (aim.lights[part]! - light) * way);
  // Contrast that rises makes photos look hard, and faces first.
  const rise = moves[4]! - moves[0]! > 0 ? (skin ? 0.25 : 0.5) : 1;
  moves = moves.map((move) => moves[2]! + (move - moves[2]!) * rise);
  const wanted = lights.map((light, part) => light + moves[part]!);
  const mostOffWhite = MOST_OFF_WHITE + (MOST_OFF_ALL_WHITE - MOST_OFF_WHITE) * between((lights[2]! - 0.8) / 0.1);
  const miss = (amounts: Curve) => {
    let sum = 0.002 * amounts.reduce((total, amount) => total + amount * amount, 0);
    wanted.forEach((light, part) => (sum += (lightAfter(lights[part]!, amounts) - light) ** 2 / 5));
    if (skin) {
      const light = lightAfter(skin.lightness, amounts); // It gets lighter only by the light that was missing.
      sum += 60 * Math.max(0, light - skin.lightness * missingLight - 0.015, skin.lightness - light - 0.015) ** 2 + 3 * Math.max(0, skin.lightness * (1 + (missingLight - 1) * WAY) - light) ** 2;
    }
    sum += 20 * Math.max(0, 0.9 - lightAfter(0.9, amounts) - mostOffWhite) ** 2; // White stays white.
    return sum + 20 * Math.max(0, lightAfter(0.12, amounts) - Math.max(0.165, 0.13 * missingLight)) ** 2; // Noise is in the darkest parts.
  };
  let best: Curve = [0, 0, 0, 0], least = miss(best);
  const most = [1, rise < 1 ? 0.8 * rise : 0.8, 1, 1];
  for (let step = 0.4; step > 0.02; step /= 2)
    for (let isCloser = true; isCloser; ) {
      isCloser = false;
      for (let i = 0; i < 4; i++)
        for (const by of [step, -step]) {
          const next = best.with(i, Math.max(i === 1 ? -0.8 : -1, Math.min(most[i]!, best[i]! + by))) as unknown as Curve, far = miss(next);
          if (far >= least - 1e-9) continue;
          [best, least, isCloser] = [next, far, true];
        }
    }
  return best;
}

const between = (value: number) => Math.max(0, Math.min(1, value)), limited = (value: number, most: number) => Math.max(-most, Math.min(most, value));
const sorted = (values: number[]) => values.sort((one, other) => one - other);
const at = (values: readonly number[], part: number) => values[Math.min(values.length - 1, Math.floor(part * values.length))] ?? 0;

function middle(photos: readonly PhotoLight[], valueOf: (photo: PhotoLight) => number, weightOf: (photo: PhotoLight) => number): number {
  const all = photos.map((photo) => [valueOf(photo), weightOf(photo)] as const).sort(([one], [other]) => one - other);
  let left = all.reduce((sum, [, weight]) => sum + weight, 0) / 2;
  if (left === 0) return 0;
  for (const [value, weight] of all) if ((left -= weight) <= 0) return value;
  return 0;
}
