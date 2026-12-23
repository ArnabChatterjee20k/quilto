/** Straight (not premultiplied) sRGB and alpha, each 0 to 1, the same as Collage.background. */
export type Color = readonly [red: number, green: number, blue: number, alpha: number];

/*
 * Lengths are in canvas pixels. x and y are fractions of the canvas, from its top left corner.
 * grain and blur go from 0 (none) to 1 (strongest).
 *
 * Blur 1 is a Gaussian with a standard deviation of a tenth of the canvas's short side. It blurs
 * the finished picture, already drawn over its color, as if the canvas's edge pixels went on outside.
 * It averages premultiplied linear light, not sRGB as CSS filters do: that would leave a dark line
 * between bright colors, and dim small lights.
 *
 * Grain is grey Gaussian noise with a mean of 0 and a standard deviation of 0.1 * grain. Every canvas
 * pixel has one value, which depends only on its column and row. It is added to the straight sRGB
 * red, green and blue of the finished background, clamped to 0 to 1; alpha stays as it is. At any
 * other scale it looks like the canvas resized: enlarged, a speck covers scale * scale pixels, and
 * shrunk, specks average out, which leaves scale times the deviation.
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

/**
 * A square tiling, turned by angle around the canvas center, with the middle of tile (0, 0) there.
 * For canvas point p, with (x, y) = p - center:
 *
 *     u = (x * cos(angle) + y * sin(angle)) / spacing    column = floor(u + 0.5)
 *     v = (y * cos(angle) - x * sin(angle)) / spacing    row = floor(v + 0.5)
 *
 * The shape sits in the middle of its tile. With du = u - column and dv = v - row, it covers p when
 *
 *     dots:   hypot(du, dv) <= size / 2
 *     lines:  abs(dv) <= size / 2
 *     checks: max(abs(du), abs(dv)) <= size / 2, and column + row is even
 *
 * shapeColor is drawn over color, with edges smoothed over one screen or export pixel. Where shapes
 * touch there is no edge, so no seam shows.
 */
export interface PatternBackground {
  readonly kind: "pattern";
  /** At size 1, dots touch, lines fill everything and checks make a chessboard. */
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
  /**
   * cover and contain keep the image's shape and center it. tile repeats it, upright, from the
   * canvas's top left corner, at one canvas pixel per image pixel. An image whose longer side is over
   * half the canvas's short side is shrunk to that, so a large photo repeats too.
   */
  readonly fit: "cover" | "contain" | "tile";
  readonly blur: number;
  /** Shows around and through the image, and alone when the image is missing. */
  readonly color: Color;
  readonly grain: number;
}

/** One of the collage's photos, covering the canvas and centered. */
export interface PhotoBackground {
  readonly kind: "photo";
  readonly photoId: string;
  readonly blur: number;
  /** Shows through the photo's transparent parts, and alone when the photo is missing. */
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
