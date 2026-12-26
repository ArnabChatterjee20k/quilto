import type { Color } from "./background.ts";
import { oklabFromSrgb, srgbFromOklab } from "./oklab.ts";
import type { Oklab } from "./oklab.ts";
import type { EffectTones, PhotoEffectKind } from "./photo-effects.ts";

/** How many colors can be chosen for an effect. Those that aren't here have colors that belong to them, such as a rainbow, or none that one would see, such as dust. */
export const effectColorCounts: Readonly<Partial<Record<PhotoEffectKind, 1 | 2>>> = { "warm-light": 1, "pink-light": 1, "soft-lights": 1, glow: 1, dots: 1, "two-colors": 2 };

/** Hues of OKLab, in radians. Light turns toward yellow where it is strongest, and toward violet where it fades, as in a sunset. */
const [YELLOW, BLUE, VIOLET] = [1.92, 4.5, 5.4];

/** The last tones, because all photos have the same ones while a color is dragged. */
let last: { readonly kind: PhotoEffectKind; readonly colors: readonly Color[]; readonly tones: EffectTones | undefined } | undefined;

/** What an effect needs of the colors that somebody chose. */
export function effectTones(kind: PhotoEffectKind, colors: readonly Color[]): EffectTones | undefined {
  if (last?.kind !== kind || last.colors !== colors) last = { kind, colors, tones: tonesFrom(kind, colors) };
  return last.tones;
}

function tonesFrom(kind: PhotoEffectKind, colors: readonly Color[]): EffectTones | undefined {
  const [first, second] = colors, count = effectColorCounts[kind];
  if (!first || (count === 2 && !second) || !count) return undefined;
  const tones = count === 2 ? inksFrom(labOf(first), labOf(second!)) : kind === "dots" ? [0, 1, 2].map(() => inkFrom(labOf(first))) : lightFrom(labOf(first));
  return tones.map((tone) => srgbFromOklab(tone).map((part) => Math.round(part * 255) / 255)) as unknown as EffectTones;
}

const labOf = ([red, green, blue]: Color): Oklab => oklabFromSrgb(red, green, blue);

/** The deep, the middle and the soft color of a light. A dark color gets as bright as light is, and a grey one becomes white light. */
function lightFrom([lightness, a, b]: Oklab): readonly Oklab[] {
  const chroma = Math.hypot(a, b), hue = Math.atan2(b, a), colorful = Math.min(1, chroma / 0.12);
  // Blue is only strong when it is darker than the others.
  const blue = 0.11 * colorful * Math.max(0, Math.cos(hue - BLUE)) ** 6, bright = Math.max(lightness - blue, 0.95 - 0.3 * colorful - blue);
  return [
    shown(bright - 0.13, chroma * 0.95, turned(hue, VIOLET, 0.7)),
    shown(bright, Math.max(chroma, 0.17 * colorful), withoutOlive(hue)),
    shown(Math.max(0.84 - blue, bright + 0.06), Math.min(0.15, chroma * 0.9), turned(hue, YELLOW, 0.6)),
  ];
}

/** What is dark, in between and light. Both ends are far enough apart, or the photo would be flat. */
function inksFrom([darkness, ...darkColor]: Oklab, [lightness, ...lightColor]: Oklab): readonly Oklab[] {
  const dark = Math.min(darkness, 0.45), pale = Math.min(1, Math.max(lightness, dark + 0.5, 0.75));
  // The stronger color wins in between. Halfway between two is often grey, which would look like dirt.
  const [ofDark, ofLight] = [Math.hypot(...darkColor), Math.hypot(...lightColor)], strong = Math.max(ofDark, ofLight);
  const part = ofLight ** 3 / (ofDark ** 3 + ofLight ** 3 || 1), [a, b] = [0, 1].map((i) => darkColor[i]! + (lightColor[i]! - darkColor[i]!) * part) as [number, number];
  const lift = Math.min(2.5, (strong * 1.1) / Math.max(Math.hypot(a, b), 0.001));
  return [shownLab(dark, darkColor[0]!, darkColor[1]!), shownLab((dark + pale) / 2, a * lift, b * lift), shownLab(pale, lightColor[0]!, lightColor[1]!)];
}

/** For print on paper, so not too pale. */
const inkFrom = ([lightness, a, b]: Oklab): Oklab => shown(Math.min(lightness, 0.64), Math.hypot(a, b), withoutOlive(Math.atan2(b, a)));

/** Up to `most` nearer to `toward`. A hue across from it stays, so that no small step makes a large one. */
const turned = (hue: number, toward: number, most: number) => hue + most * Math.sin(toward - hue);

/** On dark photos, gold would look olive. So it goes a little toward orange. */
const withoutOlive = (hue: number) => hue - 0.28 * Math.max(0, Math.cos(hue - 1.5)) ** 4;

const shown = (lightness: number, chroma: number, hue: number): Oklab => shownLab(lightness, chroma * Math.cos(hue), chroma * Math.sin(hue));

/** With as much of the color as a screen can show. Its hue and lightness stay. */
function shownLab(lightness: number, a: number, b: number): Oklab {
  const withPart = (part: number): Oklab => [lightness, a * part, b * part];
  if (isShown(withPart(1))) return withPart(1);
  let part = 0;
  for (let step = 0.5; step > 0.004; step /= 2) if (isShown(withPart(part + step))) part += step;
  return withPart(part);
}

/** Clipped colors come back changed. */
function isShown(color: Oklab): boolean {
  const [red, green, blue] = srgbFromOklab(color);
  return oklabFromSrgb(red, green, blue).every((value, i) => Math.abs(value - color[i]!) < 0.004);
}
