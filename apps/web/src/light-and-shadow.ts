import type { CanvasSize, Color } from "@quilto/engine";

const firstNames = {
  palm: "Palm leaf", branch: "Branch", fern: "Fern", monstera: "Monstera", canopy: "Tree canopy", window: "Window", blinds: "Blinds", curtain: "Curtain", sill: "Plant on a sill",
} as const;
/** An older Quilto doesn't know these. */
const laterNames = {
  olive: "Olive branch", eucalyptus: "Eucalyptus", bamboo: "Bamboo", banana: "Banana leaf", wildflowers: "Wildflowers", cherry: "Cherry blossom",
  arch: "Arched window", porthole: "Round window", shutters: "Shutters", lace: "Lace curtain", leafyWindow: "Leaves at the window",
  water: "Water", disco: "Disco ball", glass: "Through glass", prism: "Rainbow prism", fairy: "Fairy lights", spotlight: "Stage light",
  cat: "Cat at the window", birds: "Birds on a wire", fence: "Garden fence",
} as const;
export const shadeNames = { ...firstNames, ...laterNames } as const;
/** As they are shown, with the drawings of each loaded when it is opened. */
export const shadeGroups = {
  leaves: { name: "Leaves", kinds: ["palm", "branch", "olive", "eucalyptus", "fern", "monstera", "banana", "bamboo", "cherry", "wildflowers", "canopy"] },
  windows: { name: "Windows", kinds: ["window", "blinds", "arch", "porthole", "shutters", "curtain", "lace", "leafyWindow", "sill"] },
  light: { name: "Light", kinds: ["water", "glass", "prism", "fairy", "disco", "spotlight"] },
  playful: { name: "Playful", kinds: ["cat", "birds", "fence"] },
} as const satisfies Readonly<Record<string, { readonly name: string; readonly kinds: readonly ShadeKind[] }>>;
export type ShadeGroup = keyof typeof shadeGroups;
export const groupOf = (kind: ShadeKind) => (Object.keys(shadeGroups) as ShadeGroup[]).find((group) => (shadeGroups[group].kinds as readonly ShadeKind[]).includes(kind))!;
export type FirstShadeKind = keyof typeof firstNames;
export type LaterShadeKind = keyof typeof laterNames;
export type ShadeKind = FirstShadeKind | LaterShadeKind;
export const isLaterShade = (kind: ShadeKind): kind is LaterShadeKind => Object.hasOwn(laterNames, kind);

export const corners = { "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right" } as const;
export type Corner = keyof typeof corners;

/** Sunlight over the whole collage, and the shadow of what stands in it. */
export interface LightAndShadow {
  readonly kind: ShadeKind;
  readonly strength: number;
  readonly softness: number;
  /** Percent of the size it starts with. */
  readonly size: number;
  /** Where the leaves or the light come from. The other sides mirror it. */
  readonly from: Corner;
  /** Clockwise degrees. */
  readonly turn: number;
  /** How much light is added where the sun gets through, in percent. Unset, as little as in the first versions. */
  readonly brightness?: number;
  /** Unset, sunlight is a little warm and its shade a little cool. */
  readonly lightColor?: Color;
  readonly shadowColor?: Color;
}

export const lightLimits = { strength: { min: 5, max: 100 }, brightness: { min: 0, max: 100 }, softness: { min: 0, max: 100 }, size: { min: 50, max: 200 }, turn: { min: -45, max: 45 } } as const;
/** Strength and added light at the start of those that light up a dim place: on something light, and on something dark, where light has to do the work. */
const onLight: Readonly<Partial<Record<ShadeKind, readonly [strength: number, brightness?: number]>>> = {
  porthole: [27], arch: [32], cat: [38], water: [26, 55], disco: [34, 60], glass: [24, 55], prism: [28, 55], fairy: [44, 90], spotlight: [30, 25],
};
const onDark: Readonly<Partial<Record<ShadeKind, readonly [strength: number, brightness: number]>>> = {
  window: [15, 55], blinds: [15, 55], curtain: [15, 60], sill: [17, 52], arch: [15, 58], porthole: [15, 58], shutters: [15, 58], lace: [15, 85], leafyWindow: [18, 52], cat: [32, 64],
  fence: [40, 35], water: [13, 80], disco: [15, 85], glass: [13, 75], prism: [15, 88], fairy: [15, 100], spotlight: [16, 55],
};
export function startingLight(kind: ShadeKind, isDark = false): LightAndShadow {
  const [strength, brightness] = isDark ? onDark[kind] ?? [60, 26] : onLight[kind] ?? [35];
  return { kind, strength, softness: 40, size: 100, from: "top-right", turn: 0, ...(brightness !== undefined && { brightness }) };
}

