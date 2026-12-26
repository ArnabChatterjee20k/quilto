import type { CanvasSize, Placements } from "@quilto/engine";
import type { PictureSize } from "./picture.ts";

/** Each video begins with the finished collage, because galleries and chats show the first picture. In a loop, the end goes on into it. */
export const WHOLE_SECONDS = 0.4;
/** Then that fades softly, and the photos begin to move. */
export const CHANGE_SECONDS = 0.3;

/** At the end nothing moves for so long, so that people can look at the finished collage. */
export const STILL_SECONDS = 1;
const FADE_SECONDS = 0.6;
/** Before the first photo comes in. */
const START_SECONDS = 0.25;
const FLIGHT_SECONDS = 0.7;
/** How much larger the photos are halfway. */
const ZOOM = 0.05;
/** Of the photos, before the others come. */
const MOST_AT_START = 3;
const MOST_TURN = 28;

/** What H.264 at level 4 allows, which every phone can show: 1080 x 1920 at 30 pictures per second. */
const MOST_ACROSS = 1080;
const MOST_BLOCKS = 8160;
const LONGEST = 3840;
const BLOCK = 16;

export interface VideoStill {
  readonly placements: Float32Array;
  readonly angles: Float32Array;
  /** Of the photos and the background, around the middle. */
  zoom: number;
  /** From 0 to 1. */
  textOpacity: number;
  /** How much of the finished collage lies above all that, from 0 to 1. */
  whole: number;
}

export interface MovingCollage {
  readonly canvas: CanvasSize;
  readonly placements: Placements;
  readonly angles: Float32Array | undefined;
  readonly seconds: number;
  /** Texts, stickers or captions, which come last. */
  readonly hasTexts: boolean;
}

/** What a video shows at each second. It gives the same object each time. */
export function movement(collage: MovingCollage): (second: number) => VideoStill {
  const begins = WHOLE_SECONDS + CHANGE_SECONDS;
  const at = flyIn({ ...collage, seconds: collage.seconds - begins });
  return (second) => {
    const still = at(Math.max(0, second - begins));
    still.whole = 1 - smooth((second - WHOLE_SECONDS) / CHANGE_SECONDS);
    return still;
  };
}

/** The photos come in from below, one after the other in reading order. */
function flyIn({ canvas, placements, angles, seconds, hasTexts }: MovingCollage): (second: number) => VideoStill {
  const count = placements.length / 4;
  const still: VideoStill = { placements: placements.slice(), angles: angles?.slice() ?? new Float32Array(count), zoom: 1, textOpacity: 1, whole: 0 };
  const order = readingOrder(placements);
  const atStart = Math.min(MOST_AT_START, Math.ceil(count / 2));
  const textsFrom = seconds - STILL_SECONDS - (hasTexts ? FADE_SECONDS : 0);
  const lastStart = textsFrom - FLIGHT_SECONDS;
  return (second) => {
    order.forEach((photo, turn) => {
      const start = START_SECONDS + ((turn - atStart) / Math.max(1, count - atStart - 1)) * (lastStart - START_SECONDS);
      const left = turn < atStart ? 0 : 1 - settled((second - start) / FLIGHT_SECONDS);
      const side = turn % 2 ? 1 : -1;
      still.placements[photo * 4] = placements[photo * 4]! + left * side * 0.25 * canvas.width;
      still.placements[photo * 4 + 1] = placements[photo * 4 + 1]! + left * 1.1 * canvas.height;
      still.angles[photo] = (angles?.[photo] ?? 0) + left * side * MOST_TURN;
    });
    still.zoom = 1 + ZOOM * Math.sin(Math.PI * between(second / (seconds - STILL_SECONDS))) ** 2; // None at either end, so nothing jumps.
    still.textOpacity = hasTexts ? smooth((second - textsFrom) / FADE_SECONDS) : 1;
    return still;
  };
}

/** The same shape as the collage, with even sides, as videos need them. `share` is for a smaller one. */
export function videoSize({ width, height }: CanvasSize, share = 1): PictureSize {
  const mostPixels = MOST_BLOCKS * BLOCK * BLOCK;
  let scale = Math.min(MOST_ACROSS / width, LONGEST / height, Math.sqrt(mostPixels / (width * height)));
  const sized = (scale: number) => ({ width: evenly(width * scale), height: evenly(height * scale) });
  const blocks = (size: PictureSize) => Math.ceil(size.width / BLOCK) * Math.ceil(size.height / BLOCK);
  while (blocks(sized(scale)) > MOST_BLOCKS) scale *= 0.995;
  return sized(scale * share);
}

const evenly = (side: number) => Math.max(2, Math.round(side / 2) * 2);
const between = (part: number) => Math.min(1, Math.max(0, part));

/** From 0 to 1, a little beyond and back. */
function settled(part: number): number {
  const left = 1 - between(part);
  return 1 - left ** 3 * (1 - 1.1 * (1 - left));
}

function smooth(part: number): number {
  const at = between(part);
  return at * at * (3 - 2 * at);
}

function readingOrder(placements: Placements): number[] {
  const middle = (i: number) => placements[i * 4 + 1]! + placements[i * 4 + 3]! / 2;
  return Array.from({ length: placements.length / 4 }, (_, i) => i).sort((a, b) => middle(a) - middle(b) || placements[a * 4]! - placements[b * 4]!);
}
