import { isSame, wholeCanvas } from "@quilto/engine";
import type { Background, CollageText, Color, Point } from "@quilto/engine";
import { colorsOf, contrast, INK, READABLE_CONTRAST, WHITE } from "./background-choices.ts";
import { shaded } from "./light-and-shadow.ts";
import type { Picture, PictureSize } from "./picture.ts";
import { stickerFrame } from "./sticker-drawing.ts";
import type { TextFrame, WordFrame } from "./text-drawing.ts";
import { lookNameOf, lookOn } from "./text-looks.ts";
import { clearLook } from "./title-strip.ts";

/** Points across and down a frame that are looked at. */
const [ACROSS, DOWN] = [15, 3];
/** With more of a text on the background than this, words get lost there. */
const MOST_ON_BACKGROUND = 0.25;

/**
 * Whether letters have nearly the color of the background that they are on. `words` is where each word is.
 * Only what is certain counts: not on a photo or a sticker, not on a background that is a photo, and only when no color of a gradient makes them clear.
 */
export function isLostOnBackground({ color, backing }: CollageText, words: readonly WordFrame[], { collage, placements, angles, stickers, light }: Pick<Picture, "collage" | "placements" | "angles" | "stickers" | "light">): boolean {
  const { background, canvas } = collage;
  const behind = "kind" in background ? knownColors(background) : [background];
  const inShade = (one: Color) => (light ? shaded(one, light, 1) : one); // The words can be in it.
  if (backing.kind !== "none" || behind.length === 0 || behind.some((one) => contrast(inShade(color), inShade(one)) >= READABLE_CONTRAST)) return false;
  const onStickers = stickers.map((sticker) => stickerFrame(sticker, canvas));
  let [seen, beside] = [0, 0];
  for (const word of words)
    for (const { x, y } of word.hasEmoji ? [] : pointsOn(word)) {
      if (x < 0 || y < 0 || x > canvas.width || y > canvas.height) continue; // Cut off, which is said by itself.
      seen += word.width;
      if (!isOnPhoto(x, y, placements, angles) && !onStickers.some((frame) => isIn(frame, x, y))) beside += word.width;
    }
  return beside > seen * MOST_ON_BACKGROUND;
}

/** With more of a word on places as light as its letters, most of it is lost. */
const MOST_ON_SAME_LIGHT = 0.5;
/** The width of a word for its height. About three letters. */
const SHORTEST_WORD = 1.2;
/** The longer side, in pixels, of the picture in which the light behind texts is looked at. */
const BEHIND_TEXTS_SIZE = 512;

/** The collage without its texts, stickers and light, as wide as `wholeCanvas`. */
export type BehindTexts = Pick<ImageData, "width" | "height" | "data">;

