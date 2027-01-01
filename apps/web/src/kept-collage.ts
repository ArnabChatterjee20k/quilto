import { animeStylesIn } from "./anime-styles.ts";
import { arrangementOf, canStandInRows, collagePresets, colorCountOf, isLaterPattern, topPatterns, fontForOlder, hasTones, isSame, keptFont, largeSizeLimits, lettersIn, mostLarge, noAdjustments, overCutLimits, parseBackground, parsePhotoAdjustments, parsePhotoStyle, parseStickers, parseTexts, photoZoomLimits, spacesOf, stickerDrawings, usableCaption, charactersIn, needsDrawing, parseWordDrawing } from "@quilto/engine";
import type { Arrangement, Background, CanvasSize, ChosenPattern, CollageSticker, CollageText, Color, FaceBox, Fit, Layout, Outline, PhotoAdjustments, PhotoCrop, Thumbnail, Tile, TitleRoom, TitleStrip, ShapeLayout, PrintsPutDown } from "@quilto/engine";
import { MOST_FIRSTS } from "./first-arrangements.ts";
import type { SwatchPicture } from "./swatch-drawing.ts";
import { canvasSizes, captionSizes, cornersChoice, formerAutoGap, gapFor, hasSameLook, largeInFront, ownOf, partsFromLook, photoIdsOfAllPages, roundestCorners, sizeForOlder, sizeFromKept, startingChoices, widestGap, widestMargin } from "./collage-choices.ts";
import type { CaptionLook, CollageChoices, Page, PhotoCaption } from "./collage-choices.ts";
import { MOST_WIDE } from "./wide-places.ts";
import { frameLimits } from "./collage-frame.ts";
import { collageFrameKinds } from "./frame-kinds.ts";
import type { FrameKind } from "./frame-kinds.ts";
import type { CollageFrame } from "./collage-frame.ts";
import { isCorner, isLaterShade, isShadeKind, lightLimits } from "./light-and-shadow.ts";
import type { LightAndShadow } from "./light-and-shadow.ts";
import { sideLimits, withSide } from "./own-size.ts";
import { patternSizes } from "./pattern-choices.ts";
import type { OwnSize } from "./own-size.ts";
import { MOST_PAGES, pagesOf } from "./pages.ts";
import type { KeptCells } from "./photomosaics.ts";

/** Goes up when an older Quilto would misread what is stored. A new field doesn't need that: older versions ignore it. */
export const KEPT_FORMAT = 1;
/** The same, stored as bytes. Older versions can't read those, and would start over with the usual settings. */
export const KEPT_AS_BYTES_FORMAT = 2;
/** Has filters or changes of colors that older versions don't know, stored either way. They would show other colors without a word. */
export const NEW_COLORS_FORMAT = 3;
/** Also has a vignette, grain, or colors in the shade and the light that skin takes like everything else. */
export const VIGNETTE_FORMAT = 4;
/** Has a frame that older versions don't know. They would leave it out, and keep the collage without it. */
export const NEW_FRAMES_FORMAT = 5;
/** Has a sticker that older versions don't know. They would leave it out, and keep the collage without it. */
export const NEW_STICKERS_FORMAT = 6;
/** Has a pattern that older versions don't know. They would show and keep a white background instead. */
export const NEW_PATTERNS_FORMAT = 7;
/** Has photos in a shape. Older versions would show and keep rows instead. */
export const SHAPE_FORMAT = 8;
/** The shape is a circle, which the first versions with shapes don't know. */
export const CIRCLE_FORMAT = 9;
/** The shape is an arrow, which came later still. */
export const ARROW_FORMAT = 10;
/** Has a pattern on its background. Older versions would leave it out, and keep the collage without it. */
export const PATTERN_ON_TOP_FORMAT = 11;
/** Has a frame around the whole collage. Older versions would leave it out, and keep the collage without it. */
export const COLLAGE_FRAME_FORMAT = 13;
/** Has a pattern or a layout that came with the presets from Diwali to Velvet: "lights", "paws", or a grid in strips. */
export const MORE_PRESETS_FORMAT = 14;
/** Has a pattern or a frame that came with the presets from Eid to Linen: "lattice", "blossoms", "postmarks", "mirrors", or magnets. */
export const MAGNET_FORMAT = 15;
/** Brings photos closer together, which older versions would leave out without a word. */
export const MATCHING_FORMAT = 17;
/** Has soft shadows over the whole collage. Older versions would leave them out, and keep the collage without them. */
export const LIGHT_AND_SHADOW_FORMAT = 12;
/** Has a surface behind the photos, such as wood or linen. */
export const SURFACES_FORMAT = 19;
/** There were ten frames around the collage before. */
export const UNUSUAL_FRAMES_FORMAT = 16;
/** Has several pages. Older versions would show and keep only the open one, and delete the photos of the others. */
export const PAGES_FORMAT = 18;
/** Has a border that older versions would draw and keep thinner. */
export const WIDE_BORDER_FORMAT = 22;
/** Has letters with accents, or others beside A to Z. Older versions would leave the accents out, and photos would be elsewhere. */
export const ACCENTS_FORMAT = 20;
/** Has Hindi or Bengali letters. Older versions would show and keep an example instead. */
export const SCRIPTS_FORMAT = 21;
/** Has a background that glows. Older versions would show and keep a white one instead. */
export const GLOW_FORMAT = 24;
/** An effect has a chosen color. Older versions would show its own instead, and keep the collage without the chosen one. */
export const EFFECT_COLORS_FORMAT = 23;
/** Has circles or hexagons in rows with one middle, a grid with wide places, or a heart that can be tall. Older versions would move its photos. */
export const CALM_ROWS_FORMAT = 26;
/** Has letters whose rows of photos end where the strokes do. Older versions would move its photos. */
export const NEAT_LETTERS_FORMAT = 27;
/** Has a kind, a color or a brightness of light that older versions don't know. They would leave light and shadow out. */
export const MORE_LIGHT_FORMAT = 29;
/** Has letters or strips in several rows. Older versions would move its photos, or show no strips. */
export const IN_ROWS_FORMAT = 30;
/** Has a photo that goes over from one page to the next. An older version would have it on its own page only. */
export const OVER_CUT_FORMAT = 33;
/** Has texts that are smaller because its size has no room for all. Older versions would keep them small in every size. */
export const SMALLER_TEXTS_FORMAT = 31;
/** Has photos that lie as prints, one of the small things beside them, or a surface that came with those. */
export const LYING_PRINTS_FORMAT = 32;
/** Has a shape whose rows of photos were found for another space than the one it has now. Older versions would move its photos. */
export const KEPT_ROWS_FORMAT = 34;
/** Prints that are put down in another way than the first one, which older versions would show in that. */
export const PUT_DOWN_FORMAT = 35;
/** Has one of the patterns on top that came in the end of December 2026. */
export const LATER_PATTERNS_ON_TOP_FORMAT = 37;
export const NEWEST_FORMAT = LATER_PATTERNS_ON_TOP_FORMAT;
/** Lower ones for things that this version doesn't know. */
const OTHERS_FORMATS: readonly number[] = [25, 28, 36];
/** This version would leave something out, and keep the collage without it. */
export const isTooNew = (format: number) => format > NEWEST_FORMAT || OTHERS_FORMATS.includes(format);
const FORMER_PATTERNS: readonly unknown[] = ["dots", "lines", "checks"];
const LATER_PATTERNS: readonly unknown[] = ["lights", "paws"];
const LATEST_PATTERNS: readonly unknown[] = ["lattice", "blossoms", "postmarks", "mirrors"];
/** All ways that this version knows. */
const putDownAs: Record<PrintsPutDown, true> = { "stuck in": true, heap: true, strewn: true };
const LATER_SURFACES: readonly unknown[] = ["notebook", "kraft", "mat", "sand", "grass"];
const FORMER_FRAMES: readonly unknown[] = ["border", "print", "paper"];

