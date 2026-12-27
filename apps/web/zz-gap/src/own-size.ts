import type { CanvasSize } from "@quilto/engine";
import type { Units } from "./written-number.ts";

export type SizeUnit = "px" | "cm" | "in";

/** A canvas size that the person typed. In pixels it is the saved file, in cm and inches the sheet it is printed on. */
export interface OwnSize {
  readonly width: number;
  readonly height: number;
  readonly unit: SizeUnit;
}

/** How large a saved picture gets: a square of the longest side in pixels. */
export const MOST_PIXELS = 100_000_000;
/** Enough to look sharp in the hand. */
export const PRINT_DPI = 300;
export const CM_PER_INCH = 2.54;

/** How people write them, and how many cm one is. */
const lengths: Readonly<Record<string, number>> = {
  cm: 1, mm: 0.1, in: CM_PER_INCH, inch: CM_PER_INCH, inches: CM_PER_INCH, '"': CM_PER_INCH, ft: 12 * CM_PER_INCH, foot: 12 * CM_PER_INCH, feet: 12 * CM_PER_INCH, "'": 12 * CM_PER_INCH,
};

/** What can be typed in a field that counts in this unit. How long a pixel is depends on the print. */
export function unitsFor(unit: SizeUnit): Units {
  if (unit === "px") return { px: 1 };
  return Object.fromEntries(Object.entries(lengths).map(([name, cm]) => [name, cm / lengths[unit]!]));
}
/** The longer side is at most this many times the shorter one. */
export const NARROWEST_SHAPE = 4;

/** `steps` is how many steps there are from one whole number to the next. */
export const sideLimits: Readonly<Record<SizeUnit, { readonly min: number; readonly max: number; readonly steps: number }>> = {
  px: { min: 100, max: Math.sqrt(MOST_PIXELS), steps: 1 },
  cm: { min: 2, max: 300, steps: 100 },
  in: { min: 1, max: 118, steps: 100 },
};

/** The canvas is what "Full quality" saves. A sheet that would get too many pixels has fewer for each inch. */
export function ownCanvas({ width, height, unit }: OwnSize): CanvasSize {
  if (unit === "px") return { width, height };
  const [across, down] = [width, height].map((side) => (unit === "cm" ? side / CM_PER_INCH : side)) as [number, number];
  const dpi = Math.min(PRINT_DPI, Math.floor(Math.sqrt(MOST_PIXELS / (across * down))));
  return { width: Math.round(across * dpi), height: Math.round(down * dpi) };
}

/** The size with this side as near to `value` as the limits allow. The other side follows only when the shape would get too narrow. */
export function withSide(size: OwnSize, side: "width" | "height", value: number): OwnSize {
  const { min, max, steps } = sideLimits[size.unit];
  // In whole steps, because 8.8 / 4 * 100 is a little more than 220 for a computer.
  const between = (least: number, value: number, most: number) => Math.min(most, max * steps, Math.max(least, min * steps, Math.round(value * steps)));
  const typed = between(0, value, Infinity);
  const other = side === "width" ? "height" : "width";
  const followed = between(Math.ceil(typed / NARROWEST_SHAPE), size[other], typed * NARROWEST_SHAPE);
  return { ...size, [side]: typed / steps, [other]: followed / steps };
}

export function turned({ width, height, unit }: OwnSize): OwnSize {
  return { width: height, height: width, unit };
}

/** A canvas in another unit, 300 pixels to an inch unless it is for a `sheet` in cm. For reading: it can be outside the unit's limits. */
export function inUnit(canvas: CanvasSize, sheet: CanvasSize | undefined, unit: SizeUnit): OwnSize {
  const { steps } = sideLimits[unit];
  const inCm = (pixels: number) => (pixels / PRINT_DPI) * CM_PER_INCH;
  const [width, height] = unit === "px" ? [canvas.width, canvas.height]
    : [sheet?.width ?? inCm(canvas.width), sheet?.height ?? inCm(canvas.height)].map((side) => (unit === "in" ? side / CM_PER_INCH : side)) as [number, number];
  return { width: Math.round(width * steps) / steps, height: Math.round(height * steps) / steps, unit };
}
