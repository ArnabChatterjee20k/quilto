import { spreadOverPages } from "@quilto/engine";
import { inLookOf, largeInFront, layoutAnew, ownOf, photoIdsOfAllPages, startingChoices, withoutPhotos, withSpacesFor } from "./collage-choices.ts";
import type { CollageChoices, Page } from "./collage-choices.ts";
import { edgesAt } from "./over-cut.ts";
import type { KeptPlaces } from "./kept-collage.ts";

/** More are neither made nor opened. */
export const MOST_PAGES = 100;

const pagesOf = (choices: CollageChoices): readonly Page[] => [...(choices.pages?.before ?? []), ownOf(choices), ...(choices.pages?.after ?? [])];

/** Counted from 0, or -1. */
export const pageWithPhoto = (choices: CollageChoices, photoId: string): number => pagesOf(choices).findIndex(({ photoIds }) => photoIds.includes(photoId));

export const openPageIndex = ({ pages }: CollageChoices): number => pages?.before.length ?? 0;

export const pageCount = ({ pages }: CollageChoices): number => (pages ? pages.before.length + 1 + pages.after.length : 1);

/** The choices for one page, with what it shares. */
export function choicesOfPage(choices: CollageChoices, index: number): CollageChoices {
  const all = pagesOf(choices);
  const alone = index === openPageIndex(choices) ? { ...choices, pages: null } : inLookOf(choices, all[index]!);
  const edges = edgesAt(all, index);
  return {
    ...alone, ...((edges.left || edges.right) && { edges }),
    ...(choices.isBackgroundAcross && all.length > 1 && { pageAmong: { index, count: all.length } }),
  };
}

function withPages(shared: CollageChoices, all: readonly Page[], open: number): CollageChoices {
  return { ...inLookOf(shared, all[open]!), pages: all.length > 1 ? { before: all.slice(0, open), after: all.slice(open + 1) } : null };
}

/** No change for the person, so this is no step to undo. `places` are where the photos of the page that was open are. */
export function withPageOpen(choices: CollageChoices, index: number, places?: KeptPlaces): CollageChoices {
  const all = pagesOf(choices);
  const open = openPageIndex(choices);
  return index === open || !all[index] ? choices : withPages(choices, places ? all.with(open, { ...all[open]!, places }) : all, index);
}

/** Where the photos of a page were when it was last open. */
export const placesOfPage = (choices: CollageChoices, index: number): KeptPlaces | undefined => pagesOf(choices)[index]?.places;

/** An empty one behind the open page, with the same layout. It is open then. `places` are where the photos of the page that was open are. */
export function withPageAdded(choices: CollageChoices, places?: KeptPlaces): CollageChoices {
  if (pageCount(choices) >= MOST_PAGES) return choices;
  const at = openPageIndex(choices) + 1;
  const all = pagesOf(choices);
  const left = all.with(at - 1, { ...all[at - 1]!, ...(places && { places }), goesOver: null });
  return withPages(choices, left.toSpliced(at, 0, pageWith(choices, [])), at);
}

/** A page's place among the others. The open one stays open. A photo that went over to a page that isn't beside it any more is back in its own. */
export function withPageMoved(choices: CollageChoices, from: number, to: number): CollageChoices {
  const all = pagesOf(choices);
  if (from === to || !all[from] || !all[to]) return choices;
  const moved = all.toSpliced(from, 1).toSpliced(to, 0, all[from]);
  const now = moved.map((page, i) => (page.goesOver && moved[i + 1] !== all[all.indexOf(page) + 1] ? { ...page, goesOver: null } : page));
  return withPages(choices, now, moved.indexOf(all[openPageIndex(choices)]!));
}

