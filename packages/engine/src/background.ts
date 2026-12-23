/** Straight (not premultiplied) sRGB and alpha, each 0 to 1, the same as Collage.background. */
export type Color = readonly [red: number, green: number, blue: number, alpha: number];

/*
 * Lengths are in canvas pixels. x and y are fractions of the canvas, from its top left corner.
 * grain and blur go from 0 (none) to 1 (strongest): grain 1 is noise with a standard deviation
 * of 0.1 in sRGB, and blur 1 is a Gaussian with a standard deviation of a tenth of the canvas's short side.
 */

export interface SolidBackground {
  readonly kind: "solid";
  readonly color: Color;
  readonly grain: number;
}

export interface ColorStop {
  /** 0 is the start of the gradient, 1 its end. */
  readonly position: number;
  readonly color: Color;
}

export interface LinearGradientBackground {
  readonly kind: "linear-gradient";
  /** Degrees clockwise from pointing up, as in CSS: 90 runs left to right, 180 top to bottom. */
  readonly angle: number;
  /** In ascending position. */
  readonly stops: readonly ColorStop[];
  readonly grain: number;
}

export interface RadialGradientBackground {
  readonly kind: "radial-gradient";
  readonly x: number;
  readonly y: number;
  /** 1 reaches the corner farthest from the center. */
  readonly radius: number;
  /** In ascending position. */
  readonly stops: readonly ColorStop[];
  readonly grain: number;
}

export interface MeshPoint {
  /** May lie a little outside the canvas. */
  readonly x: number;
  readonly y: number;
  readonly color: Color;
}

/** Colored points that melt into each other; meshColorAt defines how. */
export interface MeshBackground {
  readonly kind: "mesh";
  readonly points: readonly MeshPoint[];
  readonly grain: number;
}

/** A square tiling, turned by angle around the canvas center. */
export interface PatternBackground {
  readonly kind: "pattern";
  /** Dots and lines sit in every tile, checks in every second one, like a chessboard. */
  readonly shape: "dots" | "lines" | "checks";
  /** The side of one tile. */
  readonly spacing: number;
  /** Dot diameter, line thickness or check side, as a share of spacing from 0 to 1. */
  readonly size: number;
  /** Degrees clockwise. Lines run left to right at 0. */
  readonly angle: number;
  readonly shapeColor: Color;
  readonly color: Color;
  readonly grain: number;
}

export interface ImageBackground {
  readonly kind: "image";
  readonly imageId: string;
  readonly fit: "cover" | "contain" | "tile";
  readonly blur: number;
  /** Shows around and through the image, and alone when the image is missing. */
  readonly color: Color;
  readonly grain: number;
}

/** One of the collage's photos, covering the canvas. */
export interface PhotoBackground {
  readonly kind: "photo";
  readonly photoId: string;
  readonly blur: number;
  /** Shows alone when the photo is missing. */
  readonly color: Color;
  readonly grain: number;
}

export interface TransparentBackground {
  readonly kind: "transparent";
}

export type GradientBackground = LinearGradientBackground | RadialGradientBackground;

export type Background =
  | SolidBackground
  | GradientBackground
  | MeshBackground
  | PatternBackground
  | ImageBackground
  | PhotoBackground
  | TransparentBackground;

/** What parseBackground accepts. A shader can size its uniform arrays from meshPoints. */
export const backgroundLimits = {
  textLength: 65_536,
  idLength: 256,
  colorStops: 16,
  meshPoints: 8,
  /** How far outside the canvas a mesh point may lie, as a fraction of the canvas. */
  meshOverhang: 0.5,
  minSpacing: 2,
  maxSpacing: 10_000,
  minRadius: 0.01,
  maxRadius: 4,
} as const;
