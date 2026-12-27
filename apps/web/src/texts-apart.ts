import { changeText, isSame, textLimits } from "@quilto/engine";
import type { CanvasSize, CollageText } from "@quilto/engine";
import { insideOf, textsOf } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { OtherCanvas } from "./other-canvas.ts";
import { stickerFrame } from "./sticker-drawing.ts";
import { EDGE_MARGIN } from "./text-dragging.ts";
import { textFrame } from "./text-drawing.ts";
import type { TextFrame } from "./text-drawing.ts";
import { WIDEST } from "./text-fitting.ts";
import { areaOf, belowEachOther, evenlyBetween, isApart, liesOn, nearestFree, placeForText } from "./text-place.ts";
import type { Area, TakenAreas } from "./text-place.ts";
import { smallestToRead } from "./title-strip.ts";
import { asUnmovedAs, unmovedText } from "./unmoved-texts.ts";
import { lookWhereItLands } from "./unreadable-texts.ts";

/** What texts lie on, once the photos are in their new places. */
export interface BelowTexts extends Pick<TakenAreas, "faces" | "largePhoto"> {
  isBesidePhotos(frame: TextFrame): boolean;
}

interface Placed {
  readonly stored: CollageText;
  readonly area: Area;
  readonly isTitle: boolean;
  /** Nobody has moved it. */
  readonly isFree: boolean;
  /** Its size, as a part of the one it had. */
  readonly part?: number;
}

/** How much smaller all get with each try, until there is room. */
const SMALLER = 0.94;

/** With this much more of a text on another than before, it is said that there is no room. */
const MORE_COVERED = 0.25;

/** The texts one on the other as before `textsApart` brought smaller ones in front. The ones that came later stay on top. */
export function inFirstOrder(texts: readonly CollageText[]): readonly CollageText[] {
  const orderOf = ({ madeSmaller }: CollageText) => madeSmaller?.order ?? textLimits.texts;
  return texts.some(({ madeSmaller }) => madeSmaller?.order !== undefined) ? texts.toSorted((one, other) => orderOf(one) - orderOf(other)) : texts;
}

/** Of the smaller one, how much is on the other. */
function coveredPart(one: Area, other: Area): number {
  const [width, height] = [Math.min(one.right, other.right) - Math.max(one.left, other.left), Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top)];
  const size = ({ left, right, top, bottom }: Area) => (right - left) * (bottom - top);
  return width > 0 && height > 0 ? (width * height) / Math.min(size(one), size(other)) : 0;
}

/** By eye, two places are the same. In pixels of the canvas, as a share of its width. */
const SAME_PLACE = 0.001;

/** A title gets smaller on its own, to leave room for photos. The other texts follow where one would be larger than it now and wasn't before. */
function partBelowTitles(texts: readonly CollageText[], before: readonly CollageText[]): number {
  const sizeBefore = new Map(before.map(({ id, size }) => [id, size]));
  const [titles, others] = [texts.filter(({ titleAt }) => titleAt), texts.filter(({ titleAt }) => !titleAt)];
  return Math.min(1, ...titles.flatMap((title) => others.map((one) => {
    const [large, small] = [sizeBefore.get(title.id) ?? 0, sizeBefore.get(one.id) ?? Infinity];
    return small <= large && one.size > title.size ? ((small / large) * title.size) / one.size : 1;
  })));
}

/** What the titles leave free, from top to bottom. */
function betweenTitles(titles: readonly { readonly titleAt?: CollageText["titleAt"]; readonly area: Area }[], canvas: CanvasSize): readonly [number, number] {
  return [
    Math.max(0, ...titles.filter(({ titleAt }) => titleAt === "top").map(({ area }) => area.bottom)),
    Math.min(canvas.height, ...titles.filter(({ titleAt }) => titleAt === "bottom").map(({ area }) => area.top)),
  ];
}

/** Whether the texts lie on each other only because there was no room for all: `textsApart` puts them evenly then. So this is known after a reload too. */
function wereSpread(texts: readonly CollageText[], canvas: CanvasSize): boolean {
  const all = texts.map((text) => ({ titleAt: text.titleAt, area: areaIn(textFrame(text, canvas)) }));
  const areas = all.filter(({ titleAt }) => !titleAt).map(({ area }) => area);
  const [top, bottom] = betweenTitles(all.filter(({ titleAt }) => titleAt), canvas);
  if (areas.length < 2 || belowEachOther(areas, top, bottom, 0)) return false;
  return evenlyBetween(areas, top, bottom).every((y, i) => Math.abs(y - middleOf(areas[i]!).y) < SAME_PLACE * canvas.width);
}