/** The photos of the page go to the one before it, or after it if it is the first. Its texts and stickers go with the page. */
export function withoutPage(choices: CollageChoices, index: number): CollageChoices {
  const all = pagesOf(choices);
  const gone = all[index];
  if (!gone || all.length === 1) return choices;
  const heir = index === 0 ? 1 : index - 1;
  const left = all.with(heir, withPhotosOf(choicesOfPage(choices, heir), gone, gone.photoIds))
    .map((page, i) => (i === index - 1 ? { ...page, goesOver: null } : page)).toSpliced(index, 1);
  const open = openPageIndex(choices);
  return withPages(choices, left, open > index || (open === index && index > 0) ? open - 1 : open);
}

/** The photo comes last on its new page, with its crop, colors, caption and lock. The open page stays open. */
export function withPhotoOnPage(choices: CollageChoices, photoId: string, index: number): CollageChoices {
  const all = pagesOf(choices);
  const from = pageWithPhoto(choices, photoId);
  if (from < 0 || from === index || !all[index]) return choices;
  const [left, reached] = [withoutPhotos(choicesOfPage(choices, from), new Set([photoId])), withPhotosOf(choicesOfPage(choices, index), all[from]!, [photoId])];
  return withPages(choices, all.with(from, ownOf(left)).with(index, reached), openPageIndex(choices));
}

/**
 * The photos of all pages, spread by the time they were taken, see `spreadOverPages`. All pages get the layout of the open one, without what was
 * placed by hand in Freeform. Texts and stickers stay on their page, or go to the last one if theirs is gone. The first page is open then.
 */
export function spreadByDate(choices: CollageChoices, count: number, takenAt: (photoId: string) => number | undefined): CollageChoices {
  const all = pagesOf(choices);
  const photoIds = photoIdsOfAllPages(choices);
  if (photoIds.length === 0) return choices;
  const own = joined(all);
  const large = all.flatMap((page) => largeInFront(page.photoIds, page.largePhotoIds));
  const spread = spreadOverPages(photoIds.map(takenAt), count).pages.map((places) => places.map((place) => photoIds[place]!));
  const { corners } = withSpacesFor(choices, spread[0]!); // They were for all photos on one page.
  return withPages({ ...choices, corners }, spread.map((ids, i) => {
    const beside = i === spread.length - 1 ? all.slice(i) : all.slice(i, i + 1);
    return { ...filledPage(choices, ids, own, large), texts: beside.flatMap(({ texts }) => texts), stickers: beside.flatMap(({ stickers }) => stickers) };
  }), 0);
}

function filledPage(choices: CollageChoices, ids: readonly string[], own: Belongings, large: readonly string[]): Page {
  const largePhotoIds = ids.filter((id) => large.includes(id));
  const page = pageWith(choices, [...largePhotoIds, ...ids.filter((id) => !largePhotoIds.includes(id))]);
  return { ...page, ...belongingsOf(own, ids), largePhotoIds };
}

/** Somebody has given its photos their places. Swaps don't count, because faces can swap photos too. */
const isPlacedByHand = ({ photoIds, isFreeform, lockedPhotoIds, goesOver }: Page) => photoIds.length > 0 && (isFreeform || lockedPhotoIds.length > 0 || goesOver !== null);

/** How many pages `withPagesFilled` would spread photos over, or 0 when it can't fill the open one, which has to be empty. */
export function pagesToFill(choices: CollageChoices): number {
  const { photoIds, texts, stickers } = choices;
  if (photoIds.length + texts.length + stickers.length > 0) return 0;
  const loose = pagesOf(choices).filter((page) => !isPlacedByHand(page));
  return loose.flatMap(({ photoIds }) => photoIds).length < loose.length ? 0 : loose.length;
}

/** Fills the open page, which is empty: the photos are spread anew by date, but pages that were placed by hand stay as they are. Texts and stickers stay on their page, and the open one stays open. */
export function withPagesFilled(choices: CollageChoices, takenAt: (photoId: string) => number | undefined): CollageChoices {
  if (pagesToFill(choices) === 0) return choices;
  const all = pagesOf(choices);
  const loose = all.filter((page) => !isPlacedByHand(page));
  const photoIds = loose.flatMap((page) => page.photoIds);
  const own = joined(loose);
  const large = loose.flatMap((page) => largeInFront(page.photoIds, page.largePhotoIds));
  const spread = spreadOverPages(photoIds.map(takenAt), loose.length).pages.map((places) => places.map((place) => photoIds[place]!));
  return withPages(choices, all.map((page) => (loose.includes(page) ? { ...filledPage(choices, spread[loose.indexOf(page)]!, own, large), texts: page.texts, stickers: page.stickers } : page)), openPageIndex(choices));
}

