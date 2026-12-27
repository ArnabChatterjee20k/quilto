import type { Collage, Photo, TilePlacements } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { collageFrom, photomosaicIn, photosInPlaces, textsOf, withoutThings } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { examplePhotos } from "./example-photos.ts";
import { facesIn } from "./faces-on-collage.ts";
import { createLayoutPlaces } from "./layout-places.ts";
import { askForLying, lying, needsLying } from "./lying-code.ts";
import type { PhotoLibrary } from "./photo-library.ts";
import { stickerFrame } from "./sticker-drawing.ts";
import { textFrame } from "./text-drawing.ts";
import { loadTextFonts } from "./text-fonts.ts";
import { areaOf } from "./text-place.ts";
import { withTitlesFollowing } from "./title-strip.ts";

/** Draws the photos of the collage once all of them are there, or examples when there are none, with these choices. `side` is the longer one, in CSS pixels. */
export type DrawDesign = (choicesWith: (choices: CollageChoices) => CollageChoices, side: number, isWanted: () => boolean) => Promise<Blob | undefined>;

interface ForDesignPictures {
  choices(): CollageChoices;
  readonly library: PhotoLibrary;
  readonly renderer: Renderer;
  photosWithFaces(choices: CollageChoices): readonly Photo[];
  draw(page: CollageChoices, collage: Collage, tiles: TilePlacements, longerSide: number): Promise<Blob | undefined>;
}

const ASK_FOR_PHOTOS_MS = 200;

/** The small things of a preset where the collage would have them: off photos, faces and words. */
function withThingsBeside(page: CollageChoices, collage: Collage, tiles: TilePlacements, areExamples: boolean, { library, photosWithFaces }: ForDesignPictures): CollageChoices["stickers"] {
  const things = page.stickers.filter(({ fromPreset }) => fromPreset), others = withoutThings(page.stickers);
  if (things.length === 0) return page.stickers;
  const { canvas } = collage, photos = new Map((areExamples ? [] : photosWithFaces(page)).map((photo) => [photo.id, photo]));
  const faces = photomosaicIn(page) ? [] : tiles.photoIds.flatMap((id, index) => {
    const [photo, found] = [photos.get(id), library.facesOf(id)];
    return photo && found ? facesIn({ collage, ...tiles }, photo, index, found) : [];
  });
  const boxes = [...textsOf(page).map((text) => textFrame(text, canvas)), ...others.map((sticker) => stickerFrame(sticker, canvas))];
  const taken = [...faces, ...boxes.map(({ x, y, width, height, angle }) => areaOf(x, y, width, height, angle))];
  return [...others, ...lying()!.placeThings(things, { canvas, ...tiles, taken })];
}

/** The photos of the collage in this design, or drawn ones on the start page. `side` is the longer one, in CSS pixels. Undefined when it can't be drawn. */
export const createDesignPictures = (parts: ForDesignPictures): DrawDesign => async (choicesWith, side, isWanted) => {
  const { library, renderer } = parts;
  // After a reload they come back one after the other.
  while (isWanted() && library.photosOf(parts.choices().photoIds).some(({ id }) => !library.hasThumbnail(id))) await new Promise((resolve) => setTimeout(resolve, ASK_FOR_PHOTOS_MS));
  if (!isWanted()) return undefined;
  const choices = parts.choices(), own = library.photosOf(choices.photoIds);
  const examples = own.length > 0 ? [] : examplePhotos();
  const photos = own.length > 0 ? own : examples;
  try {
    for (const { id, bitmap, width, height } of examples) renderer.setThumbnail(id, bitmap, { width, height });
    const before = { ...choices, photoIds: photos.map(({ id }) => id) }, page = withTitlesFollowing(choicesWith(before), before);
    if (needsLying(page)) await askForLying();
    await loadTextFonts(page.texts).catch(() => {}); // Photos make room for a title by its letters.
    const collage = collageFrom(page, photos.length), placed = createLayoutPlaces().place(photosInPlaces(photos, page), page);
    return await parts.draw({ ...page, stickers: withThingsBeside(page, collage, placed, own.length === 0, parts) }, collage, placed, side * Math.min(devicePixelRatio, 2));
  } finally {
    for (const { id, bitmap } of examples) {
      renderer.removeThumbnail(id);
      bitmap.close();
    }
  }
};
