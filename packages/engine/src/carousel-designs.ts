import { beside, centered, facing, moments, path, pile, quiet, song, upsideDown, wall, whole, wide } from "./carousel-compositions.ts";
import type { Composition, CompositionPlace, Taste } from "./carousel-compositions.ts";
import { surfaceColors } from "./background.ts";
import type { Background, Color } from "./background.ts";
import type { CanvasSize, Photo } from "./collage.ts";
import { colorFromHex, pattern, solid } from "./collage-presets.ts";
import type { PhotoStyle } from "./photo-style.ts";
import type { StickerDrawingId } from "./sticker-drawing.ts";
import type { TextBacking, TextFont } from "./text.ts";
import { placeLayout } from "./place-photos.ts";

/** Photos in rows. Lengths are shares of the slide's width, and heights and places from top to bottom of its height. */
interface Rows {
  readonly says: string;
  readonly margin: number;
  readonly gap: number;
  /** Where photos go over a cut: by turns in the upper and the lower part, always below the large ones, or in one band through all slides. */
  readonly over: "by turns" | "below" | "band";
  /** Up to how much smaller than its place each photo is, somewhere within it. */
  readonly loose?: number;
  /** Up to how many degrees they are turned. A photo over a cut stays straight. */
  readonly turned?: number;
  /** How many photos a slide has, about. */
  readonly each: number;
}

export interface CarouselThing {
  readonly drawing: StickerDrawingId;
  readonly color?: Color;
  readonly size: number;
  readonly angle: number;
}

/** What somebody wants to tell. In the order they are offered. */
export const carouselMoods = ["Love", "Family", "Friends", "Travel", "Calm", "Bold"] as const;
export type CarouselMood = (typeof carouselMoods)[number];

/** Several slides that belong together: photos, a title and small things go on from one to the next. */
export interface CarouselDesign {
  readonly id: string;
  readonly name: string;
  /** What it suits best. */
  readonly moods: readonly CarouselMood[];
  readonly way: Taste | Rows;
  /** What is above in others of the same taste is below. */
  readonly isUpsideDown?: true;
  /** It goes on behind all slides. */
  readonly background: Background;
  readonly photoStyle: PhotoStyle;
  /** In thousandths of the width. */
  readonly corners: number;
  readonly title: { readonly font: TextFont; readonly color: Color; readonly size: number; readonly isCapital?: true; readonly backing?: TextBacking };
  /** One lies over each cut, by turns. Many designs have none. */
  readonly things: readonly CarouselThing[];
}

const looseRows: Rows = { says: "Loose rows with air between them", margin: 0.06, gap: 0.035, over: "by turns", loose: 0.2, each: 3.8 };
const turnedRows: Rows = { says: "Put down in rows by hand", margin: 0.07, gap: 0.05, over: "by turns", loose: 0.1, turned: 5, each: 3.6 };
const largeRow: Rows = { says: "A large photo on top, a row below", margin: 0.07, gap: 0.03, over: "below", each: 3.6 };
const airyRows: Rows = { says: "Framed, with room around each", margin: 0.12, gap: 0.09, over: "by turns", loose: 0.12, each: 3 };
const panels: Rows = { says: "Even rows, like the panels of a comic", margin: 0.05, gap: 0.028, over: "by turns", each: 4 };
const filled: Rows = { says: "Photos everywhere, no gaps", margin: 0, gap: 0.012, over: "by turns", each: 4.4 };
const strip: Rows = { says: "One long strip to swipe along", margin: 0, gap: 0.014, over: "band", each: 3 };

const thing = (drawing: StickerDrawingId, size: number, angle: number, color?: string): CarouselThing => ({ drawing, size, angle, ...(color && { color: colorFromHex(color) }) });
const border = (width: number, hex: string): PhotoStyle["frame"] => ({ kind: "border", width, color: colorFromHex(hex) });
const shadow = (strength: number, softness: number, distance: number): PhotoStyle["shadow"] => ({ strength, softness, distance });

