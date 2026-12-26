import type { CanvasSize, Placements, Point } from "@quilto/engine";
import { isOfLeaves } from "./light-and-shadow.ts";
import type { ShadeKind, Swayed } from "./light-and-shadow.ts";
import type { PictureSize } from "./picture.ts";
import type { Area } from "./text-place.ts";

/** Each video begins with the finished collage, because galleries and chats show the first picture. In a loop, the end goes on into it. */
export const WHOLE_SECONDS = 0.4;
/** Then that fades softly, and the photos begin to move. */
export const CHANGE_SECONDS = 0.3;
/** Slow zoom goes close instead: faded, each photo would be seen twice, in two sizes. */
export const GO_CLOSE_SECONDS = 0.95;
/** In this time the texts go, and only then does it get closer. They stand still, and would lie across faces. */
const TEXTS_GO_SECONDS = 0.2;
/** When that look is closest. */
export const CLOSEST_AT = WHOLE_SECONDS + GO_CLOSE_SECONDS;

/** At the end nothing moves for so long, so that people can look at the finished collage. */
export const STILL_SECONDS = 1;
const FADE_SECONDS = 0.6;
/** When the next photo begins to come. It is on its way in the first picture and lands within half a second, so that its empty place doesn't look forgotten. */
const START_SECONDS = -0.2;
/** Before Slow zoom begins to move. */
const HOLD_SECONDS = 0.25;
const FLIGHT_SECONDS = 0.7;
/** How much larger the photos are halfway. */
const ZOOM = 0.05;
/** Of the photos, before the others come. */
const MOST_AT_START = 3;
const MOST_TURN = 28;
/** Of its full size. Less than that would not be seen. */
const SMALLEST = 0.02;
/** How close Slow zoom begins, at most and at least, and how much of the video what it begins with takes. */
const MOST_ZOOM = 2.4;
const LEAST_ZOOM = 1.3;
const FOCUS_SHARE = 0.8;
/** How long the wind takes to come and to rest again, and one sway of the leaves. */
const WIND_COMES_SECONDS = 0.9;
const WIND_RESTS_SECONDS = 1.4;
const SWAY_SECONDS = 3.2;

/** What H.264 at level 4 allows, which every phone can show: 1080 x 1920 at 30 pictures per second. */
const MOST_ACROSS = 1080;
const MOST_BLOCKS = 8160;
const LONGEST = 3840;
const BLOCK = 16;

export interface VideoStill {
  readonly placements: Float32Array;
  readonly angles: Float32Array;
  /** Of the photos and the background. */
  zoom: number;
  /** In canvas pixels: the zoom moves everything but this. */
  fixed: Point;
  /** How large each photo is, from 0 to a little above 1. Without it all are in full size. */
  sizes?: Float32Array;
  /** From 0 to 1. */
  textOpacity: number;
  /** Where light and shadow have moved to. Then the photos and texts are as in the finished collage. */
  light?: Swayed;
  /** How much of the finished collage lies above all that, from 0 to 1. */
  whole: number;
}

export interface MovingCollage {
  readonly canvas: CanvasSize;
  readonly placements: Placements;
  readonly angles: Float32Array | undefined;
  readonly seconds: number;
  /** What matters most, such as a face, in canvas pixels. */
  readonly focus: Area;
  /** Light and shadow over it. */
  readonly light?: ShadeKind;
  /** Texts, stickers or captions, which come last. */
  readonly hasTexts: boolean;
}

type Look = (collage: MovingCollage) => (second: number) => VideoStill;

