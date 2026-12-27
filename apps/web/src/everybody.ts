import { areaForPhotos, isSame, outlineOf, placeTiles } from "@quilto/engine";
import type { Arrangement, FaceBox, Layout, PhotoCrop } from "@quilto/engine";
import { captionsIn, captionStrips } from "./captions.ts";
import { captionsGoUnder, collageFrom, insideOf, largeInFront, photomosaicIn, photosInPlaces, titlesIn, withoutFit, withSwaps } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { inOneGo, peopleCutIn, photosCuttingFaces, showLess, shownFacesIn, swapsToShowFaces } from "./cut-faces.ts";
import type { PhotosInPlaces, Swap } from "./cut-faces.ts";
import type { Freeform } from "./freeform.ts";
import type { LayoutPlaces } from "./layout-places.ts";
import type { PhotoLibrary } from "./photo-library.ts";
import { withWidePlaces } from "./wide-places.ts";

/** Few photos get so many tries even in less time, on a slow or busy computer, but never more than `USUAL_MS` for them. They nearly always find what can be found. */
const [LEAST_TRIES, FEW_PHOTOS] = [16, 100];
const USUAL_MS = 100;
/** Without a fair chance for few photos, no try begins that would probably hold up the page for longer than this. The rest of the 50 ms is for the change itself. */
const MOST_HOLDING_MS = 45;
/** So many photos get at least so long, also when a slow device used up the time before. More of them take that long alone to look at. */
const [LEAST_MS, MANY_PHOTOS] = [25, 300];

/** Gives the choices with some photos swapped, so that more of them show everybody. The same choices if no swap helps. Photos that are locked, large or cropped by the person stay. Looks for about so long, `USUAL_MS` if not given, but gives up to 300 photos a fair chance. */
export type ShowEverybody = (choices: CollageChoices, mostMs?: number) => CollageChoices;

/** Layouts that can be better, with the ones first that cut off least. */
const otherLayouts: readonly Layout[] = [{ kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 3 }, { kind: "grid", columns: "auto" }];
/** Looking for a better layout stops after about so much work. */
const MOST_LAYOUTS_MS = 300;
/** Looking for swaps out of sight stops after about so much work. */
const MOST_SWAPS_MS = 200;
/** Between two parts of about this length, the page is free for something else. */
const PART_MS = 12;

/** The others have places of a fixed form. */
const fittingKinds: ReadonlySet<Layout["kind"]> = new Set(["grid", "justified", "masonry", "mosaic", "feature", "scatter"]);
/** With more photos, their places are small and nearly suit them anyway. */
const MOST_FITTED = 9;
/** What photos can leave of the width or the height of their space, a little less each time. */
const FITS = [0.95, 0.9, 0.85, 0.8];
/** A photo alone looks like a framed picture, also with much more room beside it. */
const FITS_ALONE = [...FITS, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4]; // A title above and a text below leave only a low space.

/** More than there are presets. */
const MOST_FITS = 200;
/** More than there are in so few photos. */
const MOST_PEOPLE = 10_000;

/** What shows more people. */
export interface BetterPlaces {
  /** Also another layout, if other places in the one there is don't help. */
  readonly changed: Pick<CollageChoices, "photoIds" | "placesTaken" | "largePhotoIds"> & Partial<Pick<CollageChoices, "layout" | "arrangement">>;
  /** So many photos still don't show everybody. */
  readonly leftCount: number;
}

/** Whether both have every photo in the same place, with the same part of it, also in another layout. Texts matter only for the room they take. */
export function arePlacedAlike(one: CollageChoices, other: CollageChoices): boolean {
  if (one === other) return true;
  const placed = ({ texts, stickers, background, adjustments, ownAdjustments, matching, patternOnTop, lightAndShadow, presetId, fromLook, isMissingFine, keepLayout, keepBackground, keepsLayoutForFreeform, ...choices }: CollageChoices) => choices;
  return isSame(placed(one), placed(other)) && isSame(titlesIn(one)?.room, titlesIn(other)?.room);
}

export interface ShowingEverybody {
  /** The photos that don't show everybody in them, where this arrangement has them. Captions are left out of it. */
  missingIn(choices: CollageChoices, arrangement: Arrangement): readonly string[];
  readonly showEverybody: ShowEverybody;
  /** Two places for groups in a grid that was just chosen. */
  inWidePlaces(choices: CollageChoices): CollageChoices;
  /** For a layout that is chosen now: with few photos it leaves some room empty, just as much as it takes: first so that nobody is missing, then for whole faces, then for the hair above them. No face ever shows less than without the room. The same layout if that isn't needed, or doesn't help. */
  fitted(choices: CollageChoices): Layout;
  /** The choices with that room worked out again when the canvas has another size than `before`, or titles leave another height for the photos. The same choices if nothing changes. */
  fittedToSpace(choices: CollageChoices, before: CollageChoices): CollageChoices;
  /** The same as `fitted` together with `showEverybody`. With other places those can be other swaps, or none. So when a face shows less after them than it would without the room, there is none. */
  fittedForEverybody(choices: CollageChoices, mostMs?: number): CollageChoices;
  /** Swaps after which more photos show everybody. Only if there are none, another layout, the first that shows everybody or else the one that shows most. None in Freeform, where the person placed the photos. Works in short parts, and gives up once it isn't wanted any more. */
  betterPlaces(choices: CollageChoices, isWanted: () => boolean): Promise<BetterPlaces | undefined>;
}

