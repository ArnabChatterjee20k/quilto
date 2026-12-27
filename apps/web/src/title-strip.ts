import type { Background, CanvasSize, CollageText, PatternBackground, PatternShape, TitleRoom, TitleStrip } from "@quilto/engine";
import { isSame, textLimits } from "@quilto/engine";
import { clearestOn, clearestOnColors, colorsOf, contrast, coveredPart, INK, LITTLE_COVERED, READABLE_CONTRAST, WHITE } from "./background-choices.ts";
import { isWordCutOff, SHADOW_OPACITY, textFit, textFrame, wordFrames } from "./text-drawing.ts";
import type { WordFrame } from "./text-drawing.ts";
import { WIDEST, withWholeWords } from "./text-fitting.ts";
import { canBeBareLook, changingLookOf, hasChosenColor, isLookForPhotos, isOnBackground, lookNameOf, lookOn } from "./text-looks.ts";
import { hasTextFonts, loadedFileCount } from "./text-fonts.ts";

/** What a strip can take of the height that photos would have without it. A larger title gets smaller letters. */
const MOST_FOR_TITLE = 0.4;
/** What both can. */
const MOST_FOR_BOTH = 0.6;
/** On a wide canvas, several texts fit only with letters smaller than a person can choose, because sizes are parts of the width. */
const LEAST_SIZE = textLimits.minSize / 4;
/** Free between two texts, as a part of what is free above and below them. */
const PART_BETWEEN = 0.5;
/** Free above and below the title, as a part of the margin and at least as a share of the canvas's width. */
const PART_OF_MARGIN = 0.65;
const LEAST_BESIDE = 0.018;
/** Parts of the canvas's shorter side. Before letters get smaller than the first, less is left free around several texts. Below the second, they are hard to read. */
const [READABLE_SIZE, HARD_TO_READ] = [0.045, 0.03];
/** The size of the smallest letters that can be read, as a text has it. */
export const smallestToRead = ({ width, height }: CanvasSize): number => (HARD_TO_READ * Math.min(width, height)) / width;
/** As a part of the canvas's shorter side. */
const LEAST_BESIDE_SMALL = 0.02;
/** What letters that need more than that leave free, above and below together. */
const LEAST_BESIDE_LETTERS = 0.004;
/** Canvas pixels. Browsers can calculate a little differently. */
const UNSEEN = 0.5;
/** Apps for stories put their own buttons over this share of the height, at the top and at the bottom. */
const COVERED_BY_APPS = 250 / 1920;

/** The title and the other texts beside the photos. */
export interface PlacedTitles {
  /** Where they are drawn, and in which size, in the order they were given in. */
  readonly texts: readonly CollageText[];
  /** What the photos leave free for them. */
  readonly room: TitleRoom;
}

/** How much of the canvas apps cover at the top, and as much at the bottom. Nothing in other shapes than a story's. */
export function coveredByApps({ width, height }: CanvasSize): number {
  return Math.abs(width / height - 9 / 16) < 0.005 ? height * COVERED_BY_APPS : 0;
}

/** The places of the same texts, by all that they depend on. Neither the background nor anything about the photos matters here. */
interface Memory {
  readonly placed: Map<string, PlacedTitles>;
  /** Where they were in the device's font, because their own hasn't arrived. */
  readonly early: Map<string, { readonly places: PlacedTitles; readonly at: number }>;
  readonly withNext: WeakMap<CollageText, Memory>;
}
const newMemory = (): Memory => ({ placed: new Map(), early: new Map(), withNext: new WeakMap() });
const memory = newMemory();
/** Everything that was made with a title's early places before this has them written down. */
const forgottenAt = new WeakMap<CollageText, number>();
let clock = 0;
/** Kept without their room: an earlier visit had their font, so that is where their photos belong. */
const openedTitles = new WeakSet<CollageText>();
/** What the photos of the opened collage left free at each edge. */
let keptStrips: Partial<Record<TitleRoom["side"], { readonly for: string; readonly strip: TitleStrip }>> = {};
let usesEarly = false;

