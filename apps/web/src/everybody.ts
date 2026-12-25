import { outlineOf, placeTiles } from "@quilto/engine";
import type { Arrangement, PhotoCrop } from "@quilto/engine";
import { collageFrom, largeInFront, photomosaicIn, photosInPlaces, withSwaps } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { swapsToShowFaces } from "./cut-faces.ts";
import type { PhotosInPlaces, Swap } from "./cut-faces.ts";
import type { Freeform } from "./freeform.ts";
import type { LayoutPlaces } from "./layout-places.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** Few photos get so many tries on a slow or busy computer too. They take a few milliseconds, and nearly always find what can be found. */
const [LEAST_TRIES, FEW_PHOTOS] = [16, 100];

/** Gives the choices with some photos swapped, so that more of them show everybody. The same choices if no swap helps. Photos that are locked, large or cropped by the person stay. Looks for about so long, 100 ms if not given, but gives few photos a fair chance. */
export type ShowEverybody = (choices: CollageChoices, mostMs?: number) => CollageChoices;

export function createShowEverybody(places: LayoutPlaces, freeform: Freeform, library: PhotoLibrary, cropOf: (photoId: string, chosen: CollageChoices["crops"]) => PhotoCrop | undefined): ShowEverybody {
  function placedIn(choices: CollageChoices, arrangement: Arrangement | undefined): PhotosInPlaces {
    const readable = library.photosOf(choices.photoIds);
    const collage = collageFrom(choices, readable.length);
    const { photoIds: ids, placements, angles } = arrangement ? placeTiles(arrangement, collage.canvas) : places.place(photosInPlaces(readable, choices), choices);
    const byId = new Map(readable.map((photo) => [photo.id, photo]));
    return {
      collage: { ...collage, outline: arrangement ? arrangement.outline ?? "rectangle" : outlineOf(collage) }, ids, placements, angles,
      photos: ids.map((id) => byId.get(id)!), crops: ids.map((id) => cropOf(id, choices.crops)),
    };
  }

  return (choices, mostMs = 100) => {
    if (photomosaicIn(choices)) return choices; // The colors say where its photos go.
    const { photoIds, lockedPhotoIds, largePhotoIds, crops } = choices;
    const staying = new Set([...lockedPhotoIds, ...largeInFront(photoIds, largePhotoIds), ...Object.keys(crops)]);
    const arrangement = choices.isFreeform ? freeform.arrangement : undefined; // It has exactly the photos of now.
    const end = performance.now() + mostMs;
    let triesLeft = photoIds.length <= FEW_PHOTOS ? LEAST_TRIES : 0;
    const after = (swaps: readonly Swap[]) => withSwaps(choices, swaps, arrangement);
    const swaps = swapsToShowFaces(placedIn(choices, arrangement), staying, (swaps) => {
      const next = after(swaps);
      return placedIn(next, arrangement && next.arrangement!);
    }, () => triesLeft-- > 0 || performance.now() < end);
    return swaps.length > 0 ? after(swaps) : choices;
  };
}
