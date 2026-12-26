import { frameMaterial, widestFrame } from "@quilto/engine";
import type { Background, Color, PhotoFrame, PhotoShadow, PhotoStyle, Placements } from "@quilto/engine";
import { colorOf } from "./background-choices.ts";

export type ShadowChoice = "none" | "soft" | "strong";
export type FrameChoice = "none" | PhotoFrame["kind"];

/** Lengths are in thousandths of the canvas width, as in `CollageChoices`. */
export const shadows: Readonly<Record<Exclude<ShadowChoice, "none">, PhotoShadow>> = {
  soft: { strength: 0.35, softness: 26, distance: 7 },
  strong: { strength: 0.6, softness: 34, distance: 12 },
};

const widest = 40;
export const startingWidths: Readonly<Record<PhotoFrame["kind"], number>> = { border: 5, print: 9, paper: 8, double: 9, framed: 22, film: 26, stamp: 15, tape: 13, magnet: 12, torn: 14 };
const WHITE = colorOf("#ffffff"), INK = colorOf("#1b1b1c"), TAPE = colorOf("#e6d3a1"), GOLD = colorOf("#d6b271");

/** The frames of white paper. It only shows on a light background when there is a shadow. */
const isPaper = (kind: PhotoFrame["kind"]) => ["print", "paper", "stamp", "tape", "torn", "magnet"].includes(kind);

/** A preset can have a shadow in between. The nearest choice is marked then. */
export function shadowChoiceOf({ shadow }: PhotoStyle): ShadowChoice {
  if (!shadow) return "none";
  return shadow.strength < (shadows.soft.strength + shadows.strong.strength) / 2 ? "soft" : "strong";
}

export function withShadow({ frame }: PhotoStyle, choice: ShadowChoice): PhotoStyle {
  return { ...(choice !== "none" && { shadow: shadows[choice] }), ...(frame && { frame }) };
}

/**
 * `earlier` is the frame of this kind that was there last. It comes back with its width, and one with a color also with
 * that, if it still shows on the background. A new one shows at once: lines are dark on a light background, and
 * white paper gets a soft shadow there if there is none.
 */
export function withFrame({ shadow }: PhotoStyle, choice: FrameChoice, background: Background, earlier?: PhotoFrame): PhotoStyle {
  if (choice === "none") return { ...(shadow && { shadow }) };
  const isOnLight = lightnessOf(background) > 0.8;
  const width = earlier?.kind === choice ? earlier.width : startingWidths[choice];
  const before = earlier?.kind === choice && "color" in earlier ? earlier.color : undefined;
  const frame = ((): PhotoFrame => {
    switch (choice) {
      case "tape": return { kind: choice, width, color: before ?? TAPE };
      case "magnet": return { kind: choice, width, ...(before && { color: before }) }; // In several colors until one is chosen.
      case "framed": return { kind: choice, width, color: before ?? (lightnessOf(background) < 0.3 ? GOLD : INK) }; // Its white mat shows on every other color.
      case "border":
      case "double": return { kind: choice, width, color: before && Math.abs(lightness(before) - lightnessOf(background)) > 0.15 ? before : isOnLight ? INK : WHITE };
      default: return { kind: choice, width };
    }
  })();
  const falling = shadow ?? (isPaper(choice) && isOnLight ? shadows.soft : undefined);
  return { ...(falling && { shadow: falling }), frame };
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
export const seenColorOf = (frame: PhotoFrame): Color => ("color" in frame && frame.kind !== "tape" && frame.kind !== "magnet" ? frame.color : isPaper(frame.kind) ? WHITE : frameMaterial(frame).color);

/** From 0 (black) to 1 (white), as the eye sees it at a glance. */
function lightness([red, green, blue]: Color): number {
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
    case "transparent": return [WHITE]; // Most often it ends up on a white page.
    default: return [];
  }
}

/** For next to the section's title, where there is room for one short line. Photos in a shape have its name in place of corners. */
export function styleInWords(corners: number | string, photoStyle: PhotoStyle): string {
  const [shadow, frame] = [shadowChoiceOf(photoStyle), photoStyle.frame?.kind];
  const others = [...(shadow === "none" ? [] : [frame ? "shadow" : `${shadow} shadow`]), ...(frame ? [frame] : [])];
  const words = [
    ...(corners !== 0 || others.length === 0 ? [typeof corners === "string" ? corners : `${others.length === 0 ? "round corners" : "round"} ${corners}`] : []),
    ...others,
  ].join(" · ");
  return words[0]!.toUpperCase() + words.slice(1);
}