/** Lays photos out with the room that titles had before their font arrived, until `forgetEarlyRooms`. */
export function withEarlyRooms<Result>(layOut: () => Result): Result {
  usesEarly = true;
  try {
    return layOut();
  } finally {
    usesEarly = false;
  }
}

/** Everything that was made with them has its places written down. */
export function forgetEarlyRooms(titles: Iterable<CollageText>): void {
  for (const title of titles) forgottenAt.set(title, ++clock);
}

const sides = ["top", "bottom"] as const;
const stripIn = (room: TitleRoom | undefined, side: TitleRoom["side"]): TitleStrip | undefined => (room?.side === side ? room : room?.other);
const isClearOfApps = (titles: readonly CollageText[]) => titles.some(({ clearOfApps }) => clearOfApps);

/** Call it before the titles are placed. They keep the room they had until something changes that its height goes by, so a font that arrives moves no photo. */
export function noteOpenedTitles(titles: readonly CollageText[], canvas: CanvasSize, margin: number, room: TitleRoom | undefined): void {
  keptStrips = {};
  for (const side of sides) {
    const there = titles.filter(({ titleAt }) => titleAt === side);
    const strip = stripIn(room, side);
    if (strip && there.length > 0 && Boolean(strip.keepsCornersOut) === isClearOfApps(there)) keptStrips[side] = { for: heightGoesBy(there, canvas, margin), strip };
    else for (const title of there) openedTitles.add(title);
  }
}

const heightGoesBy = (titles: readonly CollageText[], { width, height }: CanvasSize, margin: number) =>
  JSON.stringify([titles.map(({ id, words, size, font, backing, titleAt, clearOfApps }) => [id, words, size, font, backing.kind, titleAt, clearOfApps]), width, height, margin]);

/**
 * The texts with a `titleAt` between the canvas's edges and the photos, those at the same edge below each other. Each strip takes part of the margin, so
 * they aren't farther from the photos than from the edge. `margin` is in canvas pixels.
 */
export function placeTitles(titles: readonly CollageText[], canvas: CanvasSize, margin: number): PlacedTitles {
  let known = memory;
  for (const title of titles) {
    if (!known.withNext.has(title)) known.withNext.set(title, newMemory());
    known = known.withNext.get(title)!;
  }
  const on = [canvas.width, canvas.height, margin].join(" ");
  const early = known.early.get(on);
  const isEarlyKept = early !== undefined && titles.every((title) => (forgottenAt.get(title) ?? -1) < early.at);
  if (usesEarly && isEarlyKept) return early.places;
  const key = `${on} ${loadedFileCount()}`;
  let places = known.placed.get(key);
  if (!places) known.placed.set(key, (places = placeNew(titles, canvas, margin)));
  if (!isEarlyKept && !titles.some((title) => openedTitles.has(title)) && !hasTextFonts(titles)) known.early.set(on, { places, at: ++clock });
  return places;
}

function placeNew(titles: readonly CollageText[], canvas: CanvasSize, margin: number): PlacedTitles {
  const inner = canvas.height - margin * 2;
  const placed = new Map<string, CollageText>();
  const strips: { top?: TitleStrip; bottom?: TitleStrip } = {};
  // The one at the top first: it takes the same room with or without the other one.
  for (const side of sides) {
    const there = titles.filter(({ titleAt }) => titleAt === side);
    if (there.length === 0) continue;
    const { texts, strip } = placeInStrip(there, side, canvas, margin, strips.top ? inner * MOST_FOR_BOTH - strips.top.height : Infinity, titles.length > 1);
    strips[side] = strip;
    for (const text of texts) placed.set(text.id, text);
  }
  const { top, bottom } = strips;
  return {
    texts: titles.map(({ id }) => placed.get(id)!),
    room: top ? { side: "top", ...top, ...(bottom && { other: bottom }) } : { side: "bottom", ...bottom! },
  };
}

