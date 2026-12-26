import { isSame, placeLayoutInSteps, placeRoughly } from "@quilto/engine";
import type { Collage, Photo, TilePlacements, TitleRoom, TitleStrip } from "@quilto/engine";
import { insideOf, collageFrom, drawnLayout, gapFor, noteOpened, photomosaicIn, titlesIn } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { edgesOf, placedWithEdges, sideRoomOf, withoutEdges } from "./over-cut.ts";
import type { KeptPlaces } from "./kept-collage.ts";
import type { Photomosaics } from "./photomosaics.ts";

/** Canvas pixels or degrees that nobody sees. Browsers can calculate a little differently. */
const UNSEEN = 0.5;

/** Shuffle asks for the same places up to six times: to see what changes, to look for alike photos and for faces, to keep them and to draw them. */
const MOST_REMEMBERED = 6;

/** How long one call of `prepare` works. A frame has more to do than this. */
const PREPARE_FOR_MS = 8;

/** Where the chosen layout has the photos. A collage that was kept under older rules stays as it was until something changes that the layout goes by. */
export interface LayoutPlaces {
  /** The photos as `photosInPlaces` gives them. */
  place(photos: readonly Photo[], choices: CollageChoices): TilePlacements;
  /** Nearly the same places, for a slider that moves on before the exact ones of a shape are found. Undefined when `place` gives those quickly. */
  placeRoughly(photos: readonly Photo[], choices: CollageChoices): TilePlacements | undefined;
  /** Works a little on the same places, and says whether `place` gives them at once now. Otherwise call it again in the next frame, so that the page doesn't stop. */
  prepare(photos: readonly Photo[], choices: CollageChoices): boolean;
  /** Call it with what was kept, before anything of it is placed. */
  open(choices: CollageChoices, places: KeptPlaces | undefined): void;
  /** What to keep with these choices. Nothing in Freeform once a photo was moved by hand, or while a photo can't be shown. */
  toKeep(photos: readonly Photo[], choices: CollageChoices): KeptPlaces | undefined;
}

/** Without `mosaics`, a photomosaic only has its photos in their order. */
export function createLayoutPlaces(mosaics?: Pick<Photomosaics, "place" | "open" | "toKeep">): LayoutPlaces {
  let opened: { readonly choices: CollageChoices; readonly photoIds: ReadonlySet<string>; readonly places: KeptPlaces; isOlder?: boolean } | undefined;

  /** The last ones, the newest first. */
  const remembered: { readonly photos: readonly Photo[]; readonly collage: Collage; readonly tiles: TilePlacements }[] = [];

  /** The one that `prepare` works on. */
  let underway: { readonly photos: readonly Photo[]; readonly collage: Collage; readonly steps: Iterator<undefined, TilePlacements> } | undefined;

  /** Undefined when it isn't done within the time. */
  function calculated(photos: readonly Photo[], choices: CollageChoices, forMs = Infinity): (typeof remembered)[number] | undefined {
    const collage = collageFrom(choices, photos.length);
    const isIt = (one: Pick<(typeof remembered)[number], "photos" | "collage">) => isSamePhotos(one.photos, photos) && isSame(one.collage, collage);
    let one = remembered.find(isIt);
    if (one) remembered.splice(remembered.indexOf(one), 1);
    else {
      if (!underway || !isIt(underway)) underway = { photos, collage, steps: placeLayoutInSteps(photos, collage) };
      const until = performance.now() + forMs;
      let step = underway.steps.next();
      while (!step.done && performance.now() < until) step = underway.steps.next();
      if (!step.done) return undefined;
      underway = undefined;
      one = { photos, collage, tiles: step.value };
    }
    remembered.unshift(one);
    remembered.length = Math.min(remembered.length, MOST_REMEMBERED);
    return one;
  }

  function isRemembered(photos: readonly Photo[], choices: CollageChoices): boolean {
    const collage = collageFrom(choices, photos.length);
    return remembered.some((one) => isSamePhotos(one.photos, photos) && isSame(one.collage, collage));
  }

  function placed(photos: readonly Photo[], choices: CollageChoices): TilePlacements {
    const one = calculated(photos, choices)!;
    return { photoIds: one.tiles.photoIds, placements: one.tiles.placements.slice(), angles: one.tiles.angles.slice() };
  }

  function openedPlacesOf(photos: readonly Photo[], choices: CollageChoices): KeptPlaces | undefined {
    if (!opened || !isMadeFor(opened.places, photos, choices)) return undefined;
    if (!photos.every(({ id }) => opened!.photoIds.has(id) || Object.hasOwn(choices.replacedShapes, id))) return undefined; // Another collage, after these were removed.
    if (isSame(goneBy(choices), goneBy(opened.choices))) {
      opened.isOlder ??= !isAsPlaced(opened.places, placed(photos, choices));
      return opened.places;
    }
    // If the rules are still the same, a swap can fit the cells to the photos again.
    return opened.isOlder === false ? undefined : opened.places;
  }

  function placeOthers(photos: readonly Photo[], choices: CollageChoices): TilePlacements {
    const mosaic = photomosaicIn(choices) && photos.length > 0 ? mosaics?.place(photos, choices) : undefined;
    if (mosaic) return mosaic;
    const kept = openedPlacesOf(photos, choices);
    if (!kept) return placed(photos, choices);
    return {
      photoIds: photos.map(({ id }) => id), placements: Float32Array.from(kept.placements),
      angles: kept.angles ? Float32Array.from(kept.angles) : new Float32Array(photos.length),
    };
  }

  const arePlaced = (photos: readonly Photo[], choices: CollageChoices) => photomosaicIn(choices) !== undefined || openedPlacesOf(photos, choices) !== undefined || calculated(photos, choices, PREPARE_FOR_MS) !== undefined;

  return {
    place: (photos, choices) => placedWithEdges(photos, choices, (others) => placeOthers(others, choices)),
    placeRoughly: (photos, choices) => (withoutEdges(photos, choices) !== photos || openedPlacesOf(photos, choices) || isRemembered(photos, choices) ? undefined : placeRoughly(photos, collageFrom(choices, photos.length))),
    prepare: (all, choices) => arePlaced(withoutEdges(all, choices), choices),
    open(choices, places) {
      noteOpened(choices, places?.titleRoom);
      if (places?.mosaic) mosaics?.open(choices, places.mosaic);
      opened = places && !places.mosaic ? { choices, photoIds: new Set(choices.photoIds), places } : undefined;
    },
    toKeep(all, choices) {
      const photos = withoutEdges(all, choices);
      const count = choices.photoIds.length - (edgesOf(choices).right ? 1 : 0);
      if (photos.length === 0 || (choices.isFreeform && choices.arrangement)) return undefined;
      const common = () => {
        const titleRoom = titlesIn(choices)?.room;
        return { canvas: insideOf(choices), layout: drawnLayout(choices), gap: choices.gap, margin: choices.margin, ...(titleRoom && { titleRoom }), ...sideRoomOf(choices) };
      };
      if (photomosaicIn(choices)) {
        const mosaic = photos.length < count ? undefined : mosaics?.toKeep(photos, choices);
        return mosaic && { ...common(), shapes: [], placements: [], mosaic };
      }
      if (photos.length < count) return opened && isSame(goneBy(choices), goneBy(opened.choices)) ? opened.places : undefined;
      const kept = openedPlacesOf(photos, choices);
      if (kept) return kept;
      const { placements, angles } = placed(photos, choices);
      return {
        ...common(), shapes: photos.map(shapeOf), placements: Array.from(placements, shortest),
        ...(angles.some((angle) => angle !== 0) && { angles: Array.from(angles, shortest) }),
      };
    },
  };
}

