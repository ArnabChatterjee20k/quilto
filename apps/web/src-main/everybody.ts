import { outlineOf, placeTiles } from "@quilto/engine";
import type { Arrangement, Layout, PhotoCrop } from "@quilto/engine";
import { captionsIn, captionStrips } from "./captions.ts";
import { captionsGoUnder, collageFrom, largeInFront, photomosaicIn, photosInPlaces, withSwaps } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { photosCuttingFaces, swapsToShowFaces } from "./cut-faces.ts";
import type { PhotosInPlaces, Swap } from "./cut-faces.ts";
import type { Freeform } from "./freeform.ts";
import type { LayoutPlaces } from "./layout-places.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** Few photos get so many tries even in less time, on a slow or busy computer, but never more than `USUAL_MS` for them. They nearly always find what can be found. */
const [LEAST_TRIES, FEW_PHOTOS] = [16, 100];
const USUAL_MS = 100;

/** Gives the choices with some photos swapped, so that more of them show everybody. The same choices if no swap helps. Photos that are locked, large or cropped by the person stay. Looks for about so long, `USUAL_MS` if not given, but gives few photos a fair chance. */
export type ShowEverybody = (choices: CollageChoices, mostMs?: number) => CollageChoices;

/** Layouts that can be better, with the ones first that cut off least. */
const otherLayouts: readonly Layout[] = [{ kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 3 }, { kind: "grid", columns: "auto" }];
/** Looking for a better one stops after about this time. */
const MOST_LAYOUTS_MS = 300;

/** What a layout changes so that everybody is shown. */
type LayoutForEverybody = Pick<CollageChoices, "layout" | "photoIds" | "placesTaken" | "largePhotoIds">;

export interface ShowingEverybody {
  readonly showEverybody: ShowEverybody;
  /** Another layout that shows everybody, with swaps if it takes any. None in Freeform, where the person placed the photos. */
  layoutForEverybody(choices: CollageChoices): LayoutForEverybody | undefined;
}

export function createShowEverybody(places: LayoutPlaces, freeform: Freeform, library: PhotoLibrary, cropOf: (photoId: string, chosen: CollageChoices["crops"]) => PhotoCrop | undefined): ShowingEverybody {
  function placedIn(choices: CollageChoices, arrangement: Arrangement | undefined): PhotosInPlaces {
    const readable = library.photosOf(choices.photoIds);
    const collage = collageFrom(choices, readable.length);
    const { photoIds: ids, placements, angles } = arrangement ? placeTiles(arrangement, collage.canvas) : places.place(photosInPlaces(readable, choices), choices);
    const outline = arrangement ? arrangement.outline ?? "rectangle" : outlineOf(collage);
    const hasStrips = outline === "rectangle" && captionsGoUnder(choices) && ids.some((id) => choices.captions[id]);
    // They go along with their photos and take room from them, in a row also from the others.
    const strips = hasStrips && captionStrips({ ...captionsIn(choices, ids), faces: [], collage: { ...collage, outline }, placements, angles });
    const byId = new Map(readable.map((photo) => [photo.id, photo]));
    return {
      collage: { ...collage, outline, ...(strips && { captionStrips: strips }) }, ids, placements, angles,
      photos: ids.map((id) => byId.get(id)!), crops: ids.map((id) => cropOf(id, choices.crops)),
    };
  }

  const showEverybody: ShowEverybody = (choices, mostMs = USUAL_MS) => {
    if (photomosaicIn(choices)) return choices; // The colors say where its photos go.
    const { photoIds, lockedPhotoIds, largePhotoIds, crops } = choices;
    const staying = new Set([...lockedPhotoIds, ...largeInFront(photoIds, largePhotoIds), ...Object.keys(crops)]);
    const arrangement = choices.isFreeform ? freeform.arrangement : undefined; // It has exactly the photos of now.
    const start = performance.now();
    let triesLeft = photoIds.length <= FEW_PHOTOS ? LEAST_TRIES : 0;
    const after = (swaps: readonly Swap[]) => withSwaps(choices, swaps, arrangement);
    const swaps = swapsToShowFaces(placedIn(choices, arrangement), staying, (swaps) => {
      const next = after(swaps);
      return placedIn(next, arrangement && next.arrangement!);
    }, () => performance.now() - start < (triesLeft-- > 0 ? Math.max(mostMs, USUAL_MS) : mostMs));
    return swaps.length > 0 ? after(swaps) : choices;
  };

  return {
    showEverybody,
    layoutForEverybody(choices) {
      if (choices.isFreeform) return undefined;
      const end = performance.now() + MOST_LAYOUTS_MS;
      for (const layout of otherLayouts) {
        if (layout.kind === choices.layout.kind) continue;
        if (performance.now() > end) return undefined;
        const next = showEverybody({ ...choices, layout });
        const { photoIds, placesTaken, largePhotoIds } = next;
        if (photosCuttingFaces(placedIn(next, undefined)).length === 0) return { layout, photoIds, placesTaken, largePhotoIds };
      }
      return undefined;
    },
  };
}