/** In the order they are offered: neighbors look different. */
export const carouselDesigns: readonly CarouselDesign[] = [
  { id: "love-song", name: "Love song", moods: ["Love", "Calm"], way: song, background: { kind: "linear-gradient", angle: 180, stops: [{ position: 0, color: colorFromHex("#f7f4ef") }, { position: 1, color: colorFromHex("#f5ecd6") }], grain: 0.1 }, photoStyle: {}, corners: 0,
    title: { font: "dancing-script", color: colorFromHex("#4a3b22"), size: 0.46 },
    things: [thing("sunflower", 0.2, 10, "#f2a51f"), thing("daisy", 0.27, -12), thing("sunflower", 0.25, 24, "#e9772b"), thing("leaf", 0.1, 30, "#7a5a3c")] },
  { id: "daisies", name: "Daisies", moods: ["Love", "Travel"], way: beside, background: solid("#f6f0e4", 0.12), photoStyle: {}, corners: 0,
    title: { font: "dancing-script", color: colorFromHex("#4b3a24"), size: 0.4 },
    things: [thing("sunflower", 0.24, 12), thing("daisy", 0.21, -14), thing("leaf", 0.15, 24, "#7d8f4e"), thing("sunflower", 0.17, 40, "#ef8a2c")] },
  { id: "first-year", name: "First year", moods: ["Family"], way: moments, background: solid("#fdf2d5", 0.1), photoStyle: { frame: border(7, "#ffffff"), shadow: shadow(0.18, 22, 5) }, corners: 30,
    title: { font: "pacifico", color: colorFromHex("#d07a3a"), size: 0.31 }, things: [thing("star", 0.14, -10, "#f5b83d"), thing("balloon", 0.17, 8, "#7fb9d6"), thing("cloud", 0.18, 0, "#ffffff")] },
  { id: "heart-of-it", name: "Heart of it", moods: ["Love"], way: centered, background: solid("#f3dfd8", 0.12), photoStyle: { shadow: shadow(0.24, 26, 7) }, corners: 0,
    title: { font: "fraunces", color: colorFromHex("#7c3340"), size: 0.29 }, things: [thing("heart", 0.13, -10, "#c9485b"), thing("pressed-leaves", 0.2, 16)] },
  { id: "just-us", name: "Just us", moods: ["Love"], way: facing, background: solid("#f6e6df", 0.12), photoStyle: {}, corners: 0,
    title: { font: "cormorant-garamond", color: colorFromHex("#7b3f3f"), size: 0.32 }, things: [thing("drawn-heart", 0.14, -8, "#c9485b")] },
  { id: "film-roll", name: "Film roll", moods: ["Bold", "Travel"], way: strip, background: solid("#121110", 0.12), photoStyle: { frame: { kind: "film", width: 26 } }, corners: 0,
    title: { font: "bebas-neue", color: colorFromHex("#f4ead6"), size: 0.24, isCapital: true }, things: [] },
  { id: "front-page", name: "Front page", moods: ["Calm"], way: largeRow, background: solid("#ffffff"), photoStyle: {}, corners: 0,
    title: { font: "abril-fatface", color: colorFromHex("#111111"), size: 0.3 }, things: [] },
  { id: "best-friends", name: "Best friends", moods: ["Friends", "Bold"], way: centered, background: solid("#ffd447"), photoStyle: { frame: border(9, "#ffffff"), shadow: shadow(0.3, 18, 6) }, corners: 0,
    title: { font: "shantell-sans", color: colorFromHex("#23201a"), size: 0.28 }, things: [thing("smile", 0.15, -10), thing("drawn-heart", 0.14, 12, "#ef4b6b"), thing("sparkles", 0.15, 0, "#ffffff")] },
  { id: "horizon", name: "Horizon", moods: ["Travel", "Calm"], way: wide, background: solid("#fbfaf7"), photoStyle: {}, corners: 0,
    title: { font: "cormorant-garamond", color: colorFromHex("#1f2a33"), size: 0.31 }, things: [] },
  { id: "loud", name: "Loud", moods: ["Bold"], way: panels, background: solid("#ff4b2e"), photoStyle: {}, corners: 0,
    title: { font: "anton", color: colorFromHex("#fff3df"), size: 0.36, isCapital: true }, things: [] },
  { id: "print-table", name: "Prints", moods: ["Travel", "Friends"], way: turnedRows, background: { kind: "surface", surface: "kraft", centimeter: 50, angle: 0, color: surfaceColors.kraft, grain: 0 }, photoStyle: { frame: { kind: "paper", width: 13 }, shadow: shadow(0.42, 20, 6) }, corners: 0,
    title: { font: "caveat", color: colorFromHex("#33271b"), size: 0.38 }, things: [thing("paper-tape", 0.2, -24, "#d9c39a"), thing("pressed-leaves", 0.24, 18), thing("paper-tape", 0.2, 32, "#86a79b")] },
  { id: "the-way-here", name: "The way here", moods: ["Travel"], way: path, background: solid("#dfe7df", 0.14), photoStyle: { frame: border(9, "#ffffff"), shadow: shadow(0.3, 20, 6) }, corners: 0,
    title: { font: "kalam", color: colorFromHex("#29443b"), size: 0.3 }, things: [thing("pin", 0.13, 8), thing("signpost", 0.18, -4), thing("compass", 0.15, 10)] },
  { id: "shoebox", name: "Shoebox", moods: ["Family"], way: pile, background: { kind: "surface", surface: "oak", centimeter: 50, angle: 0, color: surfaceColors.oak, grain: 0 }, photoStyle: { frame: { kind: "paper", width: 13 }, shadow: shadow(0.5, 22, 7) }, corners: 0,
    title: { font: "caveat", color: colorFromHex("#3a2413"), size: 0.38 }, things: [thing("pressed-leaves", 0.2, 20), thing("paper-tape", 0.18, -20, "#d9c39a")] },
  { id: "after-dark", name: "After dark", moods: ["Friends", "Bold"], way: panels, background: { kind: "linear-gradient", angle: 90, stops: [["#1b1147", 0], ["#6a1b9a", 0.35], ["#e0267d", 0.7], ["#ff7a3d", 1]].map(([hex, at]) => ({ color: colorFromHex(hex as string), position: at as number })), grain: 0.12 },
    photoStyle: { shadow: shadow(0.5, 40, 10) }, corners: 46, title: { font: "righteous", color: colorFromHex("#ffffff"), size: 0.27 }, things: [thing("sparkles", 0.18, 8, "#ffd9f2"), thing("moon", 0.17, -12, "#ffe08a")] },
  { id: "white-gallery", name: "Gallery wall", moods: ["Family", "Calm"], way: airyRows, background: solid("#eceae4", 0.1), photoStyle: { frame: { kind: "framed", width: 26, color: colorFromHex("#1d1b1a") }, shadow: shadow(0.35, 26, 9) }, corners: 0,
    title: { font: "cormorant-garamond", color: colorFromHex("#2a2723"), size: 0.3 }, things: [] },
  { id: "then-and-now", name: "Then and now", moods: ["Family"], way: facing, background: solid("#e7d8bc", 0.2), photoStyle: { frame: { kind: "paper", width: 11 }, shadow: shadow(0.32, 16, 4) }, corners: 0,
    title: { font: "courier-prime", color: colorFromHex("#4a3823"), size: 0.22 }, things: [thing("paper-clip", 0.12, 14)] },
  { id: "slow-days", name: "Slow days", moods: ["Calm"], way: quiet, isUpsideDown: true, background: solid("#efe9df", 0.14), photoStyle: {}, corners: 0,
    title: { font: "cormorant-garamond", color: colorFromHex("#5b4a3a"), size: 0.31 }, things: [thing("pressed-leaves", 0.2, 14)] },
  { id: "comic-strip", name: "Comic strip", moods: ["Friends", "Bold"], way: panels, background: pattern("dots", 26, 0.5, 45, "#f59a23", "#ffd93d"),
    photoStyle: { frame: border(10, "#15131a"), shadow: shadow(0.9, 0, 8) }, corners: 0,
    title: { font: "anton", color: colorFromHex("#ffffff"), size: 0.33, isCapital: true, backing: { kind: "outline", color: colorFromHex("#15131a") } }, things: [thing("lightning", 0.2, 12, "#ee3f4c"), thing("burst", 0.24, -10, "#4aa3ff")] },
  { id: "festival", name: "Festival of lights", moods: ["Family", "Friends"], way: wide, background: { kind: "linear-gradient", angle: 180, stops: [{ position: 0, color: colorFromHex("#5b0f2e") }, { position: 1, color: colorFromHex("#a3341f") }], grain: 0.14 }, photoStyle: { frame: border(6, "#f3c567") }, corners: 0,
    title: { font: "abril-fatface", color: colorFromHex("#ffd27a"), size: 0.29 }, things: [thing("lantern", 0.17, 0, "#f0a030"), thing("candle", 0.14, 0, "#ffc35c"), thing("fireworks", 0.2, 0, "#ffd27a"), thing("sparkles", 0.15, 0, "#ffe7b0")] },
  { id: "hallway", name: "Hallway", moods: ["Family"], way: wall, background: solid("#b9c4b0", 0.12), photoStyle: { frame: { kind: "framed", width: 20, color: colorFromHex("#f7f3ea") }, shadow: shadow(0.35, 22, 7) }, corners: 0,
    title: { font: "fraunces", color: colorFromHex("#2f3b2c"), size: 0.27 }, things: [] },
  { id: "road-trip", name: "Travel diary", moods: ["Travel"], way: turnedRows, background: pattern("postmarks", 190, 0.86, 0, "#6b4f8f", "#dfe8dc"), photoStyle: { frame: { kind: "tape", width: 12, color: colorFromHex("#e8b84a") }, shadow: shadow(0.35, 14, 4) }, corners: 0,
    title: { font: "kalam", color: colorFromHex("#22405c"), size: 0.29 }, things: [thing("plane", 0.22, -8), thing("pin", 0.16, 10), thing("camera", 0.2, -12), thing("compass", 0.18, 8)] },
  { id: "blue-sky", name: "Blue sky", moods: ["Travel", "Family"], way: beside, isUpsideDown: true, background: { kind: "linear-gradient", angle: 180, stops: [{ position: 0, color: colorFromHex("#a9d2f3") }, { position: 1, color: colorFromHex("#f3f8fb") }], grain: 0.08 }, photoStyle: {}, corners: 0,
    title: { font: "pacifico", color: colorFromHex("#1f5f94"), size: 0.32 }, things: [thing("cloud", 0.26, 0, "#ffffff"), thing("butterfly", 0.17, 14, "#f08a3c"), thing("air-balloon", 0.22, 4), thing("sun", 0.2, 0)] },
  { id: "big-day", name: "The big day", moods: ["Love"], way: whole, background: solid("#f8f3ea", 0.08), photoStyle: {}, corners: 0,
    title: { font: "cormorant-garamond", color: colorFromHex("#9a7a35"), size: 0.33 }, things: [thing("rings", 0.15, -6), thing("pressed-leaves", 0.2, 14)] },
  { id: "golden-hour", name: "Golden hour", moods: ["Travel", "Love"], way: wide, isUpsideDown: true, background: { kind: "linear-gradient", angle: 180, stops: [{ position: 0, color: colorFromHex("#ffe3b0") }, { position: 1, color: colorFromHex("#f0a35e") }], grain: 0.12 }, photoStyle: {}, corners: 0,
    title: { font: "dancing-script", color: colorFromHex("#6e2f14"), size: 0.38 }, things: [thing("sun", 0.17, 0), thing("butterfly", 0.14, 14, "#d9622b")] },
  { id: "story-board", name: "Storyboard", moods: ["Calm"], way: beside, background: solid("#ffffff"), photoStyle: {}, corners: 0,
    title: { font: "montserrat", color: colorFromHex("#141414"), size: 0.24, isCapital: true }, things: [] },
  { id: "all-over", name: "Edge to edge", moods: ["Bold"], way: filled, background: solid("#000000"), photoStyle: {}, corners: 0,
    title: { font: "montserrat", color: colorFromHex("#ffffff"), size: 0.24, isCapital: true }, things: [] },
  { id: "photo-booth", name: "Photo booth", moods: ["Friends", "Love"], way: moments, background: solid("#9e2434", 0.12), photoStyle: { frame: border(9, "#fffaf0"), shadow: shadow(0.35, 18, 5) }, corners: 0,
    title: { font: "bebas-neue", color: colorFromHex("#fff1d8"), size: 0.35, isCapital: true }, things: [thing("kiss", 0.14, -12)] },
  { id: "by-heart", name: "By heart", moods: ["Love", "Calm"], way: quiet, background: solid("#1f2a2b", 0.14), photoStyle: { frame: border(7, "#f4efe4") }, corners: 0,
    title: { font: "cormorant-garamond", color: colorFromHex("#f0dfc0"), size: 0.31 }, things: [] },
  { id: "paws", name: "Paws", moods: ["Family", "Friends"], way: centered, isUpsideDown: true, background: solid("#f0dcc4", 0.1), photoStyle: { shadow: shadow(0.22, 22, 6) }, corners: 34,
    title: { font: "shantell-sans", color: colorFromHex("#6a4226"), size: 0.28 }, things: [thing("paw", 0.13, -16, "#8a5a36"), thing("paw", 0.11, 14, "#8a5a36"), thing("heart", 0.12, -8, "#dd5f5f")] },
  { id: "autumn", name: "Autumn", moods: ["Travel", "Calm"], way: beside, isUpsideDown: true, background: solid("#e8d3b4", 0.16), photoStyle: { shadow: shadow(0.25, 24, 6) }, corners: 0,
    title: { font: "abril-fatface", color: colorFromHex("#7a3414"), size: 0.29 }, things: [thing("leaf", 0.2, 28, "#c4551d"), thing("acorn", 0.15, -14), thing("leaf", 0.17, -40, "#d99323"), thing("pumpkin", 0.19, 6)] },
  { id: "late-show", name: "Late show", moods: ["Bold", "Friends"], way: beside, isUpsideDown: true, background: solid("#10131f", 0.14), photoStyle: { shadow: shadow(0.6, 30, 8) }, corners: 0,
    title: { font: "anton", color: colorFromHex("#e9ff5b"), size: 0.34, isCapital: true }, things: [] },
  { id: "always-with-us", name: "Always with us", moods: ["Family", "Calm"], way: quiet, background: solid("#e9e6e0", 0.12), photoStyle: { shadow: shadow(0.18, 30, 6) }, corners: 0,
    title: { font: "cormorant-garamond", color: colorFromHex("#4d4a46"), size: 0.31 }, things: [] },
  { id: "stage", name: "Center stage", moods: ["Bold"], way: centered, isUpsideDown: true, background: solid("#1d3b36", 0.14), photoStyle: { shadow: shadow(0.55, 30, 9) }, corners: 0,
    title: { font: "abril-fatface", color: colorFromHex("#f3c86a"), size: 0.29 }, things: [] },
  { id: "breathe", name: "Breathe", moods: ["Calm", "Travel"], way: whole, isUpsideDown: true, background: solid("#eef0ec", 0.08), photoStyle: {}, corners: 0,
    title: { font: "fraunces", color: colorFromHex("#33413c"), size: 0.27 }, things: [] },
  { id: "party-time", name: "Party", moods: ["Friends", "Family"], way: looseRows, background: pattern("confetti", 90, 0.4, 0, "#ff7f9f", "#fff4f1"),
    photoStyle: { frame: border(9, "#ffffff"), shadow: shadow(0.3, 20, 5) }, corners: 26, title: { font: "pacifico", color: colorFromHex("#d2336b"), size: 0.31 }, things: [thing("balloons", 0.26, 6), thing("popper", 0.2, -10), thing("party-hat", 0.18, 14)] },
  { id: "growing-up", name: "Growing up", moods: ["Family"], way: path, isUpsideDown: true, background: { kind: "linear-gradient", angle: 180, stops: [{ position: 0, color: colorFromHex("#cfe6f5") }, { position: 1, color: colorFromHex("#fdf0dc") }], grain: 0.08 }, photoStyle: { frame: border(8, "#ffffff"), shadow: shadow(0.2, 20, 5) }, corners: 22,
    title: { font: "dancing-script", color: colorFromHex("#345a7a"), size: 0.38 }, things: [thing("air-balloon", 0.18, 4), thing("star", 0.12, -12, "#f5b83d"), thing("butterfly", 0.13, 12, "#ef8a5a")] },
  { id: "keepsakes", name: "Keepsakes", moods: ["Love", "Family"], way: pile, isUpsideDown: true, background: { kind: "surface", surface: "linen", centimeter: 50, angle: 0, color: surfaceColors.linen, grain: 0 }, photoStyle: { frame: border(12, "#ffffff"), shadow: shadow(0.4, 20, 6) }, corners: 0,
    title: { font: "dancing-script", color: colorFromHex("#6b3f36"), size: 0.38 }, things: [thing("rose", 0.17, 14), thing("pressed-leaves", 0.2, -18), thing("heart", 0.11, 10, "#c9485b")] },
  { id: "love-story", name: "Love story", moods: ["Love"], way: beside, background: solid("#f7d9d9", 0.12), photoStyle: { frame: border(8, "#ffffff"), shadow: shadow(0.22, 24, 6) }, corners: 0,
    title: { font: "fraunces", color: colorFromHex("#8c2f3f"), size: 0.29 }, things: [thing("heart", 0.15, -10, "#d94f63"), thing("rose", 0.2, 12)] },
];

