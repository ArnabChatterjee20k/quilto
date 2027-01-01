import type { AnimeStyleId } from "./anime-styles.ts";
import { areaForPhotos, arrangementOf, collagePresets, isSame, lettersOf, noAdjustments, orderInShapeInSteps, photomosaicGrid, shapePlaces, shapePlacesInSteps, spacesOf, usableCaption, usableOrder, widestGapIn, widestGapInSteps } from "@quilto/engine";
import { pageAmongOf } from "./background-across.ts";
import type { Area, Arrangement, Background, CanvasSize, ChosenPattern, Collage, CollageSticker, CollageText, GridLayout, Layout, PageAmong, Photo, PhotoAdjustments, PhotoCrop, PhotoFrame, PhotomosaicLayout, PhotoStyle, Placements, ShapeLayout, ShapePlace, TextFont, TitleRoom } from "@quilto/engine";
import { inCanvasPixels, solid } from "./background-choices.ts";
import type { CaptionSide } from "./captions.ts";
import { inOneGo, photosCuttingFaces, placesNearBefore, placesShowingAgain, swapsToShowFaces } from "./cut-faces.ts";
import type { PhotosInPlaces, Swap } from "./cut-faces.ts";
import { withPhoto } from "./first-arrangements.ts";
import { CM_PER_INCH, inUnit, ownCanvas, turned } from "./own-size.ts";
import type { OwnSize } from "./own-size.ts";
import type { KeptPlaces } from "./kept-collage.ts";
import { patternFrom } from "./pattern-choices.ts";
import { withWordsWhole } from "./text-fitting.ts";
import { drawnFrame, placeOf, placeWithin } from "./collage-frame.ts";
import type { CollageFrame, DrawnFrame, WordsOnFrame } from "./collage-frame.ts";
import type { LightAndShadow } from "./light-and-shadow.ts";
import { coloredText, heightOf, noteOpenedTitles, placeTitles } from "./title-strip.ts";
import type { PlacedTitles } from "./title-strip.ts";
import { sideRoomOf } from "./page-edges.ts";
import type { Edges } from "./page-edges.ts";
import type { ThingsFromBeside } from "./things-across.ts";

export interface PhotoCaption {
  readonly words: string;
  /** Only when the person chose one, which then wins over faces. */
  readonly side?: CaptionSide;
}

/** How all captions look. */
export interface CaptionLook {
  /** Until the person chooses, they are under photos with a frame of paper, and on the others. */
  readonly place?: "photo" | "under";
  /** Until the person chooses, it is that of the title. */
  readonly font?: TextFont;
  /** Missing in a collage from before there was this choice, as long as nobody has changed something about the captions or the preset. Until then they stay as small as they were. */
  readonly size?: CaptionSize;
}

/** None is too small to read, however small its photo is, unless there are very many. */
export const captionSizes = ["small", "medium", "large"] as const;
export type CaptionSize = (typeof captionSizes)[number];

export interface PhotoMatching {
  /** From 0 to 100. */
  readonly strength: number;
  /** The photo that the others come closer to. Null for the middle of all. */
  readonly photoId: string | null;
}

/** Everything the person decided about the collage: what undo and redo step through. */
export interface CollageChoices {
  /** In collage order. A photo that turns out to be unreadable stays listed here and is left out of the picture. */
  readonly photoIds: readonly string[];
  /** Photos that keep their place: they can't be swapped, and stay put when others are removed. */
  readonly lockedPhotoIds: readonly string[];
  /** Which part its frame shows, by photo id, so it goes along to every place, layout and look. Photos without one show the usual part. */
  readonly crops: Readonly<Record<string, PhotoCrop>>;
  /** The person was told that photos don't show everybody, and that is fine. Until they choose another layout or other photos. */
  readonly isMissingFine: boolean;
  /** Photos show some room below faces. Not in collages from before there was this, so that none of their photos moves. */
  readonly hasRoomBelowFaces: boolean;
  /**
   * For each swapped photo, by id, the photo whose place it took. Layouts arrange it in that one's shape, so every other
   * photo keeps its place, also after later changes. Ids and not shapes, because a shape can still be unread, and a place goes when its photo does.
   * After Make large it can be half a swap: the large one is in its own shape again.
   */
  readonly placesTaken: Readonly<Record<string, string>>;
  /** For each photo that replaced another, by id: that one's width divided by its height. Layouts arrange it in that shape, so no other photo moves. */
  readonly replacedShapes: Readonly<Record<string, number>>;
  /** The photos that the person made large, which are the first ones of the collage, in its order. They stay large through Shuffle and in every preset with that layout. */
  readonly largePhotoIds: readonly string[];
  /** In Freeform, the layout it started from and can start again from. */
  readonly layout: Layout;
  readonly isFreeform: boolean;
  /**
   * Where the person put each photo in Freeform. Null until they change something by hand: photos are then where `layout`
   * has them. It stays while another layout is shown, so it is there to come back to. Photos that came or went since the last change to it are matched when it is shown. Locks are in `lockedPhotoIds` only.
   */
  readonly arrangement: Arrangement | null;
  /** A new look leaves the layout alone. Freeform turns it on, so the arrangement can't be lost that way. */
  readonly keepLayout: boolean;
  /** Freeform turned `keepLayout` on, not the person. Then it only stays on for what was placed by hand, see `withKeepLayout`. */
  readonly keepsLayoutForFreeform: boolean;
  readonly keepBackground: boolean;
  readonly size: ChosenSize;
  /** Lengths are in thousandths of the canvas width, so they look the same at every size. "auto" until the person chooses. */
  readonly gap: number | "auto";
  readonly margin: number;
  /** With up to 24 photos. They get smaller with more, see `cornersFor`. */
  readonly corners: number;
  /** The look that gap and margin came with, a preset or one of Shuffle's, so they can follow the number of photos. Null once the person chose one of the two. */
  readonly spacesFrom: string | null;
  /** The same for the corners. */
  readonly cornersFrom: string | null;
  /** The looks that the spaces, and the corners, the shadow and the frame came with last, also after the person changed them. So each can go back. */
  readonly usuals: { readonly spaces: string; readonly style: string };
  /** Shadow and frame. Never larger than suits the size of a photo, see `photoArea` and `photoShadow`. */
  readonly photoStyle: PhotoStyle;
  /** Around the whole collage. Presets and Shuffle take it away, unless the background is kept. */
  readonly collageFrame: CollageFrame | null;
  /** For the frames that have room for them. They stay when the frame goes. */
  readonly frameWords: WordsOnFrame;
  /** Over everything, as if the collage lay in the sun. Presets and Shuffle leave it alone. */
  readonly lightAndShadow: LightAndShadow | null;
  /** The colors of all photos. Presets and Shuffle leave them alone. */
  readonly adjustments: PhotoAdjustments;
  /** By photo id, for photos that have other colors than the rest. They stay when `adjustments` changes. */
  readonly ownAdjustments: Readonly<Record<string, PhotoAdjustments>>;
  /** Brings light and colors of all photos closer together, or to the photo with this id. Off at 0. Presets and Shuffle leave it alone. */
  readonly matching: PhotoMatching;
  /** The anime styles that were drawn over all photos, the first one lowest. They are in the photos already: this is for new photos and for links. */
  readonly animeStyles: readonly AnimeStyleId[];
  /** One line of words by photo id, for photos that have one. Its place follows from the photo's, so it goes along to every layout, size and look. */
  readonly captions: Readonly<Record<string, PhotoCaption>>;
  /** Presets and Shuffle leave it alone. Null in a collage with captions from before there was this choice, whose captions stay as they were. */
  readonly captionLook: CaptionLook | null;
  /** Whole, also when it was made from the photos, so it stays the same when they change. */
  readonly background: Background;
  /** On the background and under the photos. */
  readonly patternOnTop: ChosenPattern | null;
  /** On top of the photos, the last one over the others. Layouts, presets and Shuffle leave them alone. */
  readonly texts: readonly CollageText[];
  /** Between the photos and the texts, the last one over the others. Layouts, presets and Shuffle leave them alone, too. */
  readonly stickers: readonly CollageSticker[];
  /** The preset that the look came from, until something about the look changes. */
  readonly presetId: string | null;
  /** Of the open page, so that it is known after it was moved. Another one has it after each start. */
  readonly pageId: string;
  /** The other pages. Null with a single one. */
  readonly pages: Pages | null;
  /**
   * What the switch for pages goes back to: the single page while there are several, and otherwise all of several. Null before the first time.
   * Only what is their own. Photos can have come or gone since, and what is chosen for a photo is in the pages that show.
   */
  readonly aside: readonly Page[] | null;
  /** The photo that begins at the right edge of this page and goes on on the next one, and how much of each page it takes. */
  readonly goesOver: { readonly photoId: string; readonly share: number } | null;
  /** One background goes on across all pages, instead of beginning again on each. */
  readonly isBackgroundAcross: boolean;
  /** Texts and stickers that hang over the edge of a page go on on the one beside it. */
  readonly areThingsAcross: boolean;
  /** Only noted for a page alone, by `choicesOfPage`. Ask `thingsFromBeside`. */
  readonly fromBeside?: ThingsFromBeside;
  /** Only noted for a page alone, by `choicesOfPage`. Ask `pageAmongOf`. */
  readonly pageAmong?: PageAmong;
  /** Only noted for a page alone, by `choicesOfPage`. Ask `edgesOf`. */
  readonly edges?: Edges;
  /** What a saved look brought that presets have no part in, and that nobody changed since. It goes with the next look. */
  readonly fromLook: readonly PartFromLook[];
}

