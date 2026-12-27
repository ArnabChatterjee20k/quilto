import { changeSticker, changeText, isSame } from "@quilto/engine";
import type { CanvasSize, CollageSticker, CollageText, FirstPlace, Point } from "@quilto/engine";
import { inLookOf, insideOf, textsOf, withoutFit } from "./collage-choices.ts";
import type { CollageChoices, Page } from "./collage-choices.ts";
import type { Freeform } from "./freeform.ts";
import { stickerFrame } from "./sticker-drawing.ts";
import { EDGE_MARGIN, placeOnCanvas } from "./text-dragging.ts";
import { textFrame } from "./text-drawing.ts";
import type { TextFrame } from "./text-drawing.ts";
import { areaOf } from "./text-place.ts";
import { inFirstOrder } from "./texts-apart.ts";
import { asUnmovedAs } from "./unmoved-texts.ts";
import { isIn, isOnPhoto, partBesidePhotos, partWhere } from "./unreadable-texts.ts";

/** Where the photos are, as `placeTiles` gives them. */
export interface PhotoPlaces {
  readonly placements: ArrayLike<number>;
  readonly angles: ArrayLike<number>;
}

/** With at least this part of it off the photos, a sticker was put beside them. */
const BESIDE = 0.6;
/** How much more of a photo or a title it can cover than before, without anybody seeing it. */
const UNSEEN_PART = 0.05;
/** To cover nothing more, it goes at most this many times its own size away, and less far for less. */
const FARTHEST = 3;
/** With more than this newly on photos, it is better off in a corner. */
const MOSTLY = 0.5;
/** Places that are tried, across and down. */
const STEPS = 24;
/** Points that are looked at across the canvas, so that a thousand photos are asked only once about each. */
const POINTS = 400;

interface Place {
  /** Of a text also its size, because where there is little room, all texts get smaller. */
  readonly place: Point & Partial<Pick<CollageText, "size" | "width" | "madeSmaller">>;
  readonly canvas: CanvasSize;
}

/** Where something was before the first of several sizes. */
interface Origin extends Place {
  /** Only for a sticker beside the photos. */
  readonly beside?: { readonly part: number; readonly onTitle: number; readonly title: TextFrame | undefined };
}

export interface OtherCanvas {
  /** The texts, the stickers and what was placed by hand, for a collage in another size, and the pages that aren't open, or wait. */
  move(before: CollageChoices, size: CollageChoices["size"]): Pick<CollageChoices, "texts" | "stickers" | "arrangement" | "pages" | "aside">;
  /** Whether this size gave it back the place that it once had here, among the same photos. */
  isBack(sticker: CollageSticker, choices: CollageChoices): boolean;
  /** Whether this size gave all of these exactly the places and sizes that they once had here, and they still have the same words and letters. */
  areTextsBack(texts: readonly CollageText[], canvas: CanvasSize): boolean;
  /** What a text was like in the first size. */
  firstOf(text: CollageText, canvas: CanvasSize): FirstPlace | undefined;
  /** It went on to another place in this size, but the other sizes still go by where it was in the first one. */
  noteFound(before: CollageText | CollageSticker, after: CollageText | CollageSticker, canvas: CanvasSize): void;
}

interface KnownPlace extends Place {
  /** As in `Known`, when it was there. */
  readonly among: string;
  /** Of a text, what its height goes by apart from its size. */
  readonly look?: string;
}

interface Known {
  readonly origin: Origin;
  /** What it was moved among, see `surroundings`. */
  readonly among: string;
  /** The places that it had in other sizes, for the way back. */
  readonly places: readonly KnownPlace[];
}

/**
 * Moves texts and stickers when the collage gets another size. They keep their place on it as a share. What would hang out is moved in, and a
 * sticker that was beside the photos stays beside them. Until the person moves something, each size goes by where it was in the first one,
 * so coming back to a size gives exactly the places it had. `pageMoved` finishes a page that isn't open, for which no later frame does that. When the title or the photos' places are others by then, it goes by what it is among now.
 */
