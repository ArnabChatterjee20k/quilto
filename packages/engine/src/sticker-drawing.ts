import { shapes } from "./sticker-shapes.ts";

/** Made from the one color that a sticker has, see `stickerTones`. */
export type StickerTone = "color" | "dark" | "light";
/** The same whatever color it has, for shadows and what shines. */
type FixedTone = "black" | "white";

/** An area, or a line with round ends. */
export interface StickerPart {
  readonly tone: StickerTone | FixedTone;
  /** Below 1, what is under it shows through. */
  readonly opacity?: number;
  /** An SVG path. */
  readonly path: string;
  /** The width of a line along the path. Without it, the path's inside is filled. */
  readonly line?: number;
}

export const stickerGroups = ["love", "party", "holidays", "travel", "seasons", "everyday", "desk", "words"] as const;

export interface StickerDrawing {
  /** For the panel, and for people who can't see it. */
  readonly name: string;
  readonly group: (typeof stickerGroups)[number];
  /** What a new one has, as "#rrggbb". */
  readonly color: string;
  /** What it fills, in the units of its paths. */
  readonly box: readonly [x: number, y: number, width: number, height: number];
  /** Where words can stand, and the tones behind them there. None are the photos, seen through the drawing. */
  readonly room?: { readonly area: StickerDrawing["box"]; readonly on: readonly StickerTone[] };
  /** The first one is at the bottom. */
  readonly parts: readonly StickerPart[];
  /** Came after the first ones. Its parts are in a file of their own, which is read when one of these is needed, and are empty here. */
  readonly isLater?: true;
}

export type StickerDrawingId = keyof typeof shapes;

/** In the order they are offered. */
export const stickerDrawings: Readonly<Record<StickerDrawingId, StickerDrawing>> = shapes;