/** What one tap sets. The strength stays. */
export const timesOfDay = {
  morning: { name: "Morning", from: "top-left", softness: 58, lightColor: "#ffdcb8", shadowColor: "#7c8bc4" },
  noon: { name: "Noon", from: "top-right", softness: 14, lightColor: undefined, shadowColor: undefined },
  golden: { name: "Golden hour", from: "top-right", softness: 46, lightColor: "#ffa14a", shadowColor: "#7d5848" },
  moonlight: { name: "Moonlight", from: "top-left", softness: 64, lightColor: "#a6c3ff", shadowColor: "#3e55b8" },
} as const satisfies Readonly<Record<string, { readonly name: string; readonly from: Corner; readonly softness: number; readonly lightColor: string | undefined; readonly shadowColor: string | undefined }>>;
export type TimeOfDay = keyof typeof timesOfDay;

/** One shadow, drawn once for all collages: how much of the sun is covered, from 0 to 255, in rows of a square. */
export interface ShadeSheet {
  /** In pixels. */
  readonly side: number;
  /** Red, green and blue light are covered differently, so each pixel has three numbers. */
  readonly isColored?: boolean;
  /** The same with softer and softer edges, at the softness of `SOFTNESS_AT`. */
  readonly levels: readonly Uint8Array<ArrayBuffer>[];
}
export const SOFTNESS_AT = [0, 40, 70, 100] as const;

/** Which two levels a softness lies between, and how far it is from the first to the second. */
export function levelsAt(softness: number): readonly [number, number, number] {
  const above = Math.max(1, SOFTNESS_AT.findIndex((at) => at >= softness));
  const [from, to] = [SOFTNESS_AT[above - 1]!, SOFTNESS_AT[above]!];
  return [above - 1, above, (softness - from) / (to - from)];
}

export function softened({ levels }: ShadeSheet, softness: number): Uint8Array<ArrayBuffer> {
  const [first, second, part] = levelsAt(softness);
  const [one, other] = [levels[first]!, levels[second]!];
  if (part === 0 || part === 1) return part === 0 ? one : other;
  return Uint8Array.from(one, (value, i) => value + (other[i]! - value) * part + 0.5);
}

/** The side of a sheet, in units. A collage of 3:2 is one unit wide. */
export const SHEET_UNITS = 1.4;
/** Leaves hang into the collage from a corner of it, which is here on the sheet, the upper right one. The rest is around the middle. */
export const sheetCorner = { x: 1.1, y: 0.3 } as const;
const SHEET_MIDDLE = SHEET_UNITS / 2;
/** How much of the collage's shape light through a window takes on. A plant in it must not get long and thin. */
const stretch: Readonly<Partial<Record<ShadeKind, number>>> = { window: 0.6, blinds: 0.6, curtain: 0.6, sill: 0.35, arch: 0.35, shutters: 0.6, lace: 0.6, leafyWindow: 0.6, cat: 0.2 };
const hangsFromCorner: ReadonlySet<ShadeKind> = new Set(["palm", "branch", "fern", "monstera", "olive", "eucalyptus", "bamboo", "banana", "cherry"]);
/** Growing out of the ground, or upright at least. Their light can only come from the left or from the right. */
const standing: ReadonlySet<ShadeKind> = new Set(["wildflowers", "fence", "cat", "birds"]);
export const isStanding = (kind: ShadeKind) => standing.has(kind);
/** At the lower edge of the collage, whatever its shape. */
const growing: ReadonlySet<ShadeKind> = new Set(["wildflowers", "fence"]);
/** Goes on with its mirror image outside of the sheet, where the others go on as they are at the edge. */
export const repeats = (kind: ShadeKind) => kind === "canopy" || kind === "water" || kind === "glass";