/**
 * The choices as they are written down. An example is kept as if it were written by the person, with a mark, because a Quilto that doesn't
 * know examples would cut the photos by its own "50". Fonts it doesn't know have another one beside them, and sizes are in numbers.
 */
export function writtenDown(choices: CollageChoices): CollageChoices {
  const withFonts = withFontsForOlder(choices);
  const size = sizeForOlder(withFonts?.size);
  const sized = size === withFonts?.size ? withFonts : { ...withFonts, size };
  const pages = choices?.pages;
  const withPages = pages ? { ...sized, pages: { before: pages.before.map(pageWrittenDown), after: pages.after.map(pageWrittenDown) } } : sized;
  const known = choices?.aside ? { ...withPages, aside: choices.aside.map(pageWrittenDown) } : withPages;
  const layout = known?.layout;
  if (layout?.kind !== "shape" || layout.example === undefined || layout.words !== undefined) return known;
  const { example, ...shape } = layout;
  return { ...known, layout: { ...shape, words: example, isExample: true } as Layout };
}

const pageWrittenDown = (page: Page): Page => writtenDown(page as unknown as CollageChoices) as unknown as Page;

/** The lowest that can be used, so that an older Quilto opens as many collages as it can. The choices can come from anywhere. */
export function formatFor(choices: Partial<Pick<CollageChoices, "adjustments" | "ownAdjustments" | "photoStyle" | "stickers" | "background" | "patternOnTop" | "layout" | "collageFrame" | "lightAndShadow" | "isBackgroundAcross" | "matching" | "texts" | "pages" | "goesOver">> | undefined, isAsBytes = false): number {
  const { adjustments, ownAdjustments, photoStyle, stickers, background, patternOnTop, layout, collageFrame, lightAndShadow, matching, pages } = choices ?? {};
  // What came to Quilto last is asked for first: whoever knows it knows the others too, also those with a higher number.
  const everyPage: readonly (Partial<Page> | null | undefined)[] = [choices, ...[pages?.before, pages?.after].flatMap((some) => (Array.isArray(some) ? some : []))];
  // Layout, stickers and texts are each page's own. All pages share the background and how photos look.
  if (everyPage.some((page) => page?.layout?.kind === "scatter" && page.layout.prints && page.layout.prints !== true)) return PUT_DOWN_FORMAT;
  if (patternOnTop && isLaterPattern(patternOnTop.pattern)) return LATER_PATTERNS_ON_TOP_FORMAT;
  const layouts = everyPage.map((page) => page?.layout);
  if (pages && (choices?.isBackgroundAcross || everyPage.some((page) => page?.goesOver))) return OVER_CUT_FORMAT;
  if (everyPage.some((page) => Array.isArray(page?.texts) && page.texts.some((text: Partial<CollageText> | null) => text?.madeSmaller))) return SMALLER_TEXTS_FORMAT;
  if (layouts.some((one) => one?.kind === "shape" && one.rowsFor)) return KEPT_ROWS_FORMAT;
  if ((background?.kind === "surface" && LATER_SURFACES.includes(background.surface)) || photoStyle?.shadow?.lying || layouts.some((one) => one?.kind === "scatter" && one.prints)) return LYING_PRINTS_FORMAT;
  const known = parseStickers(stickers ?? []).stickers;
  const isOfPrints = ({ drawing, fromPreset }: CollageSticker) => fromPreset || stickerDrawings[drawing].group === "desk";
  if (everyPage.some((page) => parseStickers(page?.stickers ?? []).stickers.some(isOfPrints))) return LYING_PRINTS_FORMAT;
  if (background?.kind === "surface") return SURFACES_FORMAT;
  if (lightAndShadow && (isLaterShade(lightAndShadow.kind) || lightAndShadow.brightness !== undefined || lightAndShadow.lightColor || lightAndShadow.shadowColor)) return MORE_LIGHT_FORMAT;
  if (layouts.some((one) => (one?.kind === "shape" && [one.words, one.example].every((words) => words === undefined || typeof words === "string") && canStandInRows(one)) || (one?.kind === "grid" && (one.strips === "rows" || one.strips === "reels")))) return IN_ROWS_FORMAT;
  if (layouts.some((one) => one?.kind === "shape" && one.form === "letters" && one.isNeat)) return NEAT_LETTERS_FORMAT;
  if (pages) return PAGES_FORMAT; // Whatever is on them. What comes later goes above this line, whether all pages share it or each has its own. The latter is looked for on every page.
  if (layout?.kind === "shape" && layout.form === "letters" && layout.drawn) return SCRIPTS_FORMAT;
  if (((layout?.kind === "circles" || layout?.kind === "honeycomb") && layout.isCentered) || (layout?.kind === "grid" && layout.wide) || (layout?.kind === "shape" && layout.isTall)) return CALM_ROWS_FORMAT;
  const all = [adjustments, ...Object.values(ownAdjustments ?? {})].map((value) => parsePhotoAdjustments(value) ?? noAdjustments);
  if (all.some(({ effectColors }) => effectColors)) return EFFECT_COLORS_FORMAT;
  if (layout?.kind === "shape" && layout.form === "letters" && [layout.words, layout.example].some((words) => typeof words === "string" && /[^A-Z0-9&♥]/.test(lettersIn(words)))) return ACCENTS_FORMAT;
  if (collageFrame && (collageFrameKinds[collageFrame.kind] as FrameKind).isLater) return UNUSUAL_FRAMES_FORMAT;
  if ((matching?.strength ?? 0) > 0) return MATCHING_FORMAT;
  if ((background?.kind === "pattern" && LATEST_PATTERNS.includes(background.shape)) || photoStyle?.frame?.kind === "magnet") return MAGNET_FORMAT;
  if (background?.kind === "glow") return GLOW_FORMAT;
  if (patternOnTop) return PATTERN_ON_TOP_FORMAT;
  if (photoStyle?.frame?.kind === "border" && photoStyle.frame.most !== undefined) return WIDE_BORDER_FORMAT;
  if (lightAndShadow) return LIGHT_AND_SHADOW_FORMAT;
  if (collageFrame) return COLLAGE_FRAME_FORMAT;
  if ((background?.kind === "pattern" && LATER_PATTERNS.includes(background.shape)) || (layout?.kind === "grid" && layout.strips)) return MORE_PRESETS_FORMAT;
  if (layout?.kind === "shape") return layout.form === "arrow" ? ARROW_FORMAT : layout.form === "circle" ? CIRCLE_FORMAT : SHAPE_FORMAT; // Also in Freeform, which can go back to it.
  if (background?.kind === "pattern" && !FORMER_PATTERNS.includes(background.shape)) return NEW_PATTERNS_FORMAT;
  if (known.some(({ drawing }) => stickerDrawings[drawing].isLater)) return NEW_STICKERS_FORMAT;
  if (photoStyle?.frame && !FORMER_FRAMES.includes(photoStyle.frame.kind)) return NEW_FRAMES_FORMAT;
  if (all.some(({ vignette, grain }) => vignette > 0 || grain > 0) || all.some((colors) => colors.skinKept < 100 && hasTones(colors))) return VIGNETTE_FORMAT;
  // An older Quilto shows the photos without an effect, so that needs no higher one.
  const isNew = all.some(({ brightness, contrast, saturation, warmth, fade, effect: _, effectStrength: _strength, ...others }) => !isSame({ ...noAdjustments, ...others }, noAdjustments));
  return isNew ? NEW_COLORS_FORMAT : isAsBytes ? KEPT_AS_BYTES_FORMAT : KEPT_FORMAT;
}

