import { effectOf, matchPhotos, outlineOf, placeTiles, wholeCanvas } from "@quilto/engine";
import type { Collage, FaceBox, Photo, PhotoCrop, PhotoMatch, Thumbnail, TilePlacements } from "@quilto/engine";
import { captionsAsText, captionsIn, captionStrips } from "./captions.ts";
import { captionsGoUnder, collageFrom, frameIn, insideOf, photomosaicIn, photosInPlaces, shapeIn, textsOf } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { createMarksBesideFaces, frameAsText, loadFrame } from "./collage-frame.ts";
import { facesForCaption, facesIn, tileAreaOf } from "./faces-on-collage.ts";
import type { PlacedPhotos } from "./faces-on-collage.ts";
import type { KeptPlaces } from "./kept-collage.ts";
import { createLayoutPlaces } from "./layout-places.ts";
import { createPhotomosaics } from "./photomosaics.ts";
import type { MosaicPhotos } from "./photomosaics.ts";
import { adjustmentsOnPage, cropAtEdge, edgesOf, isJoined, photoIdsOnPage } from "./over-cut.ts";
import type { PhotoToDraw, Picture } from "./picture.ts";
import { wordsOnStickers } from "./sticker-drawing.ts";
import { loadTextFonts } from "./text-fonts.ts";

/** What is known about the photos. */
export interface PhotosOfPages extends MosaicPhotos {
  /** Those that can be shown. */
  photosOf(photoIds: readonly string[]): readonly Photo[];
  facesOf(photoId: string): readonly FaceBox[] | undefined;
  matchOf(photoId: string): PhotoMatch | undefined;
  alikeTo(photoId: string): ReadonlySet<string> | undefined;
}

/** Pictures of pages as if they were open. */
export interface PagePictures {
  /**
   * The page with its originals, as it is when this is called, also when it is awaited later. `places` are where its photos were when it was
   * last open. Without them, or when something else counts since, they are where opening the page would put them.
   */
  prepare(page: CollageChoices, places: KeptPlaces | undefined, backgroundPhoto: PhotoToDraw | undefined): { readonly files: readonly File[]; readonly picture: () => Promise<Picture> };
}

/** What the person chose, and only without that where the faces are. `photo` is for one at an edge of the page, whose cut goes past its faces. */
export function cropIn(page: CollageChoices, photoId: string, faces: readonly FaceBox[] | undefined, photo?: Photo): PhotoCrop | undefined {
  const { left, right } = edgesOf(page);
  const edge = left?.photoId === photoId ? left : right?.photoId === photoId ? right : undefined;
  const crop = (edge ? edge.crop : page.crops[photoId]) ?? (faces?.length ? { zoom: 1, faces, hasRoomBelow: page.hasRoomBelowFaces } : undefined);
  return (edge && photo && cropAtEdge(photo, crop, page, edge, faces ?? [], collageFrom(page, page.photoIds.length).photoStyle)?.crop) ?? crop;
}