export function createShowEverybody(places: LayoutPlaces, freeform: Freeform, library: PhotoLibrary, cropOf: (photoId: string, chosen: CollageChoices["crops"]) => PhotoCrop | undefined): ShowingEverybody {
  /** Those that were worked out. The previews ask for each of theirs in every frame, and placing photos anew would undo what `places.prepare` has done so far. */
  const fits = new Map<string, Layout>();
  /** What sizes had when the person went on to another one. A crop by hand doesn't work the room out again, so it can be another than the rules give. */
  const left = new Map<string, Layout>();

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
      photos: ids.map((id) => byId.get(id)!), crops: ids.map((id) => cropOf(id, choices.crops)), facesByHand: ids.map((id) => facesByHand(id, choices)),
    };
  }

  /** In a photo with a crop of the person's own. */
  const facesByHand = (id: string, { crops }: CollageChoices): readonly FaceBox[] | undefined => (crops[id] ? library.facesOf(id) : undefined);

  const facesNow = (choices: CollageChoices) => ({ cropsNow: choices.photoIds.map((id) => cropOf(id, choices.crops)), byHand: choices.photoIds.map((id) => facesByHand(id, choices)) });

  /** All that the room depends on. */
  function spaceOf(choices: CollageChoices, texts: unknown): string {
    const { photoIds, largePhotoIds, captions, captionLook } = choices;
    const { cropsNow, byHand } = facesNow(choices);
    const readable = library.photosOf(photoIds);
    return JSON.stringify([collageFrom(choices, readable.length), largePhotoIds, texts, captions, captionLook, photosInPlaces(readable, choices), cropsNow, byHand]);
  }

  function bestFit(choices: CollageChoices, count: number): Layout {
    const { layout } = choices;
    const lostIn = (placed: PhotosInPlaces) => {
      const { missing, cut, withoutHair } = peopleCutIn(placed);
      return (missing * MOST_PEOPLE + cut) * MOST_PEOPLE + withoutHair; // Any whole face counts more than all hair.
    };
    const before = placedIn(choices, undefined);
    let [best, least] = [layout, lostIn(before)];
    if (least === 0) return layout;
    const shown = shownFacesIn(before);
    const area = areaForPhotos(collageFrom(choices, count));
    for (const part of count === 1 ? FITS_ALONE : FITS) for (const [width, height] of [[part, 1], [1, part]] as const) {
      const next = { ...layout, fit: { photos: count, shape: area.width / area.height, width, height } } as Layout;
      const placed = placedIn({ ...choices, layout: next }, undefined), lost = lostIn(placed);
      // The places can go side by side instead of one above the other, which would take an eye from one person to show the hair of another.
      if (lost < least && !showLess(shownFacesIn(placed), shown)) [best, least] = [next, lost];
      if (least === 0) return best;
    }
    return best;
  }

  function* searchSwaps(choices: CollageChoices, hasTime: () => boolean): Generator<void, CollageChoices> {
    if (photomosaicIn(choices)) return choices; // The colors say where its photos go.
    const { photoIds, lockedPhotoIds, largePhotoIds, crops } = choices;
    const staying = new Set([...lockedPhotoIds, ...largeInFront(photoIds, largePhotoIds), ...Object.keys(crops)]);
    const arrangement = choices.isFreeform ? freeform.arrangement : undefined; // It has exactly the photos of now.
    const after = (swaps: readonly Swap[]) => withSwaps(choices, swaps, arrangement);
    const swaps = yield* swapsToShowFaces(placedIn(choices, arrangement), staying, (swaps) => {
      const next = after(swaps);
      return placedIn(next, arrangement && next.arrangement!);
    }, hasTime);
    return swaps.length > 0 ? after(swaps) : choices;
  }

  /** `workedMs` tells how long it has worked, without the pauses. */
  function* searchPlaces(choices: CollageChoices, workedMs: () => number): Generator<void, BetterPlaces | undefined> {
    const cutIn = (choices: CollageChoices) => photosCuttingFaces(placedIn(choices, choices.isFreeform ? choices.arrangement ?? freeform.arrangement : undefined)).length;
    const swapped = yield* searchSwaps(choices, () => workedMs() < MOST_SWAPS_MS);
    if (swapped !== choices) {
      const { photoIds, placesTaken, largePhotoIds, arrangement, isFreeform } = swapped;
      return { changed: { photoIds, placesTaken, largePhotoIds, ...(isFreeform && { arrangement }) }, leftCount: cutIn(swapped) };
    }
    if (choices.isFreeform) return undefined;
    const [before, startedMs] = [cutIn(choices), workedMs()];
    let best: BetterPlaces | undefined;
    for (const layout of otherLayouts) {
      if (layout.kind === choices.layout.kind) continue;
      yield;
      if (workedMs() - startedMs > MOST_LAYOUTS_MS) return best;
      const end = workedMs() + USUAL_MS;
      const next = yield* searchSwaps({ ...choices, layout }, () => workedMs() < end);
      const { photoIds, placesTaken, largePhotoIds } = next;
      const leftCount = cutIn(next);
      if (leftCount < (best?.leftCount ?? before)) best = { changed: { layout, photoIds, placesTaken, largePhotoIds }, leftCount };
      if (leftCount === 0) return best;
    }
    return best;
  }

  const everybody: ShowingEverybody = {
    fittedForEverybody(choices, mostMs) {
      const layout = everybody.fitted(choices);
      const fitted = everybody.showEverybody({ ...choices, layout }, mostMs);
      if (layout === choices.layout) return fitted;
      const without = everybody.showEverybody(choices, mostMs);
      const shownIn = (choices: CollageChoices) => shownFacesIn(placedIn(choices, undefined));
      return showLess(shownIn(fitted), shownIn(without)) ? without : fitted;
    },
    fitted(choices) {
      const { layout, margin, isFreeform } = choices;
      const count = library.photosOf(choices.photoIds).length;
      // Without a margin, the photos are meant to reach the edges.
      if (isFreeform || margin === 0 || count > MOST_FITTED || !fittingKinds.has(layout.kind) || (layout.kind === "grid" && layout.strips) || (layout.kind === "scatter" && layout.prints)) return layout; // Strips hang from the edge or run into it, and prints are whole anyway.
      const { cropsNow, byHand } = facesNow(choices);
      if (![...byHand, ...cropsNow.map((crop) => crop?.faces)].some((faces) => faces?.length)) return layout;
      const key = spaceOf(choices, choices.texts);
      const known = fits.get(key);
      if (known) return known;
      const best = bestFit(choices, count);
      if (fits.size >= MOST_FITS) fits.clear();
      fits.set(key, best);
      return best;
    },
    inWidePlaces: (choices) => withWidePlaces(choices, library.photosOf(choices.photoIds), (tried) => placedIn(tried, undefined)),
    fittedToSpace(choices, before) {
      const { layout, texts, margin, size, isFreeform } = choices;
      if ((texts === before.texts && size === before.size) || isFreeform || layout !== before.layout || margin !== before.margin) return choices;
      if (isSame([insideOf(choices), titlesIn(choices)?.room], [insideOf(before), titlesIn(before)?.room])) return choices;
      const inSize = (one: CollageChoices) => spaceOf({ ...one, layout: withoutFit(one.layout) }, titlesIn(one)?.room);
      if (size !== before.size) {
        if (left.size >= MOST_FITS) left.clear();
        left.set(inSize(before), before.layout);
      }
      const next = (size !== before.size && left.get(inSize(choices))) || everybody.fitted({ ...choices, layout: withoutFit(layout) });
      return isSame(next, layout) ? choices : { ...choices, layout: next };
    },
    missingIn(choices, arrangement) {
      const placed = placedIn({ ...choices, captions: {} }, arrangement);
      return photosCuttingFaces(placed).map((index) => placed.ids[index]!);
    },
    showEverybody(choices, mostMs = USUAL_MS) {
      if (choices.photoIds.length <= MANY_PHOTOS) mostMs = Math.max(mostMs, LEAST_MS);
      if (mostMs <= 0) return choices; // Finding the faces that are cut takes long too, and nothing could be done about them.
      const start = performance.now();
      let triesLeft = choices.photoIds.length <= FEW_PHOTOS ? LEAST_TRIES : 0;
      let [lastAt, longestMs] = [start, 0];
      return inOneGo(searchSwaps(choices, () => {
        const now = performance.now();
        longestMs = Math.max(longestMs, now - lastAt);
        lastAt = now;
        const took = now - start;
        if (triesLeft-- > 0) return took < Math.max(mostMs, USUAL_MS);
        return took < mostMs && took + longestMs < Math.max(mostMs, MOST_HOLDING_MS);
      }));
    },
    async betterPlaces(choices, isWanted) {
      let [before, startedAt] = [0, performance.now()];
      const search = searchPlaces(choices, () => before + performance.now() - startedAt);
      while (true) {
        const step = search.next();
        if (step.done) return step.value;
        if (performance.now() - startedAt < PART_MS) continue;
        before += performance.now() - startedAt;
        await new Promise((resolve) => setTimeout(resolve));
        if (!isWanted()) return undefined;
        startedAt = performance.now();
      }
    },
  };
  return everybody;
}