/** From a point of the collage to its place on the sheet, both from 0 to 1: `[a, b, c, d, e, f]` gives ax + cy + e and bx + dy + f. */
export type OnSheet = readonly [number, number, number, number, number, number];

/** Leaves sway in the wind, where the light through a window only wanders. */
export const isOfLeaves = (kind: ShadeKind) => hangsFromCorner.has(kind) || kind === "canopy" || kind === "wildflowers";

/** How far a shadow has swayed from where it is: in units and in clockwise degrees. */
export interface Swayed {
  readonly x: number;
  readonly y: number;
  readonly turn: number;
  /** Half of the light goes this way instead, so that the lines on water part and meet again. */
  readonly parted?: { readonly x: number; readonly y: number };
  /** How bright the light is meanwhile, as a part of its own. */
  readonly glow?: number;
}
const UNMOVED: Swayed = { x: 0, y: 0, turn: 0 };

export function onSheet(light: LightAndShadow, { width, height }: CanvasSize, moved = UNMOVED): OnSheet {
  const [mirrorX, mirrorY] = [light.from.endsWith("left") ? -1 : 1, light.from.startsWith("bottom") && !isStanding(light.kind) ? -1 : 1];
  const isHung = hangsFromCorner.has(light.kind);
  const unit = (Math.sqrt(1.5 * width * height) * light.size) / 100;
  const longer = (width / height / 1.5) ** ((stretch[light.kind] ?? 0) / 2);
  const [startX, startY] = isHung ? [mirrorX > 0 ? 1 : 0, mirrorY > 0 ? 0 : 1] : growing.has(light.kind) ? [0.5, 1] : [0.5, 0.5];
  const middle = isHung ? sheetCorner : { x: SHEET_MIDDLE, y: SHEET_MIDDLE + (growing.has(light.kind) ? 1 / 3 : 0) };
  const radians = (-(light.turn + moved.turn) * mirrorX * mirrorY * Math.PI) / 180;
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
  const [across, down] = [(mirrorX * width) / (unit * SHEET_UNITS), (mirrorY * height) / (unit * SHEET_UNITS)];
  // Turned first and then made longer, so that it turns without getting slanted.
  const [a, b, c, d] = [(cos * across) / longer, sin * across * longer, (-sin * down) / longer, cos * down * longer];
  return [a, b, c, d, (middle.x - moved.x) / SHEET_UNITS - a * startX - c * startY, (middle.y - moved.y) / SHEET_UNITS - b * startX - d * startY];
}

/** What deep shade leaves of red, green and blue in linear light, and what the sun adds: warm light, cool shade. */
export interface ShadeColors {
  /** What light of a color leaves where it falls. White light leaves everything. */
  readonly light: readonly [number, number, number];
  readonly shade: readonly [number, number, number];
  readonly sun: readonly [number, number, number];
}
export const GAMMA = 1 / 2.4;

/** Their light has colors, or is split into them. */
const hasOwnColors: ReadonlySet<ShadeKind> = new Set(["disco", "glass", "prism", "fairy"]);
/** How much of the other colors a chosen light takes away. More, and photos lose their own. */
const TINT = 0.42;
/** What the brightest light adds. */
const MOST_ADDED = 0.42;

/** What the person sees as its brightness, also when it has none of its own. */
export const brightnessOf = ({ strength, brightness }: LightAndShadow) => brightness ?? Math.round((amountOf(strength) * 16) / MOST_ADDED);
/** Gentler towards the end, because nobody can see anything in full darkness. */
const amountOf = (strength: number) => 0.35 * (strength / 35) ** 0.72;

