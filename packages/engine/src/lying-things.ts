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
/** What may be past the canvas's edge, as a part of the thing. */
const OUTSIDE = 0.24;
const OTHER_TURNS = [0, 90, -48, 52];
const SMALLER = [1, 0.8, 0.62];
/** Between a photo and what lies beside it, at least this part of the canvas's shorter side. */
const APART = 0.012;
/** Places tried across and down. */
const PLACES = 26;
/** So few take less than a millisecond, also the first time. */
const PLACES_IN_STEP = 24;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** How a thing lies on a photo whose edge it holds. It says the same after the photo has moved, turned or grown. */
export interface OnPhoto {
  /** Which of the placements it is. */
  readonly photo: number;
  /** From the photo's middle, as a part of its width. */
  readonly along: number;
  /** From its upper edge into it, as a part of the thing's length. */
  readonly inside: number;
  /** Clockwise from the photo. */
  readonly turn: number;
  /** The thing's length as a part of the photo's: the root of its area. */
  readonly size: number;
}
type Photos = Omit<AroundThings, "taken">;

/** Whether it's something that belongs to a photo, like tape. */
export const holdsPhoto = ({ drawing }: Pick<CollageSticker, "drawing">) => lying[drawing]?.at === "edge";
const insideOf = ({ drawing }: Pick<CollageSticker, "drawing">) => (drawing === "paper-clip" ? 0.5 - CLIP_OUT : 0);
/** From -180 up to 180. */
const turnOf = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;

function photoAt({ placements, angles }: Photos, i: number) {
  const [x, y, wide, tall] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number], turn = angles?.[i] ?? 0;
  return { x: x + wide / 2, y: y + tall / 2, wide, tall, turn, cos: Math.cos(radians(turn)), sin: Math.sin(radians(turn)) };
}

/** Whether it lies on its photo as Quilto puts it there. One that was left behind, or that is only near a photo, doesn't. */
export const holdsWell = (thing: CollageSticker, { inside, along, turn }: OnPhoto) =>
  Math.abs(inside - insideOf(thing)) < 0.05 && Math.abs(along) < 0.5 && Math.abs(turnOf(turn - (lying[thing.drawing]?.angle ?? 0))) < 1;

/** The photo that a thing holds: the one whose upper edge is nearest to it, and turned most like it. */
export function photoHeldBy(thing: CollageSticker, photos: Photos): OnPhoto | undefined {
  const { width, height } = photos.canvas, length = thing.size * width, usual = lying[thing.drawing]?.angle ?? 0;
  let [held, least]: [OnPhoto | undefined, number] = [undefined, Infinity];
  for (let i = 0; i < photos.placements.length / 4; i++) {
    const { x, y, wide, tall, turn, cos, sin } = photoAt(photos, i);
    if (!(wide > 0 && tall > 0)) continue;
    const [right, down] = [(thing.x * width - x) * cos + (thing.y * height - y) * sin, (thing.y * height - y) * cos - (thing.x * width - x) * sin];
    const on = { photo: i, along: right / wide, inside: (down + tall / 2) / length, turn: turnOf(thing.angle - turn), size: length / Math.sqrt(wide * tall) };
    const far = Math.hypot(Math.max(0, Math.abs(right) - wide / 2), (on.inside - insideOf(thing)) * length) + Math.abs(turnOf(on.turn - usual)) * 0.01 * length;
    if (far < least) [held, least] = [on, far];
  }
  return held;
}

/** The thing where its photo is now. The same one when it's there already. */
export function onItsPhoto(thing: CollageSticker, { photo, along, inside, turn, size }: OnPhoto, photos: Photos): CollageSticker {
  const { width, height } = photos.canvas, at = photoAt(photos, photo);
  const length = size * Math.sqrt(at.wide * at.tall), [right, down] = [along * at.wide, inside * length - at.tall / 2];
  const moved = { x: (at.x + right * at.cos - down * at.sin) / width, y: (at.y + right * at.sin + down * at.cos) / height, size: length / width, angle: turnOf(at.turn + turn) };
  const isThere = Math.max(Math.abs(moved.x - thing.x), Math.abs(moved.y - thing.y), Math.abs(moved.size - thing.size)) < 1e-4 && Math.abs(turnOf(moved.angle - thing.angle)) < 0.05;
  return isThere ? thing : { ...thing, ...moved };
}

/**
 * Finds places for the small things of a preset, as somebody would put them down beside the photos. One without a place is left out. What lies
 * beside the photos stays as it is while that is a good place, and what holds a photo stays on it if it can.
 */