export const partsFromLook = ["lightAndShadow", "adjustments", "matching", "collageFrame"] as const;
export type PartFromLook = (typeof partsFromLook)[number];

/** What another look takes away of the one before it. What the person chose stays, and with Keep background the frame, too. */
export function withoutFormerLook({ fromLook, keepBackground }: Pick<CollageChoices, "fromLook" | "keepBackground">): Partial<CollageChoices> {
  const { lightAndShadow, adjustments, matching, collageFrame } = startingChoices;
  const hasFrame = fromLook.includes("collageFrame");
  return {
    ...(fromLook.includes("lightAndShadow") && { lightAndShadow }), ...(fromLook.includes("adjustments") && { adjustments }), ...(fromLook.includes("matching") && { matching }), ...(hasFrame && !keepBackground && { collageFrame }),
    fromLook: hasFrame && keepBackground ? ["collageFrame"] : startingChoices.fromLook,
  };
}

/** A name in `canvasSizes`, or the person's own. */
export type ChosenSize = string | OwnSize;

export const canvasSizes: Readonly<Record<string, CanvasSize>> = {
  "Square": { width: 2160, height: 2160 },
  "Post 4:5": { width: 1080, height: 1350 },
  "Story 9:16": { width: 1080, height: 1920 },
  "Wide 16:9": { width: 1920, height: 1080 },
  "Photo 3:2": { width: 2400, height: 1600 },
  "Banner 2:1": { width: 3000, height: 1500 },
  "A4 print": { width: 2480, height: 3508 },
  "A3 print": { width: 4961, height: 3508 },
  "Desktop 16:10": { width: 2560, height: 1600 },
  "20 × 15 cm": { width: 2362, height: 1772 },
  "40 × 30 cm": { width: 4724, height: 3543 },
  "80 × 60 cm": { width: 9449, height: 7087 },
  "Post 5:4": { width: 1350, height: 1080 },
  "Photo 2:3": { width: 1600, height: 2400 },
  "Banner 1:2": { width: 1500, height: 3000 },
  "A4 landscape": { width: 3508, height: 2480 },
  "A3 portrait": { width: 3508, height: 4961 },
  "30 × 40 cm": { width: 3543, height: 4724 },
  "50 × 70 cm": { width: 5906, height: 8268 },
  "70 × 50 cm": { width: 8268, height: 5906 },
  "60 × 80 cm": { width: 7087, height: 9449 },
  "70 × 100 cm": { width: 8268, height: 11811 },
  "100 × 70 cm": { width: 11811, height: 8268 },
  "10 × 15 cm": { width: 1181, height: 1772 },
  "15 × 10 cm": { width: 1772, height: 1181 },
  "13 × 18 cm": { width: 1535, height: 2126 },
  "18 × 13 cm": { width: 2126, height: 1535 },
  "A5 portrait": { width: 1748, height: 2480 },
  "A5 landscape": { width: 2480, height: 1748 },
};

/** The same size upright and lying. The others become the person's own when they are turned. */
const turnedNames = [
  ["Post 4:5", "Post 5:4"], ["Story 9:16", "Wide 16:9"], ["Photo 3:2", "Photo 2:3"], ["Banner 2:1", "Banner 1:2"],
  ["A4 print", "A4 landscape"], ["A3 portrait", "A3 print"],
  ["30 × 40 cm", "40 × 30 cm"], ["50 × 70 cm", "70 × 50 cm"], ["60 × 80 cm", "80 × 60 cm"], ["70 × 100 cm", "100 × 70 cm"],
  ["10 × 15 cm", "15 × 10 cm"], ["13 × 18 cm", "18 × 13 cm"], ["A5 portrait", "A5 landscape"],
] as const;

export function turnedName(name: string): string | undefined {
  const names = turnedNames.find((names) => names.some((one) => one === name));
  return names?.find((one) => one !== name);
}

/** What the print sizes above measure on paper, in cm. */
const sheets: Readonly<Record<string, CanvasSize>> = {
  "A4 print": { width: 21, height: 29.7 },
  "A3 print": { width: 42, height: 29.7 },
  "20 × 15 cm": { width: 20, height: 15 },
  "40 × 30 cm": { width: 40, height: 30 },
  "80 × 60 cm": { width: 80, height: 60 },
  "A4 landscape": { width: 29.7, height: 21 },
  "A3 portrait": { width: 29.7, height: 42 },
  "30 × 40 cm": { width: 30, height: 40 },
  "50 × 70 cm": { width: 50, height: 70 },
  "70 × 50 cm": { width: 70, height: 50 },
  "60 × 80 cm": { width: 60, height: 80 },
  "70 × 100 cm": { width: 70, height: 100 },
  "100 × 70 cm": { width: 100, height: 70 },
  "10 × 15 cm": { width: 10, height: 15 },
  "15 × 10 cm": { width: 15, height: 10 },
  "13 × 18 cm": { width: 13, height: 18 },
  "18 × 13 cm": { width: 18, height: 13 },
  "A5 portrait": { width: 14.8, height: 21 },
  "A5 landscape": { width: 21, height: 14.8 },
};
/** Such as "A4" or "10 × 15 cm". */
export const uprightPapers = Object.entries(sheets).filter(([, { width, height }]) => width < height).map(([name, sheet]) => ({ name: name.replace(/^(A\d) .*/, "$1"), sheet }));
/** An older Quilto doesn't know these names, so they are kept as the person's own size. */
const laterNames = ["10 × 15 cm", "15 × 10 cm", "13 × 18 cm", "18 × 13 cm", "A5 portrait", "A5 landscape"];
/** What people also call a size, below its name. With large letters, a line can break before the "×". */
export const otherMeasures: Readonly<Record<string, string>> = {
  "10 × 15 cm": "4 ×\u00a06\u00a0in", "15 × 10 cm": "6 ×\u00a04\u00a0in", "13 × 18 cm": "5 ×\u00a07\u00a0in", "18 × 13 cm": "7 ×\u00a05\u00a0in",
  "A5 portrait": "14.8 ×\u00a021\u00a0cm\n5.8 ×\u00a08.3\u00a0in", "A5 landscape": "21 ×\u00a014.8\u00a0cm\n8.3 ×\u00a05.8\u00a0in",
};

/** Names in kept collages that don't say which way the sheet is. */
const clearerNames: Readonly<Record<string, string>> = { "A4 print": "A4 portrait", "A3 print": "A3 landscape" };

export function canvasOf(size: ChosenSize): CanvasSize {
  return typeof size === "string" ? canvasSizes[size]! : ownCanvas(size);
}

/** What a frame around the collage leaves of the canvas. The layout, the texts and the stickers know only this. */
export function insideOf(choices: Pick<CollageChoices, "size" | "collageFrame" | "frameWords">): CanvasSize {
  const canvas = canvasOf(choices.size);
  if (!choices.collageFrame) return canvas;
  const { width, height } = placeOf({ ...choices.collageFrame, words: choices.frameWords }, canvas).inside;
  return { width, height };
}

/** The frame as it is drawn, if there is one. */
export function frameIn({ collageFrame, frameWords, background }: Pick<CollageChoices, "collageFrame" | "frameWords" | "background">): DrawnFrame | undefined {
  return collageFrame ? drawnFrame(collageFrame, frameWords, background) : undefined;
}

