import { spreadOverPages } from "@quilto/engine";
import { largeInFront, startingChoices, withoutPhotos, withSpacesFor } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";

/** What each page has for itself. All pages share the rest: canvas size, background, frame, shadow, corners, filter and the look of captions. */
const OWN = [
  "photoIds", "lockedPhotoIds", "crops", "placesTaken", "replacedShapes", "largePhotoIds", "ownAdjustments", "captions",
  "layout", "isFreeform", "arrangement", "keepLayout", "keepsLayoutForFreeform", "gap", "margin", "spacesFrom", "texts", "stickers",
] as const satisfies readonly (keyof CollageChoices)[];

export interface Page extends Pick<CollageChoices, (typeof OWN)[number]> {
  /** The look that its spaces can go back to. What shadow and frame go back to is the same for all pages. */
  readonly usualSpaces: string;
}

/** The pages around the open one, which is in the choices themselves. So everything that works on a collage works on the open page. */
export interface Pages {
  readonly before: readonly Page[];
  readonly after: readonly Page[];
}

/** `pages` is null with a single page. */
export type PagedChoices = CollageChoices & { readonly pages: Pages | null };

const ownOf = (choices: CollageChoices): Page => ({ ...(Object.fromEntries(OWN.map((key) => [key, choices[key]])) as unknown as Page), usualSpaces: choices.usuals.spaces });

const pagesOf = ({ pages, ...open }: PagedChoices): readonly Page[] => (pages ? [...pages.before, ownOf(open), ...pages.after] : [ownOf(open)]);

export const openPageIndex = ({ pages }: PagedChoices): number => pages?.before.length ?? 0;

export const pageCount = ({ pages }: PagedChoices): number => (pages ? pages.before.length + 1 + pages.after.length : 1);

/** Of all pages. Whoever keeps, copies or cleans up photos has to ask for these and not for `photoIds`, or those of the other pages get lost. */
export function photoIdsOfAllPages({ pages, photoIds }: PagedChoices): readonly string[] {
  return pages ? [...pages.before.flatMap((page) => page.photoIds), ...photoIds, ...pages.after.flatMap((page) => page.photoIds)] : photoIds;
}

/** The choices for one page, with what it shares. */
export function choicesOfPage(choices: PagedChoices, index: number): CollageChoices {
  const { pages: _, ...open } = choices;
  return index === openPageIndex(choices) ? open : inLookOf(open, pagesOf(choices)[index]!);
}

const inLookOf = (shared: CollageChoices, { usualSpaces, ...page }: Page): CollageChoices => ({ ...shared, ...page, usuals: { spaces: usualSpaces, style: shared.usuals.style } });

function withPages({ pages: _, ...shared }: PagedChoices, all: readonly Page[], open: number): PagedChoices {
  return { ...inLookOf(shared, all[open]!), pages: all.length > 1 ? { before: all.slice(0, open), after: all.slice(open + 1) } : null };
}

/** No change for the person, so this is no step to undo. */
export function withPageOpen(choices: PagedChoices, index: number): PagedChoices {
  return index === openPageIndex(choices) || !pagesOf(choices)[index] ? choices : withPages(choices, pagesOf(choices), index);
}

/** An empty one behind the open page, with the same layout. It is open then. */
export function withPageAdded(choices: PagedChoices): PagedChoices {
  const at = openPageIndex(choices) + 1;
  return withPages(choices, pagesOf(choices).toSpliced(at, 0, pageWith(choices, [])), at);
}

/** A page's place among the others. The open one stays open. */
export function withPageMoved(choices: PagedChoices, from: number, to: number): PagedChoices {
  const all = pagesOf(choices);
  if (from === to || !all[from] || !all[to]) return choices;
  const moved = all.toSpliced(from, 1).toSpliced(to, 0, all[from]);
  return withPages(choices, moved, moved.indexOf(all[openPageIndex(choices)]!));
}

/** The photos of the page go to the one before it, or after it if it is the first. Its texts and stickers go with the page. */
export function withoutPage(choices: PagedChoices, index: number): PagedChoices {
  const all = pagesOf(choices);
  const gone = all[index];
  if (!gone || all.length === 1) return choices;
  const heir = index === 0 ? 1 : index - 1;
  const left = all.with(heir, withPhotosOf(choicesOfPage(choices, heir), gone, gone.photoIds)).toSpliced(index, 1);
  const open = openPageIndex(choices);
  return withPages(choices, left, open > index || (open === index && index > 0) ? open - 1 : open);
}

/** The photo comes last on its new page, with its crop, colors, caption and lock. The open page stays open. */
export function withPhotoOnPage(choices: PagedChoices, photoId: string, index: number): PagedChoices {
  const all = pagesOf(choices);
  const from = all.findIndex(({ photoIds }) => photoIds.includes(photoId));
  if (from < 0 || from === index || !all[index]) return choices;
  const [left, reached] = [withoutPhotos(choicesOfPage(choices, from), new Set([photoId])), withPhotosOf(choicesOfPage(choices, index), all[from]!, [photoId])];
  return withPages(choices, all.with(from, ownOf(left)).with(index, reached), openPageIndex(choices));
}

/**
 * The photos of all pages, spread by the time they were taken, see `spreadOverPages`. All pages get the layout of the open one, without what was
 * placed by hand in Freeform. Texts and stickers stay on their page, or go to the last one if theirs is gone. The first page is open then.
 */
export function spreadByDate(choices: PagedChoices, count: number, takenAt: (photoId: string) => number | undefined): PagedChoices {
  const all = pagesOf(choices);
  const photoIds = photoIdsOfAllPages(choices);
  if (photoIds.length === 0) return choices;
  const own = joined(all);
  const large = all.flatMap((page) => largeInFront(page.photoIds, page.largePhotoIds));
  const spread = spreadOverPages(photoIds.map(takenAt), count).pages.map((places) => places.map((place) => photoIds[place]!));
  const { corners } = withSpacesFor(choices, spread[0]!); // They were for all photos on one page.
  return withPages({ ...choices, corners }, spread.map((ids, i) => {
    const largePhotoIds = ids.filter((id) => large.includes(id));
    const page = pageWith(choices, [...largePhotoIds, ...ids.filter((id) => !largePhotoIds.includes(id))]);
    const beside = i === spread.length - 1 ? all.slice(i) : all.slice(i, i + 1);
    return { ...page, ...belongingsOf(own, ids), largePhotoIds, texts: beside.flatMap(({ texts }) => texts), stickers: beside.flatMap(({ stickers }) => stickers) };
  }), 0);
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

/** A new page that looks like the open one. A photomosaic would need its picture, and many photos. */
function pageWith(choices: PagedChoices, photoIds: readonly string[]): Page {
  const { layout, keepLayout, keepsLayoutForFreeform } = choices;
  return ownOf({
    ...withSpacesFor(choices, photoIds), layout: layout.kind === "photomosaic" ? startingChoices.layout : layout,
    isFreeform: false, arrangement: null, keepLayout: keepLayout && !keepsLayoutForFreeform, keepsLayoutForFreeform: false,
    lockedPhotoIds: [], largePhotoIds: [], crops: {}, placesTaken: {}, replacedShapes: {}, ownAdjustments: {}, captions: {}, texts: [], stickers: [],
  });
}
