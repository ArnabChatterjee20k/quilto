import { stickerDrawings, textLimits, usableWords } from "@quilto/engine";
import type { CanvasSize, CollageSticker, CollageText, FaceBox, Photo } from "@quilto/engine";
import { placeCarousel } from "@quilto/engine/carousel";
import type { CarouselDesign, PlacedCarousel } from "@quilto/engine/carousel";
import { colorOf } from "./background-choices.ts";
import { canvasOf, inLookOf, ownOf, photoIdsOfAllPages, startingChoices } from "./collage-choices.ts";
import type { ChosenSize, CollageChoices, Page } from "./collage-choices.ts";
import { belongingsOf, idFromDesign, isFromDesign, joined, putAside } from "./page-changes.ts";
import { pagesOf, withPages } from "./pages.ts";
import { textFit } from "./text-drawing.ts";

/** What people swipe through. Other sizes become a post. */
const SIZES_TO_SWIPE = ["Post 4:5", "Square", "Story 9:16", "Post 5:4"];
export const sizeToSwipe = (size: ChosenSize): ChosenSize => (typeof size !== "string" || SIZES_TO_SWIPE.includes(size) ? size : "Post 4:5");

export interface KnownForCarousel {
  photoOf(photoId: string): Photo | undefined;
  facesOf(photoId: string): readonly FaceBox[] | undefined;
  takenAt(photoId: string): number | undefined;
}

/** A photo that can't be read keeps its place, as if it was of the most usual shape. */
const usualPhoto = { width: 3, height: 2 };
/** A face this close to the middle would be cut in most crops. */
const NEAR_MIDDLE = 0.06;

const numberOf = (photoId: string) => Number(/\d+/.exec(photoId)?.[0] ?? 0);

export function photosFor(choices: CollageChoices, { photoOf, facesOf, takenAt }: KnownForCarousel) {
  // As they were added, because every design puts them in another order. One without a date stays behind the one that was added before it.
  const ids = photoIdsOfAllPages(choices).toSorted((one, other) => numberOf(one) - numberOf(other));
  let last = -Infinity;
  const times = new Map(ids.map((id) => [id, (last = takenAt(id) ?? last)]));
  return ids.toSorted((one, other) => (times.get(one) === times.get(other) ? 0 : times.get(one)! - times.get(other)!)).map((id) => {
    const { width, height } = photoOf(id) ?? usualPhoto;
    const faces = facesOf(id) ?? [];
    return { id, width, height, hasFace: faces.length > 0, hasFaceInMiddle: faces.some((face) => face.x - NEAR_MIDDLE < 0.5 && face.x + face.width + NEAR_MIDDLE > 0.5) };
  });
}

/** The words of the title that a design has brought. */
export const titleOfCarousel = (choices: CollageChoices): string => pagesOf(choices).flatMap(({ texts }) => texts).find(isFromDesign)?.words ?? "";

/**
 * All photos on slides that belong together. What the person wrote and put there stays on its page, or goes to the last one. A single page waits,
 * so that One page has it back. Fonts have to be there, because the title gets the size that its letters have room for.
 */