/** What a collage begins with for a single photo. */
const sizesForOne = ["Photo 3:2", "Square", "Post 4:5", "Post 5:4", "Photo 2:3"];
/** Only for a photo of which those would show less than `LEAST_SHOWN`, such as a panorama. */
const sizesForLong = ["Wide 16:9", "Story 9:16", "Banner 2:1", "Banner 1:2"];
const LEAST_SHOWN = 0.8;

/** The one that cuts off least of the photo. */
export function sizeForPhoto({ width, height }: CanvasSize): ChosenSize {
  const shown = (name: string) => {
    const canvas = canvasSizes[name]!, ratio = (canvas.width * height) / (canvas.height * width);
    return Math.min(ratio, 1 / ratio);
  };
  const bestOf = (names: readonly string[]) => names.reduce((best, name) => (shown(name) > shown(best) ? name : best));
  const usual = bestOf(sizesForOne);
  return shown(usual) < LEAST_SHOWN ? bestOf([usual, ...sizesForLong]) : usual;
}

/** The paper that a size is made for, in cm. Sizes in pixels have none. */
export function sheetOf(size: ChosenSize): CanvasSize | undefined {
  if (typeof size === "string") return sheets[size];
  if (size.unit === "px") return undefined;
  const cm = size.unit === "in" ? CM_PER_INCH : 1;
  return { width: size.width * cm, height: size.height * cm };
}

export const inOwnNumbers = (size: ChosenSize): OwnSize => (typeof size === "string" ? inUnit(canvasOf(size), sheetOf(size), sheetOf(size) ? "cm" : "px") : size);
export const turnedSize = (size: ChosenSize): ChosenSize => (typeof size === "string" && turnedName(size)) || turned(inOwnNumbers(size));

export const sizeForOlder = (size: ChosenSize): ChosenSize => (typeof size === "string" && laterNames.includes(size) ? inOwnNumbers(size) : size);
export const sizeFromKept = (size: OwnSize): ChosenSize => laterNames.find((name) => isSame(inOwnNumbers(name), size)) ?? size;

export function sizeName(size: ChosenSize): string {
  return typeof size === "string" ? clearerNames[size] ?? size : `${size.width} × ${size.height} ${size.unit}`;
}

/** What each page has for itself. All pages share the rest: canvas size, background, frame, shadow, corners, filter and the look of captions. */
const OWN = [
  "photoIds", "isMissingFine", "lockedPhotoIds", "crops", "placesTaken", "replacedShapes", "largePhotoIds", "ownAdjustments", "captions",
  "layout", "isFreeform", "arrangement", "keepLayout", "keepsLayoutForFreeform", "gap", "margin", "spacesFrom", "texts", "stickers", "goesOver", "pageId",
] as const satisfies readonly (keyof CollageChoices)[];

export interface Page extends Pick<CollageChoices, (typeof OWN)[number]> {
  /** The look that its spaces can go back to. What shadow and frame go back to is the same for all pages. */
  readonly usualSpaces: string;
  /** Where its photos were when it was open last, so that they stay there when a newer Quilto has other rules. */
  readonly places?: KeptPlaces | undefined;
}

/** The pages around the open one, which is in the choices themselves. So everything that works on a collage works on the open page. */
export interface Pages {
  readonly before: readonly Page[];
  readonly after: readonly Page[];
}

export const startingChoices: CollageChoices = {
  photoIds: [],
  lockedPhotoIds: [],
  crops: {},
  isMissingFine: false,
  hasRoomBelowFaces: true,
  placesTaken: {},
  replacedShapes: {},
  largePhotoIds: [],
  layout: { kind: "justified", rows: "auto" },
  isFreeform: false,
  arrangement: null,
  keepLayout: false,
  keepsLayoutForFreeform: false,
  keepBackground: false,
  size: "Photo 3:2",
  gap: "auto",
  margin: 56,
  corners: 0,
  spacesFrom: "gallery",
  cornersFrom: "gallery",
  usuals: { spaces: "gallery", style: "gallery" },
  photoStyle: {},
  collageFrame: null,
  frameWords: {},
  lightAndShadow: null,
  adjustments: noAdjustments,
  ownAdjustments: {},
  matching: { strength: 0, photoId: null },
  animeStyles: [],
  captions: {},
  captionLook: { size: "medium" },
  background: solid("#ffffff"),
  patternOnTop: null,
  texts: [],
  stickers: [],
  presetId: "gallery",
  pageId: "",
  pages: null,
  aside: null,
  goesOver: null,
  isBackgroundAcross: false,
  areThingsAcross: false,
  fromLook: [],
};

export const ownOf = (choices: CollageChoices): Page => ({ ...(Object.fromEntries(OWN.map((key) => [key, choices[key]])) as unknown as Page), usualSpaces: choices.usuals.spaces });

/** The choices for this page alone, with what it shares. */
export const inLookOf = (shared: CollageChoices, { usualSpaces, places: _, ...page }: Page): CollageChoices =>
  ({ ...shared, ...page, usuals: { spaces: usualSpaces, style: shared.usuals.style }, pages: null, aside: null });

/** Whoever keeps, copies or cleans up photos has to ask for these and not for `photoIds`, or those of the other pages get lost. */
export const photoIdsOfAllPages = ({ pages, photoIds }: Pick<CollageChoices, "pages" | "photoIds">): readonly string[] => (pages ? inPageOrder(pages, photoIds, (page) => page.photoIds) : photoIds);

export const textsOfAllPages = ({ pages, texts }: Pick<CollageChoices, "pages" | "texts">): readonly CollageText[] => (pages ? inPageOrder(pages, texts, (page) => page.texts) : texts);

const inPageOrder = <Each>({ before, after }: Pages, open: readonly Each[], of: (page: Page) => readonly Each[]): readonly Each[] => [...before.flatMap(of), ...open, ...after.flatMap(of)];

export function hasSameLook(one: CollageChoices, other: CollageChoices): boolean {
  return isSame(lookIn(one), lookIn(other));
}

/** Which photo is where in a shape is no part of the look, and neither is what its letters say, which photos are wide in a grid, or the room that few photos leave so that heads stay whole. A stored collage can be anything here. */
const lookIn = ({ layout, isFreeform, gap, margin, corners, photoStyle, collageFrame, background, patternOnTop }: CollageChoices) => [layout?.kind === "shape" ? [layout.kind, layout.form] : layout?.kind === "grid" ? { ...withoutFit(layout), wide: undefined } : layout?.kind === "circles" || layout?.kind === "honeycomb" ? layout.kind : typeof layout === "object" && layout ? withoutFit(layout) : layout, isFreeform, gap, margin, corners, photoStyle, collageFrame ?? null, background, patternOnTop ?? null];

/** For a collage that lost all its photos. The next one can be for someone else, so no picture stays behind it, and no text or sticker on it. */
export function withoutPersonalThings({ background }: Pick<CollageChoices, "background">): Pick<CollageChoices, "background" | "texts" | "stickers" | "frameWords"> {
  return { frameWords: startingChoices.frameWords, background: background.kind === "photo" || background.kind === "image" ? startingChoices.background : background, texts: startingChoices.texts, stickers: startingChoices.stickers };
}

/** Nothing personal is left with the last photo, and only one page. The preset stays marked if it still looks the same. */
export function clearedIfEmpty(left: CollageChoices): CollageChoices {
  if (photoIdsOfAllPages(left).length > 0) return left;
  const cleared = { ...left, ...withoutPersonalThings(left), pages: null, aside: null };
  return hasSameLook(left, cleared) ? cleared : { ...cleared, presetId: null };
}

/** What a change means for "Keep layout" as long as Freeform has it on: it goes when Freeform ends or starts again, and comes back with the next photo that is placed. */
export function withKeepLayout(after: CollageChoices, before: CollageChoices): CollageChoices {
  if (!after.keepsLayoutForFreeform) return after;
  if (!after.isFreeform) return { ...after, keepLayout: false, keepsLayoutForFreeform: false };
  return after.arrangement === before.arrangement ? after : { ...after, keepLayout: after.arrangement !== null };
}

/** The photomosaic, while that is what is shown. In Freeform it is only the layout from before. */
export function photomosaicIn({ layout, isFreeform }: Pick<CollageChoices, "layout" | "isFreeform">): PhotomosaicLayout | undefined {
  return layout.kind === "photomosaic" && !isFreeform ? layout : undefined;
}

/** The shape, while photos are cut into it. */
export function shapeIn({ layout, isFreeform }: Pick<CollageChoices, "layout" | "isFreeform">): ShapeLayout | undefined {
  return layout.kind === "shape" && !isFreeform ? layout : undefined;
}