/** With another font beside each one that an older Quilto doesn't know, so that it shows the text in that one. The choices can come from anywhere. */
function withFontsForOlder<Choices extends Partial<Pick<CollageChoices, "texts" | "stickers" | "captionLook">> | undefined>(choices: Choices): Choices {
  const kept = <Value>(value: Value): Value => ({ ...value, ...fontForOlder((value as { readonly font?: unknown } | null)?.font) });
  if (!choices) return choices;
  const { texts, stickers, captionLook } = choices;
  return {
    ...choices,
    ...(Array.isArray(texts) && { texts: texts.map(kept) }),
    ...(Array.isArray(stickers) && { stickers: stickers.map((sticker: CollageChoices["stickers"][number]) => (sticker?.words ? { ...sticker, words: kept(sticker.words) } : sticker)) }),
    ...(captionLook?.font && { captionLook: kept(captionLook) }),
  };
}

/** The collage as it is stored. */
export interface KeptCollage {
  readonly format: typeof KEPT_FORMAT;
  readonly changedAt: number;
  /** An earlier `changedAt`: since then, only another page was opened. */
  readonly sameSince?: number | undefined;
  readonly choices: CollageChoices;
  /** File names in the order of `photoIdsOfAllPages`, to name the photos that were not kept in time. */
  readonly photoNames: readonly string[];
  /** Missing in Freeform once a photo was moved by hand, and in collages that were kept before there was this. */
  readonly places?: KeptPlaces | undefined;
  /** Only in a copy: the words both were called by, or "" without any. While it has the same, the list says that it is a copy. */
  readonly copiedWords?: string | undefined;
  /** Which `changedAt`, or `sameSince`, the last collage file has. Missing when there is none. */
  readonly inFileAt?: number | undefined;
  /** See `numbersUsedBy`. Also of photos that are gone: what is left of one must never pass for another (#940). */
  readonly numbersUsed?: number;
}

/** Ids such as "photo-7" and "image-7" count up. New ones start here. */
export function numbersUsedBy(ids: Iterable<string>): number {
  let used = 0;
  for (const id of ids) used = Math.max(used, Number(id.slice(id.lastIndexOf("-") + 1)) + 1 || 0);
  return used;
}

/** What a layout was given and where it put the photos, so that a collage stays the same when a newer Quilto has other rules. */
export interface KeptPlaces extends Pick<CollageChoices, "layout" | "gap" | "margin"> {
  readonly canvas: CanvasSize;
  /** Missing without texts beside the photos. */
  readonly titleRoom?: TitleRoom;
  /** Of the notebook that the photos are stuck in, see `paperUnder`. Missing when they aren't. */
  readonly paper?: readonly [centimeter: number, angle: number];
  /** Missing without photos that go over to another page. */
  readonly sideRoom?: { readonly left: number; readonly right: number };
  /** Width over height of each photo, or of the one whose place it took. */
  readonly shapes: readonly number[];
  /** Four for each photo, like the engine's. */
  readonly placements: readonly number[];
  /** Missing when no photo is turned. */
  readonly angles?: readonly number[];
  /** A photomosaic has this in place of shapes and placements, which are empty then. */
  readonly mosaic?: KeptCells;
}

/** What is stored of a photo or background image, besides its original. */
export interface KeptPicture extends SwatchPicture {
  readonly name: string;
  /** Bytes, and when it was last changed. To know the original again when it is added once more. */
  readonly fileSize: number;
  readonly fileDate: number;
  /** The thumbnail as a JPEG or PNG file. A background image has none. */
  readonly small?: Uint8Array<ArrayBuffer>;
  /** Where the faces are, the largest first. Undefined until they were looked for. */
  readonly faces?: readonly FaceBox[];
}

export type ReadCollage =
  | { readonly kind: "newer" }
  | {
    readonly kind: "collage";
    readonly choices: CollageChoices;
    readonly places?: KeptPlaces | undefined;
    readonly copiedWords?: string | undefined;
    readonly inFileAt?: number | undefined;
    readonly sameSince?: number | undefined;
    /** 0 when that isn't known. */
    readonly numbersUsed: number;
    readonly changedAt: number;
    readonly nameOf: ReadonlyMap<string, string>;
    /** Something could not be read and has its usual value. */
    readonly isRepaired: boolean;
  };

const MOST_PHOTOS = 100_000;
/** Ids have up to 15 digits. */
const MOST_NUMBERS = 1e15;
/** More than can be found in a picture of 256 pixels. */
const MOST_FACES = 2000;
const LONGEST_NAME = 1000;
const LARGEST_NUMBER = 1e7;
/** In milliseconds from 1970. A later one is none for the browser. */
const LAST_DATE = 8.64e15;
/** Pixels. Quilto makes them smaller. */
const LARGEST_SAMPLE = 128;

class Unreadable extends Error {}

/** Throws when nothing of the value can be used, and notes a repair when only a part can’t. */
type Reader<Value> = (value: unknown, noteRepair: () => void) => Value;

