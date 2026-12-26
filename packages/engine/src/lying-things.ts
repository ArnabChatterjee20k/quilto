import type { CanvasSize } from "./collage.ts";
import { stickerDrawings } from "./sticker-drawing.ts";
import type { StickerDrawingId } from "./sticker-drawing.ts";
import type { CollageSticker } from "./sticker.ts";

/** In canvas pixels. */
interface Area {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** What is on the collage already, in canvas pixels. */
export interface AroundThings {
  readonly canvas: CanvasSize;
  /** Four numbers for each photo, and its turn. Later ones lie on top. */
  readonly placements: Float32Array;
  readonly angles: Float32Array | undefined;
  /** Faces, texts and other stickers. None of it is ever covered. */
  readonly taken: readonly Area[];
}

/** How a small thing lies. `edge` holds a photo at its upper edge, and `beside` lies where no photo is. `size` is a part of the canvas's shorter side, next to large photos. */
interface Lying {
  readonly at: "edge" | "beside";
  readonly size: number;
  readonly angle: number;
}
const lying: Partial<Record<StickerDrawingId, Lying>> = {
  "paper-tape": { at: "edge", size: 0.28, angle: -2 },
  "paper-clip": { at: "edge", size: 0.17, angle: 3 },
  "pressed-leaves": { at: "beside", size: 0.4, angle: 34 },
  "coffee-ring": { at: "beside", size: 0.26, angle: 0 },
  pencil: { at: "beside", size: 0.5, angle: -14 },
};

/** Next to photos of at least this part of the canvas's shorter side, things have their full size, and next to small ones no less than `SMALLEST`. */
const LARGE_PHOTO = 0.5;
const SMALLEST = 0.55;
/** Along the upper edge of a photo. A clip reaches further into it, so it stays near a corner. */
const ALONG = { tape: [0.5, 0.24, 0.76], clip: [0.14, 0.86] };
/** A clip sticks out by this part of its length. */
const CLIP_OUT = 0.24;
/** What may lie on a photo, and what may be past the canvas's edge, as parts of the thing. */
const ON_PHOTO = 0.06;
const OUTSIDE = 0.24;
const OTHER_TURNS = [0, 90, -48, 52];
const SMALLER = [1, 0.8, 0.62];
/** Places tried across and down. */
const PLACES = 26;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/**
 * Finds places for the small things of a preset, as somebody would put them down beside the photos. One without a place is left out. What lies
 * beside the photos stays as it is while that is a good place.
 */
export function placeThings(things: readonly CollageSticker[], { canvas, placements, angles, taken }: AroundThings): readonly CollageSticker[] {
  const { width, height } = canvas;
  const photos = Array.from({ length: placements.length / 4 }, (_, i) => {
    const [x, y, wide, tall] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const turn = angles?.[i] ?? 0;
    return { x: x + wide / 2, y: y + tall / 2, wide, tall, turn, cos: Math.cos(radians(turn)), sin: Math.sin(radians(turn)) };
  }).filter(({ wide, tall }) => wide > 0 && tall > 0);
  if (photos.length === 0) return things;
  const isOn = ({ x, y, wide, tall, cos, sin }: (typeof photos)[number], atX: number, atY: number) =>
    Math.abs((atX - x) * cos + (atY - y) * sin) < wide / 2 && Math.abs((atY - y) * cos - (atX - x) * sin) < tall / 2;
  const short = Math.min(width, height);
  const usual = photos.map(({ wide, tall }) => Math.sqrt(wide * tall)).sort((a, b) => a - b)[photos.length >> 1]!;
  const scale = Math.min(1, Math.max(SMALLEST, usual / (LARGE_PHOTO * short)));
  const placed: CollageSticker[] = [];
  const areas = [...taken];

  /** The thing's parts, spread evenly, around its middle. */
  const pointsOf = (thing: CollageSticker, length: number, angle: number) => {
    const [, , boxWidth, boxHeight] = stickerDrawings[thing.drawing].box, unit = length / Math.max(boxWidth, boxHeight);
    const [cos, sin] = [Math.cos(radians(angle)), Math.sin(radians(angle))];
    return Array.from({ length: 63 }, (_, i) => {
      const [x, y] = [(((i % 7) / 6 - 0.5) * boxWidth) * unit, ((Math.floor(i / 7) / 8 - 0.5) * boxHeight) * unit];
      return [x * cos - y * sin, x * sin + y * cos] as const;
    });
  };
  type Points = ReturnType<typeof pointsOf>;
  const around = (points: Points, x: number, y: number): Area => ({
    left: x + Math.min(...points.map(([at]) => at)), right: x + Math.max(...points.map(([at]) => at)),
    top: y + Math.min(...points.map(([, at]) => at)), bottom: y + Math.max(...points.map(([, at]) => at)),
  });
  const isFree = (area: Area) => areas.every((other) => area.right <= other.left || area.left >= other.right || area.bottom <= other.top || area.top >= other.bottom);
  const put = (thing: CollageSticker, points: Points, x: number, y: number, length: number, angle: number) => {
    areas.push(around(points, x, y));
    placed.push({ ...thing, x: x / width, y: y / height, size: length / width, angle });
  };

  function onEdge(thing: CollageSticker, { size, angle }: Lying): boolean {
    const isClip = thing.drawing === "paper-clip";
    // Rather where it doesn't reach over to another photo.
    for (const isAlone of [true, false]) for (const along of isClip ? ALONG.clip : ALONG.tape) for (let i = photos.length - 1; i >= 0; i--) {
      const { x, y, wide, tall, turn, cos, sin } = photos[i]!;
      const length = Math.min(size * short * scale, wide * 0.6);
      const inside = isClip ? length * (0.5 - CLIP_OUT) : 0;
      const [right, down] = [(along - 0.5) * wide, inside - tall / 2];
      const [atX, atY] = [x + right * cos - down * sin, y + right * sin + down * cos];
      const points = pointsOf(thing, length, turn + angle);
      const isUnder = photos.some((other, k) => (isAlone ? k !== i : k > i) && points.some(([dx, dy]) => isOn(other, atX + dx, atY + dy)));
      const area = around(points, atX, atY);
      if (isUnder || !isFree(area) || area.left < 0 || area.right > width || area.top < 0) continue;
      put(thing, points, atX, atY, length, turn + angle);
      return true;
    }
    return false;
  }

  /** How bad a place is, from 0 on. Undefined when it is none. */
  function lack(points: Points, x: number, y: number): number | undefined {
    let [outside, onPhoto] = [0, 0];
    for (const [dx, dy] of points) {
      const [atX, atY] = [x + dx, y + dy];
      if (atX < 0 || atY < 0 || atX > width || atY > height) outside++;
      else if (photos.some((photo) => isOn(photo, atX, atY))) onPhoto++;
    }
    [outside, onPhoto] = [outside / points.length, onPhoto / points.length];
    if (outside > OUTSIDE || onPhoto > ON_PHOTO || !isFree(around(points, x, y))) return undefined;
    // Rather below than above, where the eye starts, and not all in one place.
    return onPhoto * 4 + outside * 0.7 + (1 - y / height) * 0.12 + placed.reduce((sum, other) => sum + 0.06 / (0.2 + Math.hypot(other.x - x / width, other.y - y / height)), 0);
  }

  function beside(thing: CollageSticker, { size, angle }: Lying): boolean {
    if (thing.x > 0 && thing.y > 0) {
      const points = pointsOf(thing, thing.size * width, thing.angle);
      if (lack(points, thing.x * width, thing.y * height) !== undefined) {
        put(thing, points, thing.x * width, thing.y * height, thing.size * width, thing.angle);
        return true;
      }
    }
    for (const smaller of SMALLER) {
      const length = size * short * scale * smaller;
      let best: { readonly points: Points; readonly x: number; readonly y: number; readonly angle: number; readonly lack: number } | undefined;
      for (const [i, more] of OTHER_TURNS.entries()) {
        const points = pointsOf(thing, length, angle + more);
        for (let row = 0; row <= PLACES; row++) for (let column = 0; column <= PLACES; column++) {
          const [x, y] = [(column / PLACES) * width, (row / PLACES) * height], found = lack(points, x, y);
          if (found !== undefined && (!best || found + i * 0.05 < best.lack)) best = { points, x, y, angle: angle + more, lack: found + i * 0.05 };
        }
      }
      if (!best) continue;
      put(thing, best.points, best.x, best.y, length, best.angle);
      return true;
    }
    return false;
  }

  for (const thing of things) {
    const how = lying[thing.drawing];
    if (how) how.at === "edge" ? onEdge(thing, how) : beside(thing, how);
  }
  return placed;
}