export const widestGap = 50;
export const widestMargin = 140;
export const roundestCorners = 80;

/** About how much of the area a heart, a star or letters fill. */
const FILLED_BY_SHAPE = 0.5;

/** What the photos have, in thousandths of the width. */
function spaceFor(choices: CollageChoices): { readonly width: number; readonly height: number } {
  const margin = marginFor(choices), titles = titlesIn(choices);
  const titleHeight = titles ? (heightOf(titles.room) / insideOf(choices).width) * 1000 : 0;
  return { width: 1000 - margin * 2, height: heightInThousandths(choices) - margin * 2 - titleHeight };
}

/** How large the margin, gap and corners can get before more would only shrink the photos to slivers. */
export function mostSpacing(choices: CollageChoices, photoCount: number): { margin: number; gap: number; corners: number } {
  const area = spaceFor(choices);
  const { columns, rows } = photomosaicIn(choices) ? photomosaicGrid(photoCount, area) : { columns: Math.max(1, photoCount), rows: 1 };
  const averageCell = Math.sqrt((area.width * area.height * (shapeIn(choices) ? FILLED_BY_SHAPE : 1)) / (columns * rows));
  const shape = shapeIn(choices);
  // Rounded up, so that the widest gap in letters is drawn as wide as they allow.
  const inShape = shape && widestGapIn(shape, { x: 0, y: 0, ...area });
  return {
    margin: mostMargin(choices),
    gap: Math.max(1, Math.min(widestGap, Math.floor(averageCell / 3), Math.ceil(inShape ?? Infinity))),
    corners: Math.max(1, Math.min(roundestCorners, Math.floor(averageCell))),
  };
}

function heightInThousandths(choices: CollageChoices): number {
  const { width, height } = insideOf(choices);
  return (height / width) * 1000;
}

/** On a wide and low canvas, two of the widest margins would leave no room between them. */
function mostMargin(choices: CollageChoices): number {
  return Math.min(widestMargin, Math.floor(heightInThousandths(choices) * 0.28));
}

/** The margin that is drawn. Inside of a frame it is half of what came with the look, so that photos lose less room. One that the person chose stays. */
export function marginFor(choices: CollageChoices): number {
  const margin = choices.collageFrame && choices.spacesFrom !== null ? choices.margin / 2 : choices.margin;
  return Math.min(margin, mostMargin(choices));
}

/** Photos get smaller as there are more of them, so from 24 on, spacing shrinks along with their sides. */
function shrinkFor(photoCount: number): number {
  return Math.min(1, Math.sqrt(24 / photoCount));
}

/** The space between photos that is drawn. */
export function gapFor(choices: CollageChoices, photoCount: number): number {
  const chosen = photomosaicIn(choices)?.gap ?? (choices.gap === "auto" ? spacesOf(collagePresets[0]!, photoCount).gap : choices.gap);
  return Math.min(chosen, mostSpacing(choices, photoCount).gap);
}

/** What changes with the number of photos: spaces that came with a look become the ones it has for `photoIds`. Those that the person chose stay. The layout works as in new collages when it `isAnew`. */
export function withSpacesFor(choices: CollageChoices, photoIds: readonly string[], isAnew = photoIds.length !== choices.photoIds.length): CollageChoices {
  const [spaces, corners] = [choices.spacesFrom, choices.cornersFrom].map((id) => {
    const arrangement = arrangementOf(id);
    return arrangement && spacesOf(arrangement, photoIds.length);
  });
  return {
    ...choices, photoIds, layout: withOrderFor(isAnew ? layoutAnew(choices) : choices.layout, choices.photoIds, photoIds),
    ...(spaces ? { margin: spaces.margin, gap: choices.gap === "auto" ? "auto" : spaces.gap } : {}),
    ...(corners ? { corners: corners.corners } : {}),
  };
}

/** The layout when all photos move anyway: they then go where new collages have them, also in one from before. In Freeform nothing moves. */
export function layoutAnew({ layout, isFreeform }: Pick<CollageChoices, "layout" | "isFreeform">): Layout {
  if (isFreeform) return layout;
  switch (layout.kind) {
    case "circles": case "honeycomb": return { ...layout, isCentered: true };
    case "shape": return { ...layout, ...newestShape(layout.form) };
    case "grid": return layout.strips === "columns" ? { ...layout, strips: "rows" } : layout.strips === "film" ? { ...layout, strips: "reels" } : layout;
    default: return layout;
  }
}

/** How new collages place photos in this shape. */
export const newestShape = (form: ShapeLayout["form"]): Pick<ShapeLayout, "isTall" | "isNeat"> =>
  (form === "heart" ? { isTall: true } : form === "letters" ? { isTall: true, isNeat: true } : {});

/** A shape with the photos that are left in the same order, and new ones behind them. In a grid the same photos stay wide. */
function withOrderFor(layout: Layout, before: readonly string[], after: readonly string[]): Layout {
  const listed = layout.kind === "shape" ? layout.order : layout.kind === "grid" ? layout.wide : undefined;
  if (!listed) return layout;
  const indexes = new Map(after.map((id, i) => [id, i]));
  const now = listed.flatMap((photo) => indexes.get(before[photo] ?? "") ?? []);
  if (layout.kind === "shape") return { ...layout, order: now };
  const { wide: _, ...grid } = layout as GridLayout;
  return now.length > 0 ? { ...grid, wide: now } : grid;
}

/** What "auto" was before looks had spaces for many photos. */
export function formerAutoGap(photoCount: number): number {
  return Math.max(1, Math.round(14 * shrinkFor(photoCount)));
}

/** How round the corners are drawn. */
export function cornersFor(choices: CollageChoices, photoCount: number): number {
  return Math.min(photomosaicIn(choices)?.corners ?? Math.round(choices.corners * shrinkFor(photoCount)), mostSpacing(choices, photoCount).corners);
}

/** The choice that draws corners this round with this many photos. */
export function cornersChoice(drawn: number, photoCount: number): number {
  return drawn / shrinkFor(photoCount);
}

/** The size and the turn of the notebook that prints are stuck in, if they are. They lie beside its rings, so both change where they are. */
export const paperUnder = ({ layout, background }: Pick<CollageChoices, "layout" | "background">): readonly [centimeter: number, angle: number] | undefined =>
  layout?.kind === "scatter" && layout.prints === "stuck in" && background?.kind === "surface" && background.surface === "notebook" ? [background.centimeter, background.angle] : undefined;

/**
 * The layout with the number of photos that the person made large, if it's more than the one that always is. Freeform has each photo once, so from
 * a photomosaic it starts with rows.
 */
export function drawnLayout({ layout, photoIds, largePhotoIds, isFreeform }: Pick<CollageChoices, "layout" | "photoIds" | "largePhotoIds" | "isFreeform">): Layout {
  if (layout.kind === "photomosaic" && isFreeform) return startingChoices.layout;
  const large = largeInFront(photoIds, largePhotoIds).length;
  return layout.kind === "feature" && large > 1 ? { ...layout, large } : layout;
}

/** Those of the large photos that are still at the start of the collage. */
export function largeInFront(photoIds: readonly string[], largePhotoIds: readonly string[]): readonly string[] {
  const end = photoIds.findIndex((id) => !largePhotoIds.includes(id));
  return photoIds.slice(0, end < 0 ? photoIds.length : end);
}

/** The same list if they are the first ones already. */
function withFirst(photoIds: readonly string[], first: readonly string[]): readonly string[] {
  return first.every((id, i) => photoIds[i] === id) ? photoIds : [...first, ...photoIds.filter((id) => !first.includes(id))];
}

/** The title and the other texts beside the photos, in their strips, if there are any. */
export function titlesIn(choices: CollageChoices): PlacedTitles | undefined {
  const titles = unplacedTitlesIn(choices);
  return titles && placeTitles(...titles);
}

/** Call it with a collage that was kept, before its titles are placed. `titleRoom` is what its photos left free, if that is known. */
export function noteOpened(choices: CollageChoices, titleRoom: TitleRoom | undefined): void {
  const titles = unplacedTitlesIn(choices);
  if (titles) noteOpenedTitles(...titles, titleRoom);
}

function unplacedTitlesIn(choices: CollageChoices): [titles: readonly CollageText[], canvas: CanvasSize, margin: number] | undefined {
  const titles = choices.texts.filter(({ titleAt }) => titleAt);
  if (titles.length === 0) return undefined;
  const canvas = insideOf(choices);
  return [titles, canvas, (marginFor(choices) * canvas.width) / 1000];
}

