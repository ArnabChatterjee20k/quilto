import { changeSticker, changeText } from "@quilto/engine";
import type { CanvasSize, CollageSticker, CollageText, Point } from "@quilto/engine";
import { canvasOf, textsOf } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { stickerFrame } from "./sticker-drawing.ts";
import { EDGE_MARGIN, placeOnCanvas } from "./text-dragging.ts";
import { textFrame } from "./text-drawing.ts";
import type { TextFrame } from "./text-drawing.ts";
import { areaOf } from "./text-place.ts";
import { isIn, isOnPhoto, partBesidePhotos, partWhere } from "./unreadable-texts.ts";

/** Where the photos are, as `placeTiles` gives them. */
export interface PhotoPlaces {
  readonly placements: ArrayLike<number>;
  readonly angles: ArrayLike<number>;
}

/** With at least this part of it off the photos, a sticker was put beside them. */
const BESIDE = 0.6;
/** How much more of a photo or a title it can cover than before. */
const UNSEEN_PART = 0.05;
/** Places that are tried, across and down. */
const STEPS = 24;
/** Points that are looked at across the canvas, so that a thousand photos are asked only once about each. */
const POINTS = 400;

/** Where something was before the first of several sizes. */
interface Origin {
  readonly place: Point;
  readonly canvas: CanvasSize;
  /** Only for a sticker beside the photos. */
  readonly beside?: { readonly part: number; readonly onTitle: number; readonly title: TextFrame | undefined };
}

export interface OtherCanvas {
  /** The texts and stickers for a collage in another size. */
  move(before: CollageChoices, size: CollageChoices["size"]): Pick<CollageChoices, "texts" | "stickers">;
}

/**
 * Moves texts and stickers when the collage gets another size. They keep their place on it as a share. What would hang out is moved in, and a
 * sticker that was beside the photos stays beside them. Until the person moves something, each size goes by where it was in the first one,
 * so coming back to a size gives exactly the places it had.
 */
export function createOtherCanvas(photoPlaces: (choices: CollageChoices) => PhotoPlaces): OtherCanvas {
  /** By what has been moved, where that is now, and the canvas. */
  const origins = new Map<string, Origin>();
  const keyOf = (thing: CollageText | CollageSticker, { width, height }: CanvasSize) =>
    JSON.stringify([thing.id, thing.x, thing.y, thing.size, "width" in thing && thing.width, thing.angle, width, height]);

  return {
    move(before, size) {
      const [from, canvas] = [canvasOf(before.size), canvasOf(size)];
      let { texts, stickers } = before;
      const known = (thing: CollageText | CollageSticker) => origins.get(keyOf(thing, from));
      const isBack = ({ canvas: { width, height } }: Origin) => width === canvas.width && height === canvas.height;
      for (const text of before.texts) {
        const origin = known(text) ?? { place: placeOf(text), canvas: from };
        texts = changeText(texts, text.id, isBack(origin) ? origin.place
          : placeOnCanvas(textFrame({ ...text, ...origin.place }, origin.canvas), origin.canvas, textFrame({ ...text, ...origin.place }, canvas), canvas));
        origins.set(keyOf(texts.find(({ id }) => id === text.id)!, canvas), origin);
      }
      if (stickers.length === 0) return { texts, stickers };

      const titleOf = (choices: CollageChoices) => {
        const title = textsOf(choices).find(({ titleAt }) => titleAt);
        return title && textFrame(title, canvasOf(choices.size));
      };
      const after = { ...before, size, texts };
      const [photosBefore, titleBefore, titleAfter] = [photoPlaces(before), titleOf(before), titleOf(after)];
      let isFree: ((point: Point) => boolean) | undefined;
      const placed: TextFrame[] = [];
      for (const sticker of before.stickers) {
        const origin = known(sticker) ?? originOf(sticker, from, photosBefore, titleBefore);
        const start = { ...sticker, ...origin.place };
        const natural = placeOnCanvas(stickerFrame(start, origin.canvas), origin.canvas, stickerFrame(start, canvas), canvas);
        let place = isBack(origin) ? origin.place : natural;
        if (origin.beside && !isBack(origin)) {
          place = placeBeside(stickerFrame({ ...start, ...natural }, canvas), origin, origin.beside, canvas, (isFree ??= freePoints(photoPlaces(after), canvas)), titleAfter, placed);
        }
        stickers = changeSticker(stickers, sticker.id, place);
        const moved = stickers.find(({ id }) => id === sticker.id)!;
        origins.set(keyOf(moved, canvas), origin);
        if (origin.beside) placed.push(stickerFrame(moved, canvas));
      }
      return { texts, stickers };
    },
  };
}