/** One for every choice. A choice that is missing or broken gets its usual value, and the others stay. */
const readers: { readonly [Name in Exclude<keyof CollageChoices, "edges" | "pageAmong" | "fromBeside">]-?: Reader<CollageChoices[Name]> } = {
  photoIds,
  lockedPhotoIds: photoIds,
  matching: (value) => {
    const { strength, photoId: aim } = fieldsOf(value) ?? {};
    return { strength: number(strength, 0, 100), photoId: aim === null ? null : photoId(aim) };
  },
  animeStyles: (value, noteRepair) => {
    const known = animeStylesIn(value);
    if (!Array.isArray(value) || known.length < value.length) noteRepair();
    return known;
  },
  goesOver: (value) => {
    if (value === null) return null;
    const { share, photoId: id } = fieldsOf(value) ?? {};
    return { photoId: photoId(id), share: number(share, overCutLimits.min, overCutLimits.max) };
  },
  isBackgroundAcross: yesOrNo,
  areThingsAcross: yesOrNo,
  // The entries of these four are checked below, against the photos.
  crops: (value) => entriesOf(value) as CollageChoices["crops"],
  ownAdjustments: (value) => entriesOf(value) as CollageChoices["ownAdjustments"],
  captions: (value) => entriesOf(value) as CollageChoices["captions"],
  captionLook: (value) => (value === null ? null : captionLook(value)),
  placesTaken: (value) => entriesOf(value) as CollageChoices["placesTaken"],
  replacedShapes: (value) => entriesOf(value) as CollageChoices["replacedShapes"],
  largePhotoIds: photoIds,
  layout,
  isMissingFine: yesOrNo,
  hasRoomBelowFaces: yesOrNo,
  pageId: () => startingChoices.pageId,
  isFreeform: yesOrNo,
  arrangement: (value) => (value === null ? null : arrangement(value)),
  keepLayout: yesOrNo,
  keepsLayoutForFreeform: yesOrNo,
  keepBackground: yesOrNo,
  size: (value) => {
    if (typeof value !== "string") return sizeFromKept(ownSize(value));
    if (!Object.hasOwn(canvasSizes, value)) throw new Unreadable();
    return value;
  },
  gap: (value) => (value === "auto" ? value : number(value, 0, widestGap)),
  margin: (value) => number(value, 0, widestMargin),
  corners: (value) => number(value, 0, cornersChoice(roundestCorners, MOST_PHOTOS)),
  spacesFrom: knownLook,
  cornersFrom: knownLook,
  usuals: (value) => {
    if (value === undefined) return startingChoices.usuals; // From before Adjust.
    const { spaces, style } = fieldsOf(value) ?? {};
    return { spaces: knownLook(spaces) ?? startingChoices.usuals.spaces, style: knownLook(style) ?? startingChoices.usuals.style };
  },
  photoStyle: (value) => {
    const parsed = parsePhotoStyle(value);
    if (!parsed.ok) throw new Unreadable();
    return parsed.photoStyle;
  },
  collageFrame: (value) => (value === null ? null : collageFrame(value)),
  frameWords: (value, noteRepair) => {
    const usable = Object.entries(entriesOf(value)).flatMap(([id, words]) => (frameWordIds.has(id) && typeof words === "string" && usableCaption(words) && (id !== "month" || isMonth(words)) ? [[id, usableCaption(words)]] : []));
    if (usable.length < Object.keys(value as object).length) noteRepair();
    return Object.fromEntries(usable);
  },
  lightAndShadow: (value) => (value === null ? null : lightAndShadow(value)),
  adjustments: photoAdjustments,
  background: (value): Background => {
    const parsed = parseBackground(value);
    if (!parsed.ok) throw new Unreadable();
    if (parsed.background.kind === "photo") photoId(parsed.background.photoId);
    if (parsed.background.kind === "image" && !/^image-\d{1,15}$/.test(parsed.background.imageId)) throw new Unreadable();
    return parsed.background;
  },
  patternOnTop: (value) => (value === null ? null : patternOnTop(value)),
  texts: (value, noteRepair) => {
    const { texts, problems } = parseTexts(value);
    if (problems.length > 0) noteRepair();
    return texts.filter(({ words }) => words.trim() !== ""); // Stored while its words were being typed again.
  },
  stickers: (value, noteRepair) => {
    const { stickers, problems } = parseStickers(value);
    if (problems.length > 0) noteRepair();
    return stickers;
  },
  presetId: (value) => {
    if (value !== null && typeof value !== "string") throw new Unreadable();
    return isSavedLookId(value) || collagePresets.some(({ id }) => id === value) ? value : null; // Another version can have other presets.
  },
  fromLook: (value) => {
    if (!Array.isArray(value)) throw new Unreadable();
    return partsFromLook.filter((part) => value.includes(part));
  },
  pages: () => null, // They are read one by one, see `readCollage`.
  aside: () => null, // So is this.
};

/** One that the person saved. It can be gone, or be on another device. */
export const isSavedLookId = (id: unknown): id is string => typeof id === "string" && /^mine-[0-9a-z]{1,30}$/.test(id);

/** Another version can have other looks. */
function knownLook(value: unknown): string | null {
  if (value !== null && typeof value !== "string") throw new Unreadable();
  return arrangementOf(value)?.id ?? null;
}

/**
 * Checks a stored collage as strictly as if a stranger wrote it. Never throws. `pictureIds` are the pictures that are
 * stored: if the list of photos is broken, it is all of them. With several pages, it is those that are on no other page.
 */
export function readCollage(value: unknown, pictureIds: ReadonlySet<string>): ReadCollage {
  const read = readWithPages(value, pictureIds);
  return read.kind === "collage" ? { ...read, choices: { ...read.choices, aside: asideIn(value, read.choices, pictureIds) } } : read;
}

/** What the switch for pages goes back to. Nothing of it shows, so it is left out if anything in it is broken, and that is no repair. */
function asideIn(value: unknown, { pages }: CollageChoices, pictureIds: ReadonlySet<string>): CollageChoices["aside"] {
  const from = fieldsOf(value);
  const { aside, ...shared } = fieldsOf(from?.choices) ?? {};
  if (!Array.isArray(aside) || (pages ? aside.length !== 1 : aside.length < 2 || aside.length > MOST_PAGES)) return null;
  const all = aside.map(fieldsOf);
  const [first, ...after] = all.map((page) => ({ ...startingPage, ...page }));
  const choices = { ...shared, ...first, usuals: { ...fieldsOf(shared.usuals), spaces: all[0]?.usualSpaces }, pages: after.length > 0 ? { before: [], after } : null };
  const read = readWithPages({ format: from!.format, choices, places: all[0]?.places }, pictureIds);
  if (read.kind !== "collage" || read.isRepaired || all.includes(undefined)) return null;
  return pagesOf(read.choices).map((page, i) => ({ ...page, ...(i === 0 && read.places && { places: read.places }), pageId: `aside-${i}` }));
}

function readWithPages(value: unknown, pictureIds: ReadonlySet<string>): ReadCollage {
  const from = fieldsOf(value);
  const stored = fieldsOf(from?.choices);
  if (!stored?.pages || (typeof from!.format === "number" && isTooNew(from!.format))) return readPage(value, pictureIds);

  const pages = fieldsOf(stored.pages);
  const [before, after] = [pages?.before, pages?.after].map((some) => (Array.isArray(some) ? some : [undefined])) as [unknown[], unknown[]]; // One broken page, which gets the photos.
  const { photoIds: openIds, pages: _, ...rest } = stored;
  const shared = Object.fromEntries(Object.entries(rest).filter(([name]) => !Object.hasOwn(startingPage, name)));
  const all = [...before.map(fieldsOf), { ...rest, photoIds: openIds }, ...after.map(fieldsOf)];
  // The open one is among those that are read, whatever its place.
  const first = Math.max(0, before.length + 1 - MOST_PAGES);
  const read = all.slice(first, first + MOST_PAGES);

  const taken = new Set<string>();
  const lists = read.map((page) => listOfPhotos(page?.photoIds)?.filter((id) => !taken.has(id) && taken.add(id))); // One that is on two pages stays on the first.
  const isListed = all.length <= MOST_PAGES && !lists.includes(undefined);
  const isWhole = isListed && lists.every((list, i) => list!.length === (read[i]!.photoIds as unknown[]).length);
  const left = isListed ? [] : [...pictureIds].filter((id) => id.startsWith("photo-") && !taken.has(id));
  const brokenAt = lists.includes(undefined) ? lists.indexOf(undefined) : lists.length - 1;
  const names = listedNames(from!.photoNames, all.flatMap((page) => (Array.isArray(page?.photoIds) ? page.photoIds : [])));

  const onAnyPage = new Set([...taken, ...left]);
  const opened = read.map((page, i) => {
    const photoIds = [...(lists[i] ?? []), ...(i === brokenAt ? left : [])];
    const isOpen = first + i === before.length;
    const own = isOpen ? page : { ...shared, ...page, usuals: { ...fieldsOf(rest.usuals), spaces: page?.usualSpaces } };
    return readPage({ ...from, choices: { ...own, photoIds }, places: isOpen ? from!.places : page?.places, photoNames: photoIds.map((id) => names.get(id) ?? "") }, pictureIds, onAnyPage) as Extract<ReadCollage, { kind: "collage" }>;
  });
  const openAt = before.length - first;
  const isKept = (i: number) => i === openAt || read[i] !== undefined || opened[i]!.choices.photoIds.length > 0;
  const pagesFrom = (start: number, end: number) => opened.flatMap(({ choices, places }, i): Page[] => (i >= start && i < end && isKept(i) ? [{ ...ownOf(choices), pageId: `${i}`, ...(places && { places }) }] : []));
  const [readBefore, readAfter] = [pagesFrom(0, openAt), pagesFrom(openAt + 1, opened.length)];
  const open = opened[openAt]!;
  return {
    ...open, nameOf: names, isRepaired: !isWhole || opened.some(({ isRepaired }) => isRepaired),
    choices: { ...open.choices, pageId: `${openAt}`, pages: readBefore.length + readAfter.length > 0 ? { before: readBefore, after: readAfter } : null },
  };
}