/** The texts in the order in which a collage is named after them: its title, then the largest, and of equal ones the upper. Which one is in front doesn't count. */
export function textsForName(texts: readonly CollageText[]): readonly CollageText[] {
  return texts.toSorted((a, b) => Number(b.titleAt !== undefined) - Number(a.titleAt !== undefined) || b.size - a.size || a.y - b.y || (a.id < b.id ? -1 : 1));
}

const textsFor = new WeakMap<CollageChoices["texts"], readonly CollageText[]>();

/** The texts as they are drawn: one in a strip follows the size and the margin, one beside the photos the background, and words are whole. The same list until one looks different. */
export function textsOf(choices: CollageChoices): readonly CollageText[] {
  const titles = new Map(titlesIn(choices)?.texts.map((title) => [title.id, coloredText(title, choices.background)]));
  const texts = choices.texts.map((text) => titles.get(text.id) ?? withWordsWhole(coloredText(text, choices.background), insideOf(choices)));
  const last = textsFor.get(choices.texts) ?? choices.texts;
  if (texts.every((text, i) => text === last[i])) return last;
  textsFor.set(choices.texts, texts);
  return texts;
}

/** The choices in canvas pixels, for the engine and the renderer. */
/** Lengths in choices are in thousandths of the canvas's width. */
export const pixelsOf = (choices: CollageChoices, thousandths: number) => (thousandths * insideOf(choices).width) / 1000;

export function collageFrom(choices: CollageChoices, photoCount: number): Collage {
  const canvas = insideOf(choices);
  const pixels = (thousandths: number) => pixelsOf(choices, thousandths);
  const titles = titlesIn(choices);
  const pageAmong = pageAmongOf(choices);
  return {
    canvas,
    ...(choices.collageFrame && { within: placeWithin({ ...choices.collageFrame, words: choices.frameWords }, canvasOf(choices.size)) }),
    ...(titles && { titleRoom: titles.room }),
    ...sideRoomOf(choices),
    layout: drawnLayout(choices),
    gap: pixels(gapFor(choices, photoCount)),
    margin: pixels(marginFor(choices)),
    cornerRadius: pixels(cornersFor(choices, photoCount)),
    ...(choices.isFreeform && { isFreeform: true as const }),
    // Around thousands of small photos, shadows and frames would hide the picture. And shadows would fall outside of a shape that cuts their photos.
    photoStyle: photomosaicIn(choices) ? {} : styleInCanvasPixels(shapeIn(choices) ? { ...choices.photoStyle, shadow: undefined } : choices.photoStyle, pixels),
    adjustments: choices.adjustments,
    background: inCanvasPixels(choices.background, canvasOf(choices.size)),
    ...(choices.patternOnTop && { patternOnTop: patternFrom(choices.patternOnTop, choices.background, canvasOf(choices.size)) }),
    ...(pageAmong && { pageAmong }),
  };
}

function styleInCanvasPixels({ shadow, frame }: PhotoStyle, pixels: (thousandths: number) => number): PhotoStyle {
  return {
    ...(shadow && { shadow: { ...shadow, softness: pixels(shadow.softness), distance: pixels(shadow.distance) } }),
    ...(frame && { frame: { ...frame, width: pixels(frame.width), ...("edge" in frame && frame.edge !== undefined && { edge: pixels(frame.edge) }) } as PhotoFrame }),
  };
}

/**
 * The choices with these photos gone from all pages. Locked photos keep their place, and the others close the holes around them. When they are `lost`, nobody
 * asked for that, so the layout goes on working as it did, also one from an earlier version.
 */
export function withoutPhotos(choices: CollageChoices, goneIds: ReadonlySet<string>, why: "removed" | "lost" = "removed"): CollageChoices {
  const { photoIds, pages } = choices;
  const without = (page: Page) => (page.photoIds.some((id) => goneIds.has(id)) ? ownOf(withoutPhotos(inLookOf(choices, page), goneIds, why)) : page);
  const lockedPhotoIds = choices.lockedPhotoIds.filter((id) => !goneIds.has(id));
  const locked = new Set(lockedPhotoIds);
  const left = withoutGaps(photoIds, goneIds, locked);
  const large = largeInFront(photoIds, choices.largePhotoIds);
  const largePhotoIds = left.filter((id) => large.includes(id)); // In their new order, so that a locked one stays.
  const withSpaces = withSpacesFor(choices, withFirst(left, largePhotoIds), why === "removed" && left.length < photoIds.length);
  let { layout } = withSpaces;
  if (why === "removed" && locked.size > 0 && layout.kind === "shape" && layout.order) {
    const before = usableOrder((choices.layout as ShapeLayout).order, photoIds.length).map((photo) => photoIds[photo]!);
    layout = { ...layout, order: withoutGaps(before, goneIds, locked).map((id) => withSpaces.photoIds.indexOf(id)) };
  }
  return {
    ...withSpaces, isMissingFine: choices.isMissingFine && (why === "lost" || left.length === photoIds.length), layout: withoutFit(layout, left.length), lockedPhotoIds, largePhotoIds, placesTaken: withoutPlaces(choices.placesTaken, goneIds, layout.kind === "shape"),
    crops: entriesWithout(choices.crops, goneIds), replacedShapes: entriesWithout(choices.replacedShapes, goneIds),
    ownAdjustments: entriesWithout(choices.ownAdjustments, goneIds), captions: entriesWithout(choices.captions, goneIds),
    matching: choices.matching.photoId !== null && goneIds.has(choices.matching.photoId) ? { ...choices.matching, photoId: null } : choices.matching,
    goesOver: choices.goesOver && goneIds.has(choices.goesOver.photoId) ? null : choices.goesOver,
    pages: pages && { before: pages.before.map(without), after: pages.after.map(without) },
  };
}

/** The photos that are left, in their order. Those that are locked keep their place. */
function withoutGaps(photoIds: readonly string[], goneIds: ReadonlySet<string>, locked: ReadonlySet<string>): readonly string[] {
  const others = photoIds.filter((id) => !goneIds.has(id) && !locked.has(id));
  const left: string[] = [];
  // From the end, so a locked photo whose place no longer exists moves to the last free one.
  const count = others.length + locked.size;
  let place = count;
  photoIds.toReversed().forEach((id, fromEnd) => {
    if (!locked.has(id)) return;
    place = Math.min(place - 1, photoIds.length - 1 - fromEnd);
    left[place] = id;
  });
  for (let i = 0; i < count; i++) left[i] ??= others.shift()!;
  return left;
}

/** The room that was left around photos goes once fewer than those `left` are there: others may not need it. */
export function withoutFit(layout: Layout, left = 0): Layout {
  if (!("fit" in layout) || !layout.fit || left >= layout.fit.photos) return layout;
  const { fit: _, ...rest } = layout;
  return rest;
}

/** The same object if it has none of them. */
export function entriesWithout<Value>(entries: Readonly<Record<string, Value>>, goneIds: ReadonlySet<string>): Readonly<Record<string, Value>> {
  const left = Object.entries(entries).filter(([id]) => !goneIds.has(id));
  return left.length < Object.keys(entries).length ? Object.fromEntries(left) : entries;
}

/**
 * The choices with another photo in the place of one. It takes over everything but the crop, its own colors and the caption, which were made for the other picture.
 * `shape` is the replaced photo's width divided by its height, if that is known.
 */
export function photoReplaced(choices: CollageChoices, goneId: string, newId: string, shape: number | undefined): CollageChoices {
  const after = (id: string) => (id === goneId ? newId : id);
  const { [goneId]: shapeBefore = shape, ...replacedShapes } = choices.replacedShapes;
  const { arrangement, background, layout } = choices;
  return {
    ...choices,
    isMissingFine: false,
    photoIds: choices.photoIds.map(after),
    lockedPhotoIds: choices.lockedPhotoIds.map(after),
    crops: entriesWithout(choices.crops, new Set([goneId])),
    ownAdjustments: entriesWithout(choices.ownAdjustments, new Set([goneId])),
    captions: entriesWithout(choices.captions, new Set([goneId])),
    matching: choices.matching.photoId === goneId ? { ...choices.matching, photoId: null } : choices.matching,
    placesTaken: Object.fromEntries(Object.entries(choices.placesTaken).map(([id, place]) => [after(id), after(place)])),
    replacedShapes: shapeBefore === undefined ? replacedShapes : { ...replacedShapes, [newId]: shapeBefore },
    largePhotoIds: choices.largePhotoIds.map(after),
    layout: layout.kind !== "photomosaic" ? withoutFit(layout, choices.photoIds.length === 1 ? 0 : Infinity) : {
      ...layout, photoId: after(layout.photoId), lockedAt: Object.fromEntries(Object.entries(layout.lockedAt).map(([id, at]) => [after(id), at])),
    },
    background: background.kind === "photo" && background.photoId === goneId ? { ...background, photoId: newId } : background,
    arrangement: arrangement && withPhoto(arrangement, goneId, newId),
    goesOver: choices.goesOver?.photoId === goneId ? { ...choices.goesOver, photoId: newId } : choices.goesOver,
    aside: choices.aside && choices.aside.map((page) => (page.photoIds.includes(goneId) ? ownOf(photoReplaced(inLookOf(choices, page), goneId, newId, shape)) : page)),
  };
}

