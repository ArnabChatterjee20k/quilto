import type { Background, Color } from "./background.ts";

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

export type Layout = GridLayout;

/** Every length is in canvas pixels. */
export interface Collage {
  readonly canvas: CanvasSize;
  readonly layout: Layout;
  readonly margin: number;
  readonly gap: number;
  readonly cornerRadius: number;
  /** A plain color is short for a solid background without grain. */
  readonly background: Background | Color;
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
