import { outlineOf, placeTiles } from "@quilto/engine";
import type { PhotoCrop } from "@quilto/engine";
import { collageFrom, largeInFront, photosInPlaces, withSwaps } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { swapsToShowFaces } from "./cut-faces.ts";
import type { PhotosInPlaces, Swap } from "./cut-faces.ts";
import type { Freeform } from "./freeform.ts";
import type { LayoutPlaces } from "./layout-places.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** Gives the choices with some photos swapped, so that more of them show everybody. The same choices if no swap helps. Photos that are locked, large or cropped by the person stay. */
export type ShowEverybody = (choices: CollageChoices) => CollageChoices;

export function createShowEverybody(places: LayoutPlaces, freeform: Freeform, library: PhotoLibrary, cropOf: (photoId: string, chosen: CollageChoices["crops"]) => PhotoCrop | undefined): ShowEverybody {
  function placedIn(choices: CollageChoices): PhotosInPlaces {
    const readable = library.photosOf(choices.photoIds);
    const collage = collageFrom(choices, readable.length);
    const arrangement = choices.isFreeform ? choices.arrangement ?? freeform.arrangement : undefined; // Without one, these are the choices of now.
    const { photoIds: ids, placements, angles } = arrangement ? placeTiles(arrangement, collage.canvas) : places.place(photosInPlaces(readable, choices), choices);
    const byId = new Map(readable.map((photo) => [photo.id, photo]));
    return {
      collage: { ...collage, outline: arrangement ? arrangement.outline ?? "rectangle" : outlineOf(collage) }, ids, placements, angles,
      photos: ids.map((id) => byId.get(id)!), crops: ids.map((id) => cropOf(id, choices.crops)),
    };
  }

  return (choices) => {
    const { photoIds, lockedPhotoIds, largePhotoIds, crops } = choices;
    const staying = new Set([...lockedPhotoIds, ...largeInFront(photoIds, largePhotoIds), ...Object.keys(crops)]);
    const arrangement = choices.isFreeform ? freeform.arrangement : undefined;
    const after = (swaps: readonly Swap[]) => withSwaps(choices, swaps, arrangement);
    const swaps = swapsToShowFaces(placedIn(choices), staying, (swaps) => placedIn(after(swaps)));
    return swaps.length > 0 ? after(swaps) : choices;
  };
}