export function createPagePictures(known: PhotosOfPages): PagePictures {
  /** For the photomosaics of pages that aren't open. The one on the screen has its own, which only knows the open page. */
  let mosaics: ReturnType<typeof createPhotomosaics> | undefined;
  let mosaicPage: CollageChoices | undefined;
  let onMade = () => {};

  async function placeAsOpen(photos: readonly Photo[], page: CollageChoices, places: KeptPlaces | undefined): Promise<TilePlacements & { readonly outline: NonNullable<Collage["outline"]> }> {
    if (page.isFreeform && page.arrangement) {
      const arrangement = matchPhotos(page.arrangement, photos);
      return { ...placeTiles(arrangement, insideOf(page)), outline: arrangement.outline ?? "rectangle" };
    }
    const outline = outlineOf(collageFrom(page, photos.length));
    if (!photomosaicIn(page)) {
      const layoutPlaces = createLayoutPlaces();
      layoutPlaces.open(page, places);
      return { ...layoutPlaces.place(photos, page), outline };
    }
    mosaics ??= createPhotomosaics(known, (photoId) => cropIn(mosaicPage!, photoId, known.facesOf(photoId)), known.alikeTo, () => onMade());
    mosaicPage = page;
    const layoutPlaces = createLayoutPlaces(mosaics);
    layoutPlaces.open(page, places);
    while (true) {
      const made = new Promise<void>((resolve) => (onMade = resolve));
      if (mosaics.make(photos, page)) break;
      await made;
    }
    return { ...layoutPlaces.place(photos, page), outline };
  }

  return {
    prepare(page, places, backgroundPhoto) {
      const shown = known.photosOf(photoIdsOnPage(page));
      const toDraw = new Map(shown.map(({ id, width, height }) => [id, { file: known.fileOf(id), width, height }]));
      const [matches, faces] = [new Map(shown.map(({ id }) => [id, known.matchOf(id)])), new Map(shown.map(({ id }) => [id, known.facesOf(id) ?? []]))];
      const samples = new Map<string, Thumbnail | undefined>(shown.map(({ id }) => [id, known.pictureOf(id)?.sample]));
      const crops = new Map(shown.map((photo) => [photo.id, cropIn(page, photo.id, faces.get(photo.id), photo)]));
      const cropped = new Map(shown.map((photo) => [photo.id, crops.get(photo.id) ? { ...photo, crop: crops.get(photo.id)! } : photo]));
      return {
        files: [...[...toDraw.values()], ...(backgroundPhoto ? [backgroundPhoto] : [])].map(({ file }) => file),
        async picture() {
          const [texts, frame] = [textsOf(page), frameIn(page)];
          // A title takes as much room as its letters do, and marks are only known once their drawing is there. What can't be loaded is told by the save.
          await Promise.all([loadTextFonts([...texts, ...captionsAsText(captionsIn(page, photoIdsOnPage(page))), ...frameAsText(frame), ...wordsOnStickers(page.stickers)]).catch(() => {}), loadFrame(frame).catch(() => {})]);
          const photos = photosInPlaces(shown, page);
          const { photoIds, placements, angles, tints, outline } = await placeAsOpen(photos, page, places);
          const isMosaic = photomosaicIn(page) !== undefined;
          const captions = captionsIn(isMosaic || shapeIn(page) ? { ...page, captions: {} } : page, photoIds);
          const bare = { ...collageFrom(page, photos.length), outline };
          const hasStrips = outline === "rectangle" && captionsGoUnder(page) && captions.captions.some(Boolean);
          const collage = hasStrips ? { ...bare, captionStrips: captionStrips({ ...captions, faces: [], collage: bare, placements, angles }) } : bare;
          const placed: PlacedPhotos = { collage, placements, angles };
          const besideFaces = createMarksBesideFaces({
            count: isMosaic ? 0 : photoIds.length, tileAt: (index) => tileAreaOf(placed, index),
            facesAt: (index) => facesIn(placed, cropped.get(photoIds[index]!)!, index, faces.get(photoIds[index]!)!), madeFrom: [],
          });
          return {
            collage, isJoined: isJoined(page), frame: frame && besideFaces(frame, wholeCanvas(collage)), light: page.lightAndShadow,
            photos: photoIds.map((id) => toDraw.get(id)!), photoIds, placements, angles, crops: photoIds.map((id) => crops.get(id)), adjustments: photoIds.map((id) => adjustmentsOnPage(page, id)),
            matches: photoIds.map((id) => matches.get(id)), tints,
            effects: photoIds.map((id) => {
              const effect = effectOf(page.adjustments, adjustmentsOnPage(page, id), id);
              return effect && { ...effect, ...(effect.kind === "glow" && { sample: samples.get(id) }) };
            }),
            backgroundPhoto, texts: textsOf(page), stickers: page.stickers, ...captions,
            faces: photoIds.map((id, index) => (captions.captions[index] ? facesForCaption(placed, cropped.get(id)!, index, faces.get(id)!) : undefined)),
          };
        },
      };
    },
  };
}