const areaIn = ({ x, y, width, height, angle }: TextFrame) => areaOf(x, y, width, height, angle);
const middleOf = ({ left, right, top, bottom }: Area) => ({ x: (left + right) / 2, y: (top + bottom) / 2 });
const movedTo = ({ left, right, top, bottom }: Area, { x, y }: { readonly x: number; readonly y: number }) => areaOf(x, y, right - left, bottom - top, 0);

/**
 * The texts of `after`, which has another size than `before`. They can have come to lie on each other. The ones that nobody has moved
 * make room first, and then those that a person has put somewhere, but not where the person has put one on another. Without room for
 * all, they get smaller together. If they could hardly be read then, they lie on each other with the smaller ones in front. `noRoom` runs
 * when they do, and when a text covers much more than before of one that it was put on. The same list when all can stay. The other sizes still go by where they were in the first one, which `otherCanvas` knows.
 */
export function textsApart(after: CollageChoices, before: CollageChoices, below: BelowTexts, otherCanvas: Pick<OtherCanvas, "areTextsBack" | "firstOf" | "noteFound">, noRoom = () => {}): readonly CollageText[] {
  const { texts } = after;
  if (texts.length < 2 || texts.every(({ titleAt }) => titleAt)) return texts;
  const [canvas, canvasBefore] = [insideOf(after), insideOf(before)];
  const storedOf = new Map(texts.map((text) => [text.id, text]));
  const areasBefore = new Map(textsOf(before).map((text) => [text.id, areaIn(textFrame(text, canvasBefore))]));
  const things = textsOf(after).map((drawn, i): Placed => ({
    stored: texts[i]!, area: areaIn(textFrame(drawn, canvas)), isTitle: drawn.titleAt !== undefined, isFree: unmovedText(texts[i]!) !== undefined && drawn.angle === 0,
  }));
  const hadNoRoom = wereSpread(textsOf(before), canvasBefore);
  // More words can have brought it onto another where there was little room. Nobody put it there.
  const grown = new Set(before.texts.filter(({ madeSmaller }) => madeSmaller?.isChanged).map(({ id }) => id));
  const isPutThere = (one: Placed, other: Placed) => {
    if (grown.has(one.stored.id) || grown.has(other.stored.id)) return false;
    const [a, b] = [areasBefore.get(one.stored.id), areasBefore.get(other.stored.id)];
    return !hadNoRoom && !(one.isFree && other.isFree) && a !== undefined && b !== undefined && liesOn(a, b);
  };
  const titles = things.filter(({ isTitle }) => isTitle);
  const others = things.filter(({ isTitle }) => !isTitle);
  const all = [...others.filter(({ isFree }) => !isFree), ...others.filter(({ isFree }) => isFree)];
  const faces = [...below.faces, ...after.stickers.filter(({ findsPlace }) => !findsPlace).map((sticker) => areaIn(stickerFrame(sticker, canvas)))];
  const edge = EDGE_MARGIN * canvas.width;

  const oneAfterTheOther = (inOrder: readonly Placed[], gap: number): ReadonlyMap<Placed, Area> | undefined => {
    const areas = new Map(titles.map((title) => [title, title.area]));
    for (const one of inOrder) {
      const taken = [...areas].filter(([other]) => !isPutThere(one, other)).map(([, area]) => area);
      areas.set(one, one.area);
      if (isApart(one.area, taken)) continue;
      const [width, height, middle] = [one.area.right - one.area.left, one.area.bottom - one.area.top, middleOf(one.area)];
      const withGaps = taken.map(({ left, right, top, bottom }) => ({ left: left - gap, right: right + gap, top: top - gap, bottom: bottom + gap }));
      const offFaces = one.isFree && movedTo(one.area, { x: middle.x, y: placeForText(width, height, canvas, { texts: withGaps, faces, largePhoto: below.largePhoto }, edge, middle.y / canvas.height) * canvas.height });
      const place = offFaces && isApart(offFaces, taken) ? middleOf(offFaces) : nearestFree(one.area, taken, canvas, gap);
      if (!place) return undefined;
      areas.set(one, movedTo(one.area, place));
    }
    return areas;
  };
  const inOneColumn = (inOrder: readonly Placed[], middlesIn: (areas: readonly Area[], top: number, bottom: number) => readonly number[] | undefined): ReadonlyMap<Placed, Area> | undefined => {
    const middles = middlesIn(inOrder.map(({ area }) => area), ...betweenTitles(titles.map(({ stored, area }) => ({ titleAt: stored.titleAt, area })), canvas));
    return middles && new Map(inOrder.map((one, i) => [one, movedTo(one.area, { x: middleOf(one.area).x, y: middles[i]! })]));
  };
  const hasPairs = all.some((one, i) => all.slice(i + 1).some((other) => isPutThere(one, other)));
  const belowInOrder = (inOrder: readonly Placed[], gap: number) => (hasPairs ? undefined : inOneColumn(inOrder, (areas, top, bottom) => belowEachOther(areas, top, bottom, gap)));
  const gap = edge / 2;
  const roomFor = (inOrder: readonly Placed[]) => oneAfterTheOther(inOrder, gap) ?? belowInOrder(inOrder, gap) ?? oneAfterTheOther(inOrder, 0) ?? belowInOrder(inOrder, 0);
  const smallest = Math.max(textLimits.minSize, smallestToRead(canvas));
  /** One that is smaller already stays as it is. */
  const partOf = ({ size }: CollageText, part: number) => Math.max(part, Math.min(1, smallest / size));
  const smaller = (part: number) => all.map((one): Placed => {
    const own = partOf(one.stored, part);
    const { x, y } = middleOf(one.area);
    return own === 1 ? one : { ...one, part: own, area: areaOf(x, y, (one.area.right - one.area.left) * own, (one.area.bottom - one.area.top) * own, 0) };
  });
  const areBack = otherCanvas.areTextsBack(texts, canvas); // Then all stay as they were in this size.
  let part = areBack ? 1 : partBelowTitles(textsOf(after), textsOf(before));
  let tried: readonly Placed[] = part < 1 ? smaller(part) : all;
  let areas = areBack ? new Map<Placed, Area>() : roomFor(tried);
  while (!areas && tried.some(({ stored, part: own = 1 }) => own > partOf(stored, 0))) areas = roomFor((tried = smaller((part *= SMALLER))));
  const isCrowded = areBack ? wereSpread(textsOf(after), canvas) : !areas;
  if (!areas) {
    areas = inOneColumn(tried, evenlyBetween); // Also those that a person has put on another, or others would be hidden.
  }
  const placed = new Map(tried.map((one) => [one.stored, one]));
  const drawnAt = things.map((one) => ({ id: one.stored.id, area: areas?.get(placed.get(one.stored) ?? one) ?? one.area }));
  const coversMore = drawnAt.some(({ id, area }, i) => drawnAt.slice(i + 1).some((other) => {
    const [a, b] = [areasBefore.get(id), areasBefore.get(other.id)];
    return a && b && liesOn(area, other.area) && coveredPart(area, other.area) > coveredPart(a, b) + MORE_COVERED;
  }));
  if (isCrowded || coversMore) noRoom();

  let done = things.map((one): CollageText => {
    const { stored, area, isTitle } = one;
    if (isTitle) return stored;
    const now = placed.get(stored)!;
    const own = now.part ?? 1;
    const [from, to] = [middleOf(area), middleOf(areas?.get(now) ?? area)];
    const hasMoved = own !== 1 || !isSame(from, to);
    let next = hasMoved ? asUnmovedAs(stored, changeText([stored], stored.id, { x: stored.x + (to.x - from.x) / canvas.width, y: stored.y + (to.y - from.y) / canvas.height, size: stored.size * own, width: stored.width * own })[0]!) : stored;
    const lookFrom = unmovedText(stored)?.lookFrom;
    // It can come to lie on photos, or beside them.
    if (lookFrom && !stored.hasUsualColor) next = asUnmovedAs(next, changeText([next], next.id, lookWhereItLands(lookFrom, below.isBesidePhotos(textFrame({ ...next, width: WIDEST }, canvas)), after.background))[0]!);
    if (hasMoved) otherCanvas.noteFound(stored, next, canvas);
    return next;
  });
  if (tried !== all) {
    // Also for those that only made room. In a size with room for all, `otherCanvas` takes it back.
    done = done.map((text, i) => {
      const [stored, first] = [texts[i]!, otherCanvas.firstOf(text, canvas)];
      return text.titleAt ? text : asUnmovedAs(text, { ...text, madeSmaller: { part: (placed.get(stored)?.part ?? 1) * (stored.madeSmaller?.part ?? 1), ...(first && { first }) } });
    });
  }
  if (!isCrowded) return isSame(done, texts) ? texts : done;
  /** In whole pixels, so that those of the same size keep their order. */
  const height = ({ titleAt, id }: CollageText) => {
    const { top, bottom } = placed.get(storedOf.get(id)!)?.area ?? { top: 0, bottom: 0 };
    return titleAt ? 0 : Math.round(bottom - top);
  };
  const inFront = done.toSorted((one, other) => height(other) - height(one));
  if (inFront.every((text, i) => text === done[i])) return isSame(done, texts) ? texts : done;
  const orders = new Map(texts.map(({ id }, order) => [id, order]));
  const marked = inFront.map((text) => asUnmovedAs(text, { ...text, madeSmaller: { part: 1, ...text.madeSmaller, order: orders.get(text.id)! } }));
  return isSame(marked, texts) ? texts : marked;
}
