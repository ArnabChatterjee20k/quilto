import { changeText, isSame } from "@quilto/engine";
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
}

/** Texts that cover another one because the canvas had no room for all, where they couldn't be spread evenly. */
const withoutRoom = new WeakSet<CollageText>();

/** By eye, two places are the same. In pixels of the canvas, as a share of its width. */
const SAME_PLACE = 0.001;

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
 * make room first, and then those that a person has put somewhere, but not where the person has put one on another. The same list when
 * all can stay. The other sizes still go by where they were in the first one, which `noteFound` is for.
 */
export function textsApart(after: CollageChoices, before: CollageChoices, below: BelowTexts, noteFound: OtherCanvas["noteFound"]): readonly CollageText[] {
  const { texts } = after;
  if (texts.length < 2 || texts.every(({ titleAt }) => titleAt)) return texts;
  const [canvas, canvasBefore] = [insideOf(after), insideOf(before)];
  const storedBefore = new Map(before.texts.map((text) => [text.id, text]));
  const areasBefore = new Map(textsOf(before).map((text) => [text.id, areaIn(textFrame(text, canvasBefore))]));
  const things = textsOf(after).map((drawn, i): Placed => ({
    stored: texts[i]!, area: areaIn(textFrame(drawn, canvas)), isTitle: drawn.titleAt !== undefined, isFree: unmovedText(texts[i]!) !== undefined && drawn.angle === 0,
  }));
  const hadNoRoom = wereSpread(textsOf(before), canvasBefore);
  const isPutThere = (one: Placed, other: Placed) => {
    const [a, b] = [areasBefore.get(one.stored.id), areasBefore.get(other.stored.id)];
    return !hadNoRoom && !(one.isFree && other.isFree) && a !== undefined && b !== undefined && liesOn(a, b) && ![one, other].some(({ stored }) => withoutRoom.has(storedBefore.get(stored.id)!));
  };
  const titles = things.filter(({ isTitle }) => isTitle);
  const others = things.filter(({ isTitle }) => !isTitle);
  const inOrder = [...others.filter(({ isFree }) => !isFree), ...others.filter(({ isFree }) => isFree)];
  const faces = [...below.faces, ...after.stickers.filter(({ findsPlace }) => !findsPlace).map((sticker) => areaIn(stickerFrame(sticker, canvas)))];
  const edge = EDGE_MARGIN * canvas.width;

  const oneAfterTheOther = (gap: number): ReadonlyMap<Placed, Area> | undefined => {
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
  const inOneColumn = (middlesIn: (areas: readonly Area[], top: number, bottom: number) => readonly number[] | undefined): ReadonlyMap<Placed, Area> | undefined => {
    if (inOrder.some((one, i) => inOrder.slice(i + 1).some((other) => isPutThere(one, other)))) return undefined;
    const middles = middlesIn(inOrder.map(({ area }) => area), ...betweenTitles(titles.map(({ stored, area }) => ({ titleAt: stored.titleAt, area })), canvas));
    return middles && new Map(inOrder.map((one, i) => [one, movedTo(one.area, { x: middleOf(one.area).x, y: middles[i]! })]));
  };
  const gap = edge / 2;
  const areas = oneAfterTheOther(gap) ?? inOneColumn((all, top, bottom) => belowEachOther(all, top, bottom, gap)) ?? oneAfterTheOther(0)
    ?? inOneColumn((all, top, bottom) => belowEachOther(all, top, bottom, 0)) ?? inOneColumn(evenlyBetween);

  const done = things.map((one): CollageText => {
    const { stored, area, isTitle } = one;
    if (isTitle) return stored;
    const there = areas?.get(one) ?? area;
    const hasMoved = there !== area;
    let next = hasMoved ? asUnmovedAs(stored, changeText([stored], stored.id, { x: stored.x + (there.left - area.left) / canvas.width, y: stored.y + (there.top - area.top) / canvas.height })[0]!) : stored;
    const lookFrom = unmovedText(stored)?.lookFrom;
    // It can come to lie on photos, or beside them.
    if (lookFrom && !stored.hasUsualColor) next = asUnmovedAs(next, changeText([next], next.id, lookWhereItLands(lookFrom, below.isBesidePhotos(textFrame({ ...next, width: WIDEST }, canvas)), after.background))[0]!);
    if (hasMoved) noteFound(stored, next, canvas);
    if (!areas) withoutRoom.add(next);
    return next;
  });
  return isSame(done, texts) ? texts : done;
}