export function createOtherCanvas(
  photoPlaces: (choices: CollageChoices) => PhotoPlaces, freeform?: Pick<Freeform, "arrangementIn" | "firstOf">,
  pageMoved: (after: CollageChoices, before: CollageChoices) => CollageChoices = (after) => after,
): OtherCanvas {
  /** By what has been moved, where that is now, and the canvas. */
  const knownThings = new Map<string, Known>();
  const keyOf = (thing: CollageText | CollageSticker, { width, height }: CanvasSize) =>
    JSON.stringify([thing.id, thing.x, thing.y, thing.size, "width" in thing && thing.width, thing.angle, width, height]);
  const amongIn = (choices: CollageChoices) => surroundings(freeform ? { ...choices, arrangement: freeform.firstOf(choices.arrangement) } : choices);

  const isOnCanvas = (canvas: CanvasSize) => (place: Place) => isSameCanvas(place.canvas, canvas);

  function movedTexts(before: CollageChoices, size: CollageChoices["size"], among: string): readonly CollageText[] {
    const [from, canvas] = [insideOf(before), insideOf({ ...before, size })];
    const known = inFirstOrder(before.texts).map((text) => {
      const { origin, places }: Pick<Known, "origin" | "places"> = knownThings.get(keyOf(text, from)) ?? knownFrom(text, from, among);
      // As it is left now. With texts that came later, it isn't as the first size alone would have it.
      return { text, origin, places: [{ place: placeOfText(text), canvas: from, among, look: lookOf(text) }, ...places.filter((place) => !isOnCanvas(from)(place))] };
    });
    const areAllKnown = known.every(({ places }) => places.some(isOnCanvas(canvas)));
    return known.map(({ text, origin, places }) => {
      const start = { ...text, ...origin.place };
      const back = places.find(isOnCanvas(canvas))?.place;
      // All get smaller by the same part, so a size from before is only for all of them.
      const moved = asUnmovedAs(text, changeText([text], text.id, back && (areAllKnown || !back.madeSmaller) ? back : { ...origin.place, ...placeOnCanvas(textFrame(start, origin.canvas), origin.canvas, textFrame(start, canvas), canvas) })[0]!);
      knownThings.set(keyOf(moved, canvas), { origin, among, places });
      return moved;
    });
  }

  /** Its stickers and what was placed by hand keep their shares. */
  function movedPage(page: Page, shared: CollageChoices, size: CollageChoices["size"]): Page {
    const before = inLookOf(shared, page);
    const { texts, layout } = pageMoved({ ...before, size, texts: movedTexts(before, size, amongIn(before)) }, before);
    return isSame([texts, layout], [page.texts, page.layout]) ? page : { ...page, texts, layout };
  }

  return {
    isBack(sticker, choices) {
      const canvas = insideOf(choices);
      const known = knownThings.get(keyOf(sticker, canvas));
      return known !== undefined && known.places.some((one) => one.among === amongIn(choices) && isSameCanvas(one.canvas, canvas) && isSame(one.place, placeOf(sticker)));
    },
    areTextsBack: (texts, canvas) => texts.every((text) => knownThings.get(keyOf(text, canvas))?.places.some((one) => isOnCanvas(canvas)(one) && one.look === lookOf(text) && isSame(one.place, placeOfText(text)))),
    firstOf(text, canvas) {
      const origin = knownThings.get(keyOf(text, canvas))?.origin;
      if (origin?.place.size === undefined || origin.place.width === undefined) return undefined;
      const { place: { x, y, size, width }, canvas: { width: across, height: down } } = origin;
      return { x, y, size, width, canvas: { width: across, height: down } };
    },
    noteFound(before, after, canvas) {
      const known = knownThings.get(keyOf(before, canvas));
      if (known) knownThings.set(keyOf(after, canvas), known);
    },
    move(before, size) {
      const [from, canvas] = [insideOf(before), insideOf({ ...before, size })];
      let { stickers } = before;
      const among = amongIn(before);
      const texts = movedTexts(before, size, among);
      const pages = before.pages && { before: before.pages.before.map((page) => movedPage(page, before, size)), after: before.pages.after.map((page) => movedPage(page, before, size)) };
      const aside = before.aside && before.aside.map((page) => movedPage(page, before, size));
      const find = (thing: CollageSticker) => knownThings.get(keyOf(thing, from));
      const note = (moved: CollageSticker, origin: Origin, places: readonly KnownPlace[]) => knownThings.set(keyOf(moved, canvas), { origin, among, places });
      const arrangement = freeform ? freeform.arrangementIn(before, { ...before, size, texts }) : before.arrangement;
      if (stickers.length === 0) return { texts, stickers, arrangement, pages, aside };

      const titleOf = (choices: CollageChoices) => {
        const title = textsOf(choices).find(({ titleAt }) => titleAt);
        return title && textFrame(title, insideOf(choices));
      };
      const after = { ...before, size, texts, arrangement };
      const [photosBefore, titleBefore, titleAfter] = [photoPlaces(before), titleOf(before), titleOf(after)];
      let isFree: ((point: Point) => boolean) | undefined;
      const placed: TextFrame[] = [];
      for (const sticker of before.stickers) {
        const last = find(sticker);
        const here = { place: placeOf(sticker), canvas: from, among };
        const isAsBefore = last?.among === among;
        const origin = isAsBefore ? last.origin : originOf(sticker, from, photosBefore, titleBefore);
        const places = [...(last?.places ?? []).filter((place) => isAsBefore || !isSameCanvas(place.canvas, from)), ...(isAsBefore ? [] : [here])];
        const start = { ...sticker, ...origin.place };
        const back = places.find(isOnCanvas(canvas))?.place;
        let place = back ?? placeOnCanvas(stickerFrame(start, origin.canvas), origin.canvas, stickerFrame(start, canvas), canvas);
        if (origin.beside && !(back && isSameCanvas(origin.canvas, canvas))) {
          place = placeBeside(stickerFrame({ ...start, ...place }, canvas), origin, origin.beside, canvas, (isFree ??= freePoints(photoPlaces(after), canvas)), titleAfter, placed);
        }
        stickers = changeSticker(stickers, sticker.id, place);
        const moved = stickers.find(({ id }) => id === sticker.id)!;
        note(moved, origin, places);
        if (origin.beside) placed.push(stickerFrame(moved, canvas));
      }
      return { texts, stickers, arrangement, pages, aside };
    },
  };
}