/** What the layout arranges the photo as. */
const shapeOf = ({ width, height, placeShape }: Photo) => placeShape ?? width / height;

const isSamePhotos = (some: readonly Photo[], others: readonly Photo[]) => some.length === others.length
  && some.every((photo, i) => photo === others[i] || (photo.id === others[i]!.id && photo.width === others[i]!.width && photo.height === others[i]!.height && photo.placeShape === others[i]!.placeShape));

const goneBy = (choices: CollageChoices) => {
  const { photoIds, placesTaken, replacedShapes, size, collageFrame, gap, margin } = choices;
  return [photoIds, placesTaken, replacedShapes, drawnLayout(choices), size, collageFrame, insideOf(choices), gap, margin, titlesIn(choices)?.room, sideRoomOf(choices)];
};

function isMadeFor(places: KeptPlaces, photos: readonly Photo[], choices: CollageChoices): boolean {
  const drawnGap = (gap: CollageChoices["gap"]) => gapFor({ ...choices, gap }, photos.length); // The presets' previews have a number for "auto".
  return places.shapes.length === photos.length && drawnGap(places.gap) === drawnGap(choices.gap) && places.margin === choices.margin
    && isSameRoom(places.titleRoom, titlesIn(choices)?.room) && isSame(places.sideRoom, sideRoomOf(choices).sideRoom)
    && isSame([places.canvas, places.layout], [insideOf(choices), drawnLayout(choices)])
    && photos.every((photo, i) => shapeOf(photo) === places.shapes[i]);
}

function isSameRoom(one: TitleRoom | undefined, other: TitleRoom | undefined): boolean {
  return one?.side === other?.side && isSameStrip(one, other) && isSameStrip(one?.other, other?.other);
}

function isSameStrip(one: TitleStrip | undefined, other: TitleStrip | undefined): boolean {
  return one?.keepsCornersOut === other?.keepsCornersOut && Math.abs((one?.height ?? 0) - (other?.height ?? 0)) < UNSEEN;
}

function isAsPlaced(kept: KeptPlaces, { placements, angles }: TilePlacements): boolean {
  const isNear = (one: number, other: number) => Math.abs(one - other) < UNSEEN;
  return kept.placements.every((length, i) => isNear(length, placements[i]!)) && angles.every((angle, i) => isNear(angle, kept.angles?.[i] ?? 0));
}

/** The same 32-bit number in half the characters. */
const shortest = (length: number) => Number(length.toPrecision(9));
