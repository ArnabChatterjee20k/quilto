import type { CanvasSize, Collage, CollageText, PhotoAdjustments, PhotoCrop, Placements } from "@quilto/engine";

export interface PhotoToDraw {
  readonly file: File;
  /** The upright original's size, as it was when the photo was added. */
  readonly width: number;
  readonly height: number;
}

/** A collage and everything needed to draw it as a file, at any size. */
export interface Picture {
  readonly collage: Collage;
  /** `photos[i]` is drawn at `placements` index i, the bottom one first. */
  readonly photos: readonly PhotoToDraw[];
  readonly placements: Placements;
  /** Which part of each photo shows. Undefined for the usual part. */
  readonly crops: readonly (PhotoCrop | undefined)[];
  /** The file of a photo or image background. Without it, the background's color is drawn, as on screen. */
  readonly backgroundPhoto: PhotoToDraw | undefined;
  /** Clockwise degrees for each photo, in the freeform layout. */
  readonly angles: Float32Array | undefined;
  /** The own colors of each photo. Undefined for those of the collage. */
  readonly adjustments: readonly (PhotoAdjustments | undefined)[];
  readonly texts: readonly CollageText[];
}

export type PictureFormat = "png" | "jpeg";

/** What the person chose in the export dialog. */
export interface PictureChoices {
  readonly format: PictureFormat;
  /** Pixels of the file per canvas pixel. */
  readonly scale: number;
}

export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

/** What each choice in the export dialog gives, in pixels of the file per canvas pixel. */
export const pictureScales = {
  /** Half, but at least the 1080 pixels that social apps show, and never more than full quality. */
  "quick-share": ({ width, height }: CanvasSize) => Math.min(1, Math.max(0.5, 1080 / Math.min(width, height))),
  "full-quality": () => 1,
  "large-print": () => 2,
} satisfies Record<string, (canvas: CanvasSize) => number>;

export function pictureSize({ canvas }: Collage, scale: number): PictureSize {
  return { width: Math.max(1, Math.round(canvas.width * scale)), height: Math.max(1, Math.round(canvas.height * scale)) };
}

/** Print sizes keep their size on paper at every scale. Other pictures print larger when they have more pixels. */
export function pictureDpi(sizeName: string, scale: number): number {
  return sizeName.endsWith(" print") ? Math.round(300 * scale) : 300;
}