const startingPage = ownOf(startingChoices);

function listOfPhotos(value: unknown): string[] | undefined {
  try {
    return photoIds(value);
  } catch {
    return undefined;
  }
}

function listedNames(names: unknown, ids: readonly unknown[]): Map<string, string> {
  const nameOf = new Map<string, string>();
  if (Array.isArray(names) && names.length === ids.length) ids.forEach((id, i) => typeof id === "string" && typeof names[i] === "string" && nameOf.set(id, names[i].slice(0, LONGEST_NAME)));
  return nameOf;
}

/** A collage with a single page, or one of its pages with what it shares. That can be about a photo `onAnyPage`. */
function readPage(value: unknown, pictureIds: ReadonlySet<string>, onAnyPage?: ReadonlySet<string>): ReadCollage {
  const from = fieldsOf(value);
  const { format, choices: stored } = from ?? {};
  if (typeof format === "number" && isTooNew(format)) return { kind: "newer" };
  const fields = fieldsOf(stored);
  let isRepaired = !fields;
  const read = { ...startingChoices } as Record<string, unknown>;
  for (const [name, reader] of Object.entries(readers) as [keyof CollageChoices, Reader<unknown>][]) {
    if (fields && !Object.hasOwn(fields, name)) continue; // Stored before there was such a choice.
    try {
      read[name] = reader(fields?.[name], () => (isRepaired = true));
    } catch {
      isRepaired = true;
      if (name === "photoIds") read[name] = [...pictureIds].filter((id) => id.startsWith("photo-"));
    }
  }
  const choices = read as unknown as CollageChoices;

  const nameOf = listedNames(from?.photoNames, choices.photoIds);

  const inCollage = new Set(choices.photoIds);
  // Not always whole swaps: a photo that is made large gives up its place, and the one it was swapped with stays in the large one's shape.
  const placesTaken = usableEntries(inCollage, choices.placesTaken, (place) => photoIn(inCollage, place));
  const crops = usableEntries(inCollage, choices.crops, photoCrop);
  const ownAdjustments = usableEntries(inCollage, choices.ownAdjustments, photoAdjustments);
  const captions = usableEntries(inCollage, choices.captions, caption);
  const replacedShapes = usableEntries(inCollage, choices.replacedShapes, (shape) => number(shape, 1 / LARGEST_NUMBER, LARGEST_NUMBER));
  isRepaired ||= Object.keys(placesTaken).length < Object.keys(choices.placesTaken).length || Object.keys(crops).length < Object.keys(choices.crops).length
    || Object.keys(replacedShapes).length < Object.keys(choices.replacedShapes).length
    || Object.keys(ownAdjustments).length < Object.keys(choices.ownAdjustments).length || Object.keys(captions).length < Object.keys(choices.captions).length;
  const { background } = choices;
  // Before several photos could be large, there was only this one.
  const madeLarge = fields && !Object.hasOwn(fields, "largePhotoIds") && typeof fields.enlargedPhotoId === "string" ? [fields.enlargedPhotoId] : choices.largePhotoIds;
  const pictureBehind = pictureIdOf(background);
  const isBehindGone = pictureBehind !== undefined && !pictureIds.has(pictureBehind);
  const opened: CollageChoices = {
    ...choices,
    lockedPhotoIds: choices.lockedPhotoIds.filter((id) => inCollage.has(id)),
    crops,
    goesOver: choices.goesOver && inCollage.has(choices.goesOver.photoId) ? choices.goesOver : null,
    hasRoomBelowFaces: choices.hasRoomBelowFaces && (!fields || Object.hasOwn(fields, "hasRoomBelowFaces")), // Without it, its photos would move.
    ownAdjustments,
    matching: choices.matching.photoId !== null && !(onAnyPage ?? inCollage).has(choices.matching.photoId) ? { ...choices.matching, photoId: null } : choices.matching,
    captions,
    captionLook: fields && !Object.hasOwn(fields, "captionLook") && Object.keys(captions).length > 0 ? null : choices.captionLook,
    placesTaken,
    replacedShapes,
    largePhotoIds: largeInFront(choices.photoIds, madeLarge.slice(0, mostLarge(MOST_PHOTOS))),
    background: isBehindGone && "color" in background ? { kind: "solid", color: background.color, grain: background.grain } : background,
  };
  const isPresetAsStored = !fields || (fields.presetId === opened.presetId && hasSameLook(opened, fields as unknown as CollageChoices));
  const storedCount = Array.isArray(fields?.photoIds) ? fields.photoIds.length : 0;
  const asLookHas = (id: string | null, space: "gap" | "margin" | "corners") => {
    const look = arrangementOf(id);
    return look && (space === "gap" && opened.gap === "auto" ? "auto" : spacesOf(look, storedCount)[space]);
  };
  // Spaces that were stored without their look, weren't readable, or were changed in their look since, count as the person's own. So nothing changes by itself.
  const cameWith = (name: "spacesFrom" | "cornersFrom", ...spaces: ("gap" | "margin" | "corners")[]) =>
    (!fields || (typeof fields[name] === "string" && spaces.every((space) => fields[space] === opened[space] && opened[space] === asLookHas(opened[name], space))) ? opened[name] : null);
  const isOlder = fields && !Object.hasOwn(fields, "spacesFrom");
  const photoCount = opened.photoIds.length;
  const asItWas = (gap: CollageChoices["gap"]) => (isOlder && gap === "auto" && formerAutoGap(photoCount) !== gapFor(opened, photoCount) ? formerAutoGap(photoCount) : gap);
  let places: KeptPlaces | undefined;
  try {
    const read = from?.places === undefined ? undefined : keptPlaces(from.places);
    places = read && { ...read, gap: asItWas(read.gap) };
  } catch {
    isRepaired = true;
  }
  return {
    kind: "collage",
    places,
    copiedWords: typeof from?.copiedWords === "string" ? from.copiedWords : undefined,
    inFileAt: typeof from?.inFileAt === "number" ? from.inFileAt : undefined,
    sameSince: typeof from?.sameSince === "number" ? from.sameSince : undefined,
    numbersUsed: Number.isSafeInteger(from?.numbersUsed) && (from!.numbersUsed as number) < MOST_NUMBERS ? Math.max(0, from!.numbersUsed as number) : 0,
    choices: {
      ...opened,
      presetId: isPresetAsStored ? opened.presetId : null,
      spacesFrom: cameWith("spacesFrom", "gap", "margin"),
      cornersFrom: cameWith("cornersFrom", "corners"),
      gap: asItWas(opened.gap),
    },
    changedAt: typeof from?.changedAt === "number" ? from.changedAt : 0,
    nameOf,
    isRepaired: isRepaired || isBehindGone,
  };
}

