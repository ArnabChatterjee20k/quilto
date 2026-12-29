import { surfaceColors } from "./background.ts";
import type { Background, Color } from "./background.ts";
import type { CanvasSize, Photo } from "./collage.ts";
import { colorFromHex, pattern, solid } from "./collage-presets.ts";
import type { PhotoStyle } from "./photo-style.ts";
import type { StickerDrawingId } from "./sticker-drawing.ts";
import type { TextBacking, TextFont } from "./text.ts";
import { placeLayout } from "./place-photos.ts";

/** How photos lie on the slides. Lengths are shares of the slide's width, and heights and places from top to bottom of its height. */
interface Way {
  readonly margin: number;
  readonly gap: number;
  /** Placed as by a designer: one large photo runs off the slide, smaller ones stand at its corners in steps. The rest of this says how the others are placed. */
  readonly isComposed?: true;
  /** What is above in the others is below here. */
  readonly isUpsideDown?: true;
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

/** Several slides that belong together: photos, a title and small things go on from one to the next. */
export interface CarouselDesign {
  readonly id: string;
  readonly name: string;
  readonly way: Way;
  /** It goes on behind all slides. */
  readonly background: Background;
  readonly photoStyle: PhotoStyle;
  /** In thousandths of the width. */
  readonly corners: number;
  readonly title: { readonly font: TextFont; readonly color: Color; readonly size: number; readonly isCapital?: true; readonly backing?: TextBacking };
  /** One lies over each cut, by turns. Many designs have none. */
  readonly things: readonly CarouselThing[];
}

const composed: Way = { isComposed: true, margin: 0.06, gap: 0.012, over: "by turns", each: 4.4 };
const composedUpsideDown: Way = { ...composed, isUpsideDown: true };
const scattered: Way = { margin: 0.06, gap: 0.035, over: "by turns", loose: 0.2, each: 3.8 };
const tidy: Way = { margin: 0.05, gap: 0.028, over: "by turns", each: 4 };
const turned: Way = { margin: 0.07, gap: 0.05, over: "by turns", loose: 0.1, turned: 5, each: 3.6 };
const filled: Way = { margin: 0, gap: 0.012, over: "by turns", each: 4.4 };
const oneLarge: Way = { margin: 0.07, gap: 0.03, over: "below", each: 3.6 };
const airy: Way = { margin: 0.12, gap: 0.09, over: "by turns", loose: 0.12, each: 3 };
const strip: Way = { margin: 0, gap: 0.014, over: "band", each: 3 };

const thing = (drawing: StickerDrawingId, size: number, angle: number, color?: string): CarouselThing => ({ drawing, size, angle, ...(color && { color: colorFromHex(color) }) });
const border = (width: number, hex: string): PhotoStyle["frame"] => ({ kind: "border", width, color: colorFromHex(hex) });
const shadow = (strength: number, softness: number, distance: number): PhotoStyle["shadow"] => ({ strength, softness, distance });

/** In the order they are offered: neighbors look different. */
export const carouselDesigns: readonly CarouselDesign[] = [
  { id: "daisies", name: "Daisies", way: composed, background: solid("#f6f0e4", 0.12), photoStyle: {}, corners: 0,
    title: { font: "dancing-script", color: colorFromHex("#4b3a24"), size: 0.4 },
    things: [thing("sunflower", 0.24, 12), thing("sunflower", 0.2, -14, "#f3ead2"), thing("leaf", 0.15, 24, "#7d8f4e"), thing("sunflower", 0.17, 40, "#ef8a2c")] },
  { id: "film-roll", name: "Film roll", way: strip, background: solid("#121110", 0.12), photoStyle: { frame: { kind: "film", width: 26 } }, corners: 0,
    title: { font: "bebas-neue", color: colorFromHex("#f4ead6"), size: 0.24, isCapital: true }, things: [] },
  { id: "front-page", name: "Front page", way: oneLarge, background: solid("#ffffff"), photoStyle: {}, corners: 0,
    title: { font: "abril-fatface", color: colorFromHex("#111111"), size: 0.3 }, things: [] },
  { id: "loud", name: "Loud", way: tidy, background: solid("#ff4b2e"), photoStyle: {}, corners: 0,
    title: { font: "anton", color: colorFromHex("#fff3df"), size: 0.36, isCapital: true }, things: [] },
  { id: "print-table", name: "Prints", way: turned, background: { kind: "surface", surface: "kraft", centimeter: 50, angle: 0, color: surfaceColors.kraft, grain: 0 }, photoStyle: { frame: { kind: "paper", width: 13 }, shadow: shadow(0.42, 20, 6) }, corners: 0,
    title: { font: "caveat", color: colorFromHex("#33271b"), size: 0.38 }, things: [thing("paper-tape", 0.2, -24, "#d9c39a"), thing("pressed-leaves", 0.24, 18), thing("paper-tape", 0.2, 32, "#86a79b")] },
  { id: "after-dark", name: "After dark", way: tidy, background: { kind: "linear-gradient", angle: 90, stops: [["#1b1147", 0], ["#6a1b9a", 0.35], ["#e0267d", 0.7], ["#ff7a3d", 1]].map(([hex, at]) => ({ color: colorFromHex(hex as string), position: at as number })), grain: 0.12 },
    photoStyle: { shadow: shadow(0.5, 40, 10) }, corners: 46, title: { font: "righteous", color: colorFromHex("#ffffff"), size: 0.27 }, things: [thing("sparkles", 0.18, 8, "#ffd9f2"), thing("moon", 0.17, -12, "#ffe08a")] },
  { id: "white-gallery", name: "Gallery wall", way: airy, background: solid("#eceae4", 0.1), photoStyle: { frame: { kind: "framed", width: 26, color: colorFromHex("#1d1b1a") }, shadow: shadow(0.35, 26, 9) }, corners: 0,
    title: { font: "cormorant-garamond", color: colorFromHex("#2a2723"), size: 0.3 }, things: [] },
  { id: "comic-strip", name: "Comic strip", way: tidy, background: pattern("dots", 26, 0.5, 45, "#f59a23", "#ffd93d"),
    photoStyle: { frame: border(10, "#15131a"), shadow: shadow(0.9, 0, 8) }, corners: 0,
    title: { font: "anton", color: colorFromHex("#ffffff"), size: 0.33, isCapital: true, backing: { kind: "outline", color: colorFromHex("#15131a") } }, things: [thing("lightning", 0.2, 12, "#ee3f4c"), thing("burst", 0.24, -10, "#4aa3ff")] },
  { id: "road-trip", name: "Travel diary", way: turned, background: pattern("postmarks", 190, 0.86, 0, "#6b4f8f", "#dfe8dc"), photoStyle: { frame: { kind: "tape", width: 12, color: colorFromHex("#e8b84a") }, shadow: shadow(0.35, 14, 4) }, corners: 0,
    title: { font: "kalam", color: colorFromHex("#22405c"), size: 0.29 }, things: [thing("plane", 0.22, -8), thing("pin", 0.16, 10), thing("camera", 0.2, -12), thing("compass", 0.18, 8)] },
  { id: "blue-sky", name: "Blue sky", way: composedUpsideDown, background: { kind: "linear-gradient", angle: 180, stops: [{ position: 0, color: colorFromHex("#a9d2f3") }, { position: 1, color: colorFromHex("#f3f8fb") }], grain: 0.08 }, photoStyle: {}, corners: 0,
    title: { font: "pacifico", color: colorFromHex("#1f5f94"), size: 0.32 }, things: [thing("cloud", 0.26, 0, "#ffffff"), thing("butterfly", 0.17, 14, "#f08a3c"), thing("air-balloon", 0.22, 4), thing("sun", 0.2, 0)] },
  { id: "story-board", name: "Storyboard", way: composed, background: solid("#ffffff"), photoStyle: {}, corners: 0,
    title: { font: "montserrat", color: colorFromHex("#141414"), size: 0.24, isCapital: true }, things: [] },
  { id: "all-over", name: "Edge to edge", way: filled, background: solid("#000000"), photoStyle: {}, corners: 0,
    title: { font: "montserrat", color: colorFromHex("#ffffff"), size: 0.24, isCapital: true }, things: [] },
  { id: "autumn", name: "Autumn", way: composedUpsideDown, background: solid("#e8d3b4", 0.16), photoStyle: { shadow: shadow(0.25, 24, 6) }, corners: 0,
    title: { font: "abril-fatface", color: colorFromHex("#7a3414"), size: 0.29 }, things: [thing("leaf", 0.2, 28, "#c4551d"), thing("acorn", 0.15, -14), thing("leaf", 0.17, -40, "#d99323"), thing("pumpkin", 0.19, 6)] },
  { id: "late-show", name: "Late show", way: composedUpsideDown, background: solid("#10131f", 0.14), photoStyle: { shadow: shadow(0.6, 30, 8) }, corners: 0,
    title: { font: "anton", color: colorFromHex("#e9ff5b"), size: 0.34, isCapital: true }, things: [] },
  { id: "party-time", name: "Party", way: scattered, background: pattern("confetti", 90, 0.4, 0, "#ff7f9f", "#fff4f1"),
    photoStyle: { frame: border(9, "#ffffff"), shadow: shadow(0.3, 20, 5) }, corners: 26, title: { font: "pacifico", color: colorFromHex("#d2336b"), size: 0.31 }, things: [thing("balloons", 0.26, 6), thing("popper", 0.2, -10), thing("party-hat", 0.18, 14)] },
  { id: "love-story", name: "Love story", way: composed, background: solid("#f7d9d9", 0.12), photoStyle: { frame: border(8, "#ffffff"), shadow: shadow(0.22, 24, 6) }, corners: 0,
    title: { font: "fraunces", color: colorFromHex("#8c2f3f"), size: 0.29 }, things: [thing("heart", 0.15, -10, "#d94f63"), thing("rose", 0.2, 12)] },
];

export interface PhotoOfCarousel extends Pick<Photo, "id" | "width" | "height"> {
  /** Down its middle there is a face, so it should not go over a cut. */
  readonly hasFaceInMiddle?: boolean;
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

/** From left, top, right and bottom, as shares of the slide. A photo that begins or ends at 0 or 1 runs off the slide. */
type Place = readonly [number, number, number, number];
/** The first ones first, as many as there are photos. Later ones lie over earlier ones. */
const FIRST_SLIDE: readonly Place[] = [[0.44, 0.13, 1, 1], [0.06, 0.5, 0.5, 0.87], [0.15, 0.3, 0.46, 0.51], [0.06, 0.07, 0.35, 0.27], [0.3, 0.83, 0.55, 0.96]];
/** On the left of a title. On its right they are mirrored. */
const BESIDE_TITLE: readonly Place[] = [[0, 0.67, 1, 1], [0.07, 0.1, 0.39, 0.34], [0.09, 0.61, 0.36, 0.8], [0.6, 0.86, 0.86, 0.97]];
const OVER_TITLE: Place = [0.4, 0.07, 1.6, 0.36];
/** With a photo that comes over on the left below, and one that goes over on the right above. By turns they are upside down. */
const BETWEEN: readonly Place[] = [[0.31, 0.44, 0.9, 0.84], [0.1, 0.14, 0.43, 0.45], [0.44, 0.06, 0.68, 0.43], [0.62, 0.79, 0.87, 0.95], [0.04, 0.41, 0.25, 0.52]];
const INSTEAD_OF_COMING: Place = [0, 0.49, 0.32, 0.87];
const INSTEAD_OF_GOING: Place = [0.69, 0.13, 0.95, 0.46];
const COMPOSED_OVER: Place = [0.7, 0.12, 1.3, 0.42];
/** Where the photos meet. */
const THINGS = { first: [0.45, 0.24], firstBelow: [0.5, 0.91], cut: 0.55, besideTitle: [0.87, 0.36], between: [0.89, 0.46] } as const;

interface Cell { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** Where the upper part ends, where the lower one begins beside a title, and the band that goes through all slides. */
const UPPER = 0.4, BELOW_TITLE = 0.63, LARGE = 0.66, LARGE_BESIDE_TITLE = 0.48, BAND = [0.24, 0.76] as const;
/** What a photo over a cut takes of each slide. Beside a slide with nothing else there, it takes all of it. */
const SHARE = { least: 0.2, most: 0.4, alone: 0.5 };
const SHAPE_OVER_CUT = 1.5;

/** All photos in their order. At least 2. The same photos always lie in the same way. */
export function placeCarousel(design: CarouselDesign, photos: readonly PhotoOfCarousel[], canvas: CanvasSize, hasTitle: boolean): PlacedCarousel {
  if (design.way.isComposed) {
    const composed = composeCarousel(design, photos, canvas, hasTitle);
    return design.way.isUpsideDown ? turnedOver(composed, canvas) : composed;
  }
  const { way } = design;
  const { width, height } = canvas;
  const count = slidesFor(photos.length, design);
  const own = sharedOut(photos, count);
  const titleCut = count > 3 ? 1 : 0;
  const hasTitleOn = (slide: number) => hasTitle && way.over !== "band" && (slide === titleCut || slide === titleCut + 1);
  const down = (share: number) => share * width / height;
  const margin = way.margin, edge = down(margin), gap = way.gap;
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
    if (way.over === "band") placed.push(...fill(cellIn({ top: BAND[0], bottom: BAND[1] }, true), others[i]!));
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
    return fillCell(cell, some, canvas, way, random);
  }