export interface PhotoOfCarousel extends Pick<Photo, "id" | "width" | "height"> {
  /** Down its middle there is a face, so it should not go over a cut. */
  readonly hasFaceInMiddle?: boolean;
  /** People are what a slide is about, so such a photo leads. */
  readonly hasFace?: boolean;
}

/** x and y are the middle. All in pixels of the slide. */
export interface PlacedOnSlide {
  readonly photoId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly angle: number;
}

export interface CarouselSlide {
  /** The one that goes on on the next slide is the last. */
  readonly photos: readonly PlacedOnSlide[];
  readonly goesOver?: string;
}

export interface PlacedCarousel {
  readonly slides: readonly CarouselSlide[];
  /** The slide whose right edge the title is in the middle of, and where from top to bottom, as a share of the height. `height` is what is free for it. */
  readonly title?: { readonly slide: number; readonly y: number; readonly height: number };
  /** `x` and `y` are shares of the slide. */
  readonly things: readonly { readonly slide: number; readonly x: number; readonly y: number; readonly thing: CarouselThing }[];
}

/** More than this is too long to swipe through, and what networks take. */
export const MOST_SLIDES = 20;
/** With more photos than suit so many slides, each has more. */
const USUAL_SLIDES = 10;
const MANY_ON_SLIDE = 8;