export function withCarousel(choices: CollageChoices, design: CarouselDesign, title: string, known: KnownForCarousel): CollageChoices {
  const photos = photosFor(choices, known);
  if (photos.length < 2) return choices;
  const all = pagesOf(choices), own = joined(all);
  const size = sizeToSwipe(choices.size), canvas = canvasOf(size);
  const words = usableWords(title.trim());
  const placed = placeCarousel(design, photos, canvas, words !== "");
  const shared: CollageChoices = {
    ...choices, size, collageFrame: null, photoStyle: design.photoStyle, corners: design.corners, cornersFrom: null, presetId: null, isBackgroundAcross: true, areThingsAcross: true,
    ...(!choices.keepBackground && { background: design.background, patternOnTop: null }),
  };
  const pages = placed.slides.map(({ photos, goesOver }, i): Page => {
    const photoIds = photos.map(({ photoId }) => photoId);
    const beside = all.slice(i, i === placed.slides.length - 1 ? undefined : i + 1);
    return {
      ...ownOf({ ...inLookOf(shared, ownOf(startingChoices)), photoIds }), ...belongingsOf(own, photoIds), pageId: crypto.randomUUID(),
      isFreeform: true, keepLayout: true, keepsLayoutForFreeform: true, layout: startingChoices.layout,
      arrangement: { ...canvas, tiles: photos.map(({ photoId, x, y, width, height, angle }) => ({ photoId, x: x - canvas.width / 2, y: y - canvas.height / 2, width, height, angle, locked: false })) },
      goesOver: goesOver ? { photoId: goesOver, share: 0.4 } : null,
      texts: [...beside.flatMap(({ texts }) => texts).filter((text) => !isFromDesign(text)), ...titleOn(i, placed, design, words, canvas)],
      stickers: [...beside.flatMap(({ stickers }) => stickers).filter((sticker) => !isFromDesign(sticker) && !sticker.fromPreset), ...thingsOn(i, placed, design.id)],
    };
  });
  return { ...withPages(shared, pages, 0), aside: choices.pages ? choices.aside : [putAside(ownOf(choices), 0)] };
}

/** Half of each slide beside the title is free of letters at most. */
const WIDEST_TITLE = 1.46;
const LINE_HEIGHT = 1.25;

function titleOn(slide: number, { title }: PlacedCarousel, { title: look, id: design }: CarouselDesign, words: string, canvas: CanvasSize): readonly CollageText[] {
  if (title?.slide !== slide) return [];
  const { font, color, size, isCapital, backing = { kind: "none" } } = look;
  const written = isCapital ? words.toLocaleUpperCase() : words;
  const free = (title.height * canvas.height) / canvas.width;
  const text = { words: written, font, size, width: WIDEST_TITLE };
  // In one line, or in two when that lets the letters be larger.
  const fitted = [1, 2].map((lines) => {
    const parts = linesOf(written, lines);
    const widest = Math.max(...parts.map((part) => textFit({ ...text, words: part.replaceAll(/\s/g, "\u00a0") } as CollageText).widthForWords));
    return { words: parts.join("\n"), size: Math.min(size, (size * WIDEST_TITLE) / widest, free / LINE_HEIGHT / parts.length) };
  });
  const best = fitted[1]!.size > fitted[0]!.size * 1.1 ? fitted[1]! : fitted[0]!;
  return [{
    id: idFromDesign(design), words: best.words, x: 1, y: title.y, width: textLimits.maxWidth, size: clamp(best.size, textLimits.minSize, textLimits.maxSize), angle: 0,
    font, color, align: "center", backing,
    // With an outline it can be read on everything. Without, it gets another color on a background like its own.
    ...(backing.kind === "none" ? { followsBackground: true, hasUsualColor: true as const } : { followsBackground: false }),
  }];
}

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/** At the space that leaves both halves about equally long. */
function linesOf(words: string, count: number): readonly string[] {
  const spaces = [...words.matchAll(/\s+/g)];
  if (count === 1 || spaces.length === 0) return [words.replaceAll(/\s+/g, " ")];
  const { index } = spaces.reduce((best, space) => (Math.abs(space.index - words.length / 2) < Math.abs(best.index - words.length / 2) ? space : best));
  return [words.slice(0, index), words.slice(index).trim()];
}

const thingsOn = (slide: number, { things }: PlacedCarousel, design: string): readonly CollageSticker[] => things.filter((one) => one.slide === slide).map(({ x, y, thing: { drawing, color, size, angle } }) => ({
  id: idFromDesign(design), drawing, x: clamp(x, 0, 1), y: clamp(y, 0, 1), size, angle, color: color ?? colorOf(stickerDrawings[drawing].color),
}));