function patternOnTop(value: unknown): ChosenPattern {
  const { pattern: chosen, colors, strength, size, angle } = fieldsOf(value) ?? {};
  const pattern = topPatterns.find((one) => one === chosen);
  if (!pattern) throw new Unreadable();
  const isUsable = Array.isArray(colors) && colors.length === colorCountOf(pattern) && colors.every((color) => typeof color === "string" && /^#[0-9a-f]{6}$/.test(color));
  if (colors !== "auto" && !isUsable) throw new Unreadable();
  return { pattern, colors: colors as ChosenPattern["colors"], strength: number(strength, 0, 1), size: number(size, patternSizes.min, patternSizes.max), angle: number(angle, 0, 360) };
}

/** A side that is broken costs only itself. */
function caption(value: unknown): PhotoCaption {
  const { words, side } = fieldsOf(value) ?? {};
  const usable = typeof words === "string" ? usableCaption(words) : "";
  if (usable === "") throw new Unreadable();
  return { words: usable, ...((side === "top" || side === "bottom") && { side }) };
}

const isMonth = (words: string) => /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(words);

const frameWordIds: ReadonlySet<string> = new Set(Object.values<FrameKind>(collageFrameKinds).flatMap(({ words = [] }) => words.map(({ id }) => id)));

function collageFrame(value: unknown): CollageFrame {
  const { kind, width, corners, shadow, space, color, isDark } = fieldsOf(value) ?? {};
  if (typeof kind !== "string" || !Object.hasOwn(collageFrameKinds, kind)) throw new Unreadable();
  if (color !== undefined && !(Array.isArray(color) && color.length === 4)) throw new Unreadable();
  if (isDark !== undefined) yesOrNo(isDark);
  const within = (part: unknown, name: keyof typeof frameLimits) => number(part, frameLimits[name].min, frameLimits[name].max);
  return {
    kind: kind as CollageFrame["kind"], width: within(width, "width"), corners: within(corners, "corners"), shadow: within(shadow, "shadow"), space: within(space, "space"), ...(isDark === true && { isDark }),
    ...(color !== undefined && { color: color.map((part: unknown) => number(part, 0, 1)) as unknown as Color }),
  };
}

function lightAndShadow(value: unknown): LightAndShadow {
  const { kind, strength, softness, size, from, turn, brightness, lightColor, shadowColor } = fieldsOf(value) ?? {};
  if (!isShadeKind(kind) || !isCorner(from)) throw new Unreadable();
  const color = (from: unknown): Color => {
    if (!Array.isArray(from) || from.length !== 4) throw new Unreadable();
    return Array.from(from, (part) => number(part, 0, 1)) as unknown as Color;
  };
  const within = (part: unknown, name: keyof typeof lightLimits) => number(part, lightLimits[name].min, lightLimits[name].max);
  return {
    kind, strength: within(strength, "strength"), softness: within(softness, "softness"), size: within(size, "size"), from, turn: within(turn, "turn"),
    ...(brightness !== undefined && { brightness: within(brightness, "brightness") }), ...(lightColor !== undefined && { lightColor: color(lightColor) }), ...(shadowColor !== undefined && { shadowColor: color(shadowColor) }),
  };
}

/** Another version can have other fonts, places and sizes. */
function captionLook(value: unknown): CaptionLook {
  const fields = fieldsOf(value);
  if (!fields) throw new Unreadable();
  const place = (["photo", "under"] as const).find((one) => one === fields.place);
  const font = keptFont(fields);
  const size = captionSizes.find((one) => one === fields.size) ?? (fields.size === undefined ? undefined : "medium");
  return { ...(place && { place }), ...(font && { font }), ...(size && { size }) };
}

/** A broken one costs only itself. */
function usableEntries<Value>(photoIds: ReadonlySet<string>, entries: Readonly<Record<string, unknown>>, read: (value: unknown) => Value): Record<string, Value> {
  return Object.fromEntries(Object.entries(entries).flatMap(([id, value]) => {
    try {
      return photoIds.has(id) ? [[id, read(value)] as const] : [];
    } catch {
      return [];
    }
  }));
}

/** Undefined when a part of it is broken. */
export function readPicture(value: unknown): KeptPicture | undefined {
  try {
    const { name, width, height, fileSize, fileDate, sample, sharpness, small, faces } = fieldsOf(value) ?? {};
    if (typeof name !== "string" || (small !== undefined && !(small instanceof Uint8Array && small.buffer instanceof ArrayBuffer))) return undefined;
    const boxes = faceBoxes(faces);
    return {
      name: name.slice(0, LONGEST_NAME), width: wholeNumber(width, 1, LARGEST_NUMBER), height: wholeNumber(height, 1, LARGEST_NUMBER),
      fileSize: number(fileSize, 0, Number.MAX_SAFE_INTEGER), fileDate: number(fileDate, -LAST_DATE, LAST_DATE),
      sample: thumbnail(sample), ...(small && { small: small as Uint8Array<ArrayBuffer> }), ...(boxes && { faces: boxes }),
      ...(typeof sharpness === "number" && sharpness >= 0 && sharpness <= 1 && { sharpness }),
    };
  } catch {
    return undefined;
  }
}

/** Undefined when one is broken, so they are looked for again. */
function faceBoxes(value: unknown): FaceBox[] | undefined {
  if (!Array.isArray(value) || value.length > MOST_FACES) return undefined;
  try {
    return Array.from(value, (face) => {
      const { x, y, width, height } = fieldsOf(face) ?? {};
      return { x: number(x, -10, 10), y: number(y, -10, 10), width: number(width, 0, 10), height: number(height, 0, 10) };
    });
  } catch {
    return undefined;
  }
}

/** Photos that can't be shown in this visit aren't in the arrangement that it makes. They keep the place they had in `opened`. */
export function withHiddenTiles(choices: CollageChoices, opened: Arrangement | null | undefined): CollageChoices {
  const { arrangement, photoIds } = choices;
  if (!arrangement || !opened || arrangement.width !== opened.width || arrangement.height !== opened.height) return choices;
  const inCollage = new Set(photoIds);
  const placed = new Set(arrangement.tiles.map(({ photoId }) => photoId));
  const tiles = [...arrangement.tiles];
  opened.tiles.forEach((tile, i) => inCollage.has(tile.photoId) && !placed.has(tile.photoId) && tiles.splice(i, 0, tile));
  return tiles.length === arrangement.tiles.length ? choices : { ...choices, arrangement: { ...arrangement, tiles } };
}

/** The photo or image behind the collage. */
export function pictureIdOf(background: Background): string | undefined {
  return background.kind === "photo" ? background.photoId : background.kind === "image" ? background.imageId : undefined;
}

/** Every picture that the collage needs. One without photos isn't kept, so nothing stays for it. */
export function pictureIdsOf(choices: CollageChoices): Set<string> {
  const [photoIds, { background }] = [photoIdsOfAllPages(choices), choices];
  if (photoIds.length === 0) return new Set();
  const behind = pictureIdOf(background);
  return new Set(behind === undefined ? photoIds : [...photoIds, behind]);
}

export const isDate = (value: unknown): value is number => Number.isInteger(value) && Math.abs(value as number) <= LAST_DATE;

function fieldsOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

function photoAdjustments(value: unknown): PhotoAdjustments {
  const adjustments = parsePhotoAdjustments(value);
  if (!adjustments) throw new Unreadable();
  return adjustments;
}

function entriesOf(value: unknown): Readonly<Record<string, unknown>> {
  const fields = fieldsOf(value);
  if (!fields) throw new Unreadable();
  return fields;
}

function number(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !(value >= min && value <= max)) throw new Unreadable();
  return value;
}