/** The crops with this one, or without the photo's own when it shows the usual part. The same object if nothing changes. */
export function withCrop(crops: CollageChoices["crops"], photoId: string, crop: PhotoCrop | undefined): CollageChoices["crops"] {
  const before = crops[photoId];
  const isUsual = !crop || (crop.zoom <= 1 && crop.x == null && crop.y == null);
  if (isUsual ? !before : before?.zoom === crop.zoom && before.x === crop.x && before.y === crop.y) return crops;
  const { [photoId]: _, ...others } = crops;
  return isUsual ? others : { ...others, [photoId]: crop };
}

/** Whether captions go under photos that have the shape for it. */
export function captionsGoUnder({ captionLook, photoStyle }: Pick<CollageChoices, "captionLook" | "photoStyle">): boolean {
  return captionLook !== null && (captionLook.place ?? (photoStyle.frame?.kind === "paper" ? "under" : "photo")) === "under";
}

/** Without the small things that a preset brought. The same list when there are none. */
export const withoutThings = (stickers: readonly CollageSticker[]) => (stickers.some(({ fromPreset }) => fromPreset) ? stickers.filter(({ fromPreset }) => !fromPreset) : stickers);

/** The small things of a preset lie on its background, which all pages share. On another one they go everywhere, except those that `changed` just brought. */
export function withThingsOnTheirGround(after: CollageChoices, before: CollageChoices, changed: Partial<CollageChoices>): CollageChoices {
  const [now, then] = [after.background, before.background];
  // In another color or size, it is still the same table.
  if (now === then || (now.kind === "surface" && then.kind === "surface" ? now.surface === then.surface : isSame(now, then))) return after;
  const cleared = <Some extends { readonly stickers: readonly CollageSticker[] }>(some: Some): Some => {
    const stickers = withoutThings(some.stickers);
    return stickers === some.stickers ? some : { ...some, stickers };
  };
  const pages = after.pages && !("pages" in changed) ? { before: after.pages.before.map(cleared), after: after.pages.after.map(cleared) } : after.pages;
  return { ...("stickers" in changed ? after : cleared(after)), pages, aside: after.aside && !("aside" in changed) ? after.aside.map(cleared) : after.aside };
}

/** Captions from before there was a choice of their size get one that can be read once the person changes something about them or takes a preset. */
export function withReadableCaptions(choices: CollageChoices, before: CollageChoices): CollageChoices {
  const { captions, captionLook, presetId } = choices;
  if (captionLook?.size || Object.keys(captions).length === 0) return choices;
  // A photo that was replaced or removed changes no words.
  const isChanged = before.photoIds.some((id) => captions[id] !== before.captions[id] && choices.photoIds.includes(id));
  return isChanged || captionLook !== before.captionLook || (presetId !== null && presetId !== before.presetId) ? { ...choices, captionLook: { ...captionLook, size: "medium" } } : choices;
}

/** The captions with this one, or without the photo's own when there is nothing to read in it. The same object if nothing changes. */
export function withCaption(captions: CollageChoices["captions"], photoId: string, words: string): CollageChoices["captions"] {
  const caption = usableCaption(words);
  if (caption === (captions[photoId]?.words ?? "")) return captions;
  return caption === "" ? entriesWithout(captions, new Set([photoId])) : { ...captions, [photoId]: { ...captions[photoId], words: caption } };
}

/** Without a side, it goes where it hides no face. */
export function withCaptionSide(captions: CollageChoices["captions"], photoId: string, side: CaptionSide | undefined): CollageChoices["captions"] {
  const caption = captions[photoId];
  if (!caption || caption.side === side) return captions;
  return { ...captions, [photoId]: { words: caption.words, ...(side && { side }) } };
}

/** Who took the place of a photo that is gone gets the place that one had taken. After a single swap that is its own, which only `isShape` notes: there, whoever was placed by hand stays. */
function withoutPlaces(placesTaken: CollageChoices["placesTaken"], goneIds: ReadonlySet<string>, isShape: boolean): CollageChoices["placesTaken"] {
  const left: [string, string][] = [];
  for (const id of Object.keys(placesTaken)) {
    if (goneIds.has(id)) continue;
    let place = placesTaken[id]!;
    for (let i = 0; i < goneIds.size && goneIds.has(place); i++) place = placesTaken[place] ?? id;
    if (goneIds.has(place)) place = id;
    if (place !== id || isShape) left.push([id, place]);
  }
  return Object.fromEntries(left);
}

/** The photos as the engine should arrange them. The same list if none was swapped or replaced. */
export function photosInPlaces(photos: readonly Photo[], { placesTaken, replacedShapes }: CollageChoices): readonly Photo[] {
  if (Object.keys(placesTaken).length + Object.keys(replacedShapes).length === 0) return photos;
  const inShapes = photos.map((photo) => (replacedShapes[photo.id] === undefined ? photo : { ...photo, width: replacedShapes[photo.id]!, height: 1 }));
  const byId = new Map(inShapes.map((photo) => [photo.id, photo]));
  return inShapes.map((photo) => {
    const place = byId.get(placesTaken[photo.id] ?? photo.id);
    return place && place !== photo ? { ...photo, placeShape: place.width / place.height } : photo;
  });
}

/** Another layout, or a Shuffle, which moves more than the two photos of a swap. In Freeform photos stay where they are. */
export function placesAllAnew(after: CollageChoices, before: CollageChoices): boolean {
  if (after.isFreeform) return false;
  if (before.isFreeform || !isSame(after.layout, before.layout)) return true;
  return after.photoIds.length === before.photoIds.length && after.photoIds.filter((id, i) => id !== before.photoIds[i]).length > 2;
}

const isSameShapeIn = (shape: ShapeLayout, former: ShapeLayout | undefined): boolean => former?.form === shape.form && (shape.form !== "letters" || lettersOf(former) === lettersOf(shape));

/** Whether the change gives all photos of a shape other places, and not only closes gaps or leaves them where they are. */
export function placesPhotosAnew(after: CollageChoices, before: CollageChoices): boolean {
  const [shape, former] = [shapeIn(after), before.layout.kind === "shape" ? before.layout : undefined];
  if (!shape || after === before) return false;
  if (!isSameShapeIn(shape, former) || !isSame(after.size, before.size)) return true;
  if (!before.isFreeform && arePhotosRemoved(after, before)) return false;
  const isChosenAgain = after.layout !== before.layout && shape.order === undefined;
  return after.photoIds.length !== before.photoIds.length || isChosenAgain || placesAllAnew({ ...after, layout: before.layout }, { ...before, isFreeform: false });
}

/**
 * What a change means for which photo is where in a shape: once, when the shape or the canvas changes, photos come, or the same shape is chosen again without an
 * order, people go where nothing cuts them. After that everybody stays, and when photos go, the others only close the gap, except for people that this would cut, unless it `placesEverybody`. Locked photos stay anyway. `photosOf` gives the photos with their faces.
 */
export const withShapeOrder = (after: CollageChoices, before: CollageChoices, photosOf: (choices: CollageChoices) => readonly Photo[], placesEverybody = false): CollageChoices => inOneGo(shapeOrderInSteps(after, before, photosOf, placesEverybody));

/** Photos went from the open page, and nothing else came. Spreading them over pages makes new pages. */
export function arePhotosRemoved(after: CollageChoices, before: CollageChoices): boolean {
  if (after.pageId !== before.pageId || after.photoIds.length >= before.photoIds.length) return false;
  const known = new Set(before.photoIds);
  return after.photoIds.every((id) => known.has(id));
}