function placeInStrip(titles: readonly CollageText[], side: TitleRoom["side"], canvas: CanvasSize, margin: number, left: number, hasOthers: boolean): { readonly texts: readonly CollageText[]; readonly strip: TitleStrip } {
  let texts = titles.map((title) => withWholeWords({ ...title, x: 0.5, angle: 0, width: WIDEST }, WIDEST));
  let beside = Math.max(margin * PART_OF_MARGIN, canvas.width * LEAST_BESIDE);
  const keepsCornersOut = isClearOfApps(titles);
  const covered = keepsCornersOut ? coveredByApps(canvas) : 0;
  const known = keptStrips[side]?.for === heightGoesBy(titles, canvas, margin) ? keptStrips[side].strip : undefined;
  const kept = known && known.height <= left + UNSEEN ? known : undefined;
  const highest = Math.min((canvas.height - margin * 2) * MOST_FOR_TITLE, left) + margin;
  const heightNow = () => middlesOf(texts, side, canvas, beside, covered).height;
  const isTooHigh = () => {
    if (kept) return heightNow() > kept.height + margin + UNSEEN;
    const least = texts.reduce((sum, text) => sum + textFrame(text, canvas).height, beside * 2 + beside * PART_BETWEEN * (texts.length - 1));
    return least > highest || heightNow() > highest; // The first is much faster.
  };
  // The words of one title alone stay as they were in collages that people have kept.
  const shorter = Math.min(canvas.width, canvas.height);
  const leastSize = hasOthers ? LEAST_SIZE : textLimits.minSize;
  const readableSize = hasOthers ? (READABLE_SIZE * shorter) / canvas.width : 0;
  const leastBeside = Math.min(beside, LEAST_BESIDE_SMALL * shorter);
  while (isTooHigh() && texts.some(({ size }) => size > leastSize)) {
    if (beside > leastBeside && texts.some(({ size }) => size * 0.95 < readableSize)) beside = Math.max(leastBeside, beside * 0.9);
    else texts = texts.map((text) => ({ ...text, size: Math.max(leastSize, text.size * 0.95) }));
  }
  const { middles, height } = middlesOf(texts, side, canvas, beside, covered);
  const free = kept && kept.height > 0 ? Math.max(0, kept.height + margin - height) : 0; // In another font they can be lower than their room.
  return {
    texts: texts.map((text, i) => {
      const middle = (middles[i]! + free / 2) / canvas.height;
      return { ...text, width: Math.max(textLimits.minWidth, Math.min(WIDEST, textFit(text).width)), y: side === "top" ? middle : 1 - middle };
    }),
    strip: kept ? { height: kept.height, ...(kept.keepsCornersOut && { keepsCornersOut: true }) } : { height: Math.max(0, height - margin), ...(keepsCornersOut && { keepsCornersOut: true }) },
  };
}

/** How far the middle of each text is from the canvas's edge, and how high the strip is up to the photos. */
function middlesOf(texts: readonly CollageText[], side: TitleRoom["side"], canvas: CanvasSize, beside: number, covered: number): { readonly middles: readonly number[]; readonly height: number } {
  const between = (beside * PART_BETWEEN) / 2;
  const fromEdge = side === "top" ? [...texts.keys()] : [...texts.keys()].reverse();
  const middles: number[] = [];
  let height = 0;
  fromEdge.forEach((i, place) => {
    const text = texts[i]!;
    const [toEdge, toPhotos] = [place === 0 ? beside : between, place === texts.length - 1 ? beside : between];
    const { half, reach } = halfOf(text, canvas, toEdge);
    height += place === 0 && covered > 0 ? Math.max(half, covered + reach) : half;
    middles[i] = height;
    height += toPhotos === toEdge ? half : halfOf(text, canvas, toPhotos).half;
  });
  return { middles, height };
}

