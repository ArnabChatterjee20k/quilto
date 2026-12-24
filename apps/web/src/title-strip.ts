import type { Background, CanvasSize, CollageText, TitleRoom } from "@quilto/engine";
import { isSame, textLimits } from "@quilto/engine";
import { clearestOn, colorsOf, contrast, INK, READABLE_CONTRAST, WHITE } from "./background-choices.ts";
import { isWordCutOff, textFit, textFrame, wordFrames } from "./text-drawing.ts";
import type { WordFrame } from "./text-drawing.ts";
import { WIDEST, withWholeWords } from "./text-fitting.ts";
import { hasTextFonts, loadedFileCount } from "./text-fonts.ts";

/** What the strip can take of the height that photos would have without it. A larger title gets smaller letters. */
const MOST_FOR_TITLE = 0.4;
/** Free above and below the title, as a part of the margin and at least as a share of the canvas's width. */
const PART_OF_MARGIN = 0.65;
const LEAST_BESIDE = 0.018;
/** What letters that need more than that leave free, above and below together. */
const LEAST_BESIDE_LETTERS = 0.004;
/** Canvas pixels. Browsers can calculate a little differently. */
const UNSEEN = 0.5;
/** Apps for stories put their own buttons over this share of the height, at the top and at the bottom. */
const COVERED_BY_APPS = 250 / 1920;

export interface PlacedTitle {
  /** Where it is drawn, and in which size. */
  readonly text: CollageText;
  /** What the photos leave free for it. */
  readonly room: TitleRoom;
}

/** How much of the canvas apps cover at the top, and as much at the bottom. Nothing in other shapes than a story's. */
export function coveredByApps({ width, height }: CanvasSize): number {
  return Math.abs(width / height - 9 / 16) < 0.005 ? height * COVERED_BY_APPS : 0;
}

/** Neither the background nor anything about the photos matters here. */
const placed = new WeakMap<CollageText, Map<string, PlacedTitle>>();
/** Where titles were in the device's font, because their own hasn't arrived. */
const placedEarly = new WeakMap<CollageText, Map<string, PlacedTitle>>();
/** Kept without its room: an earlier visit had its font, so that is where its photos belong. */
const openedTitles = new WeakSet<CollageText>();
/** What the photos of the opened collage left free for its title. */
let keptRoom: { readonly for: string; readonly room: TitleRoom } | undefined;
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
  for (const title of titles) placedEarly.delete(title);
}

/** Call it before the title is placed. It keeps the room it had until something changes that its height goes by, so a font that arrives moves no photo. */
export function noteOpenedTitle(title: CollageText, canvas: CanvasSize, margin: number, room: TitleRoom | undefined): void {
  const isItsRoom = room?.side === title.titleAt && room?.keepsCornersOut === title.clearOfApps;
  keptRoom = room && isItsRoom ? { for: heightGoesBy(title, canvas, margin), room } : undefined;
  if (!keptRoom) openedTitles.add(title);
}

const heightGoesBy = ({ id, words, size, font, backing, titleAt, clearOfApps }: CollageText, { width, height }: CanvasSize, margin: number) =>
  JSON.stringify([id, words, size, font, backing.kind, titleAt, clearOfApps, width, height, margin]);

/** The title between the canvas's edge and the photos. It takes part of the margin, so it isn't farther from the photos than from the edge. `margin` is in canvas pixels. */
export function placeTitle(title: CollageText, canvas: CanvasSize, margin: number): PlacedTitle {
  const on = [canvas.width, canvas.height, margin].join(" ");
  const early = usesEarly && placedEarly.get(title)?.get(on);
  if (early) return early;
  const key = `${on} ${loadedFileCount()}`;
  const known = placed.get(title)?.get(key);
  if (known) return known;
  const made = placeNew(title, canvas, margin);
  remember(placed, title, key, made);
  if (!openedTitles.has(title) && !hasTextFonts([title])) remember(placedEarly, title, on, made);
  return made;
}

function remember(memory: WeakMap<CollageText, Map<string, PlacedTitle>>, title: CollageText, key: string, made: PlacedTitle): void {
  memory.set(title, (memory.get(title) ?? new Map<string, PlacedTitle>()).set(key, made));
}