/** The same with a stop after every small part of the work, or without any when nobody has to move. */
export function* shapeOrderInSteps(after: CollageChoices, before: CollageChoices, photosOf: (choices: CollageChoices) => readonly Photo[], placesEverybody = false): Generator<void, CollageChoices> {
  const [shape, former] = [shapeIn(after), before.layout.kind === "shape" ? before.layout : undefined];
  if (!shape || (after === before && !placesEverybody)) return after;
  if (isByDate(after) && shape.byDate === "done" && isSameSetInOtherOrder(after.photoIds, before.photoIds)) return yield* shapeOrderInSteps({ ...after, layout: withoutDates(shape) }, before, photosOf);
  const isSameShape = isSameShapeIn(shape, former);
  const isSamePlaces = isSameShape && isSame(after.size, before.size) && after.photoIds.length === before.photoIds.length && (!isByDate(after) || isSame(after.photoIds, before.photoIds)); // Another photo has another date.
  if (!placesEverybody && isSameShape && !before.isFreeform && isSame(after.size, before.size) && arePhotosRemoved(after, before)) return yield* withPeopleStillWhole(after, before, photosOf);
  const isChosenAgain = after.layout !== before.layout && shape.order === undefined;
  if (!placesEverybody && isSamePlaces && !isChosenAgain && !placesAllAnew({ ...after, layout: before.layout }, { ...before, isFreeform: false })) return withRowsKept(after, before);
  const { order, rowsFor: _, ...unordered } = shape, shaped = isSameShape && order ? { ...unordered, order } : unordered;
  if (isByDate(after)) return { ...after, layout: { ...shaped, byDate: "due" } };
  return yield* withPeopleWhole({ ...after, layout: shaped }, photosOf);
}

/** Who was cut before the first of several removals in a row, by the photos that are left after one with more cut. So the next ones still try to do as well. */
const cutEarlier = new WeakMap<readonly string[], { readonly ids: ReadonlySet<string>; readonly size: ChosenSize; readonly layout: ShapeLayout }>();

/**
 * Once others have closed the gap of removed photos: locked ones stay as near as possible to where they were, and whoever was whole before and is cut now trades
 * places with one or two photos near them. If more are cut than before even then, all are arranged as after any other change, except for those the person placed.
 */
function* withPeopleStillWhole(after: CollageChoices, before: CollageChoices, photosOf: (choices: CollageChoices) => readonly Photo[]): Generator<void, CollageChoices> {
  const [now, former] = [photosOf(after), photosOf(before)];
  const hasPeople = now.some(({ crop }) => crop?.faces?.length);
  if (now.length < after.photoIds.length || former.length < before.photoIds.length || (!hasPeople && after.lockedPhotoIds.length === 0)) return after;
  type Placed = PhotosInPlaces & { readonly order: readonly number[] };
  function* placed(choices: CollageChoices, photos: readonly Photo[]): Generator<void, Placed> {
    yield* widestGapInSteps(choices.layout as ShapeLayout, { x: 0, y: 0, ...spaceFor(choices) }); // The collage asks for it.
    const collage = collageFrom(choices, photos.length), places = yield* shapePlacesInSteps(photos, collage);
    return withPhotosIn(choices, photos, collage, Float32Array.from(places.flatMap(({ x, y, width, height }) => [x, y, width, height])));
  }
  function withPhotosIn(choices: CollageChoices, photos: readonly Photo[], collage: Collage, placements: Placements): Placed {
    const order = usableOrder((choices.layout as ShapeLayout).order, photos.length);
    const inOrder = order.map((photo) => photos[photo]!);
    return { collage, order, ids: inOrder.map(({ id }) => id), photos: inOrder, placements, angles: undefined, crops: inOrder.map(({ crop }) => crop) };
  }
  /** Other photos are in the same places. */
  const nowWith = (choices: CollageChoices) => withPhotosIn(choices, now, there.collage, there.placements);
  function reordered(choices: CollageChoices, { order }: { readonly order: readonly number[] }, photoAt: readonly number[]): CollageChoices {
    return photoAt.every((photo, place) => photo === place) ? choices : { ...choices, layout: { ...(choices.layout as ShapeLayout), order: photoAt.map((photo) => order[photo]!) } };
  }
  const there = yield* placed(after, now);
  yield;
  const was = yield* placed(before, former);
  const closed = reordered(after, there, yield* placesNearBefore(was, there, after.lockedPhotoIds));
  if (!hasPeople) return closed;
  const inPlaces = nowWith(closed);
  const staying = new Set([...after.lockedPhotoIds, ...Object.keys(after.crops), ...Object.keys(before.placesTaken)]); // One that was swapped with a removed photo has no other place any more.
  const cutIn = (placed: PhotosInPlaces) => photosCuttingFaces(placed).filter((i) => !staying.has(placed.ids[i]!)).length;
  const earlier = cutEarlier.get(before.photoIds);
  const isStillInRow = earlier && isSame(earlier.size, before.size) && isSameShapeIn(before.layout as ShapeLayout, earlier.layout);
  const { photoAt, wereCut, areCut } = yield* placesShowingAgain(was, inPlaces, staying, isStillInRow ? earlier.ids : undefined);
  if (isByDate(closed)) return cutIn(inPlaces) <= wereCut.size ? closed : { ...closed, layout: { ...(closed.layout as ShapeLayout), byDate: "due" } }; // Sorting looks for whole places nearby.
  const next = reordered(closed, inPlaces, photoAt);
  if (areCut <= wereCut.size) return next;
  yield;
  const { rowsFor: _, ...shape } = closed.layout as ShapeLayout;
  const anew = { ...(yield* withPeopleWhole({ ...closed, layout: shape, lockedPhotoIds: [...staying] }, photosOf)), lockedPhotoIds: after.lockedPhotoIds };
  const areCutAnew = cutIn(nowWith(anew)), best = areCutAnew < areCut ? anew : next;
  if (Math.min(areCut, areCutAnew) > wereCut.size) cutEarlier.set(best.photoIds, { ids: wereCut, size: best.size, layout: best.layout as ShapeLayout });
  return best;
}

/** As in `collageFrom`, but without the gap, which takes long to find for letters. */
function areaFrom(choices: CollageChoices): Area {
  const canvas = insideOf(choices);
  return areaForPhotos({ canvas, margin: (marginFor(choices) * canvas.width) / 1000, titleRoom: titlesIn(choices)?.room });
}

/** A slider that changes the space for a shape leaves the photos in their rows: those that suit the new space best can differ, and many photos would change places. */
function withRowsKept(after: CollageChoices, before: CollageChoices): CollageChoices {
  const shape = shapeIn(after);
  if (!shape || !shapeIn(before)) return after;
  const [now, former] = [after, before].map(areaFrom);
  if (isSame(now, former)) return after;
  const { rowsFor, ...rest } = shape;
  const partsIn = ({ texts, collageFrame }: CollageChoices) => [texts.map(({ titleAt }) => titleAt).filter(Boolean), collageFrame?.kind];
  const rows = isSame(partsIn(after), partsIn(before)) ? rowsFor ?? former : undefined; // With a title or a frame more, they are found anew.
  if (isSame(rows, rowsFor) && !isSame(rows, now)) return after;
  return { ...after, layout: rows && !isSame(rows, now) ? { ...rest, rowsFor: rows } : rest };
}

/**
 * The photos in an arrow from the oldest at its beginning to the newest at its tip. Those that are locked, or that
 * don't say when they were taken keep their places. `takenAt` gives undefined for those.
 */
export const withArrowByDate = (choices: CollageChoices, takenAt: (photoId: string) => number | undefined, photosOf: (choices: CollageChoices) => readonly Photo[]): CollageChoices => inOneGo(arrowByDateInSteps(choices, takenAt, photosOf));

/** The same with a stop after every small part of the work. */
export function* arrowByDateInSteps(choices: CollageChoices, takenAt: (photoId: string) => number | undefined, photosOf: (choices: CollageChoices) => readonly Photo[]): Generator<void, CollageChoices> {
  const shape = shapeIn(choices);
  if (shape?.form !== "arrow") return choices;
  const { photoIds, lockedPhotoIds } = choices;
  const sorted: ShapeLayout = { ...shape, byDate: "done" };
  const isFree = (photo: number) => !lockedPhotoIds.includes(photoIds[photo]!) && takenAt(photoIds[photo]!) !== undefined;
  const start = usableOrder(shape.order, photoIds.length);
  const free = start.filter(isFree).sort((one, other) => takenAt(photoIds[one]!)! - takenAt(photoIds[other]!)! || one - other);
  if (free.length < 2) return { ...choices, layout: sorted };
  let next = 0;
  return yield* withPeopleWhole({ ...choices, layout: { ...sorted, order: start.map((photo) => (isFree(photo) ? free[next++]! : photo)) } }, photosOf, true);
}