/**
 * From a title's middle to what is above or below it: its lines and what is free beside them, and `reach` without that. In some fonts, a letter with two marks
 * above it needs more than that. Only when it would be cut off, it is higher: with another height, the photos of a kept collage would move. An
 * emoji's frame is larger than its picture.
 */
function halfOf(text: CollageText, canvas: CanvasSize, beside: number): { readonly half: number; readonly reach: number } {
  const { height } = textFrame(text, canvas);
  const strip = { width: canvas.width, height: height + beside * 2 };
  const inside = { ...text, y: 0.5 };
  const reachOf = (word: WordFrame) => Math.abs(word.y - strip.height / 2) + word.height / 2;
  const words = wordFrames(inside, strip);
  const reach = Math.max(height / 2, ...words.map(reachOf));
  const isCut = words.some((word) => reachOf(word) * 2 > strip.height && isWordCutOff(inside, word, strip));
  return { half: isCut ? reach + (LEAST_BESIDE_LETTERS * canvas.width) / 2 : strip.height / 2, reach };
}

/** `size` is what a text beside the photos is drawn in, and `chosen` what the person chose. */
export function isTooSmallToRead(size: number, chosen: number, { width, height }: CanvasSize): boolean {
  return size < chosen * 0.99 && size * width < HARD_TO_READ * Math.min(width, height);
}

/** The part of the canvas's height that photos keep with these texts beside them. */
export function leftForPhotos(titles: readonly CollageText[], canvas: CanvasSize, margin: number): number {
  return (canvas.height - margin * 2 - heightOf(placeTitles(titles, canvas, margin).room)) / canvas.height;
}

export const heightOfStrip = (room: TitleRoom, side: TitleRoom["side"]): number => stripIn(room, side)?.height ?? 0;

/** At both edges together. */
export const heightOf = ({ height, other }: TitleRoom): number => height + (other?.height ?? 0);

/** White on what is dark enough for it, with a shadow that calms patterns and pictures. Otherwise nearly black with nothing behind it: on light ones, a shadow looks like a stain. */
export function clearLook(background: Background): Pick<CollageText, "color" | "backing"> {
  let isWhite = clearestOn(background) === WHITE;
  if (background.kind === "pattern") {
    const { color, shapeColor } = background;
    isWhite = contrast(WHITE, color) >= READABLE_CONTRAST || (coveredPart(background) >= LITTLE_COVERED && contrast(INK, shapeColor) < READABLE_CONTRAST);
  }
  const isCalm = !["pattern", "surface", "photo", "image"].includes(background.kind) && colorsOf(background).every((behind) => contrast(WHITE, behind) >= READABLE_CONTRAST);
  if (isWhite) return { color: WHITE, backing: isCalm ? { kind: "none" } : darkShadow };
  // Beside the page lies a dark desk, whatever color the page has. On the page itself, an edge in its color doesn't show.
  const isOverDesk = background.kind === "surface" && background.surface === "notebook";
  return { color: INK, backing: isOverDesk ? { kind: "outline", color: background.color } : { kind: "none" } };
}

const darkShadow: CollageText["backing"] = { kind: "shadow", color: [INK[0], INK[1], INK[2], SHADOW_OPACITY] };

/** White letters have a dark shadow and dark ones a white one, unless somebody chose its color. */
function withShadowFor(color: CollageText["color"], backing: CollageText["backing"]): Pick<CollageText, "color" | "backing"> {
  if (backing.kind !== "shadow" || ![WHITE, INK].some((one) => isSame([...one.slice(0, 3), SHADOW_OPACITY], backing.color))) return { color, backing };
  const [red, green, blue] = isSame(color, WHITE) ? INK : WHITE;
  return { color, backing: { ...backing, color: [red, green, blue, SHADOW_OPACITY] } };
}