/** How large `BehindTexts` is for this collage. */
export function sizeBehindTexts(collage: Picture["collage"]): PictureSize {
  const { width, height } = wholeCanvas(collage), scale = BEHIND_TEXTS_SIZE / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Whether most of a word, or of all letters, is about as light or dark as what is behind it, on photos too. A letter or two that stand alone count only with the others.
 * Something behind the letters makes them clear, and nobody knows a sticker's colors. `most` is the part of a word that can be lost.
 */
export function isLostWhereItIs({ color, backing }: CollageText, words: readonly WordFrame[], { collage, stickers }: Pick<Picture, "collage" | "stickers">, behind: BehindTexts, most = MOST_ON_SAME_LIGHT): boolean {
  if (backing.kind !== "none") return false;
  const { canvas, within } = collage;
  const scale = behind.width / wholeCanvas(collage).width;
  const onStickers = stickers.map((sticker) => stickerFrame(sticker, canvas));
  let [seen, lost] = [0, 0];
  for (const word of words) {
    const [seenBefore, lostBefore] = [seen, lost];
    for (const { x, y } of word.hasEmoji ? [] : pointsOn(word)) {
      if (x < 0 || y < 0 || x > canvas.width || y > canvas.height) continue;
      seen += word.width;
      if (onStickers.some((frame) => isIn(frame, x, y))) continue;
      const [column, row] = [Math.min(behind.width - 1, Math.floor((x + (within?.x ?? 0)) * scale)), Math.min(behind.height - 1, Math.floor((y + (within?.y ?? 0)) * scale))];
      const [red, green, blue, alpha] = behind.data.subarray((row * behind.width + column) * 4) as unknown as [number, number, number, number];
      if (alpha > 127 && contrast(color, [red / 255, green / 255, blue / 255, 1]) < READABLE_CONTRAST) lost += word.width;
    }
    if (word.width > word.height * SHORTEST_WORD && lost - lostBefore > (seen - seenBefore) * most) return true;
  }
  return lost > seen * most;
}

/** Which part of a frame has no photo behind it, from 0 to 1. */
export function partBesidePhotos(frame: TextFrame, placements: ArrayLike<number>, angles: ArrayLike<number> | undefined): number {
  return partWhere(frame, ({ x, y }) => !isOnPhoto(x, y, placements, angles));
}

/** Which part of a frame is on places like this, from 0 to 1. */
export function partWhere(frame: TextFrame, isThere: (point: Point) => boolean): number {
  return pointsOn(frame).filter(isThere).length / (ACROSS * DOWN);
}

function pointsOn(frame: TextFrame): readonly Point[] {
  return Array.from({ length: ACROSS * DOWN }, (_, i) => {
    const [across, down] = [((i % ACROSS) + 0.5) / ACROSS - 0.5, (Math.floor(i / ACROSS) + 0.5) / DOWN - 0.5];
    const from = turned(across * frame.width, down * frame.height, frame.angle);
    return { x: frame.x + from.x, y: frame.y + from.y };
  });
}

/** None when the background shows a picture, or lets one through. */
const knownColors = (background: Background) => (["photo", "image", "transparent"].includes(background.kind) ? [] : colorsOf(background));

/**
 * What a new text looks like where it lands: on photos as readable as a first text, and with nothing behind it beside them. Its color is that of the
 * last text, unless nobody could read that. Beside the photos, one that no person chose follows the background from then on. A look stays that look, and
 * does so by itself. `last` is as it is drawn.
 */
export function lookWhereItLands(last: Pick<CollageText, "font" | "color" | "backing">, isBesidePhotos: boolean, background: Background): Pick<CollageText, "color" | "backing"> & { readonly followsBackground: true | undefined; readonly withShadow: true | undefined } {
  const { color, backing } = last;
  const behind = knownColors(background);
  const asItIs = { followsBackground: undefined, withShadow: undefined };
  const look = lookNameOf(last);
  if (look) {
    const { color, backing } = lookOn(look, isBesidePhotos && behind.length > 0 ? background : undefined);
    return { color, backing, ...asItIs };
  }
  if (isBesidePhotos && behind.length > 0) {
    const isChosen = !isSame(color, WHITE) && !isSame(color, INK) && behind.every((one) => contrast(color, one) >= READABLE_CONTRAST);
    return isChosen ? { color, backing: { kind: "none" }, ...asItIs } : { ...clearLook(background), followsBackground: true, withShadow: true };
  }
  return { ...asItIs, ...readableOnPhotos(last) };
}

/** In its color, with a box if there is nothing behind it. */
export const readableOnPhotos = ({ color, backing }: Pick<CollageText, "color" | "backing">): Pick<CollageText, "color" | "backing"> => ({ color, backing: backing.kind === "none" ? { kind: "box", color: contrast(color, WHITE) >= contrast(color, INK) ? WHITE : INK } : backing });

/** The corners that an outline cuts off count as the photo's. */
export function isOnPhoto(x: number, y: number, placements: ArrayLike<number>, angles: ArrayLike<number> | undefined): boolean {
  for (let i = 0; i * 4 < placements.length; i++) {
    const [left, top, width, height] = [placements[i * 4]!, placements[i * 4 + 1]!, placements[i * 4 + 2]!, placements[i * 4 + 3]!];
    // Most of a thousand photos are far away, whatever their angle.
    const reach = (width + height) / 2;
    if (Math.abs(x - left - width / 2) > reach || Math.abs(y - top - height / 2) > reach) continue;
    if (isIn({ x: left + width / 2, y: top + height / 2, width, height, angle: angles?.[i] ?? 0 }, x, y)) return true;
  }
  return false;
}

export function isIn(frame: TextFrame, x: number, y: number): boolean {
  const from = turned(x - frame.x, y - frame.y, -frame.angle);
  return Math.abs(from.x) <= frame.width / 2 && Math.abs(from.y) <= frame.height / 2;
}

function turned(x: number, y: number, degrees: number): { x: number; y: number } {
  const turn = (degrees * Math.PI) / 180;
  return { x: x * Math.cos(turn) - y * Math.sin(turn), y: x * Math.sin(turn) + y * Math.cos(turn) };
}