/** What each does at a second of its movement. All end as the collage is. */
const videoLooks = {
  /** The photos come in from below, one after the other in reading order. */
  "fly-in": (collage) => {
    const { canvas, placements, angles } = collage;
    const { still, order, setRest } = start(collage);
    return (second) => {
      setRest(second);
      still.zoom = 1 + ZOOM * Math.sin(Math.PI * between(second / (collage.seconds - STILL_SECONDS))) ** 2; // None at either end, so nothing jumps.
      order.forEach(({ photo, side, from }) => {
        const left = 1 - settled((second - from) / FLIGHT_SECONDS);
        still.placements[photo * 4] = placements[photo * 4]! + left * side * 0.25 * canvas.width;
        still.placements[photo * 4 + 1] = placements[photo * 4 + 1]! + left * 1.1 * canvas.height;
        still.angles[photo] = (angles?.[photo] ?? 0) + left * side * MOST_TURN;
      });
      return still;
    };
  },
  /** Each grows out of its place, in the same order. */
  "one-by-one": (collage) => {
    const { canvas, placements } = collage;
    const { still, order, setRest } = start(collage);
    const sizes = (still.sizes = new Float32Array(placements.length / 4).fill(1));
    return (second) => {
      setRest(second);
      order.forEach(({ photo, from }) => {
        const size = settled((second - from) / FLIGHT_SECONDS);
        const isThere = size > SMALLEST;
        sizes[photo] = Math.max(SMALLEST, size);
        const [x, y, width, height] = [0, 1, 2, 3].map((side) => placements[photo * 4 + side]!) as [number, number, number, number];
        still.placements[photo * 4] = isThere ? x + (width * (1 - size)) / 2 : canvas.width * 9; // Not there yet: far outside.
        still.placements[photo * 4 + 1] = y + (height * (1 - size)) / 2;
        still.placements[photo * 4 + 2] = width * sizes[photo]!;
        still.placements[photo * 4 + 3] = height * sizes[photo]!;
      });
      return still;
    };
  },
  /** From what matters most in the collage to all of it. */
  "slow-zoom": (collage) => {
    const { canvas, focus, seconds } = collage;
    const { still, textsFrom, setRest } = start(collage);
    const longest = Math.max((focus.right - focus.left) / canvas.width, (focus.bottom - focus.top) / canvas.height);
    const zoom = Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, FOCUS_SHARE / longest));
    // The point that stays where it is, so that the focus is in the middle at the start, or as near to it as the edges allow.
    const fixed = (from: number, to: number, side: number) => Math.min(1, Math.max(0, ((from + to) / 2 / side - 0.5 / zoom) / (1 - 1 / zoom))) * side;
    still.fixed = { x: fixed(focus.left, focus.right, canvas.width), y: fixed(focus.top, focus.bottom, canvas.height) };
    const last = collage.hasTexts ? textsFrom : seconds - STILL_SECONDS;
    return (second) => {
      setRest(second);
      still.zoom = zoom ** (1 - smooth((second - HOLD_SECONDS) / (last - HOLD_SECONDS)));
      return still;
    };
  },
  /** Only light and shadow move, from where they are and back. */
  light: (collage) => {
    const { still } = start(collage);
    const lasts = collage.seconds - STILL_SECONDS;
    const move = movements[collage.light!] ?? (isOfLeaves(collage.light!) ? inTheWind : (second: number) => wandered(second / lasts));
    return (second) => {
      still.light = second > 0 && second < lasts ? move(second, lasts) : undefined;
      return still;
    };
  },
} satisfies Record<string, Look>;

/** One slow sway, with a quicker and smaller one in it. */
function inTheWind(second: number, lasts: number): Swayed {
  const wind = smooth(second / WIND_COMES_SECONDS) * smooth((lasts - second) / WIND_RESTS_SECONDS);
  const wave = (seconds: number, at = 0) => wind * Math.sin((2 * Math.PI * second) / seconds + at);
  return { x: 0.016 * wave(SWAY_SECONDS, 0.7), y: 0.01 * wave(SWAY_SECONDS * 0.7), turn: 4.6 * wave(SWAY_SECONDS) + 0.8 * wave(SWAY_SECONDS * 0.43, 1) };
}

/** As when the sun moves on, and back. `part` goes from 0 to 1. */
function wandered(part: number): Swayed {
  const away = Math.sin(Math.PI * part) ** 2;
  return { x: -0.1 * away, y: 0.035 * away, turn: 0 };
}

