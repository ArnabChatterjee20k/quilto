import { widestFrame } from "@quilto/engine";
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
const startingWidths: Readonly<Record<PhotoFrame["kind"], number>> = { border: 5, print: 9, paper: 8 };
const WHITE = colorOf("#ffffff"), INK = colorOf("#1b1b1c");

/** A preset can have a shadow in between. The nearest choice is marked then. */
export function shadowChoiceOf({ shadow }: PhotoStyle): ShadowChoice {
  if (!shadow) return "none";
  return shadow.strength < (shadows.soft.strength + shadows.strong.strength) / 2 ? "soft" : "strong";
}

export function withShadow({ frame }: PhotoStyle, choice: ShadowChoice): PhotoStyle {
  return { ...(choice !== "none" && { shadow: shadows[choice] }), ...(frame && { frame }) };
}

/**
 * `earlier` is the frame of this kind that was there last. It comes back with its width, and a border also with its
 * color if that still shows on the background. A new one shows at once: a border is dark on a light background, and
 * white paper gets a soft shadow there if there is none.
 */
export function withFrame({ shadow }: PhotoStyle, choice: FrameChoice, background: Background, earlier?: PhotoFrame): PhotoStyle {
  if (choice === "none") return { ...(shadow && { shadow }) };
  const isOnLight = lightnessOf(background) > 0.8;
  const width = earlier?.kind === choice ? earlier.width : startingWidths[choice];
  const showsStill = earlier?.kind === "border" && Math.abs(lightness(earlier.color) - lightnessOf(background)) > 0.15;
  const frame: PhotoFrame = choice === "border" ? { kind: choice, width, color: showsStill ? earlier.color : isOnLight ? INK : WHITE } : { kind: choice, width };
  const falling = shadow ?? (choice !== "border" && isOnLight ? shadows.soft : undefined);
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

/** From 0 (black) to 1 (white), as the eye sees it at a glance. */
function lightness([red, green, blue]: Color): number {
  return Math.sqrt(0.2126 * red ** 2 + 0.7152 * green ** 2 + 0.0722 * blue ** 2);
}

/** 0.5 for pictures, which can be anything. */
function lightnessOf(background: Background): number {
  const mean = (colors: readonly Color[]) => colors.reduce((sum, color) => sum + lightness(color), 0) / colors.length;
  switch (background.kind) {
    case "solid": return lightness(background.color);
    case "pattern": return mean([background.color, background.shapeColor]);
    case "linear-gradient":
    case "radial-gradient": return mean(background.stops.map(({ color }) => color));
    case "mesh": return mean(background.points.map(({ color }) => color));
    case "transparent": return 1; // Most often it ends up on a white page.
    default: return 0.5;
  }
}

/** For next to the section's title, where there is room for one short line. Photos in a shape have its name in place of corners. */
export function styleInWords(corners: number | string, photoStyle: PhotoStyle): string {
  const [shadow, frame] = [shadowChoiceOf(photoStyle), photoStyle.frame?.kind];
  const words = [
    ...(corners !== 0 || (shadow === "none" && !frame) ? [typeof corners === "number" ? `corners ${corners}` : corners] : []),
    ...(shadow === "none" ? [] : [frame ? "shadow" : `${shadow} shadow`]),
    ...(frame ? [frame] : []),
  ].join(" · ");
  return words[0]!.toUpperCase() + words.slice(1);
}
