import { frameMaterial, photoStyleLimits, widestFrame } from "@quilto/engine";
import type { Background, Color, PhotoFrame, PhotoShadow, PhotoStyle, Placements } from "@quilto/engine";
import { colorOf } from "./background-choices.ts";

export type FrameChoice = "none" | PhotoFrame["kind"];

/** Lengths are in thousandths of the canvas width, as in `CollageChoices`. White paper gets it on a light background. */
const SOFT: PhotoShadow = { strength: 0.35, softness: 26, distance: 7 };

const widest = 40;
export const startingWidths: Readonly<Record<PhotoFrame["kind"], number>> = { border: 5, print: 9, paper: 8, double: 9, framed: 22, film: 26, stamp: 15, tape: 13, torn: 14 };
const WHITE = colorOf("#ffffff"), INK = colorOf("#1b1b1c"), TAPE = colorOf("#e6d3a1"), GOLD = colorOf("#d6b271");

/** The frames of white paper. It only shows on a light background when there is a shadow. */
const isPaper = (kind: PhotoFrame["kind"]) => ["print", "paper", "stamp", "tape", "torn"].includes(kind);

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
  const before = earlier?.kind === choice && "color" in earlier ? earlier.color : undefined;
  const frame = ((): PhotoFrame => {
    switch (choice) {
      case "tape": return { kind: choice, width, color: before ?? TAPE };
      case "framed": return { kind: choice, width, color: before ?? (lightnessOf(background) < 0.3 ? GOLD : INK) }; // Its white mat shows on every other color.
      case "border":
      case "double": return { kind: choice, width, color: before && Math.abs(lightness(before) - lightnessOf(background)) > 0.15 ? before : isOnLight ? INK : WHITE };
      default: return { kind: choice, width };
    }
  })();
  const brought = !shadow && isPaper(choice) && isOnLight ? { ...SOFT } : undefined;
  if (brought) broughtShadows.add(brought);
  const falling = shadow ?? brought;
  return { ...(falling && { shadow: falling }), frame };
}

/** The edge along a shape grows with the frame. */
export function widened(frame: PhotoFrame, width: number): PhotoFrame {
  if (frame.kind !== "border" || frame.edge === undefined || frame.width === 0) return { ...frame, width };
  const edge = Math.min(photoStyleLimits.maxFrameWidth, (frame.edge * width) / frame.width), even = Math.round(edge * 1000) / 1000;
  return { ...frame, width, edge: Math.abs(edge - even) < 1e-9 ? even : edge }; // So that back at its usual width, it is the usual one.
}

/** Where the width slider ends: a wider frame would not change any photo. */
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

/** What is next to the background. */
export const seenColorOf = (frame: PhotoFrame): Color => ("color" in frame && frame.kind !== "tape" ? frame.color : isPaper(frame.kind) ? WHITE : frameMaterial(frame).color);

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
    case "solid": return [background.color];
    case "pattern": return [background.color, background.shapeColor];
    case "linear-gradient":
    case "radial-gradient": return background.stops.map(({ color }) => color);
    case "mesh": return background.points.map(({ color }) => color);
    case "glow": return [background.color, background.first, background.second];
    case "transparent": return [WHITE]; // Most often it ends up on a white page.
    default: return [];
  }
}
