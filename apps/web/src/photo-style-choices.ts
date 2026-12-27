import { frameMaterial, photoStyleLimits, widestBorder, widestFrame } from "@quilto/engine";
import type { Background, Color, Outline, PhotoFrame, PhotoShadow, PhotoStyle, Placements } from "@quilto/engine";
import { colorOf } from "./background-choices.ts";

export type FrameChoice = "none" | PhotoFrame["kind"];

/** Lengths are in thousandths of the canvas width, as in `CollageChoices`. White paper gets it on a light background. */
const SOFT: PhotoShadow = { strength: 0.35, softness: 26, distance: 7 };

const widest = 40;
export const startingWidths: Readonly<Record<PhotoFrame["kind"], number>> = { border: 5, print: 9, paper: 8, double: 9, framed: 22, film: 26, stamp: 15, tape: 13, magnet: 12, torn: 14 };
const WHITE = colorOf("#ffffff"), INK = colorOf("#1b1b1c"), TAPE = colorOf("#e6d3a1"), GOLD = colorOf("#d6b271");

/** The frames of white paper. It only shows on a light background when there is a shadow. */
const isPaper = (kind: PhotoFrame["kind"]) => ["print", "paper", "stamp", "tape", "torn", "magnet"].includes(kind);

/** Of the shadow, in percent. */
export const shadowStrength = ({ shadow }: PhotoStyle): number => Math.round((shadow?.strength ?? 0) * 100);

/** A stronger shadow is also softer and falls farther. One of a preset keeps its own softness and distance. `strength` is up to 1, and with 0 there is none. */
export function withStrength({ shadow, frame }: PhotoStyle, strength: number): PhotoStyle {
  const usual = usualShadow(strength);
  const isOwn = shadow && (Math.abs(shadow.softness - usualShadow(shadow.strength).softness) > 0.01 || Math.abs(shadow.distance - usualShadow(shadow.strength).distance) > 0.01);
  return { ...(strength > 0 && { shadow: isOwn ? { ...shadow, strength } : usual }), ...(frame && { frame }) };
}

function usualShadow(strength: number): PhotoShadow {
  return { strength, softness: 26 + (strength - SOFT.strength) * 32, distance: 7 + (strength - SOFT.strength) * 20 };
}

/** Shadows that came with a frame and go with it. Undo and redo bring back the same objects, so a chosen one is never among them. */
const broughtShadows = new WeakSet<PhotoShadow>();

export function withoutFrame({ shadow }: PhotoStyle): PhotoStyle {
  return shadow && !broughtShadows.has(shadow) ? { shadow } : {};
}

/**
 * `earlier` is the frame of this kind that was there last. It comes back with its width, and one with a color also with
 * that, if it still shows on the background. A new one shows at once: lines are dark on a light background, and
 * white paper gets a soft shadow there if there is none.
 */
export function withFrame(style: PhotoStyle, choice: FrameChoice, background: Background, earlier?: PhotoFrame): PhotoStyle {
  const { shadow } = withoutFrame(style);
  if (choice === "none") return { ...(shadow && { shadow }) };
  const isOnLight = lightnessOf(background) > 0.8;
  const width = earlier?.kind === choice ? earlier.width : startingWidths[choice];
  const { most = undefined, edge = undefined } = earlier?.kind === "border" ? earlier : {};
  const before = earlier?.kind === choice && "color" in earlier ? earlier.color : undefined;
  const frame = ((): PhotoFrame => {
    switch (choice) {
      case "tape": return { kind: choice, width, color: before ?? TAPE };
      case "magnet": return { kind: choice, width, ...(before && { color: before }) }; // In several colors until one is chosen.
      case "framed": return { kind: choice, width, color: before ?? (lightnessOf(background) < 0.3 ? GOLD : INK) }; // Its white mat shows on every other color.
      case "border":
      case "double": {
        const color = before && Math.abs(lightness(before) - lightnessOf(background)) > 0.15 ? before : isOnLight ? INK : WHITE;
        return choice === "border" ? { kind: choice, width, color, ...(edge !== undefined && { edge }), ...(most !== undefined && { most }) } : { kind: choice, width, color };
      }
      default: return { kind: choice, width };
    }
  })();
  const brought = !shadow && isPaper(choice) && isOnLight ? { ...SOFT } : undefined;
  if (brought) broughtShadows.add(brought);
  const falling = shadow ?? brought;
  return { ...(falling && { shadow: falling }), frame };
}

/** The numbers of the Border slider. */
export interface FrameScale {
  readonly most: number;
  /** For a frame as it is drawn around a middle-sized photo. 0 for none. */
  numberOf(frame: PhotoFrame | undefined): number;
  withNumber(frame: PhotoFrame, number: number): PhotoFrame;
}

/** At its end, this much of the short side of a middle-sized photo is border on each side. */
const WIDEST_BORDER = 0.12;
/** As `most`, so much that a border is as wide on small photos as on large ones. */
const AS_ON_LARGE_ONES = 0.5;
/** The slider ends here or later, so that it has enough steps. With many small photos, the steps are thinner. */
const FEWEST = 24;

