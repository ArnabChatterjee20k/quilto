/** A photo in the collage. Width and height are upright pixels, after EXIF rotation. */
export interface Photo {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

/** The finished picture's size in pixels. */
export interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

export interface GridLayout {
  readonly kind: "grid";
  /** "auto" weighs how square the cells are against how far the last row stretches. */
  readonly columns: number | "auto";
}

/** Photos in a row share a height, and widths follow each photo's shape. */
export interface JustifiedLayout {
  readonly kind: "justified";
  /** "auto" weighs little cropping against equally tall rows. */
  readonly rows: number | "auto";
}

/** Columns of equal width, each filled with photos of different heights. */
export interface MasonryLayout {
  readonly kind: "masonry";
  /** "auto" picks the count that crops least. */
  readonly columns: number | "auto";
}

/** Large and small cells mixed. */
export interface MosaicLayout {
  readonly kind: "mosaic";
  /** A whole number. Another seed gives another arrangement; the same seed always gives the same one. */
  readonly seed: number;
}

export type Layout = GridLayout | JustifiedLayout | MasonryLayout | MosaicLayout;

/** Every length is in canvas pixels. */
export interface Collage {
  readonly canvas: CanvasSize;
  readonly layout: Layout;
  readonly margin: number;
  readonly gap: number;
  readonly cornerRadius: number;
  /** Straight (not premultiplied) RGBA, each 0 to 1. */
  readonly background: readonly [number, number, number, number];
}

/**
 * Where each photo goes, in photo order: x, y, width, height for photo i start at index i * 4.
 * Canvas pixels, origin at the top left. Photos fill their rectangle and are cropped around the center.
 */
export type Placements = Float32Array;

/** What part of the canvas is on screen: screen = canvas point * scale + offset, in CSS pixels. */
export interface View {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}