const isSameCanvas = (one: CanvasSize, other: CanvasSize) => one.width === other.width && one.height === other.height;

/** What decides where the photos and the title are, apart from the size and the room that is left for it. */
function surroundings({ photoIds, placesTaken, replacedShapes, largePhotoIds, layout, isFreeform, arrangement, gap, margin, texts }: CollageChoices): string {
  const titles = texts.filter(({ titleAt }) => titleAt);
  return JSON.stringify([photoIds, placesTaken, replacedShapes, largePhotoIds, withoutFit(layout), isFreeform, isFreeform && arrangement, gap, margin, titles.map((title) => ({ ...title, x: 0, y: 0 }))]);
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
const placeOfText = ({ x, y, size, width, madeSmaller }: CollageText) => ({ x, y, size, width, madeSmaller });

/** As far as the text itself still has what it was like in the first size: after a change, or in a collage that was opened again. */
function knownFrom(text: CollageText, from: CanvasSize, among: string): Pick<Known, "origin" | "places"> {
  const { part = 1, first, isChanged } = text.madeSmaller ?? {};
  const own = { size: text.size / part, width: text.width / part };
  const isAsLarge = first && isAbout(own.size, first.size) && isAbout(own.width, first.width);
  const { x, y } = first ?? text;
  const place: Origin["place"] = { x, y, ...(isAsLarge ? { size: first.size, width: first.width } : own), madeSmaller: undefined };
  const origin: Origin = { place, canvas: first?.canvas ?? from };
  return { origin, places: isAsLarge ? [{ ...origin, among, ...(!isChanged && { look: lookOf(text) }) }] : [] };
}

const lookOf = ({ words, font, angle, backing }: CollageText) => JSON.stringify([words, font, angle, backing.kind]);
const isAbout = (one: number, other: number) => Math.abs(one - other) < 1e-9;

function originOf(sticker: CollageSticker, canvas: CanvasSize, { placements, angles }: PhotoPlaces, title: TextFrame | undefined): Origin {
  const frame = stickerFrame(sticker, canvas);
  const part = partBesidePhotos(toItsEdges(frame), placements, angles);
  return { place: placeOf(sticker), canvas, ...(part >= BESIDE && { beside: { part, onTitle: title ? partOn(frame, title) : 0, title } }) };
}

/** As shares of the canvas. Near to where it was, or to the title that it was beside, with little of it on photos. Without such a place it is in the nearest corner. */
function placeBeside(frame: TextFrame, origin: Origin, { part, onTitle, title: titleBefore }: NonNullable<Origin["beside"]>, canvas: CanvasSize, isFree: (point: Point) => boolean, title: TextFrame | undefined, others: readonly TextFrame[]): Point {
  const reach = areaOf(0, 0, frame.width, frame.height, frame.angle);
  const wasBesideTitle = titleBefore && Math.abs(origin.place.y * origin.canvas.height - titleBefore.y) < (titleBefore.height + (reach.bottom * 2 * origin.canvas.width) / canvas.width) / 2;
  const edge = EDGE_MARGIN * canvas.width;
  const between = (at: number, size: number, length: number) => (size + edge > length / 2 ? length / 2 : Math.max(size + edge, Math.min(length - size - edge, at)));
  const wanted = title && wasBesideTitle ? { x: frame.x, y: between(title.y + ((origin.place.y * origin.canvas.height - titleBefore.y) * canvas.width) / origin.canvas.width, reach.bottom, canvas.height) } : { x: frame.x, y: frame.y };
  const isOffOthers = (there: TextFrame) => (!title || partOn(there, title) <= onTitle + UNSEEN_PART) && others.every((other) => partOn(there, other) <= UNSEEN_PART);
  const along = (size: number, length: number, first: number) =>
    [first, ...(size + edge > length / 2 ? [] : Array.from({ length: STEPS + 1 }, (_, i) => size + edge + ((length - (size + edge) * 2) * i) / STEPS))];
  const across = along(reach.right, canvas.width, wanted.x);
  const distance = (one: Point) => Math.hypot(one.x - wanted.x, one.y - wanted.y) / Math.max(frame.width, frame.height);
  const nearest = along(reach.bottom, canvas.height, wanted.y).flatMap((y) => across.map((x) => ({ x, y, away: distance({ x, y }) }))).sort((a, b) => a.away - b.away);
  let best: { readonly place: Point; readonly cost: number } | undefined;
  for (const { x, y, away } of nearest) {
    if (away >= (best?.cost ?? FARTHEST)) break;
    const there = { ...frame, x, y };
    const covered = part - partWhere(toItsEdges(there), isFree);
    const cost = away + (covered <= UNSEEN_PART ? 0 : covered * FARTHEST);
    if (covered <= MOSTLY && cost < (best?.cost ?? Infinity) && isOffOthers(there)) best = { place: { x, y }, cost };
  }
  const { x, y } = best?.place ?? {
    x: between(wanted.x < canvas.width / 2 ? 0 : canvas.width, reach.right, canvas.width), y: between(wanted.y < canvas.height / 2 ? 0 : canvas.height, reach.bottom, canvas.height),
  };
  return { x: x / canvas.width, y: y / canvas.height };
}
