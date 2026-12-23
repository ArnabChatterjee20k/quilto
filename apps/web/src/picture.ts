import type { Collage, Placements } from "@quilto/engine";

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
  /** The file of a photo or image background. Without it, the background's color is drawn, as on screen. */
  readonly backgroundPhoto?: PhotoToDraw;
  /** Clockwise degrees for each photo, in the freeform layout. */
  readonly angles?: Float32Array;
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

export const pictureScales = [["Quick share", 0.5], ["Full quality", 1], ["Large print", 2]] as const;

export function pictureSize({ canvas }: Collage, scale: number): PictureSize {
  return { width: Math.max(1, Math.round(canvas.width * scale)), height: Math.max(1, Math.round(canvas.height * scale)) };
}
