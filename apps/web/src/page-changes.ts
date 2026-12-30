import { spreadOverPages } from "@quilto/engine";
import { hasSameLook, inLookOf, largeInFront, layoutAnew, ownOf, photoIdsOfAllPages, startingChoices, withoutPhotos, withSpacesFor } from "./collage-choices.ts";
import type { CollageChoices, Page } from "./collage-choices.ts";
import type { KeptPlaces } from "./kept-collage.ts";
import { withPhotoInside } from "./page-edges.ts";
import { choicesOfPage, MOST_PAGES, openPageIndex, pageCount, pagesOf, pageWithPhoto, withPageOpen, withPages } from "./pages.ts";

/** What a carousel's design brought has an id with this in front, so that the next one takes it away again. */
export const FROM_DESIGN = "carousel-";
/** A thing that a carousel design brings, with the design's own id in it. */
export const idFromDesign = (design: string) => `${FROM_DESIGN}${design}-${crypto.randomUUID()}`;
/** Of which design it is. Undefined for all others, and for those from before the design was in it. */
export const designOfThing = ({ id }: { readonly id: string }) => /^carousel-([a-z-]+)-[0-9a-f]{8}-[0-9a-f-]{27}$/.exec(id)?.[1];
export const isFromDesign = ({ id }: { readonly id: string }) => id.startsWith(FROM_DESIGN);

/** Of its width, what a title over two pages gets on one. */
const TITLE_ALONE = 0.6;

/** What went on on the page after it is all on this one again. */
const endingHere = (page: Page): Page => ({
  ...page, ...(page.goesOver && withPhotoInside(page, page.goesOver.photoId)), goesOver: null,
  texts: page.texts.map((text) => (isFromDesign(text) && text.x > 0.99 ? { ...text, x: 0.5, width: 0.95, size: text.size * TITLE_ALONE } : text)),
});

/** `now` with what went over to a page that isn't the next one any more back on its own. */
function withNeighbors(before: readonly Page[], now: readonly Page[]): readonly Page[] {
  const nextIn = (pages: readonly Page[], id: string) => pages[pages.findIndex(({ pageId }) => pageId === id) + 1]?.pageId;
  return now.map((page, i) => (now[i + 1]?.pageId === nextIn(before, page.pageId) ? page : endingHere(page)));
}

type TakenAt = (photoId: string) => number | undefined;

/** An empty one behind the open page, with the same layout. It is open then. `places` are where the photos of the page that was open are. */
export function withPageAdded(choices: CollageChoices, places?: KeptPlaces): CollageChoices {
  if (pageCount(choices) >= MOST_PAGES) return choices;
  const at = openPageIndex(choices) + 1;
  const all = pagesOf(choices);
  const left = all.with(at - 1, { ...all[at - 1]!, ...(places && { places }) });
  return withPages(choices, withNeighbors(all, left.toSpliced(at, 0, pageWith(choices, []))), at);
}

/** A page's place among the others. The open one stays open. A photo that went over to a page that isn't beside it any more is back in its own. */
export function withPageMoved(choices: CollageChoices, from: number, to: number): CollageChoices {
  const all = pagesOf(choices);
  if (from === to || !all[from] || !all[to]) return choices;
  const moved = all.toSpliced(from, 1).toSpliced(to, 0, all[from]);
  return withPages(choices, withNeighbors(all, moved), moved.indexOf(all[openPageIndex(choices)]!));
}

/** The photos of the page are shared out to the pages beside it, by date, or go to the only one. Its texts and stickers go with the page. */
export function withoutPage(choices: CollageChoices, index: number, takenAt: TakenAt = () => undefined): CollageChoices {
  const all = pagesOf(choices);
  const gone = all[index];
  if (!gone || all.length === 1) return choices;
  const [earlier, later] = all[index - 1] && all[index + 1] ? halvesOf(gone.photoIds, takenAt) : all[index - 1] ? [gone.photoIds, []] : [[], gone.photoIds];
  const left = all.map((page, i) => {
    const comes = i === index - 1 ? earlier : i === index + 1 ? later : [];
    return comes.length > 0 ? withPhotosOf(choicesOfPage(choices, i), gone, comes) : page;
  }).toSpliced(index, 1);
  const open = openPageIndex(choices);
  return withPages(choices, withNeighbors(all, left), open > index || (open === index && index > 0) ? open - 1 : open);
}

/** The photo comes last on its new page, with its crop, colors, caption and lock. The open page stays open. */
export function withPhotoOnPage(choices: CollageChoices, photoId: string, index: number): CollageChoices {
  const all = pagesOf(choices);
  const from = pageWithPhoto(choices, photoId);
  if (from < 0 || from === index || !all[index]) return choices;
  const [left, reached] = [withoutPhotos(choicesOfPage(choices, from), new Set([photoId])), withPhotosOf(choicesOfPage(choices, index), all[from]!, [photoId])];
  return withPages(choices, all.with(from, ownOf(left)).with(index, reached), openPageIndex(choices));
}

const spreadIds = (photoIds: readonly string[], count: number, takenAt: TakenAt) => spreadOverPages(photoIds.map(takenAt), count).pages.map((places) => places.map((place) => photoIds[place]!));