function placeNew(title: CollageText, canvas: CanvasSize, margin: number): PlacedTitle {
  const side = title.titleAt!;
  let text = withWholeWords({ ...title, x: 0.5, angle: 0, width: WIDEST }, WIDEST);
  const beside = Math.max(margin * PART_OF_MARGIN, canvas.width * LEAST_BESIDE);
  const covered = title.clearOfApps ? coveredByApps(canvas) : 0;
  const kept = keptRoom?.for === heightGoesBy(title, canvas, margin) ? keptRoom.room : undefined;
  const highest = (canvas.height - margin * 2) * MOST_FOR_TITLE + margin;
  const isTooHigh = () => kept ? sumOf(halvesOf(text, canvas, beside, covered)) > kept.height + margin + UNSEEN : textFrame(text, canvas).height + beside * 2 > highest || sumOf(halvesOf(text, canvas, beside, covered)) > highest; // The first is much faster.
  while (isTooHigh() && text.size > textLimits.minSize) text = { ...text, size: Math.max(textLimits.minSize, text.size * 0.95) };
  const halves = halvesOf(text, canvas, beside, covered);
  const free = kept && kept.height > 0 ? Math.max(0, kept.height + margin - sumOf(halves)) : 0; // In another font it can be lower than its room.
  const middle = (halves.toEdge + free / 2) / canvas.height;
  return {
    text: { ...text, width: Math.max(textLimits.minWidth, Math.min(WIDEST, textFit(text).width)), y: side === "top" ? middle : 1 - middle },
    room: kept ?? { side, height: Math.max(0, sumOf(halves) - margin), ...(title.clearOfApps && { keepsCornersOut: true }) },
  };
}

/**
 * From the title's middle to the canvas's edge and to the photos: its lines and what is free beside them. In some fonts, a letter with two marks
 * above it needs more than that. Only when it would be cut off, it is higher: with another height, the photos of a kept collage would move. An
 * emoji's frame is larger than its picture.
 */
function halvesOf(text: CollageText, canvas: CanvasSize, beside: number, covered: number): { readonly toEdge: number; readonly toPhotos: number } {
  const { height } = textFrame(text, canvas);
  const strip = { width: canvas.width, height: height + beside * 2 };
  const inside = { ...text, y: 0.5 };
  const reachOf = (word: WordFrame) => Math.abs(word.y - strip.height / 2) + word.height / 2;
  const words = wordFrames(inside, strip);
  const reach = Math.max(0, ...words.map(reachOf));
  const isCut = words.some((word) => reachOf(word) * 2 > strip.height && isWordCutOff(inside, word, strip));
  const half = isCut ? reach + (LEAST_BESIDE_LETTERS * canvas.width) / 2 : strip.height / 2;
  return { toEdge: covered > 0 ? Math.max(half, covered + Math.max(reach, height / 2)) : half, toPhotos: half };
}

const sumOf = ({ toEdge, toPhotos }: { readonly toEdge: number; readonly toPhotos: number }) => toEdge + toPhotos;

const colored = new WeakMap<CollageText, CollageText>();

/** The title in a color that is readable on the background, unless the person chose one. The same text while neither changes. */
export function coloredTitle(title: CollageText, background: Background): CollageText {
  if (!title.followsBackground) return title;
  const color = clearestOn(background);
  const last = colored.get(title);
  if (last && isSame(last.color, color)) return last;
  const text = { ...title, color };
  colored.set(title, text);
  return text;
}

/** What changes when a text becomes the title. On the background it needs no box, unless the person chose its colors. */
export function asTitle(text: CollageText, side: TitleRoom["side"], background: Background): Partial<CollageText> {
  const { color, backing } = text;
  const place = { titleAt: side, clearOfApps: true } as const;
  const isChosen = !isSame(color, WHITE) && !isSame(color, INK);
  if (backing.kind === "box" && !isChosen && isSame(backing, boxBehind(color))) return { ...place, followsBackground: true, backing: { kind: "none" } };
  const isReadable = backing.kind !== "none" || colorsOf(background).every((behind) => contrast(color, behind) >= READABLE_CONTRAST);
  return { ...place, ...(!isReadable && { followsBackground: true }) };
}

/** The title as a text like others, on the photos. Letters that suited the background get a box. */
export function withoutStrip({ titleAt: _, clearOfApps: __, followsBackground, ...text }: CollageText): CollageText {
  return followsBackground && text.backing.kind === "none" ? { ...text, backing: boxBehind(text.color) } : text;
}

const boxBehind = (color: CollageText["color"]): CollageText["backing"] => ({ kind: "box", color: color[0] > 0.5 ? INK : WHITE });
