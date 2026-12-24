import type { Background, CollageText } from "@quilto/engine";
import { clearestOn, colorsOf, contrast, INK, READABLE_CONTRAST, WHITE } from "./background-choices.ts";
import type { Picture } from "./picture.ts";
import type { TextFrame } from "./text-drawing.ts";

/** Points across and down a frame that are looked at. */
const [ACROSS, DOWN] = [15, 3];
/** With more of a text on the background than this, words get lost there. */
const MOST_ON_BACKGROUND = 0.25;

/**
 * Whether letters have nearly the color of the background that they are on. `words` is where each word is.
 * Only what is certain counts: not on a photo, not on a background that is a photo, and only when no color of a gradient makes them clear.
 */
export function isLostOnBackground({ color, backing }: CollageText, words: readonly TextFrame[], { collage, placements, angles }: Pick<Picture, "collage" | "placements" | "angles">): boolean {
  const { background } = collage;
  const behind = "kind" in background ? knownColors(background) : [background];
  if (backing.kind !== "none" || behind.length === 0 || behind.some((one) => contrast(color, one) >= READABLE_CONTRAST)) return false;
  const [all, beside] = words.reduce(([all, beside], word) => [all + word.width, beside + word.width * partBesidePhotos(word, placements, angles)], [0, 0]);
  return beside > all * MOST_ON_BACKGROUND;
}

/** Which part of a frame has no photo behind it, from 0 to 1. */
export function partBesidePhotos(frame: TextFrame, placements: Picture["placements"], angles: Picture["angles"]): number {
  let count = 0;
  for (let i = 0; i < ACROSS * DOWN; i++) {
    const [across, down] = [((i % ACROSS) + 0.5) / ACROSS - 0.5, (Math.floor(i / ACROSS) + 0.5) / DOWN - 0.5];
    const from = turned(across * frame.width, down * frame.height, frame.angle);
    if (!isOnPhoto(frame.x + from.x, frame.y + from.y, placements, angles)) count++;
  }
  return count / (ACROSS * DOWN);
}

/** None when the background shows a picture, or lets one through. */
const knownColors = (background: Background) => (["photo", "image", "transparent"].includes(background.kind) ? [] : colorsOf(background));

/**
 * What a new text looks like where it lands: on photos as readable as a first text, and with nothing behind it beside them. Its color is that of the
 * last text, unless nobody could read that. `last` is as it is drawn.
 */
export function lookWhereItLands(last: Pick<CollageText, "color" | "backing">, isBesidePhotos: boolean, background: Background): Pick<CollageText, "color" | "backing"> {
  const { color, backing } = last;
  const behind = knownColors(background);
  if (isBesidePhotos && behind.length > 0)
    return { color: behind.every((one) => contrast(color, one) >= READABLE_CONTRAST) ? color : clearestOn(background), backing: { kind: "none" } };
  return { color, backing: backing.kind === "none" ? { kind: "box", color: contrast(color, WHITE) >= contrast(color, INK) ? WHITE : INK } : backing };
}

/** The corners that an outline cuts off count as the photo's. */
function isOnPhoto(x: number, y: number, placements: Picture["placements"], angles: Picture["angles"]): boolean {
  for (let i = 0; i * 4 < placements.length; i++) {
    const [left, top, width, height] = [placements[i * 4]!, placements[i * 4 + 1]!, placements[i * 4 + 2]!, placements[i * 4 + 3]!];
    const from = turned(x - left - width / 2, y - top - height / 2, -(angles?.[i] ?? 0));
    if (Math.abs(from.x) <= width / 2 && Math.abs(from.y) <= height / 2) return true;
  }
  return false;
}

function turned(x: number, y: number, degrees: number): { x: number; y: number } {
  const turn = (degrees * Math.PI) / 180;
  return { x: x * Math.cos(turn) - y * Math.sin(turn), y: x * Math.sin(turn) + y * Math.cos(turn) };
}