const partOn = (frame: TextFrame, other: TextFrame) => partWhere(frame, ({ x, y }) => isIn(other, x, y));

function freePoints({ placements, angles }: PhotoPlaces, canvas: CanvasSize): (point: Point) => boolean {
  const known = new Map<number, boolean>();
  const step = canvas.width / POINTS;
  return ({ x, y }) => {
    const [column, row] = [Math.round(x / step), Math.round(y / step)];
    const key = row * POINTS * 8 + column;
    const isFree = known.get(key) ?? !isOnPhoto(column * step, row * step, placements, angles);
    known.set(key, isFree);
    return isFree;
  };
}

/** Only a few points in a frame are looked at, and in this one they reach as far as the sticker. */
const toItsEdges = (frame: TextFrame) => ({ ...frame, width: frame.width * 1.07, height: frame.height * 1.5 });

const placeOf = ({ x, y }: Point) => ({ x, y });

function originOf(sticker: CollageSticker, canvas: CanvasSize, { placements, angles }: PhotoPlaces, title: TextFrame | undefined): Origin {
  const frame = stickerFrame(sticker, canvas);
  const part = partBesidePhotos(toItsEdges(frame), placements, angles);
  return { place: placeOf(sticker), canvas, ...(part >= BESIDE && { beside: { part, onTitle: title ? partOn(frame, title) : 0, title } }) };
}

/** As shares of the canvas. As near as possible to where it was, or to the title that it was beside, and without room in the nearest corner. */
function placeBeside(frame: TextFrame, origin: Origin, { part, onTitle, title: titleBefore }: NonNullable<Origin["beside"]>, canvas: CanvasSize, isFree: (point: Point) => boolean, title: TextFrame | undefined, others: readonly TextFrame[]): Point {
  const reach = areaOf(0, 0, frame.width, frame.height, frame.angle);
  const wasBesideTitle = titleBefore && Math.abs(origin.place.y * origin.canvas.height - titleBefore.y) < (titleBefore.height + (reach.bottom * 2 * origin.canvas.width) / canvas.width) / 2;
  const edge = EDGE_MARGIN * canvas.width;
  const between = (at: number, size: number, length: number) => (size + edge > length / 2 ? length / 2 : Math.max(size + edge, Math.min(length - size - edge, at)));
  const wanted = title && wasBesideTitle ? { x: frame.x, y: between(title.y + ((origin.place.y * origin.canvas.height - titleBefore.y) * canvas.width) / origin.canvas.width, reach.bottom, canvas.height) } : { x: frame.x, y: frame.y };
  const isGood = ({ x, y }: Point) => {
    const there = { ...frame, x, y };
    return partWhere(toItsEdges(there), isFree) >= part - UNSEEN_PART && (!title || partOn(there, title) <= onTitle + UNSEEN_PART) && others.every((other) => partOn(there, other) <= UNSEEN_PART);
  };
  const along = (size: number, length: number, first: number) =>
    [first, ...(size + edge > length / 2 ? [] : Array.from({ length: STEPS + 1 }, (_, i) => size + edge + ((length - (size + edge) * 2) * i) / STEPS))];
  const across = along(reach.right, canvas.width, wanted.x);
  const distance = (one: Point) => Math.hypot(one.x - wanted.x, one.y - wanted.y);
  const nearest = along(reach.bottom, canvas.height, wanted.y).flatMap((y) => across.map((x) => ({ x, y }))).sort((a, b) => distance(a) - distance(b));
  const { x, y } = nearest.find(isGood) ?? {
    x: between(wanted.x < canvas.width / 2 ? 0 : canvas.width, reach.right, canvas.width), y: between(wanted.y < canvas.height / 2 ? 0 : canvas.height, reach.bottom, canvas.height),
  };
  return { x: x / canvas.width, y: y / canvas.height };
}