const colored = new WeakMap<CollageText, CollageText>();

/**
 * A text beside the photos, looking readable on the background, unless the person chose its colors, or in its look as that is on the background. The same text while neither changes.
 * One outside a strip is beside them when its look isn't the one for photos. That one can be read anywhere.
 */
export function coloredText(text: CollageText, background: Background): CollageText {
  const isBare = isOnBackground(text);
  if (isBare && (!text.followsBackground || isReadableOn(text.color, background) || isSame(text.color, clearLook(background).color))) return text;
  const look = text.followsBackground ? undefined : changingLookOf(text);
  if (!text.followsBackground && !look) return text;
  if (look && !text.titleAt && (text.followsBackground === false || isLookForPhotos(text, look))) return text;
  const { color, backing } = look ? lookOn(look, background) : text.withShadow ? (text.clearOfPattern && background.kind === "pattern" ? labelOn(background) : clearLook(background)) : isBare ? withShadowFor(clearLook(background).color, text.backing) : { color: clearestOn(background), backing: text.backing };
  const last = colored.get(text);
  if (last && isSame(last.color, color) && isSame(last.backing, backing)) return last;
  const changed = { ...text, color, backing };
  colored.set(text, changed);
  return changed;
}

const following = new WeakMap<readonly CollageText[], readonly CollageText[]>();

/** With another background than `before`, titles from an older Quilto follow it as well, unless the person chose their colors. So do letters that could only just be read. */
export function withTitlesFollowing<Choices extends { readonly texts: readonly CollageText[]; readonly background: Background }>(choices: Choices, before: Choices): Choices {
  const { texts, background } = choices;
  if (isSame(background, before.background)) return choices;
  if (!following.has(texts)) following.set(texts, texts.some(hasOwnLook) ? texts.map((text) => (hasOwnLook(text) ? { ...text, followsBackground: true, withShadow: true } : text)) : texts);
  const next = following.get(texts)!.map((text) => withHelpOnPattern(inUsualColor(text, background), background));
  return next.every((text, i) => text === texts[i]) ? choices : { ...choices, texts: next };
}

/** The text with what keeps it readable on a pattern that both white and black letters get lost in, and without it elsewhere. A kept collage gets it with its next background. */
export function withHelpOnPattern(text: CollageText, background: Background | undefined): CollageText {
  const isUntouched = text.withShadow === true && !text.hasUsualColor;
  const canHave = text.followsBackground === true && (isUntouched || (isOnBackground(text) && text.backing.kind === "none"));
  const needsHelp = canHave && background !== undefined && clearestInLargeShapes(background) < (isUntouched ? LOST_CONTRAST : EDGE_CONTRAST);
  if (needsHelp === Boolean(text.clearOfPattern)) return text;
  const { clearOfPattern: _, ...rest } = text;
  return needsHelp ? { ...rest, clearOfPattern: true } : rest;
}

/** The contrast that the better one of white and black has everywhere on a pattern of large shapes. */
function clearestInLargeShapes(background: Background): number {
  if (background.kind !== "pattern" || FINE_PATTERNS.includes(background.shape) || coveredPart(background) < LITTLE_COVERED) return Infinity;
  return Math.max(...[WHITE, INK].map((color) => Math.min(...colorsOf(background).map((behind) => contrast(color, behind)))));
}

/** A label in the color of the pattern's shapes. */
function labelOn({ shapeColor }: PatternBackground): Pick<CollageText, "color" | "backing"> {
  return { color: clearestOnColors([shapeColor]), backing: { kind: "box", color: shapeColor } };
}

/** Their shape's color is only in small or faint parts, however much of a tile it covers. */
const FINE_PATTERNS: readonly PatternShape[] = ["paper", "linen", "lights", "blossoms", "postmarks"];
/** Below this, bare letters are hard to read on a pattern's large shapes, though they can be told from them. */
const EDGE_CONTRAST = 3.5;
/** Letters can hardly be told from shapes with less. */
const LOST_CONTRAST = 1.5;

