import type { Color } from "./background.ts";

/** Made of drawings from a file of their own. */
export const drawnPatterns = ["graffiti", "stars", "doodles", "splashes", "strokes", "sparkles", "leaves", "hearts"] as const;
/** In the order in which they are offered. */
export const topPatterns = [...drawnPatterns, "halftone", "confetti", "dots", "lines", "grid", "waves", "zigzag", "checks"] as const;
export type DrawnPattern = (typeof drawnPatterns)[number];
export type TopPattern = (typeof topPatterns)[number];

/** A pattern that lies on any background, under the photos. What is uneven about it depends only on the place on the canvas, so nothing repeats. */
export interface PatternOnTop {
  readonly pattern: TopPattern;
  /** Opaque, as many as `colorCountOf`. */
  readonly colors: readonly Color[];
  /** From 0 to 1, how much it hides of the background. */
  readonly strength: number;
  /** Canvas pixels from one large drawing to the next. The simple patterns repeat a few times in that. */
  readonly spacing: number;
  /** Degrees clockwise, around the canvas's center. */
  readonly angle: number;
}

/** The same as somebody chooses it, for any size of canvas. */
export interface ChosenPattern {
  readonly pattern: TopPattern;
  /** "auto" follows the background. Else as many as `colorCountOf`, as "#rrggbb" in small letters. */
  readonly colors: "auto" | readonly string[];
  /** From 0 to 1. */
  readonly strength: number;
  /** Times the usual size. */
  readonly size: number;
  /** In degrees, clockwise. */
  readonly angle: number;
}

/**
 * What it is, the width at the start and at the end, and then points in pairs of x and y. Lengths are in hundredths of the drawing's side.
 * 0 is a line, 1 a line of paint that has run, 2 an area, and 3 an area that is taken out of the ones before it.
 */
export type PatternPart = readonly number[];
/** For each pattern its drawings, each made of parts. */
export type PatternDrawings = Readonly<Record<DrawnPattern, readonly (readonly PatternPart[])[]>>;

export const patternLimits = { minSpacing: 8, maxSpacing: 100_000 } as const;

const COLORFUL: ReadonlySet<TopPattern> = new Set(["graffiti", "splashes", "strokes", "confetti"]);
export const colorCountOf = (pattern: TopPattern) => (COLORFUL.has(pattern) ? 3 : 1);