export function slidesFor(photoCount: number, { way }: Pick<CarouselDesign, "way">): number {
  if (photoCount < 3) return photoCount;
  const usual = Math.max(2, Math.round(photoCount / way.each));
  return usual <= USUAL_SLIDES ? usual : Math.min(MOST_SLIDES, Math.max(USUAL_SLIDES, Math.ceil(photoCount / MANY_ON_SLIDE)));
}

interface Cell { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** Where the upper part ends, where the lower one begins beside a title, and the band that goes through all slides. */
const UPPER = 0.4, BELOW_TITLE = 0.63, LARGE = 0.66, LARGE_BESIDE_TITLE = 0.48, BAND = [0.24, 0.76] as const;
/** Where single photos end above a title. */
const SPARSE_BOTTOM = 0.72;
/** What a photo over a cut takes of each slide. Beside a slide with nothing else there, it takes all of it. */
const SHARE = { least: 0.2, most: 0.4, alone: 0.5 };
const SHAPE_OVER_CUT = 1.5;

/** All photos in their order. At least 2. The same photos always lie in the same way. */
export function placeCarousel(design: CarouselDesign, photos: readonly PhotoOfCarousel[], canvas: CanvasSize, hasTitle: boolean): PlacedCarousel {
  if ("opening" in design.way) return composeCarousel(design, design.way, photos, canvas, hasTitle);
  const way = design.way as Rows;
  const { width, height } = canvas;
  const count = slidesFor(photos.length, design);
  const own = sharedOut(photos, count);
  const titleCut = count > 3 ? 1 : 0;
  const hasTitleOn = (slide: number) => hasTitle && way.over !== "band" && (slide === titleCut || slide === titleCut + 1);
  const down = (share: number) => share * width / height;
  const margin = way.margin, edge = down(margin), gap = way.gap;
  // With a single photo on each slide, half of them would be empty.
  const isSparse = way.over !== "band" && own.every((some) => some.length === 1);
  const lower = (slide: number): Pick<Cell, "top" | "bottom"> => ({ bottom: 1 - edge, top: way.over === "below" ? LARGE + down(gap) / 2 : hasTitleOn(slide) ? BELOW_TITLE : UPPER + down(gap) / 2 });
  const upper = (slide: number): Pick<Cell, "top" | "bottom"> => ({ top: edge, bottom: way.over === "below" ? (hasTitleOn(slide) ? LARGE_BESIDE_TITLE : LARGE - down(gap) / 2) : UPPER - down(gap) / 2 });
  const isLowAt = (cut: number) => way.over === "below" || (cut - titleCut) % 2 === 0;

  // Which photo goes over each cut. A slide keeps enough others to fill its parts.
  const least = way.over === "band" ? 1 : 2;
  const going = own.map((some, i) => (i === count - 1 || some.length - 1 < Math.min(least, own[i + 1]!.length) ? undefined : widest(some)));
  const others = own.map((some, i) => some.filter((photo) => photo !== going[i]));
  const isFew = (slide: number) => others[slide]!.length < least;
  const band = (cut: number) => (way.over === "band" ? { top: BAND[0], bottom: BAND[1] } : isLowAt(cut) ? lower(cut) : upper(cut));
  const shareAt = (cut: number): number => {
    if (!going[cut]) return 0;
    const { top, bottom } = band(cut);
    return isFew(cut) || isFew(cut + 1) ? SHARE.alone - gap / 2 : Math.min(SHARE.most, Math.max(SHARE.least, (SHAPE_OVER_CUT * (bottom - top) * height) / width / 2));
  };

  const random = randomFrom(photos.length * 31 + count);
  const slides = own.map((_, i): CarouselSlide => {
    const [before, after] = [i > 0 ? shareAt(i - 1) : 0, i < count - 1 ? shareAt(i) : 0];
    const cellIn = (part: Pick<Cell, "top" | "bottom">, isLow: boolean): Cell => ({
      ...part, left: before > 0 && (way.over === "band" || isLowAt(i - 1) === isLow) ? before + gap : margin, right: 1 - (after > 0 && (way.over === "band" || isLowAt(i) === isLow) ? after + gap : margin),
    });
    const placed = [];
    if (isSparse) placed.push(...fill({ left: margin, right: 1 - margin, top: edge, bottom: hasTitle ? SPARSE_BOTTOM : 1 - edge }, own[i]!));
    else if (way.over === "band") placed.push(...fill(cellIn({ top: BAND[0], bottom: BAND[1] }, true), others[i]!));
    else {
      const [first, second] = [cellIn(upper(i), false), cellIn(lower(i), true)];
      const inFirst = way.over === "below" ? Math.min(others[i]!.length, 1 + Math.floor(others[i]!.length / 7)) : shareOut(others[i]!.length, first, second);
      placed.push(...fill(first, others[i]!.slice(0, inFirst)), ...fill(second, others[i]!.slice(inFirst)));
    }
    const over = going[i];
    if (!over) return { photos: placed };
    const { top, bottom } = band(i);
    return { photos: [...placed, { photoId: over.id, x: width, y: ((top + bottom) / 2) * height, width: after * 2 * width, height: (bottom - top) * height, angle: 0 }], goesOver: over.id };
  });

  function fill(cell: Cell, some: readonly PhotoOfCarousel[]): PlacedOnSlide[] {
    return fillCell(cell, some, canvas, gap).map((photo, i) => {
      const size = 1 - (way.loose ?? 0) * random();
      const [free, freeDown] = [photo.width * (1 - size), photo.height * (1 - size)];
      return {
        ...photo, width: photo.width * size, height: photo.height * size, x: photo.x + free * (random() - 0.5), y: photo.y + freeDown * (random() - 0.5),
        angle: way.turned ? (i % 2 ? 1 : -1) * way.turned * (0.4 + random() * 0.6) : 0,
      };
    });
  }

  const things = design.things.length === 0 ? [] : Array.from({ length: count - 1 }, (_, cut) => {
    const thing = design.things[cut % design.things.length]!;
    const half = down(thing.size) / 2;
    if (hasTitleOn(cut) && hasTitleOn(cut + 1)) return { slide: cut + 1, x: 0.86, y: BELOW_TITLE - 0.01, thing };
    // Beside the photo that goes over the cut, on the other part's edge.
    return { slide: cut, x: 1, y: way.over === "below" ? edge + half * 0.8 : isLowAt(cut) ? edge + half * 0.8 : 1 - edge - half * 0.8, thing };
  });
  if (isSparse) return { slides, ...(hasTitle && { title: { slide: 0, y: (SPARSE_BOTTOM + 1) / 2, height: 0.24 } }), things: [] };
  const middle = way.over === "band" ? BAND[0] / 2 : way.over === "below" ? (LARGE_BESIDE_TITLE + LARGE) / 2 - 0.005 : (UPPER + BELOW_TITLE) / 2;
  const free = way.over === "band" ? BAND[0] : way.over === "below" ? LARGE - LARGE_BESIDE_TITLE : BELOW_TITLE - UPPER;
  return { slides, ...(hasTitle && { title: { slide: titleCut, y: middle, height: free } }), things };
}

const sharedOut = (photos: readonly PhotoOfCarousel[], count: number) =>
  Array.from({ length: count }, (_, i) => photos.slice(Math.round((i * photos.length) / count), Math.round(((i + 1) * photos.length) / count)));

/** The photos in one part of a slide, in rows or as a mosaic. */
function fillCell(cell: Cell, some: readonly PhotoOfCarousel[], { width, height }: CanvasSize, gap: number): PlacedOnSlide[] {
  if (some.length === 0) return [];
  const [across, tall] = [(cell.right - cell.left) * width, (cell.bottom - cell.top) * height];
  const layout = some.length > 2 && some.length < 7 ? { kind: "mosaic", seed: some.length } as const : { kind: "justified", rows: "auto" } as const;
  const placements = placeLayout(some, { canvas: { width: across, height: tall }, layout, margin: 0, gap: gap * width * (some.length > 9 ? 0.5 : 1), cornerRadius: 0, background: [0, 0, 0, 1] }).placements;
  return some.map(({ id }, i) => {
    const [x, y, w, h] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    return { photoId: id, width: w, height: h, x: cell.left * width + x + w / 2, y: cell.top * height + y + h / 2, angle: 0 };
  });
}

/** Between photos that share a place, because there are more than the composition has places. */
const GAP_IN_PLACE = 0.012;
/** With this many times as many photos as places, the leading ones are shared too. */
const TOO_MANY = 3;

/** One or two slides with a composition of their own. */
interface Part { readonly first: number; readonly slides: 1 | 2; readonly composition: Composition }

function composeCarousel(design: CarouselDesign, taste: Taste, photos: readonly PhotoOfCarousel[], canvas: CanvasSize, hasTitle: boolean): PlacedCarousel {
  const count = slidesFor(photos.length, design);
  const turn = (composition: Composition) => (design.isUpsideDown ? upsideDown(composition) : composition);
  const parts: Part[] = [];
  if (!(hasTitle && count === 2)) parts.push({ first: 0, slides: 1, composition: turn(taste.opening) });
  const titleSlide = parts.length;
  for (let first = parts.length, spreads = 0; first < count;) {
    const isTitle = hasTitle && first === titleSlide;
    const slides = count - first === 1 ? 1 : 2;
    const { spread } = taste;
    parts.push({ first, slides, composition: slides === 1 ? turn(taste.closing) : isTitle ? turn(taste.withTitle) : turn(spreads++ % 2 ? upsideDown(spread) : spread) });
    first += slides;
  }

  const slides = Array.from({ length: count }, (): { photos: PlacedOnSlide[]; goesOver?: string } => ({ photos: [] }));
  const things: { slide: number; x: number; y: number; thing: CarouselThing }[] = [];
  let next = 0;
  sharesOf(parts, photos.length).forEach((share, i) => {
    const { first, composition } = parts[i]!;
    const places = composition.places.slice(0, share);
    composed(photos.slice(next, (next += share)), places, canvas).forEach((some, at) => {
      const place = places[at]!, isOver = goesOver(place), slide = slides[first + (place.at[0] >= 1 ? 1 : 0)]!;
      const onSlide = some.map((photo) => ({ ...photo, x: photo.x - (place.at[0] >= 1 ? canvas.width : 0) }));
      slide.photos.push(...onSlide);
      if (isOver) slide.goesOver = onSlide[0]!.photoId;
    });
    if (design.things.length === 0) return;
    for (const [x, y, size, which = things.length] of composition.things) {
      const thing = design.things[which % design.things.length]!;
      things.push({ slide: first + (x > 1 ? 1 : 0), x: x > 1 ? x - 1 : x, y, thing: size ? { ...thing, size } : thing });
    }
  });
  for (const slide of slides) {
    // What goes over is on top on both slides.
    slide.photos = [...slide.photos.filter(({ photoId }) => photoId !== slide.goesOver), ...slide.photos.filter(({ photoId }) => photoId === slide.goesOver)];
  }
  const { y, height } = taste.withTitle.title;
  return { slides, ...(hasTitle && { title: { slide: titleSlide, y: design.isUpsideDown ? 1 - y : y, height } }), things };
}

const goesOver = ({ at: [left, , right] }: CompositionPlace) => left < 1 && right > 1;

/** How many photos each part gets, by how many places it has. No slide is empty. */
function sharesOf(parts: readonly Part[], count: number): readonly number[] {
  const shares: number[] = parts.map(({ slides }) => slides);
  for (let left = count - shares.reduce((sum, share) => sum + share, 0); left > 0; left--) {
    const least = shares.reduce((best, share, i) => (share / parts[i]!.composition.places.length < shares[best]! / parts[best]!.composition.places.length ? i : best), 0);
    shares[least]!++;
  }
  return shares;
}

/** What is in each of the places. The photos are put where the least is cut off, and those with people lead. In the order in which they lie over each other. */
function composed(photos: readonly PhotoOfCarousel[], places: CompositionPlace[], canvas: CanvasSize): readonly (readonly PlacedOnSlide[])[] {
  const isLeading = (place: number) => place < (places.some(({ at: [, , right] }) => right > 1) ? 2 : 1);
  const areaOf = ({ at: [left, top, right, bottom] }: CompositionPlace) => (right - left) * (bottom - top);
  const counts = places.map(() => 1);
  const isCrowded = photos.length > places.length * TOO_MANY;
  for (let left = photos.length - places.length; left > 0; left--) {
    const free = places.map((place, i) => ((isLeading(i) && !isCrowded && places.length > (isLeading(1) ? 2 : 1)) || goesOver(place) ? 0 : areaOf(place) / counts[i]!));
    counts[free.indexOf(Math.max(...free))]!++;
  }
  const inOrder = inBestPlaces(photos, places, counts, isLeading, canvas);
  const placed = places.map((place, i) => {
    const { at: [left, top, right, bottom], angle = 0 } = place;
    const first = counts.slice(0, i).reduce((sum, some) => sum + some, 0);
    return fillCell({ left, top, right, bottom }, inOrder.slice(first, first + counts[i]!), canvas, GAP_IN_PLACE).map((photo) => ({ ...photo, angle: counts[i] === 1 ? angle : 0 }));
  });
  const order = places.map((_, i) => i).toSorted((one, other) => Number(places[one]!.isInFront ?? false) - Number(places[other]!.isInFront ?? false));
  places.splice(0, places.length, ...order.map((i) => places[i]!));
  return order.map((i) => placed[i]!);
}

/** So that as little as possible is cut off, people lead, and no face is on a cut. Photos that share a place follow each other. */
function inBestPlaces(photos: readonly PhotoOfCarousel[], places: readonly CompositionPlace[], counts: readonly number[], isLeading: (place: number) => boolean, { width, height }: CanvasSize): readonly PhotoOfCarousel[] {
  const placeOf = counts.flatMap((count, place) => Array.from({ length: count }, () => place));
  const shapes = places.map(({ at: [left, top, right, bottom] }) => Math.log(((right - left) * width) / ((bottom - top) * height)));
  const loss = ({ width, height, hasFace, hasFaceInMiddle }: PhotoOfCarousel, at: number) => {
    const place = placeOf[at]!;
    const cutOff = counts[place]! > 1 ? 0.4 : Math.abs(Math.log(width / height) - shapes[place]!) * (isLeading(place) ? 1.5 : 1);
    return cutOff - (hasFace && isLeading(place) ? 0.7 : 0) + (goesOver(places[place]!) ? (hasFaceInMiddle ? 10 : hasFace ? 0.8 : 0) : 0);
  };
  const ordered = [...photos];
  for (let isBetter = true; isBetter;) {
    isBetter = false;
    for (let one = 0; one < ordered.length; one++) for (let other = one + 1; other < ordered.length; other++) {
      if (loss(ordered[one]!, other) + loss(ordered[other]!, one) > loss(ordered[one]!, one) + loss(ordered[other]!, other) - 1e-6) continue;
      [ordered[one], ordered[other]] = [ordered[other]!, ordered[one]!];
      isBetter = true;
    }
  }
  return ordered;
}

/** The most suitable for being cut in two. */
function widest(some: readonly PhotoOfCarousel[]): PhotoOfCarousel {
  const shape = ({ width, height, hasFaceInMiddle }: PhotoOfCarousel) => width / height - (hasFaceInMiddle ? 10 : 0);
  return some.reduce((best, photo) => (shape(photo) > shape(best) ? photo : best));
}

/** How many of them are in the first cell, by how large it is. Neither is empty when there are two. */
function shareOut(count: number, first: Cell, second: Cell): number {
  const area = ({ left, right, top, bottom }: Cell) => (right - left) * (bottom - top);
  return count < 2 ? count : Math.min(count - 1, Math.max(1, Math.round((count * area(first)) / (area(first) + area(second)))));
}

function randomFrom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
