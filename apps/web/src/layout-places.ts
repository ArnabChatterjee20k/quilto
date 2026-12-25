import { isSame, placeLayout } from "@quilto/engine";
import type { Photo, TilePlacements, TitleRoom } from "@quilto/engine";
import { canvasOf, collageFrom, drawnLayout, gapFor, noteOpened, titleIn } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { KeptPlaces } from "./kept-collage.ts";

/** Canvas pixels or degrees that nobody sees. Browsers can calculate a little differently. */
const UNSEEN = 0.5;

/** Where the chosen layout has the photos. A collage that was kept under older rules stays as it was until something changes that the layout goes by. */
export interface LayoutPlaces {
  /** The photos as `photosInPlaces` gives them. */
  place(photos: readonly Photo[], choices: CollageChoices): TilePlacements;
  /** Call it with what was kept, before anything of it is placed. */
  open(choices: CollageChoices, places: KeptPlaces | undefined): void;
  /** What to keep with these choices. Nothing in Freeform once a photo was moved by hand, or while a photo can't be shown. */
  toKeep(photos: readonly Photo[], choices: CollageChoices): KeptPlaces | undefined;
}

export function createLayoutPlaces(): LayoutPlaces {
  let opened: { readonly choices: CollageChoices; readonly photoIds: ReadonlySet<string>; readonly places: KeptPlaces; isOlder: boolean } | undefined;

  function openedPlacesOf(photos: readonly Photo[], choices: CollageChoices): KeptPlaces | undefined {
    if (!opened || !isMadeFor(opened.places, photos, choices)) return undefined;
    if (!photos.every(({ id }) => opened!.photoIds.has(id) || Object.hasOwn(choices.replacedShapes, id))) return undefined; // Another collage, after these were removed.
    // If the rules are still the same, a swap can fit the cells to the photos again.
    if (!opened.isOlder && isSame(goneBy(choices), goneBy(opened.choices))) {
      if (isAsPlaced(opened.places, placeLayout(photos, collageFrom(choices, photos.length)))) opened = undefined;
      else opened.isOlder = true;
    }
    return opened?.places;
  }

  return {
    place(photos, choices) {
      const kept = openedPlacesOf(photos, choices);
      if (!kept) return placeLayout(photos, collageFrom(choices, photos.length));
      return {
        photoIds: photos.map(({ id }) => id), placements: Float32Array.from(kept.placements),
        angles: kept.angles ? Float32Array.from(kept.angles) : new Float32Array(photos.length),
      };
    },
    open(choices, places) {
      noteOpened(choices, places?.titleRoom);
      opened = places && { choices, photoIds: new Set(choices.photoIds), places, isOlder: false };
    },
    toKeep(photos, choices) {
      if (photos.length === 0 || (choices.isFreeform && choices.arrangement)) return undefined;
      if (photos.length < choices.photoIds.length) return opened && isSame(goneBy(choices), goneBy(opened.choices)) ? opened.places : undefined;
      const kept = openedPlacesOf(photos, choices);
      if (kept) return kept;
      const { placements, angles } = placeLayout(photos, collageFrom(choices, photos.length));
      const { gap, margin } = choices;
      const titleRoom = titleIn(choices)?.room;
      return {
        canvas: canvasOf(choices.size), layout: drawnLayout(choices), gap, margin, ...(titleRoom && { titleRoom }), shapes: photos.map(shapeOf), placements: Array.from(placements, shortest),
        ...(angles.some((angle) => angle !== 0) && { angles: Array.from(angles, shortest) }),
      };
    },
  };
}

/** What the layout arranges the photo as. */
const shapeOf = ({ width, height, placeShape }: Photo) => placeShape ?? width / height;

const goneBy = (choices: CollageChoices) => {
  const { photoIds, placesTaken, replacedShapes, size, gap, margin } = choices;
  return [photoIds, placesTaken, replacedShapes, drawnLayout(choices), size, gap, margin, titleIn(choices)?.room];
};

function isMadeFor(places: KeptPlaces, photos: readonly Photo[], choices: CollageChoices): boolean {
  const drawnGap = (gap: CollageChoices["gap"]) => gapFor({ ...choices, gap }, photos.length); // The presets' previews have a number for "auto".
  return places.shapes.length === photos.length && drawnGap(places.gap) === drawnGap(choices.gap) && places.margin === choices.margin
    && isSameRoom(places.titleRoom, titleIn(choices)?.room)
    && isSame([places.canvas, places.layout], [canvasOf(choices.size), drawnLayout(choices)])
    && photos.every((photo, i) => shapeOf(photo) === places.shapes[i]);
}

function isSameRoom(one: TitleRoom | undefined, other: TitleRoom | undefined): boolean {
  return one?.side === other?.side && one?.keepsCornersOut === other?.keepsCornersOut && Math.abs((one?.height ?? 0) - (other?.height ?? 0)) < UNSEEN;
}

function isAsPlaced(kept: KeptPlaces, { placements, angles }: TilePlacements): boolean {
  const isNear = (one: number, other: number) => Math.abs(one - other) < UNSEEN;
  return kept.placements.every((length, i) => isNear(length, placements[i]!)) && angles.every((angle, i) => isNear(angle, kept.angles?.[i] ?? 0));
}

/** The same 32-bit number in half the characters. */
const shortest = (length: number) => Number(length.toPrecision(9));
