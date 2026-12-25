import { shapes } from "./sticker-shapes.ts";

/** Made from the one color that a sticker has, see `stickerTones`. */
export type StickerTone = "color" | "dark" | "light";

/** An area, or a line with round ends. */
export interface StickerPart {
  readonly tone: StickerTone;
  /** An SVG path. */
  readonly path: string;
  /** The width of a line along the path. Without it, the path's inside is filled. */
  readonly line?: number;
}

export const stickerGroups = ["love", "party", "travel", "seasons", "words"] as const;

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
}

export type StickerDrawingId = keyof typeof shapes;

/** In the order they are offered. */
export const stickerDrawings: Readonly<Record<StickerDrawingId, StickerDrawing>> = shapes;