export function placeThings(things: readonly CollageSticker[], around: AroundThings): readonly CollageSticker[] {
  const steps = placeThingsInSteps(things, around);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/** The same in small steps, so that a page can do something else between them. */
export function* placeThingsInSteps(things: readonly CollageSticker[], { canvas, placements, angles, taken }: AroundThings): Generator<undefined, readonly CollageSticker[]> {
  const { width, height } = canvas;
  /** Which of the placements each of `photos` is. */
  const sizable = Array.from({ length: placements.length / 4 }, (_, i) => i).filter((i) => placements[i * 4 + 2]! > 0 && placements[i * 4 + 3]! > 0);
  const photos = sizable.map((i) => photoAt({ canvas, placements, angles }, i));
  if (photos.length === 0) return things;
  const isOn = ({ x, y, wide, tall, cos, sin }: (typeof photos)[number], atX: number, atY: number, apart = 0) =>
    Math.abs((atX - x) * cos + (atY - y) * sin) < wide / 2 + apart && Math.abs((atY - y) * cos - (atX - x) * sin) < tall / 2 + apart;
  const short = Math.min(width, height), apart = APART * short;
  /** Which photos can be at a point, or nearly. With 1,000 photos there are few for each. */
  const side = Math.min(48, Math.ceil(Math.sqrt(photos.length)) + 3);
  const cells: number[][] = Array.from({ length: side * side }, () => []);
  const cellAt = (at: number, whole: number) => Math.min(side - 1, Math.max(0, Math.floor((at / whole) * side)));
  photos.forEach(({ x, y, wide, tall, cos, sin }, i) => {
    const [reachX, reachY] = [(wide * Math.abs(cos) + tall * Math.abs(sin)) / 2 + 2 * apart, (wide * Math.abs(sin) + tall * Math.abs(cos)) / 2 + 2 * apart];
    for (let row = cellAt(y - reachY, height); row <= cellAt(y + reachY, height); row++)
      for (let column = cellAt(x - reachX, width); column <= cellAt(x + reachX, width); column++) cells[row * side + column]!.push(i);
  });
  const isPhotoAt = (x: number, y: number, apart = 0, counts: (photo: number) => boolean = () => true) =>
    cells[cellAt(y, height) * side + cellAt(x, width)]!.some((i) => counts(i) && isOn(photos[i]!, x, y, apart));
  const usual = photos.map(({ wide, tall }) => Math.sqrt(wide * tall)).sort((a, b) => a - b)[photos.length >> 1]!;
  const scale = Math.min(1, Math.max(SMALLEST, usual / (LARGE_PHOTO * short)));
  const placed: CollageSticker[] = [];
  const areas = [...taken];

  /** The thing's parts, spread evenly, around its middle, and how far they reach. */
  const pointsOf = (thing: CollageSticker, length: number, angle: number) => {
    const [, , boxWidth, boxHeight] = stickerDrawings[thing.drawing].box, unit = length / Math.max(boxWidth, boxHeight);
    const [cos, sin] = [Math.cos(radians(angle)), Math.sin(radians(angle))];
    const [columns, rows] = boxWidth > boxHeight ? [15, 5] : [5, 15];
    const count = columns * rows;
    const points = Array.from({ length: count }, (_, nth) => {
      const i = (nth * 37) % count; // Far from the last one, so that a place on a photo is soon seen to be none.
      const [x, y] = [(((i % columns) / (columns - 1) - 0.5) * boxWidth) * unit, ((Math.floor(i / columns) / (rows - 1) - 0.5) * boxHeight) * unit];
      return [x * cos - y * sin, x * sin + y * cos] as const;
    });
    const [across, down] = [points.map(([at]) => at), points.map(([, at]) => at)];
    return { points, box: { left: Math.min(...across), right: Math.max(...across), top: Math.min(...down), bottom: Math.max(...down) } };
  };
  type Parts = ReturnType<typeof pointsOf>;
  const around = ({ box: { left, right, top, bottom } }: Parts, x: number, y: number): Area => ({ left: x + left, right: x + right, top: y + top, bottom: y + bottom });
  const isFree = (area: Area) => areas.every((other) => area.right <= other.left || area.left >= other.right || area.bottom <= other.top || area.top >= other.bottom);
  const put = (thing: CollageSticker, parts: Parts, x: number, y: number, length: number, angle: number) => {
    areas.push(around(parts, x, y));
    placed.push({ ...thing, x: x / width, y: y / height, size: length / width, angle });
  };

  function onEdge(thing: CollageSticker, { size, angle }: Lying): void {
    const isClip = thing.drawing === "paper-clip";
    const held = thing.x > 0 && thing.y > 0 ? photoHeldBy(thing, { canvas, placements, angles }) : undefined;
    const own = held && holdsWell(thing, held) ? sizable.indexOf(held.photo) : -1;
    if (own >= 0) {
      const [atX, atY, length] = [thing.x * width, thing.y * height, thing.size * width], parts = pointsOf(thing, length, thing.angle), area = around(parts, atX, atY);
      if (area.left >= 0 && area.right <= width && area.top >= 0 && isFree(area) && !parts.points.some(([dx, dy]) => isPhotoAt(atX + dx, atY + dy, 0, (other) => other > own))) {
        areas.push(area);
        placed.push(thing);
        return;
      }
    }
    const all = photos.map((_, i) => photos.length - 1 - i);
    // Rather where it doesn't reach over to another photo.
    for (const these of own >= 0 ? [[own], all] : [all]) for (const isAlone of [true, false]) for (const along of isClip ? ALONG.clip : ALONG.tape) for (const i of these) {
      const { x, y, wide, tall, turn, cos, sin } = photos[i]!;
      const length = Math.min(size * short * scale, wide * 0.6);
      const inside = isClip ? length * (0.5 - CLIP_OUT) : 0;
      const [right, down] = [(along - 0.5) * wide, inside - tall / 2];
      const [atX, atY] = [x + right * cos - down * sin, y + right * sin + down * cos];
      const parts = pointsOf(thing, length, turn + angle), area = around(parts, atX, atY);
      if (area.left < 0 || area.right > width || area.top < 0 || !isFree(area)) continue;
      const counts = (other: number) => (isAlone ? other !== i : other > i);
      if (parts.points.some(([dx, dy]) => isPhotoAt(atX + dx, atY + dy, 0, counts))) continue;
      put(thing, parts, atX, atY, length, turnOf(turn + angle));
      return;
    }
  }

  /** A place, and how bad it is at least: rather below than above, where the eye starts, and not all in one place. */
  interface Place { readonly x: number; readonly y: number; readonly high: number; readonly near: number }
  const placeAt = (x: number, y: number): Place => ({
    x, y, high: (1 - y / height) * 0.12, near: placed.reduce((sum, other) => sum + 0.06 / (0.2 + Math.hypot(other.x - x / width, other.y - y / height)), 0),
  });

  /** How bad a place is, from 0 on. Undefined when it is none, or not better than `best`. `more` comes on top. */
  function lack(parts: Parts, { x, y, high, near }: Place, more = 0, best = Infinity): number | undefined {
    if (high + near + more >= best || !isFree(around(parts, x, y))) return undefined;
    const most = OUTSIDE * parts.points.length;
    let outside = 0;
    for (const [dx, dy] of parts.points) {
      const [atX, atY] = [x + dx, y + dy];
      if (atX < 0 || atY < 0 || atX > width || atY > height) {
        if (++outside > most) return undefined;
      } else if (isPhotoAt(atX, atY, apart)) return undefined;
    }
    const found = (outside / parts.points.length) * 0.7 + high + near + more;
    return found < best ? found : undefined;
  }

  let open: (readonly [number, number])[] | undefined;
  /** Where no photo is. With many photos, few places are left to try. */
  const openPlaces = () => (open ??= Array.from({ length: (PLACES + 1) ** 2 }, (_, i) => [((i % (PLACES + 1)) / PLACES) * width, (Math.floor(i / (PLACES + 1)) / PLACES) * height] as const)
    .filter(([x, y]) => !isPhotoAt(x, y)));

  function* beside(thing: CollageSticker, { size, angle }: Lying): Generator<undefined, void> {
    if (thing.x > 0 && thing.y > 0) {
      const [parts, x, y] = [pointsOf(thing, thing.size * width, thing.angle), thing.x * width, thing.y * height];
      if (lack(parts, placeAt(x, y)) !== undefined) {
        put(thing, parts, x, y, thing.size * width, thing.angle);
        return;
      }
    }
    // The best ones first, so that most are never looked at closely.
    const places = openPlaces().map(([x, y]) => placeAt(x, y)).sort((a, b) => a.high + a.near - b.high - b.near);
    for (const smaller of SMALLER) {
      const length = size * short * scale * smaller;
      let best: { readonly parts: Parts; readonly place: Place; readonly angle: number; readonly lack: number } | undefined;
      for (const [i, more] of OTHER_TURNS.entries()) {
        const parts = pointsOf(thing, length, angle + more);
        for (const [k, place] of places.entries()) {
          if (k % PLACES_IN_STEP === 0) yield;
          if (best && place.high + place.near + i * 0.05 >= best.lack) break;
          const found = lack(parts, place, i * 0.05, best?.lack);
          if (found !== undefined) best = { parts, place, angle: angle + more, lack: found };
        }
      }
      if (!best) continue;
      put(thing, best.parts, best.place.x, best.place.y, length, best.angle);
      return;
    }
  }

  for (const thing of things) {
    const how = lying[thing.drawing];
    if (how?.at === "edge") onEdge(thing, how);
    else if (how) yield* beside(thing, how);
    yield;
  }
  return placed;
}