/** A border can get so wide that it looks thick with any number of photos. The other frames end where they stop to change. */
export function frameScaleFor(kind: PhotoFrame["kind"], placements: Placements, canvasWidth: number, outline: Outline): FrameScale {
  const rounded = (number: number) => Math.round(number * 2) / 2;
  if (kind !== "border") {
    const most = widestUsefulFrame(kind, placements, canvasWidth);
    return { most, numberOf: (frame) => rounded(Math.min(frame?.width ?? 0, most)), withNumber: (frame, width) => ({ ...frame, width }) };
  }
  const sides = Array.from({ length: placements.length >> 2 }, (_, i) => {
    const [width, height] = [placements[i * 4 + 2]!, placements[i * 4 + 3]!];
    return { short: (Math.min(width, height) / canvasWidth) * 1000, widest: (widestBorder(width, height, outline) / canvasWidth) * 1000 };
  });
  const smallest = sides.reduce((least, { short }) => Math.min(least, short), Infinity);
  const usualMost = widestFrame("border", 1, 1);
  /** In thousandths of the canvas width, around a middle-sized photo. */
  const drawn = (length: number, most: number) => Float64Array.from(sides, ({ short, widest }) => Math.min(length, short * most, widest)).sort()[sides.length >> 1] ?? length;
  const end = sides.length > 0 ? drawn(Infinity, WIDEST_BORDER) : 0;
  const perThousandth = end > 0 && end < FEWEST ? FEWEST / end : 1;
  const most = Math.max(FEWEST, Math.floor(end * 2) / 2);
  const isThin = (length: number) => length <= smallest * usualMost;
  const mostOf = (frame: PhotoFrame) => (frame.kind === "border" ? frame.most : undefined) ?? usualMost;
  return {
    most,
    numberOf: (frame) => (frame?.width ? Math.max(0.5, Math.min(most, rounded(drawn(frame.width, mostOf(frame)) * perThousandth))) : 0),
    withNumber(frame, number) {
      if (frame.kind !== "border") return frame;
      const { kind, width, color } = frame;
      const length = number / perThousandth;
      const times = length / (drawn(width, mostOf(frame)) || width);
      // The edge along a shape grows with it.
      const edge = frame.edge === undefined || width === 0 ? undefined : Math.min(photoStyleLimits.maxFrameWidth, frame.edge * times);
      const rest = { color, ...(edge !== undefined && { edge }) };
      // One that is thinner on small photos gets wider and thinner on all of them alike, so that nothing jumps.
      if (width > 0 && mostOf(frame) < AS_ON_LARGE_ONES && !isThin(width)) return { kind, width: width * times, ...rest, most: Math.min(AS_ON_LARGE_ONES, mostOf(frame) * times) };
      return { kind, width: length, ...rest, ...(!isThin(length) && { most: AS_ON_LARGE_ONES }) };
    },
  };
}

/** Where the width of a frame stops to change anything. A border with `most` gets wider. */
export function widestUsefulFrame(kind: PhotoFrame["kind"], placements: Placements, canvasWidth: number): number {
  let most = 0;
  for (let i = 0; i + 3 < placements.length; i += 4) most = Math.max(most, widestFrame(kind, placements[i + 2]!, placements[i + 3]!));
  return Math.max(1, Math.min(widest, Math.ceil((most / canvasWidth) * 2000) / 2));
}

/** A shadow is black, so it hardly shows on these. */
export function hidesShadows(background: Background): boolean {
  return lightnessOf(background) < 0.12;
}

/** A frame without a shadow is only seen by its color. On a pattern, a gradient or several colors it always shows somewhere, unless all of them are like it. */
export function isLostOn(background: Background, { shadow, frame }: PhotoStyle): boolean {
  if (shadow || !frame) return false;
  const color = seenColorOf(frame);
  const isAlike = (other: Color) => Math.hypot(...color.map((part, i) => part - other[i]!)) < 0.15;
  const colors = colorsOf(background);
  return colors.length > 0 && colors.every(isAlike) && (frame.kind !== "framed" || isAlike(WHITE));
}

/** Also a magnet, before one color is chosen for all. */
export const hasColor = (frame: PhotoFrame): frame is Extract<PhotoFrame, { readonly color?: unknown }> => "color" in frame || frame.kind === "magnet";

/** What is next to the background. */
export const seenColorOf = (frame: PhotoFrame): Color => ("color" in frame && frame.kind !== "tape" && frame.kind !== "magnet" ? frame.color : isPaper(frame.kind) ? WHITE : frameMaterial(frame).color);

/** From 0 (black) to 1 (white), as the eye sees it at a glance. */
export function lightness([red, green, blue]: Color): number {
  return Math.sqrt(0.2126 * red ** 2 + 0.7152 * green ** 2 + 0.0722 * blue ** 2);
}

/** 0.5 for pictures, which can be anything. */
function lightnessOf(background: Background): number {
  const colors = colorsOf(background);
  return colors.length === 0 ? 0.5 : colors.reduce((sum, color) => sum + lightness(color), 0) / colors.length;
}

/** None for pictures. */
function colorsOf(background: Background): readonly Color[] {
  switch (background.kind) {
    case "solid":
    case "surface": return [background.color];
    case "pattern": return [background.color, background.shapeColor];
    case "linear-gradient":
    case "radial-gradient": return background.stops.map(({ color }) => color);
    case "mesh": return background.points.map(({ color }) => color);
    case "glow": return [background.color, background.first, background.second];
    case "transparent": return [WHITE]; // Most often it ends up on a white page.
    default: return [];
  }
}
