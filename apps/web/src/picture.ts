import type { CanvasSize, Collage, CollageSticker, CollageText, PhotoAdjustments, PhotoCrop, PhotoEffect, PhotoMatch, Placements, TextFont, Thumbnail } from "@quilto/engine";
import { wholeCanvas } from "@quilto/engine";
import type { SurfaceSheet } from "@quilto/renderer";
import type { CaptionSize } from "./collage-choices.ts";
import type { DrawnFrame } from "./collage-frame.ts";
import type { LightAndShadow } from "./light-and-shadow.ts";
import type { CaptionSide } from "./captions.ts";
import type { Area } from "./text-place.ts";
import type { Stop } from "./video-looks.ts";
import { CM_PER_INCH, MOST_PIXELS, PRINT_DPI } from "./own-size.ts";

export interface PhotoToDraw {
  readonly file: File;
  /** The copy that Quilto keeps of it, for when the file can't be read any more. */
  readonly kept?: File | undefined;
  /** The upright original's size, as it was when the photo was added. */
  readonly width: number;
  readonly height: number;
}

/** A collage and everything needed to draw it as a file, at any size. */
export interface Picture {
  readonly collage: Collage;
  /** A photo goes over to another page, whose picture has the same scale. */
  readonly isJoined?: boolean;
  /** Around the whole collage. Its place is in `collage.within`. */
  readonly frame?: DrawnFrame | undefined;
  /** Over everything else. */
  readonly light?: LightAndShadow | null | undefined;
  /** `photos[i]` is drawn at `placements` index i, the bottom one first. */
  readonly photos: readonly PhotoToDraw[];
  /** In the same order. A photo keeps the color of its magnet by its id, and in a video its dust. */
  readonly photoIds: readonly string[];
  readonly placements: Placements;
  /** What matters most in it, such as a face. Only for a video. */
  readonly focus?: Area;
  /** The photos that a video shows by themselves, the most important first. */
  readonly stops?: readonly Stop[];
  /** Which part of each photo shows. Undefined for the usual part. */
  readonly crops: readonly (PhotoCrop | undefined)[];
  /** The file of a photo or image background. Without it, the background's color is drawn, as on screen. */
  readonly backgroundPhoto: PhotoToDraw | undefined;
  /** The background's surface from the screen, when it has enough pixels for the file. */
  readonly surfaceSheet?: SurfaceSheet | undefined;
  /** Clockwise degrees for each photo, in the freeform layout. */
  readonly angles: Float32Array | undefined;
  /** The own colors of each photo. Undefined for those of the collage. */
  readonly adjustments: readonly (PhotoAdjustments | undefined)[];
  /** What brings each photo closer to the others. */
  readonly matches?: readonly (PhotoMatch | undefined)[] | undefined;
  /** What lies over each photo, and for a glow a very small copy of the photo. */
  readonly effects?: readonly (DrawnEffect | undefined)[];
  /** Those of a photomosaic, as in `TilePlacements`. */
  readonly tints?: Float32Array | undefined;
  readonly texts: readonly CollageText[];
  /** Below the texts. */
  readonly stickers: readonly CollageSticker[];
  /** By index, as `photos`. Undefined for a photo without one. */
  readonly captions: readonly (string | undefined)[];
  readonly captionFont: TextFont;
  readonly hasOneSize: boolean;
  readonly captionSize?: CaptionSize | undefined;
  readonly captionSides: readonly (CaptionSide | undefined)[];
  readonly faces: readonly (readonly Area[] | undefined)[];
}

export interface DrawnEffect extends PhotoEffect {
  readonly sample?: Thumbnail | undefined;
}

/** The file of each photo and then of the background. */
export const chosenIn = ({ photos, backgroundPhoto }: Picture): File[] => [...photos, ...(backgroundPhoto ? [backgroundPhoto] : [])].map(({ file }) => file);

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

/** The longest side of a picture for messages. As a JPEG it has a few MB at most, which every messenger and mail takes. */
const LONGEST_FOR_MESSAGES = 2560;

/** What each choice in the export dialog gives, in pixels of the file per canvas pixel. `zoomScale` is what full quality needs to zoom in on small photos. */
export const pictureScales = {
  "quick-share": scaleForMessages,
  /** Half. Nothing less than full quality where the one for messages has as many pixels. */
  "smaller-print": (canvas: CanvasSize) => (scaleForMessages(canvas) < 0.5 ? 0.5 : 1),
  "full-quality": (_: CanvasSize, zoomScale = 1) => zoomScale,
  /** Double, or as much as a file can have. The largest sheets have about that at full quality, so for them it is the same. */
  "large-print"({ width, height }: CanvasSize) {
    const most = Math.sqrt(MOST_PIXELS / (width * height));
    return most < 1.2 ? 1 : Math.min(2, most);
  },
} satisfies Record<string, (canvas: CanvasSize, zoomScale?: number) => number>;

/** Whether a choice gives something else than the others. Large print is no choice when it has hardly more than full quality. */
export function isOffered(choice: keyof typeof pictureScales, canvas: CanvasSize, zoomScale = 1): boolean {
  const scale = pictureScales[choice](canvas, zoomScale);
  switch (choice) {
    case "full-quality": return true;
    case "quick-share": return scale < zoomScale;
    case "smaller-print": return scale < zoomScale && scale !== pictureScales["quick-share"](canvas);
    case "large-print": return scale >= 1.2 * zoomScale;
  }
}

/** Half, but at least the 1080 pixels that social apps show, and never more than full quality. */
function scaleForMessages({ width, height }: CanvasSize): number {
  return Math.min(1, Math.max(0.5, 1080 / Math.min(width, height)), LONGEST_FOR_MESSAGES / Math.max(width, height));
}

/** How many times as wide as the chosen size the paper for a choice is. The picture for messages is the whole poster with fewer pixels. */
export function paperScaleOf(choice: keyof typeof pictureScales, scale: number): number {
  return choice === "quick-share" ? 1 : scale;
}

export function pictureSize(collage: Collage, scale: number): PictureSize {
  const canvas = wholeCanvas(collage);
  return { width: Math.max(1, Math.round(canvas.width * scale)), height: Math.max(1, Math.round(canvas.height * scale)) };
}

/** For a `sheet`, in cm, on paper that is `paperScale` times as wide. Unless told, more pixels are for larger paper, and fewer for the same. */
export function pictureDpi(collage: Collage, scale: number, sheet: CanvasSize | undefined, paperScale = Math.max(1, scale)): number {
  return sheet ? Math.round((wholeCanvas(collage).width * (scale / paperScale) * CM_PER_INCH) / sheet.width) : PRINT_DPI;
}