/** Black or white letters with nothing or a shadow behind them by choice get the other color where Quilto would choose that, also when their own can still be read. In a kept collage they stay until its background changes. */
function inUsualColor(text: CollageText, background: Background): CollageText {
  const own = text.color, { color } = clearLook(background);
  if (!isOnBackground(text) || !text.followsBackground || isSame(own, color) || ![WHITE, INK].some((one) => isSame(one, own)) || !isReadableOn(own, background)) return text;
  // White letters would be lost in large pale hearts when no shadow holds them.
  if (background.kind === "pattern" && coveredPart(background) >= LITTLE_COVERED && text.backing.kind === "none" && contrast(own, background.shapeColor) > READABLE_CONTRAST && contrast(color, background.shapeColor) < LOST_CONTRAST) return text;
  return { ...text, ...withShadowFor(color, text.backing) };
}

/** Whether it still looks as Quilto made it, but doesn't follow the background as titles do today. One in a look such as Magazine follows it in that look, or with nothing behind it if somebody took that away. */
function hasOwnLook(title: CollageText): boolean {
  const { titleAt, followsBackground, withShadow, hasUsualColor, color, backing } = title;
  if (!titleAt || withShadow || hasUsualColor || followsBackground === false || (followsBackground ? canBeBareLook(title) : lookNameOf(title))) return false;
  const isOwnColor = followsBackground || isSame(color, WHITE) || isSame(color, INK);
  return isOwnColor && (backing.kind === "none" || (isSame(color, WHITE) && isSame(backing, darkShadow)));
}

/** What changes when a text goes into a strip. On the background it needs no box, unless the person chose it or its color. */
export function asTitle(text: CollageText, side: TitleRoom["side"], background: Background): Partial<CollageText> {
  const { color, backing } = text;
  const place = { titleAt: side, clearOfApps: true } as const;
  if (hasChosenColor(text)) return place;
  if (text.hasUsualColor) return { ...place, followsBackground: isOnBackground(text), hasUsualColor: true };
  const look = lookNameOf(text);
  if (look) return { ...place, ...lookOn(look, background) };
  const isChosen = !isSame(color, WHITE) && !isSame(color, INK);
  if (backing.kind === "box" && !isChosen && isSame(backing, boxBehind(color))) return { ...place, followsBackground: true, withShadow: true, backing: { kind: "none" } };
  const isReadable = backing.kind !== "none" || isReadableOn(color, background);
  return { ...place, ...(!isReadable && { followsBackground: true, withShadow: true }) };
}

/** A text from a strip as one on the photos. Letters that suited the background get a box, and what somebody chose behind them stays. */
export function withoutStrip({ titleAt: _, clearOfApps: __, withShadow: ___, hasUsualColor, followsBackground, ...placed }: CollageText): CollageText {
  const text = { ...placed, ...(followsBackground === false && { followsBackground, ...(hasUsualColor && { hasUsualColor }) }), size: Math.max(textLimits.minSize, placed.size) };
  if (hasUsualColor) {
    const look = text.backing.kind === "none" ? lookNameOf(text) : undefined;
    return { ...text, ...(look && { color: lookOn(look, undefined).color }), followsBackground: false, hasUsualColor };
  }
  const look = changingLookOf(text);
  if (look) return { ...text, ...lookOn(look, undefined) };
  return followsBackground && text.backing.kind === "none" ? { ...text, backing: boxBehind(text.color) } : text;
}

const isReadableOn = (color: CollageText["color"], background: Background) => colorsOf(background).every((behind) => contrast(color, behind) >= READABLE_CONTRAST);
const boxBehind = (color: CollageText["color"]): CollageText["backing"] => ({ kind: "box", color: color[0] > 0.5 ? INK : WHITE });