function wholeNumber(value: unknown, min: number, max: number): number {
  if (!Number.isInteger(value)) throw new Unreadable();
  return number(value, min, max);
}

function yesOrNo(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Unreadable();
  return value;
}

function photoId(value: unknown): string {
  if (typeof value !== "string" || !/^photo-\d{1,15}$/.test(value)) throw new Unreadable();
  return value;
}

function photoIn(inCollage: ReadonlySet<string>, value: unknown): string {
  const id = photoId(value);
  if (!inCollage.has(id)) throw new Unreadable();
  return id;
}

function photoIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MOST_PHOTOS) throw new Unreadable();
  const read = Array.from(value, photoId);
  if (new Set(read).size < read.length) throw new Unreadable();
  return read;
}

function photoCrop(value: unknown): PhotoCrop {
  const { zoom, x, y } = fieldsOf(value) ?? {};
  return {
    zoom: number(zoom, photoZoomLimits.min, photoZoomLimits.max),
    ...(x !== undefined && { x: number(x, 0, 1) }), ...(y !== undefined && { y: number(y, 0, 1) }),
  };
}

function ownSize(value: unknown): OwnSize {
  const { width, height, unit } = fieldsOf(value) ?? {};
  if (unit !== "px" && unit !== "cm" && unit !== "in") throw new Unreadable();
  const { min, max } = sideLimits[unit];
  const size: OwnSize = { width: number(width, min, max), height: number(height, min, max), unit };
  const allowed = withSide(size, "width", size.width);
  if (allowed.width !== size.width || allowed.height !== size.height) throw new Unreadable();
  return size;
}

/** Without one that can be read, the photos fill their space again. */
function fit(value: unknown): { readonly fit?: Fit } {
  try {
    const { photos, shape, width, height } = fieldsOf(value) ?? {};
    return { fit: { photos: wholeNumber(photos, 1, MOST_PHOTOS), shape: number(shape, 1 / LARGEST_NUMBER, LARGEST_NUMBER), width: number(width, 0.1, 1), height: number(height, 0.1, 1) } };
  } catch {
    return {};
  }
}

/** Without them the photos of a shape are in rows that suit its space. */
function rowsOf(value: unknown): Pick<ShapeLayout, "rowsFor"> {
  try {
    const { x, y, width, height } = fieldsOf(value) ?? {};
    const [place, length] = [(from: unknown) => number(from, 0, LARGEST_NUMBER), (from: unknown) => number(from, 1, LARGEST_NUMBER)];
    return { rowsFor: { x: place(x), y: place(y), width: length(width), height: length(height) } };
  } catch {
    return {};
  }
}

function layout(value: unknown): Layout {
  const { kind, columns, rows, seed, known, at, size, photoId: formed, likeness, gap, corners, lockedAt, form, words: written, isExample, example: ownExample, order, strips, prints, byDate, isCentered, wide, isTall, isNeat, rowsFor, fit: made, drawn } = fieldsOf(value) ?? {};
  const [words, example] = isExample === true ? [undefined, written] : [written, ownExample];
  const fitting = fit(made);
  const count = (from: unknown) => (from === "auto" ? from : wholeNumber(from, 1, MOST_PHOTOS));
  switch (kind) {
    case "grid": return { kind, columns: count(columns), ...((strips === "rows" || strips === "reels" || strips === "columns" || strips === "film") && { strips }), ...(Array.isArray(wide) && wide.length <= MOST_WIDE && { wide: Array.from(wide, (photo) => wholeNumber(photo, 0, MOST_PHOTOS)) }), ...fitting };
    case "masonry": return { kind, columns: count(columns), ...fitting };
    case "justified": return { kind, rows: count(rows), ...fitting };
    case "mosaic": return { kind, seed: wholeNumber(seed, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), ...fitting };
    case "feature":
      if (at !== "corner" && at !== "center" && at !== "spread") throw new Unreadable();
      return { kind, at, ...(size !== undefined && { size: wholeNumber(size, largeSizeLimits.min, largeSizeLimits.max) }), ...fitting };
    case "photomosaic": {
      const part = (from: unknown) => number(from, 0, 1);
      return {
        kind, photoId: photoId(formed), seed: wholeNumber(seed, 0, Number.MAX_SAFE_INTEGER), ...(known !== undefined && { known: wholeNumber(known, 0, Number.MAX_SAFE_INTEGER) }), likeness: part(likeness), gap: number(gap, 0, widestGap), corners: number(corners, 0, roundestCorners),
        lockedAt: Object.fromEntries(Object.entries(fieldsOf(lockedAt) ?? {}).map(([id, place]) => {
          const { x, y } = fieldsOf(place) ?? {};
          return [photoId(id), { x: part(x), y: part(y) }];
        })),
      };
    }
    case "shape":
      if ((form !== "heart" && form !== "star" && form !== "circle" && form !== "arrow" && form !== "letters") || (order !== undefined && (!Array.isArray(order) || order.length > MOST_PHOTOS))) throw new Unreadable();
      return {
        kind, form, ...wordsFrom(words, drawn), ...(typeof example === "string" && lettersIn(example) && { example: lettersIn(example) }),
        ...(isTall === true && { isTall }), ...(isNeat === true && { isNeat }), ...rowsOf(rowsFor), ...((byDate === "due" || byDate === "done") && { byDate }),
        ...(order && { order: Array.from(order, (photo) => wholeNumber(photo, 0, MOST_PHOTOS)) }),
      };
    case "scatter": return { kind, ...((prints === true || (typeof prints === "string" && Object.hasOwn(putDownAs, prints))) && { prints: prints as PrintsPutDown | true }), ...fitting };
    case "honeycomb": case "circles": return { kind, ...(isCentered === true && { isCentered }) };
    default: throw new Unreadable();
  }
}

/** Without a drawing that can be used, what only a font can draw is left out. */
function wordsFrom(words: unknown, drawn: unknown): Partial<Pick<ShapeLayout, "words" | "drawn">> {
  if (typeof words !== "string") return {};
  const drawing = needsDrawing(words) ? parseWordDrawing(drawn) : undefined;
  if (drawing) return { words: charactersIn(words).join(""), drawn: drawing };
  return lettersIn(words) ? { words: lettersIn(words) } : {};
}