type Movement = (second: number, lasts: number) => Swayed;
/** From 0 to 1 and back to 0, without a jump at either end. */
const inAndOut = (second: number, lasts: number) => smooth(second / 1.2) * smooth((lasts - second) / 1.2);
const wave = (second: number, seconds: number, at = 0) => Math.sin((2 * Math.PI * second) / seconds + at);
const HOP_SECONDS = 0.45;
/** What moves in a way of its own. All begin and end where they are in the collage. */
const movements: Readonly<Partial<Record<ShadeKind, Movement>>> = {
  /** The surface rocks, and its lines part and meet. */
  water(second, lasts) {
    const most = inAndOut(second, lasts);
    return { x: 0.022 * most * wave(second, 4.1), y: 0.016 * most * wave(second, 3.3, 1), turn: 1.2 * most * wave(second, 5.3), parted: { x: 0.026 * most * wave(second, 2.9, 0.6), y: 0.022 * most * wave(second, 2.3) } };
  },
  /** The ball turns, and its spots cross the collage. */
  disco: (second, lasts) => ({ x: -0.24 * Math.sin(Math.PI * between(second / lasts)) ** 2, y: 0.03 * inAndOut(second, lasts) * wave(second, 3), turn: 7 * Math.sin(Math.PI * between(second / lasts)) ** 2 }),
  /** The glass is turned a little in the hand. */
  glass: (second, lasts) => ({ x: 0.05 * inAndOut(second, lasts) * wave(second, 5), y: 0, turn: 5 * inAndOut(second, lasts) * wave(second, 4.2) }),
  prism: (second, lasts) => ({ x: -0.13 * Math.sin(Math.PI * between(second / lasts)) ** 2, y: 0, turn: 4 * inAndOut(second, lasts) * wave(second, 5) }),
  /** The strings swing slowly, and the lights shimmer. */
  fairy(second, lasts) {
    const most = inAndOut(second, lasts);
    return { x: 0.005 * most * wave(second, 3.4), y: 0.004 * most * wave(second, 2.6, 1), turn: 0.7 * most * wave(second, 3.8), glow: 1 - most * (0.16 + 0.1 * wave(second, 1.7) + 0.06 * wave(second, 0.9, 2)) };
  },
  /** It searches the collage, and comes back. */
  spotlight: (second, lasts) => ({ x: 0.2 * inAndOut(second, lasts) * wave(second, Math.max(4, lasts * 0.7)), y: 0.09 * inAndOut(second, lasts) * wave(second, Math.max(3, lasts * 0.45)), turn: 0 }),
  /** Two hops, and quiet in between. */
  birds(second, lasts) {
    const since = [0.2, 0.32, 0.68].map((part) => (second - lasts * part) / HOP_SECONDS).find((part) => part > 0 && part < 1);
    return { x: 0, y: since === undefined ? 0 : 0.016 * Math.sin(Math.PI * since), turn: since === undefined ? 0 : 0.5 * Math.sin(2 * Math.PI * since) };
  },
};

export type VideoLook = keyof typeof videoLooks;

/** What a video shows at each second. It gives the same object each time. */
export function movement(look: VideoLook, collage: MovingCollage): (second: number) => VideoStill {
  if (look === "light" && !collage.light) look = "fly-in"; // It was taken away since.
  const goesClose = look === "slow-zoom", isLight = look === "light";
  // Light begins where it is, so nothing has to fade.
  const begins = WHOLE_SECONDS + (goesClose ? GO_CLOSE_SECONDS : isLight ? 0 : CHANGE_SECONDS);
  const at = videoLooks[look]({ ...collage, seconds: collage.seconds - begins });
  return (second) => {
    const still = at(Math.max(0, second - begins));
    if (goesClose) {
      const since = second - WHOLE_SECONDS;
      still.zoom **= smooth((since - TEXTS_GO_SECONDS) / (GO_CLOSE_SECONDS - TEXTS_GO_SECONDS));
      if (since < TEXTS_GO_SECONDS) still.textOpacity = 1 - smooth(since / TEXTS_GO_SECONDS);
      still.whole = second <= WHOLE_SECONDS ? 1 : 0;
      return still;
    }
    still.whole = isLight ? Number(second <= WHOLE_SECONDS) : 1 - smooth((second - WHOLE_SECONDS) / CHANGE_SECONDS);
    return still;
  };
}

function start({ canvas, placements, angles, seconds, hasTexts }: MovingCollage) {
  const count = placements.length / 4;
  const still: VideoStill = {
    placements: placements.slice(), angles: angles?.slice() ?? new Float32Array(count), zoom: 1, fixed: { x: canvas.width / 2, y: canvas.height / 2 }, textOpacity: 1, whole: 0,
  };
  const atStart = Math.min(MOST_AT_START, Math.ceil(count / 2));
  const textsFrom = seconds - STILL_SECONDS - (hasTexts ? FADE_SECONDS : 0);
  const lastStart = textsFrom - FLIGHT_SECONDS;
  /** Those that aren't there from the start, when each begins to come, and to which side it is. */
  const order = readingOrder(placements).slice(atStart).map((photo, i, { length }) => ({
    photo, side: (i + atStart) % 2 ? 1 : -1, from: START_SECONDS + (i / Math.max(1, length - 1)) * (lastStart - START_SECONDS),
  }));
  const setRest = (second: number) => (still.textOpacity = hasTexts ? smooth((second - textsFrom) / FADE_SECONDS) : 1);
  return { still, order, textsFrom, setRest };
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
