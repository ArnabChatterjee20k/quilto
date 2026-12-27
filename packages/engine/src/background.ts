/** Straight (not premultiplied) sRGB and alpha, each 0 to 1. */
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

/** The first three were there from the start: an older Quilto knows no others. */
export const patternShapes = ["dots", "lines", "checks", "grid", "waves", "zigzag", "gingham", "hearts", "stars", "scales", "confetti", "linen", "paper", "lights", "paws", "lattice", "blossoms", "postmarks", "mirrors"] as const;
export type PatternShape = (typeof patternShapes)[number];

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
 *     grid:    abs(du) <= size / 2 or abs(dv) <= size / 2
 *     waves:   lines, moved down by 0.16 * sin(2 * PI * u)
 *     zigzag:  lines, moved down by 0.25 - abs(u - floor(u) - 0.5)
 *     gingham: half of shapeColor where abs(du) <= size / 2, and half more where abs(dv) <= size / 2
 *     hearts, stars: a heart or star that is size wide. Every second row is moved by half a tile
 *     scales:  rims of circles with a diameter of 1, each row half a tile below the one before and in front of it
 *     confetti: a dot or strip in each tile, up to size long, at another place, angle and strength in each
 *     lights:  soft round lights, up to size wide, at another place and strength in each tile
 *     paws:    paw prints that are size wide, turned a little to one side and the other. Every second row is moved by half a tile
 *     linen, paper: uneven threads, or soft clouds with a grain, size strong
 *
 * shapeColor is drawn over color, with edges smoothed over one screen or export pixel. Where shapes
 * touch there is no edge, so no seam shows.
 */
export interface PatternBackground {
  readonly kind: "pattern";
  /** At size 1, dots touch, lines fill everything and checks make a chessboard. */
  readonly shape: PatternShape;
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

/** Real things to lay photos on, with the usual color of each. */
export const surfaceColors = {
  oak: [0.820, 0.667, 0.482, 1],
  walnut: [0.380, 0.263, 0.188, 1],
  whitewashed: [0.906, 0.894, 0.871, 1],
  herringbone: [0.710, 0.541, 0.361, 1],
  marble: [0.914, 0.914, 0.910, 1],
  "black-marble": [0.169, 0.169, 0.180, 1],
  concrete: [0.659, 0.651, 0.643, 1],
  terrazzo: [0.933, 0.910, 0.871, 1],
  denim: [0.353, 0.424, 0.549, 1],
  canvas: [0.843, 0.800, 0.714, 1],
  velvet: [0.490, 0.125, 0.224, 1],
  satin: [0.757, 0.635, 0.576, 1],
  knit: [0.757, 0.710, 0.635, 1],
  linen: [0.831, 0.808, 0.769, 1],
  felt: [0.373, 0.467, 0.435, 1],
  tartan: [0.722, 0.153, 0.184, 1],
  notebook: [0.878, 0.867, 0.843, 1],
  kraft: [0.776, 0.624, 0.455, 1],
  mat: [0.216, 0.427, 0.349, 1],
  sand: [0.773, 0.682, 0.553, 1],
  grass: [0.388, 0.490, 0.200, 1],
} as const satisfies Readonly<Record<string, Color>>;
export type SurfaceName = keyof typeof surfaceColors;
export const surfaceNames = Object.keys(surfaceColors) as readonly SurfaceName[];

/** Where the paper right of its rings begins, and where the middle of the canvas is, in centimeters of the drawing across. */
export const notebookPaper = { left: 2.35, middle: 8 };

/** Wood, stone, cloth, paper or ground, as if it was photographed. The surface itself is part of the program, as patterns are, and so sharp at every size. */
export interface SurfaceBackground {
  readonly kind: "surface";
  readonly surface: SurfaceName;
  /** How long a centimeter of the real thing is. */
  readonly centimeter: number;
  /** Degrees clockwise around the canvas center. The light stays at the upper left. */
  readonly angle: number;
  /** What the usual color becomes. The rest of the surface changes along, except for what has a color of its own, such as the stones in terrazzo. Always opaque. */
  readonly color: Color;
  readonly grain: number;
}

/** In the order they are offered. They are saved in collages, so none is renamed. */
export const glowForms = ["tide", "halo", "flare", "ribbon", "eclipse", "lava", "beam", "horizon", "fold", "stage-light", "arch", "two-corners"] as const;
export type GlowForm = (typeof glowForms)[number];

/**
 * Two colors that glow out of a large calm area. glowShare in the renderer's shader defines each form, with lengths in short
 * sides of the canvas, so that it suits any canvas:
 *
 *     tide: a wave across the bottom       halo: a ring along the edges         flare: an arc around the lower right corner
 *     ribbon: an S from top to bottom      eclipse: light behind a dark disk    lava: fills the upper left corner
 *     beam: a slanted bar on the left      horizon: light behind a round edge   fold: fills the lower right side
 *     stage-light: a cone from the top     arch: a round gate                   two-corners: one color in each
 *
 * The colors mix in OKLab. Turned, a form is laid out on the smallest box around the canvas that is turned as far: at 90
 * degrees, that is the form on the canvas lying down.
 */
export interface GlowBackground {
  readonly kind: "glow";
  readonly form: GlowForm;
  /** Degrees clockwise. */
  readonly angle: number;
  /** The calm area. */
  readonly color: Color;
  readonly first: Color;
  readonly second: Color;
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
  | SurfaceBackground
  | GlowBackground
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
  minCentimeter: 1,
  maxCentimeter: 10_000,
  minRadius: 0.01,
  maxRadius: 4,
} as const;