export function shadeColors({ kind, strength, brightness, lightColor, shadowColor }: Pick<LightAndShadow, "kind" | "strength" | "brightness" | "lightColor" | "shadowColor">): ShadeColors {
  const amount = amountOf(strength);
  const left = 1 - amount;
  const added = brightness === undefined ? amount * 0.16 : (brightness / 100) * MOST_ADDED;
  const each = (value: (channel: 0 | 1 | 2) => number) => [value(0), value(1), value(2)] as const;
  const tint = lightColor && purest(lightColor), dark = shadowColor && purest(shadowColor);
  return {
    light: each((i) => (tint ? 1 - TINT * (1 - tint[i]) : 1)),
    shade: each((i) => left ** (dark ? 1.45 + 1.5 * (1 - dark[i]) : [2.16, 2.02, 1.83][i]!)),
    sun: each((i) => added * (tint ?? (hasOwnColors.has(kind) ? [1, 1, 1] : brightness === undefined ? [1, 0.125 / 0.16, 0.05 / 0.16] : [1, 0.92, 0.76]))[i]!),
  };
}

/** The color at its brightest: only what it is counts, not how dark. */
function purest([red, green, blue]: Color): readonly [number, number, number] {
  const most = Math.max(red, green, blue, 0.01);
  return [red / most, green / most, blue / most];
}

/**
 * How bright a color comes out where so much of the sun is covered. Up to 1 the color is multiplied, and beyond that it gets lighter by the rest, so white stays white.
 * The shader and `shadeRows` do the same.
 */
export const brightnessAt = ({ light, shade, sun }: ShadeColors, channel: number, covered: number) => ((1 - covered) * light[channel]! + covered * shade[channel]!) ** GAMMA + sun[channel]! * (1 - covered);
const lit = (value: number, brightness: number) => (brightness <= 1 ? value * brightness : 1 - (1 - value) * (2 - brightness));

/** A color as it looks where so much of the sun is covered. */
export function shaded([red, green, blue, alpha]: Color, light: Parameters<typeof shadeColors>[0], covered: number): Color {
  const colors = shadeColors(light);
  const [r, g, b] = [red, green, blue].map((value, channel) => lit(value, brightnessAt(colors, channel, covered))) as [number, number, number];
  return [r, g, b, alpha];
}

/** How much of the sun is covered at a point of the collage, from 0 to 1. */
export function coveredAt({ mask, side, channels }: Pick<DrawnLight, "mask" | "side" | "channels">, [a, b, c, d, e, f]: OnSheet, isRepeated: boolean, x: number, y: number): number {
  let sum = 0;
  for (let channel = 0; channel < channels; channel++) sum += sampled(mask, side, channels, channel, a * x + c * y + e, b * x + d * y + f, isRepeated);
  return sum / channels / 255;
}

function sampled(mask: Uint8Array, side: number, channels: number, channel: number, across: number, down: number, isRepeated: boolean): number {
  return channels === 1 ? sampledOne(mask, side, across, down, isRepeated) : sampledOf(mask, side, channels, channel, across, down, isRepeated);
}

function sampledOf(mask: Uint8Array, side: number, channels: number, channel: number, across: number, down: number, isRepeated: boolean): number {
  if (isRepeated) [across, down] = [mirrored(across), mirrored(down)];
  const x = Math.max(0, Math.min(side - 1, across * side - 0.5)), y = Math.max(0, Math.min(side - 1, down * side - 0.5));
  const left = Math.floor(x), top = Math.floor(y), right = left < side - 1 ? channels : 0, below = top < side - 1 ? side * channels : 0;
  const at = (top * side + left) * channels + channel, u = x - left, v = y - top;
  const upper = mask[at]! + (mask[at + right]! - mask[at]!) * u;
  const lower = mask[at + below]! + (mask[at + below + right]! - mask[at + below]!) * u;
  return upper + (lower - upper) * v;
}

/** The same for one channel, as most sheets have. Kept apart because it runs for each pixel of a large picture. */
function sampledOne(mask: Uint8Array, side: number, across: number, down: number, isRepeated: boolean): number {
  if (isRepeated) [across, down] = [mirrored(across), mirrored(down)];
  const x = Math.max(0, Math.min(side - 1, across * side - 0.5)), y = Math.max(0, Math.min(side - 1, down * side - 0.5));
  const left = Math.floor(x), top = Math.floor(y), right = left < side - 1 ? 1 : 0, below = top < side - 1 ? side : 0;
  const at = top * side + left, u = x - left, v = y - top;
  const upper = mask[at]! + (mask[at + right]! - mask[at]!) * u;
  const lower = mask[at + below]! + (mask[at + below + right]! - mask[at + below]!) * u;
  return upper + (lower - upper) * v;
}
const mirrored = (value: number) => 1 - Math.abs(value - 2 * Math.floor(value / 2) - 1);