function tilesFrom(value: unknown): Tile[] {
  if (!Array.isArray(value) || value.length > MOST_PHOTOS) throw new Unreadable();
  const read = Array.from(value, tile);
  if (new Set(read.map(({ photoId }) => photoId)).size < read.length) throw new Unreadable();
  return read;
}

/** Only for another size, so the collage opens without one that is broken. */
function startedInFrom(value: unknown): Arrangement["startedIn"] {
  if (value === undefined) return undefined;
  try {
    const { layout: chosen, gap, margin, photoIds: ids } = fieldsOf(value) ?? {};
    return { layout: layout(chosen), gap: readers.gap(gap, () => {}), margin: readers.margin(margin, () => {}), photoIds: photoIds(ids) };
  } catch {
    return undefined;
  }
}

/** Only for the way back to another size, so the collage opens without one that is broken. */
function madeFromIn(value: unknown, most: number): Arrangement["madeFrom"] {
  if (value === undefined || most <= 0) return undefined;
  try {
    const { first, tiles } = fieldsOf(value) ?? {};
    return { first: arrangement(first, most - 1), tiles: tilesFrom(tiles) };
  } catch {
    return undefined;
  }
}

function arrangement(value: unknown, mostFirsts = MOST_FIRSTS): Arrangement {
  const { width, height, tiles, outline, startedIn, madeFrom } = fieldsOf(value) ?? {};
  // Names every field, so that the type check notices the next optional one without a reader.
  const all: { [Name in keyof Required<Arrangement>]: Arrangement[Name] | undefined } = {
    width: number(width, 1, LARGEST_NUMBER), height: number(height, 1, LARGEST_NUMBER), tiles: tilesFrom(tiles), outline: outlineFrom(outline), startedIn: startedInFrom(startedIn), madeFrom: madeFromIn(madeFrom, mostFirsts),
  };
  const { outline: cut, startedIn: start, madeFrom: from, ...rest } = all;
  return { ...rest, ...(cut && { outline: cut }), ...(start && { startedIn: start }), ...(from && { madeFrom: from }) } as Arrangement;
}

function keptPlaces(value: unknown): KeptPlaces {
  const { canvas, layout: chosen, gap, margin, titleRoom, sideRoom, paper, shapes, placements, angles, mosaic } = fieldsOf(value) ?? {};
  const { left, right } = fieldsOf(sideRoom) ?? {};
  const { width, height } = fieldsOf(canvas) ?? {};
  if (!Array.isArray(shapes) || shapes.length > MOST_PHOTOS) throw new Unreadable();
  const numbers = (from: unknown, count: number, min: (index: number) => number, max: number) => {
    if (!Array.isArray(from) || from.length !== count) throw new Unreadable();
    return Array.from(from, (each, i) => number(each, min(i), max));
  };
  return {
    canvas: { width: number(width, 1, LARGEST_NUMBER), height: number(height, 1, LARGEST_NUMBER) },
    layout: withLarge(layout(chosen), chosen), gap: readers.gap(gap, () => {}), margin: readers.margin(margin, () => {}),
    ...(titleRoom !== undefined && { titleRoom: keptTitleRoom(titleRoom) }),
    ...(Array.isArray(paper) && { paper: [number(paper[0], 0, LARGEST_NUMBER), number(paper[1], -LARGEST_NUMBER, LARGEST_NUMBER)] as const }),
    ...(sideRoom !== undefined && { sideRoom: { left: number(left, 0, LARGEST_NUMBER), right: number(right, 0, LARGEST_NUMBER) } }),
    shapes: numbers(shapes, shapes.length, () => 0, LARGEST_NUMBER),
    placements: numbers(placements, shapes.length * 4, (i) => (i % 4 < 2 ? -LARGEST_NUMBER : 0), LARGEST_NUMBER),
    ...(angles !== undefined && { angles: numbers(angles, shapes.length, () => -180, 180) }),
    ...(mosaic !== undefined && { mosaic: keptCells(mosaic) }),
  };
}

function keptCells(value: unknown): KeptCells {
  const { columns: across, rows: down, cells, shown } = fieldsOf(value) ?? {};
  const [columns, rows] = [across, down].map((count) => wholeNumber(count, 1, MOST_PHOTOS * 2)) as [number, number];
  if (!Array.isArray(cells) || cells.length !== columns * rows) throw new Unreadable();
  return {
    columns, rows, cells: Array.from(cells, (photo) => wholeNumber(photo, -1, MOST_PHOTOS)), // -1 for a photo that is gone.
    ...(shown !== undefined && { shown: [0, 1, 2, 3].map((i) => number((shown as readonly unknown[] | null)?.[i], 0, LARGEST_NUMBER)) as [number, number, number, number] }),
  };
}

/** What stays of the places when photos can't be brought back, and `left` are the choices without them. Other layouts close up, but a photomosaic only has cells to fill, unless the photo that it shows is gone. */
export function placesWithout(places: KeptPlaces | undefined, { photoIds, layout }: CollageChoices, left: CollageChoices): KeptPlaces | undefined {
  if (photoIds.length === left.photoIds.length) return places;
  const now = new Map(left.photoIds.map((id, i) => [id, i])); // A locked photo stays at its place in the order, so others can move in front of it.
  if (!places?.mosaic || layout.kind !== "photomosaic" || !now.has(layout.photoId)) return undefined;
  return { ...places, mosaic: { ...places.mosaic, cells: places.mosaic.cells.map((photo) => now.get(photoIds[photo]!) ?? -1) } };
}

/** In the choices themselves, the large photos are a list. */
function withLarge(read: Layout, value: unknown): Layout {
  const large = fieldsOf(value)?.large;
  return read.kind === "feature" && large !== undefined ? { ...read, large: wholeNumber(large, 2, MOST_PHOTOS) } : read;
}

function keptTitleRoom(value: unknown): TitleRoom {
  const { side, other } = fieldsOf(value) ?? {};
  if (side !== "top" && side !== "bottom") throw new Unreadable();
  return { side, ...titleStrip(value), ...(other !== undefined && { other: titleStrip(other) }) };
}

function titleStrip(value: unknown): TitleStrip {
  const { height, keepsCornersOut } = fieldsOf(value) ?? {};
  return { height: number(height, 0, LARGEST_NUMBER), ...(keepsCornersOut === true && { keepsCornersOut }) };
}

function outlineFrom(value: unknown): Outline | undefined {
  if (value !== undefined && value !== "rectangle" && value !== "hexagon" && value !== "circle") throw new Unreadable();
  return value;
}

function tile(value: unknown): Tile {
  const from = fieldsOf(value) ?? {};
  const place = (part: unknown) => number(part, -LARGEST_NUMBER, LARGEST_NUMBER);
  const side = (part: unknown) => number(part, Number.MIN_VALUE, LARGEST_NUMBER);
  return {
    photoId: photoId(from.photoId), x: place(from.x), y: place(from.y), width: side(from.width), height: side(from.height),
    angle: number(from.angle, -180, 180), locked: yesOrNo(from.locked),
  };
}

function thumbnail(value: unknown): Thumbnail {
  const { width: across, height: down, pixels } = fieldsOf(value) ?? {};
  const width = wholeNumber(across, 1, LARGEST_SAMPLE), height = wholeNumber(down, 1, LARGEST_SAMPLE);
  if (!(pixels instanceof Uint8ClampedArray) || pixels.length !== width * height * 4) throw new Unreadable();
  return { width, height, pixels };
}