export const DATE_ORDER_OFF = "Order by date is off";
/** Whether the photos form an arrow and are to be in the order of their dates. */
export const isByDate = (choices: Pick<CollageChoices, "layout" | "isFreeform">): boolean => shapeIn(choices)?.form === "arrow" && shapeIn(choices)!.byDate !== undefined;
export const isOrderDue = (choices: CollageChoices): boolean => isByDate(choices) && shapeIn(choices)!.byDate === "due";
export function withoutDates({ byDate, ...shape }: ShapeLayout): ShapeLayout {
  return shape;
}
/** As after a swap or a Shuffle. */
const isSameSetInOtherOrder = (one: readonly string[], other: readonly string[]) => one !== other && one.length === other.length && one.some((id, i) => id !== other[i]) && new Set([...one, ...other]).size === one.length;

/** How far a photo may move in the order of dates so that people aren't cut, as a part of all photos. */
const NEAR_IN_TIME = 0.1;

/** With `isInOrder`, people who are cut only trade places with somebody near them, because others would be far from their time. */
function* withPeopleWhole(after: CollageChoices, photosOf: (choices: CollageChoices) => readonly Photo[], isInOrder = false): Generator<void, CollageChoices> {
  const { order, ...unordered } = after.layout as ShapeLayout;
  const photos = photosOf(after);
  if (photos.length < after.photoIds.length) return after; // Some are still on their way.
  const locked = new Set(after.lockedPhotoIds);
  yield* widestGapInSteps(after.layout as ShapeLayout, { x: 0, y: 0, ...spaceFor(after) }); // The collage asks for it.
  const collage = collageFrom(after, photos.length);
  const places = yield* shapePlacesInSteps(photos, collage);
  yield;
  const next = yield* orderInShapeInSteps(photos, collage, new Set(after.photoIds.flatMap((id, i) => (locked.has(id) ? [i] : []))), places, isInOrder ? Math.max(2, photos.length * NEAR_IN_TIME) : undefined);
  const placed = { ...after, layout: next.every((photo, i) => photo === i) ? unordered : { ...unordered, order: next } };
  if (isInOrder) return placed;
  yield;
  return yield* everybodyInShapeInSteps(placed, () => photos, places);
}

/** The places in a shape stay as they are, so what isn't found in so many rounds isn't there. */
const MOST_ROUNDS = 8;

/** Photos in a shape whose people are cut trade places with others, as long as that shows more people. The same choices when nothing helps. */
export const withEverybodyInShape = (choices: CollageChoices, photosOf: (choices: CollageChoices) => readonly Photo[]): CollageChoices => inOneGo(everybodyInShapeInSteps(choices, photosOf));

function* everybodyInShapeInSteps(choices: CollageChoices, photosOf: (choices: CollageChoices) => readonly Photo[], places?: readonly ShapePlace[]): Generator<void, CollageChoices> {
  const shape = shapeIn(choices);
  const photos = shape ? photosOf(choices) : [];
  if (!shape || photos.length < choices.photoIds.length || !photos.some(({ crop }) => crop?.faces?.length)) return choices;
  const numberOf = new Map(photos.map(({ id }, i) => [id, i]));
  const collage = collageFrom(choices, photos.length);
  places ??= shapePlaces(photos, collage);
  const start = usableOrder(shape.order, photos.length);
  const orderAfter = (swaps: readonly Swap[]) => {
    const order = [...start];
    for (const swap of swaps) {
      const [one, other] = swap.map((id) => numberOf.get(id)!) as [number, number];
      const [from, to] = [order.indexOf(one), order.indexOf(other)];
      [order[from], order[to]] = [other, one];
    }
    return order;
  };
  const placed = (order: readonly number[]) => {
    const placements = new Float32Array(photos.length * 4);
    places!.forEach(({ x, y, width, height }, i) => placements.set([x, y, width, height], order[i]! * 4));
    return { collage, ids: photos.map(({ id }) => id), photos, placements, angles: undefined, crops: photos.map(({ crop }) => crop) };
  };
  let roundsLeft = MOST_ROUNDS;
  const staying = new Set([...choices.lockedPhotoIds, ...Object.keys(choices.crops)]);
  const swaps = yield* swapsToShowFaces(placed(start), staying, (swaps) => placed(orderAfter(swaps)), () => roundsLeft-- > 0);
  return swaps.length > 0 ? { ...choices, layout: { ...shape, order: orderAfter(swaps) } } : choices;
}

type PhotoOrder = Pick<CollageChoices, "photoIds" | "placesTaken" | "largePhotoIds">;

export function photosSwapped({ photoIds, lockedPhotoIds, placesTaken, largePhotoIds, goesOver }: CollageChoices, first: string, second: string): PhotoOrder & Partial<Pick<CollageChoices, "goesOver">> {
  if (lockedPhotoIds.includes(first) || lockedPhotoIds.includes(second)) return { photoIds, placesTaken, largePhotoIds };
  const traded = (ids: readonly string[]) => ids.map((id) => (id === first ? second : id === second ? first : id));
  const { [first]: firstPlace = first, [second]: secondPlace = second, ...others } = placesTaken;
  return {
    photoIds: traded(photoIds),
    placesTaken: { ...others, ...(secondPlace !== first && { [first]: secondPlace }), ...(firstPlace !== second && { [second]: firstPlace }) },
    // Without the only one, any photo can be the large one after a Shuffle again.
    largePhotoIds: largePhotoIds.length > 1 ? traded(largePhotoIds) : largePhotoIds.filter((id) => id !== first && id !== second),
    ...(goesOver && { goesOver: { ...goesOver, photoId: traded([goesOver.photoId])[0]! } }), // The one that comes to its place goes over from now on.
  };
}

/** The choices after these swaps, one after the other. `arrangement` is where the photos are now, in Freeform. */
export function withSwaps(choices: CollageChoices, swaps: readonly Swap[], arrangement: Arrangement | undefined): CollageChoices {
  if (!arrangement) return swaps.reduce((swapped, [first, second]) => ({ ...swapped, ...photosSwapped(swapped, first, second) }), choices);
  const ids = new Map(arrangement.tiles.map(({ photoId }) => [photoId, photoId])); // By the tile, whose photo it was at first.
  const tileOf = new Map(ids);
  for (const [first, second] of swaps) {
    const [firstTile, secondTile] = [tileOf.get(first)!, tileOf.get(second)!];
    ids.set(firstTile, second).set(secondTile, first);
    tileOf.set(first, secondTile).set(second, firstTile);
  }
  return { ...choices, arrangement: { ...arrangement, tiles: arrangement.tiles.map((tile) => (ids.get(tile.photoId) === tile.photoId ? tile : { ...tile, photoId: ids.get(tile.photoId)! })) } };
}

/**
 * Puts the photo right behind those of `large`, which stay large. It trades places with the photo there, but locked ones only
 * make room. Both are arranged in their own shapes: a large photo should show as much of itself as it can, although that
 * moves others. Other swapped photos keep the places they took.
 */
export function photoMadeLarge(choices: CollageChoices, photoId: string, large: readonly string[]): PhotoOrder & Pick<CollageChoices, "replacedShapes"> {
  const photoIds = [...withFirst(choices.photoIds, large)];
  const from = photoIds.indexOf(photoId);
  let to = large.length;
  while (to < from && choices.lockedPhotoIds.includes(photoIds[to]!)) to++;
  const other = photoIds[to]!;
  photoIds[from] = other;
  photoIds.splice(to, 1);
  photoIds.splice(large.length, 0, photoId);
  const { [photoId]: _, [other]: __, ...placesTaken } = choices.placesTaken;
  return { photoIds, placesTaken, replacedShapes: entriesWithout(choices.replacedShapes, new Set([photoId, other])), largePhotoIds: [...large, photoId] };
}

/** It becomes the first one behind the other large ones. */
export function photoMadeSmall({ photoIds }: CollageChoices, photoId: string, large: readonly string[]): Pick<CollageChoices, "photoIds" | "largePhotoIds"> {
  const largePhotoIds = large.filter((id) => id !== photoId);
  return { photoIds: withFirst(photoIds, [...largePhotoIds, photoId]), largePhotoIds };
}