/** Light and shadow with its sheet, at the softness that was chosen. A worker can take it. */
export interface DrawnLight {
  readonly light: LightAndShadow;
  readonly mask: Uint8Array<ArrayBuffer>;
  readonly side: number;
  /** One, or three when light of each color is covered differently. */
  readonly channels: number;
}
export const drawnLight = (light: LightAndShadow, sheet: ShadeSheet): DrawnLight => ({ light, mask: softened(sheet, light.softness), side: sheet.side, channels: sheet.isColored ? 3 : 1 });

const STEPS = 4096;

/**
 * Lays light and shadow over rows of a finished picture, `top` rows down in it. What is see-through stays as it is.
 * Soft edges get a little noise, less than anyone can see, so that they have no steps.
 */
export function shadeRows(rgba: Uint8ClampedArray, picture: CanvasSize, top: number, { light, mask, side, channels }: DrawnLight, moved = UNMOVED): void {
  const [a, b, c, d, e, f] = onSheet(light, picture, moved);
  const [partX, partY] = moved.parted ? [moved.parted.x / SHEET_UNITS, moved.parted.y / SHEET_UNITS] : [0, 0];
  const colors = shadeColors(moved.glow === undefined ? light : { ...light, brightness: brightnessOf(light) * moved.glow });
  const [reds, greens, blues] = [0, 1, 2].map((channel) => Float32Array.from({ length: STEPS + 1 }, (_, i) => brightnessAt(colors, channel, i / STEPS))) as [Float32Array, Float32Array, Float32Array];
  const isRepeated = repeats(light.kind), { width, height } = picture;
  const isColored = channels > 1, isPlain = !isColored && !moved.parted;
  const stepAt = (channel: number, x: number, y: number) => {
    const covered = sampled(mask, side, channels, channel, x, y, isRepeated);
    return Math.round(((moved.parted ? (covered + sampled(mask, side, channels, channel, x + partX, y + partY, isRepeated)) / 2 : covered) * STEPS) / 255);
  };
  for (let i = 0, y = top; i < rgba.length; y++) {
    const down = (y + 0.5) / height;
    for (let x = 0; x < width; x++, i += 4) {
      if (rgba[i + 3] === 0) continue;
      const across = (x + 0.5) / width;
      const atX = a * across + c * down + e, atY = b * across + d * down + f;
      let step = isPlain ? Math.round((sampledOne(mask, side, atX, atY, isRepeated) * STEPS) / 255) : stepAt(0, atX, atY);
      const noise = grain(x, y);
      for (let channel = 0; channel < 3; channel++) {
        if (isColored && channel > 0) step = stepAt(channel, atX, atY);
        const bright = (channel === 0 ? reds : channel === 1 ? greens : blues)[step]!, value = rgba[i + channel]!;
        rgba[i + channel] = Math.floor((bright <= 1 ? value * bright : 255 - (255 - value) * (2 - bright)) + noise);
      }
    }
  }
}

/** From 0 to nearly 1, evenly spread among neighbors. */
function grain(x: number, y: number): number {
  const one = 0.06711056 * (x + 0.5) + 0.00583715 * (y + 0.5), two = 52.9829189 * (one - Math.floor(one));
  return (two - Math.floor(two)) * 0.998 + 0.001;
}

/** The same over a finished small picture. */
export function shadeCanvas(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, drawn: DrawnLight, moved = UNMOVED): void {
  const { width, height } = context.canvas;
  const image = context.getImageData(0, 0, width, height);
  shadeRows(image.data, { width, height }, 0, drawn, moved);
  context.putImageData(image, 0, 0);
}

export const isShadeKind = (value: unknown): value is ShadeKind => typeof value === "string" && Object.hasOwn(shadeNames, value);
export const isCorner = (value: unknown): value is Corner => typeof value === "string" && Object.hasOwn(corners, value);