  const things = design.things.length === 0 ? [] : Array.from({ length: count - 1 }, (_, cut) => {
    const thing = design.things[cut % design.things.length]!;
    const half = down(thing.size) / 2;
    if (hasTitleOn(cut) && hasTitleOn(cut + 1)) return { slide: cut + 1, x: 0.86, y: BELOW_TITLE - 0.01, thing };
    // Beside the photo that goes over the cut, on the other part's edge.
    return { slide: cut, x: 1, y: way.over === "below" ? edge + half * 0.8 : isLowAt(cut) ? edge + half * 0.8 : 1 - edge - half * 0.8, thing };
  });
  const middle = way.over === "band" ? BAND[0] / 2 : way.over === "below" ? (LARGE_BESIDE_TITLE + LARGE) / 2 - 0.005 : (UPPER + BELOW_TITLE) / 2;
  const free = way.over === "band" ? BAND[0] : way.over === "below" ? LARGE - LARGE_BESIDE_TITLE : BELOW_TITLE - UPPER;
  return { slides, ...(hasTitle && { title: { slide: titleCut, y: middle, height: free } }), things };
}

const sharedOut = (photos: readonly PhotoOfCarousel[], count: number) =>
  Array.from({ length: count }, (_, i) => photos.slice(Math.round((i * photos.length) / count), Math.round(((i + 1) * photos.length) / count)));

/** The photos in one part of a slide, in rows or as a mosaic. */
function fillCell(cell: Cell, some: readonly PhotoOfCarousel[], { width, height }: CanvasSize, way: Way, random: () => number): PlacedOnSlide[] {
  if (some.length === 0) return [];
  const [across, tall] = [(cell.right - cell.left) * width, (cell.bottom - cell.top) * height];
  const layout = some.length > 2 && some.length < 7 ? { kind: "mosaic", seed: some.length } as const : { kind: "justified", rows: "auto" } as const;
  const placements = placeLayout(some, { canvas: { width: across, height: tall }, layout, margin: 0, gap: way.gap * width * (some.length > 9 ? 0.5 : 1), cornerRadius: 0, background: [0, 0, 0, 1] }).placements;
  return some.map(({ id }, i) => {
    const [x, y, w, h] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const size = 1 - (way.loose ?? 0) * random();
    const [free, freeDown] = [w * (1 - size), h * (1 - size)];
    return {
      photoId: id, width: w * size, height: h * size, x: cell.left * width + x + free * random() + (w * size) / 2, y: cell.top * height + y + freeDown * random() + (h * size) / 2,
      angle: way.turned ? (i % 2 ? 1 : -1) * way.turned * (0.4 + random() * 0.6) : 0,
    };
  });
}

function composeCarousel(design: CarouselDesign, photos: readonly PhotoOfCarousel[], canvas: CanvasSize, hasTitle: boolean): PlacedCarousel {
  const { width, height } = canvas;
  const count = slidesFor(photos.length, design);
  const own = sharedOut(photos, count);
  const titleCut = count > 3 ? 1 : 0;
  const isBesideTitle = (slide: number) => hasTitle && (slide === titleCut || slide === titleCut + 1);
  const overAt = (cut: number): Place | undefined => {
    if (cut < 0 || cut >= count - 1) return undefined;
    if (hasTitle && cut === titleCut) return OVER_TITLE;
    if (isBesideTitle(cut) || isBesideTitle(cut + 1) || cut === 0) return undefined;
    return cut % 2 ? COMPOSED_OVER : upsideDown(COMPOSED_OVER);
  };
  const going = own.map((some, i) => (overAt(i) && some.length > 2 ? widest(some) : undefined));
  const random = randomFrom(photos.length);

  function placesOn(slide: number): readonly Place[] {
    if (isBesideTitle(slide)) return slide === titleCut ? BESIDE_TITLE : BESIDE_TITLE.map(mirrored);
    if (slide === 0) return FIRST_SLIDE;
    const [comes, goes] = [going[slide - 1] !== undefined, going[slide] !== undefined];
    const [largest, ...others] = BETWEEN;
    const places = [largest!, ...(comes ? [] : [INSTEAD_OF_COMING]), ...others.slice(0, 1), ...(goes ? [] : [INSTEAD_OF_GOING]), ...others.slice(1)];
    return slide % 2 ? places : places.map(upsideDown);
  }

  const slides = own.map((some, i): CarouselSlide => {
    const over = going[i], [others, all] = [some.filter((photo) => photo !== over), placesOn(i)];
    const places = all.slice(0, others.length);
    const areas = places.map(([left, top, right, bottom]) => (right - left) * (bottom - top));
    // With more photos than places, each place has several, by how large it is.
    const counts = places.map(() => 1);
    for (let left = others.length - places.length; left > 0; left--) {
      const next = areas.reduce((best, area, place) => (area / counts[place]! > areas[best]! / counts[best]! ? place : best), 0);
      counts[next]!++;
    }
    const ordered = counts.every((some) => some === 1) ? inBestPlaces(others, places, canvas) : others;
    let first = 0;
    const placed = places.flatMap((place, at) => {
      const [left, top, right, bottom] = place;
      const inPlace = ordered.slice(first, (first += counts[at]!));
      return fillCell({ left, top, right, bottom }, inPlace, canvas, design.way, random);
    });
    if (!over) return { photos: placed };
    const [left, top, right, bottom] = overAt(i)!;
    return { photos: [...placed, { photoId: over.id, x: width, y: ((top + bottom) / 2) * height, width: (right - left) * width, height: (bottom - top) * height, angle: 0 }], goesOver: over.id };
  });

  const spots = slides.flatMap((_, slide): { slide: number; x: number; y: number }[] => {
    const at = ([x, y]: readonly [number, number], isMirrored = false, isUpsideDown = false) => ({ slide, x: isMirrored ? 1 - x : x, y: isUpsideDown ? 1 - y : y });
    if (isBesideTitle(slide)) return [...(slide === titleCut ? [] : [at(THINGS.besideTitle)]), ...(slide === titleCut + 1 && slide < count - 1 ? [at([1, THINGS.cut])] : [])];
    if (slide === 0) return [...(own[0]!.length > 2 ? [at(THINGS.first)] : []), ...(own[0]!.length > 1 ? [at(THINGS.firstBelow)] : [])];
    return [at(THINGS.between, false, slide % 2 === 0)];
  });
  const things = design.things.length === 0 ? [] : spots.map((spot, i) => ({ ...spot, thing: design.things[i % design.things.length]! }));
  return { slides, ...(hasTitle && { title: { slide: titleCut, y: 0.51, height: 0.24 } }), things };
}

const turnedOver = ({ slides, title, things }: PlacedCarousel, { height }: CanvasSize): PlacedCarousel => ({
  slides: slides.map((slide) => ({ ...slide, photos: slide.photos.map((photo) => ({ ...photo, y: height - photo.y })) })),
  ...(title && { title: { ...title, y: 1 - title.y } }), things: things.map((thing) => ({ ...thing, y: 1 - thing.y })),
});

const mirrored = ([left, top, right, bottom]: Place): Place => [1 - right, top, 1 - left, bottom];
const upsideDown = ([left, top, right, bottom]: Place): Place => [left, 1 - bottom, right, 1 - top];

/** So that as little as possible is cut off: upright photos in upright places. */
function inBestPlaces(photos: readonly PhotoOfCarousel[], places: readonly Place[], { width, height }: CanvasSize): readonly PhotoOfCarousel[] {
  const shapes = places.map(([left, top, right, bottom]) => Math.log(((right - left) * width) / ((bottom - top) * height)));
  const loss = (photo: PhotoOfCarousel, place: number) => Math.abs(Math.log(photo.width / photo.height) - shapes[place]!) * (place === 0 ? 1.5 : 1);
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