/** What goes along with a photo to another page. A swapped place or the shape of a replaced photo only means something on its old one. */
type Belongings = Pick<Page, "crops" | "ownAdjustments" | "captions" | "lockedPhotoIds">;

function joined(pages: readonly Belongings[]): Belongings {
  return {
    crops: Object.assign({}, ...pages.map(({ crops }) => crops)), ownAdjustments: Object.assign({}, ...pages.map(({ ownAdjustments }) => ownAdjustments)),
    captions: Object.assign({}, ...pages.map(({ captions }) => captions)), lockedPhotoIds: pages.flatMap(({ lockedPhotoIds }) => lockedPhotoIds),
  };
}

function belongingsOf({ crops, ownAdjustments, captions, lockedPhotoIds }: Belongings, photoIds: readonly string[]): Belongings {
  const wanted = new Set(photoIds);
  const those = <Value>(entries: Readonly<Record<string, Value>>) => Object.fromEntries(photoIds.flatMap((id) => (Object.hasOwn(entries, id) ? [[id, entries[id]!]] : [])));
  return { crops: those(crops), ownAdjustments: those(ownAdjustments), captions: those(captions), lockedPhotoIds: lockedPhotoIds.filter((id) => wanted.has(id)) };
}

function withPhotosOf(page: CollageChoices, from: Page, photoIds: readonly string[]): Page {
  return { ...ownOf(withSpacesFor(page, [...page.photoIds, ...photoIds])), ...joined([page, { ...from, ...belongingsOf(from, photoIds) }]) };
}

/** The same for other photos. The order in a shape was found for those of the old page, and with photos from the start, so was a number of rows or columns. */
function layoutFor(layout: CollageChoices["layout"], hasPhotos: boolean): CollageChoices["layout"] {
  if (layout.kind === "photomosaic") return startingChoices.layout;
  if (layout.kind === "shape") {
    const { order: _, rowsFor: __, ...shape } = layout;
    return shape;
  }
  const { fit: _, wide: __, ...others } = layout as typeof layout & { readonly fit?: unknown; readonly wide?: unknown }; // The room around the old photos, and which of them were wide.
  if (!hasPhotos) return others as typeof layout;
  return { ...others, ...("columns" in layout && { columns: "auto" }), ...("rows" in layout && { rows: "auto" }) } as typeof layout;
}

/** A new page that looks like the open one. A photomosaic would need its picture, and many photos. */
function pageWith(choices: CollageChoices, photoIds: readonly string[]): Page {
  const { keepLayout, keepsLayoutForFreeform } = choices;
  return ownOf({
    ...withSpacesFor(choices, photoIds), layout: layoutFor(layoutAnew({ ...choices, isFreeform: false }), photoIds.length > 0),
    isFreeform: false, arrangement: null, keepLayout: keepLayout && !keepsLayoutForFreeform, keepsLayoutForFreeform: false,
    lockedPhotoIds: [], largePhotoIds: [], crops: {}, placesTaken: {}, replacedShapes: {}, ownAdjustments: {}, captions: {}, texts: [], stickers: [], goesOver: null, pageId: crypto.randomUUID(),
  });
}

/** The photo goes over to the next page from now on, or no photo does. */
export const withPhotoOver = (choices: CollageChoices, goesOver: CollageChoices["goesOver"]): CollageChoices => ({ ...choices, goesOver });

/** No photo goes over from the page at `index` any more. */
export function withoutPhotoOver(choices: CollageChoices, index: number): CollageChoices {
  const all = pagesOf(choices);
  return withPages(choices, all.with(index, { ...all[index]!, goesOver: null }), openPageIndex(choices));
}