/** By date. A single photo is the first half. */
const halvesOf = (photoIds: readonly string[], takenAt: TakenAt): readonly [readonly string[], readonly string[]] => {
  const [earlier = [], later = []] = spreadIds(photoIds, 2, takenAt);
  return [earlier, later];
};

/**
 * The photos of all pages, spread by the time they were taken, see `spreadOverPages`. All pages get the layout of the open one, without what was
 * placed by hand in Freeform. Texts and stickers stay on their page, or go to the last one if theirs is gone. The first page is open then.
 */
export function spreadByDate(choices: CollageChoices, count: number, takenAt: TakenAt): CollageChoices {
  const all = pagesOf(choices);
  const photoIds = photoIdsOfAllPages(choices);
  if (photoIds.length === 0) return choices;
  const own = joined(all);
  const large = all.flatMap((page) => largeInFront(page.photoIds, page.largePhotoIds));
  const spread = spreadIds(photoIds, count, takenAt);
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
export function withPagesFilled(choices: CollageChoices, takenAt: TakenAt): CollageChoices {
  if (pagesToFill(choices) === 0) return choices;
  const all = pagesOf(choices);
  const loose = all.filter((page) => !isPlacedByHand(page));
  const photoIds = loose.flatMap((page) => page.photoIds);
  const own = joined(loose);
  const large = loose.flatMap((page) => largeInFront(page.photoIds, page.largePhotoIds));
  const spread = spreadIds(photoIds, loose.length, takenAt);
  return withPages(choices, all.map((page) => (loose.includes(page) ? { ...filledPage(choices, spread[loose.indexOf(page)]!, own, large), texts: page.texts, stickers: page.stickers } : page)), openPageIndex(choices));
}

const layoutAlone = (page: Page, choices: CollageChoices): CollageChoices => ({ ...inLookOf(choices, page), gap: 0, margin: 0 });

/** Somebody gave a page its own layout, words or stickers, or a photo another page than it has by date. */
export function arePagesArranged(choices: CollageChoices, takenAt: TakenAt): boolean {
  const all = pagesOf(choices);
  if (all.some((page) => isPlacedByHand(page) || page.photoIds.length === 0 || page.texts.length > 0 || page.stickers.some(({ fromPreset }) => !fromPreset))) return true;
  if (all.some((page) => !hasSameLook(layoutAlone(page, choices), layoutAlone(all[0]!, choices)))) return true;
  const byDate = spreadIds(all.flatMap(({ photoIds }) => photoIds), all.length, takenAt);
  return all.some(({ photoIds }, i) => byDate[i]?.length !== photoIds.length || new Set([...byDate[i], ...photoIds]).size > photoIds.length);
}

export const canHaveMorePages = (choices: CollageChoices): boolean => pageCount(choices) < MOST_PAGES && pagesOf(choices).some(({ photoIds }) => photoIds.length > 1);

/** By one page. All photos are spread anew, or, when somebody arranged the pages, only the fullest one is halved. No page is empty, and the same place is open. */
export function withPageMore(choices: CollageChoices, takenAt: TakenAt): CollageChoices {
  if (!canHaveMorePages(choices)) return choices;
  const all = pagesOf(choices);
  const open = openPageIndex(choices);
  if (!arePagesArranged(choices, takenAt)) return withPageOpen(spreadByDate(choices, all.length + 1, takenAt), open);
  const most = Math.max(...all.map(({ photoIds }) => photoIds.length));
  const index = all.findIndex(({ photoIds }) => photoIds.length === most);
  const fullest = all[index]!;
  const [, later] = halvesOf(fullest.photoIds, takenAt);
  const page = choicesOfPage(choices, index);
  const halved = ownOf(withoutPhotos(page, new Set(later)));
  return withPages(choices, withNeighbors(all, all.toSpliced(index, 1, halved, filledPage(page, later, fullest, largeInFront(fullest.photoIds, fullest.largePhotoIds)))), open > index ? open + 1 : open);
}

/** The other way around. When somebody arranged the pages, everything on the last one goes to the one before it. */
export function withPageLess(choices: CollageChoices, takenAt: TakenAt): CollageChoices {
  const all = pagesOf(choices);
  if (all.length < 3) return choices; // One page is what the switch is for.
  const open = Math.min(openPageIndex(choices), all.length - 2);
  if (!arePagesArranged(choices, takenAt)) return withPageOpen(spreadByDate(choices, all.length - 1, takenAt), open);
  const [heir, last] = all.slice(-2) as [Page, Page];
  const both = last.photoIds.length > 0 ? withPhotosOf(choicesOfPage(choices, all.length - 2), last, last.photoIds) : heir;
  return withPages(choices, withNeighbors(all, [...all.slice(0, -2), { ...both, texts: [...heir.texts, ...last.texts], stickers: [...heir.stickers, ...last.stickers] }]), open);
}

const isOwn = (thing: { readonly id: string }) => !isFromDesign(thing);

/** What stays with a page that is put aside. The rest is in what shows, so that nothing of it is there twice or comes back after it was taken away. A carousel's title and stickers are only on its pages. */
export const putAside = (page: Page, i: number): Page => ({ ...page, crops: {}, ownAdjustments: {}, captions: {}, ...(i === 0 && { texts: page.texts.filter(isFromDesign), stickers: page.stickers.filter(isFromDesign) }) });

/** The same page with these photos, whichever came or went since. */
function withPhotosNow(choices: CollageChoices, page: Page, photoIds: readonly string[], own: Belongings): Page {
  const [now, before] = [new Set(photoIds), new Set(page.photoIds)];
  const gone = page.photoIds.filter((id) => !now.has(id));
  const come = photoIds.filter((id) => !before.has(id));
  const left = gone.length > 0 ? ownOf(withoutPhotos(inLookOf(choices, page), new Set(gone))) : page;
  const { lockedPhotoIds: _, ...looks } = belongingsOf(own, photoIds);
  return { ...(come.length > 0 ? ownOf(withSpacesFor(inLookOf(choices, left), [...left.photoIds, ...come])) : left), ...looks };
}

/** All photos on one page, with the texts and stickers of the first one. It is as it was when there was only one last, and the others wait. */
export function withOnePage(choices: CollageChoices, places?: KeptPlaces): CollageChoices {
  if (!choices.pages) return choices;
  const open = openPageIndex(choices);
  const all = pagesOf(choices).map((page, i) => (i === open && places ? { ...page, places } : page));
  const photoIds = photoIdsOfAllPages(choices);
  const [own, former] = [joined(all), choices.aside?.[0]];
  const large = all.flatMap((page) => largeInFront(page.photoIds, page.largePhotoIds));
  const page = former ? withPhotosNow(choices, former, photoIds, own) : filledPage(choices, photoIds, own, large);
  return { ...inLookOf(choices, { ...page, texts: all[0]!.texts.filter(isOwn), stickers: all[0]!.stickers.filter(isOwn) }), aside: all.map(putAside) };
}

/** The pages that waited, with the photos that came since where others of that time are. The first time, all photos are spread over `count` pages. */
export function withSeveralPages(choices: CollageChoices, count: number, takenAt: TakenAt, places?: KeptPlaces): CollageChoices {
  if (choices.pages) return choices;
  const one = { ...ownOf(choices), ...(places && { places }) };
  const aside = [putAside(one, 0)];
  if (!choices.aside) return { ...(choices.photoIds.length > 1 ? spreadByDate(choices, count, takenAt) : withPageOpen(withPageAdded(choices), 0)), aside };
  const pageOf = new Map(choices.aside.flatMap(({ photoIds }, i) => photoIds.map((id) => [id, i] as const)));
  const dated = choices.photoIds.flatMap((id) => (pageOf.has(id) && takenAt(id) !== undefined ? [{ page: pageOf.get(id)!, at: takenAt(id)! }] : []));
  const last = choices.aside.length - 1;
  const pageFor = (id: string) => {
    const at = takenAt(id);
    return pageOf.get(id) ?? (at === undefined || dated.length === 0 ? last : dated.reduce((best, each) => (Math.abs(each.at - at) < Math.abs(best.at - at) ? each : best)).page);
  };
  const photosFor = choices.aside.map((): string[] => []);
  for (const id of choices.photoIds) photosFor[pageFor(id)]!.push(id);
  const all = choices.aside.map((page, i) => ({ ...withPhotosNow(choices, page, photosFor[i]!, one), ...(i === 0 && { texts: [...one.texts, ...page.texts], stickers: [...one.stickers, ...page.stickers] }) }));
  return { ...withPages(choices, all, 0), aside };
}

/** What goes along with a photo to another page. A swapped place or the shape of a replaced photo only means something on its old one. */
export type Belongings = Pick<Page, "crops" | "ownAdjustments" | "captions" | "lockedPhotoIds">;

export function joined(pages: readonly Belongings[]): Belongings {
  return {
    crops: Object.assign({}, ...pages.map(({ crops }) => crops)), ownAdjustments: Object.assign({}, ...pages.map(({ ownAdjustments }) => ownAdjustments)),
    captions: Object.assign({}, ...pages.map(({ captions }) => captions)), lockedPhotoIds: pages.flatMap(({ lockedPhotoIds }) => lockedPhotoIds),
  };
}

export function belongingsOf({ crops, ownAdjustments, captions, lockedPhotoIds }: Belongings, photoIds: readonly string[]): Belongings {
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
export const withPhotoOver = (choices: CollageChoices, goesOver: CollageChoices["goesOver"]): CollageChoices =>
  ({ ...choices, ...(!goesOver && choices.goesOver && withPhotoInside(choices, choices.goesOver.photoId)), goesOver });

/** No photo goes over from the page at `index` any more. */
export function withoutPhotoOver(choices: CollageChoices, index: number): CollageChoices {
  const all = pagesOf(choices);
  const page = all[index]!;
  return withPages(choices, all.with(index, { ...page, ...(page.goesOver && withPhotoInside(page, page.goesOver.photoId)), goesOver: null }), openPageIndex(choices));
}
