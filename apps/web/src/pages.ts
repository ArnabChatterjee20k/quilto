import { inLookOf, ownOf } from "./collage-choices.ts";
import type { CollageChoices, Page } from "./collage-choices.ts";
import { edgesAt } from "./page-edges.ts";
import type { KeptPlaces } from "./kept-collage.ts";
import { thingsFromBeside } from "./things-across.ts";

/** More are neither made nor opened. */
export const MOST_PAGES = 100;

export const pagesOf = (choices: CollageChoices): readonly Page[] => [...(choices.pages?.before ?? []), ownOf(choices), ...(choices.pages?.after ?? [])];

/** Counted from 0, or -1. */
export const pageWithPhoto = (choices: CollageChoices, photoId: string): number => pagesOf(choices).findIndex(({ photoIds }) => photoIds.includes(photoId));

export const openPageIndex = ({ pages }: CollageChoices): number => pages?.before.length ?? 0;

export const pageCount = ({ pages }: CollageChoices): number => (pages ? pages.before.length + 1 + pages.after.length : 1);

/** The choices for one page, with what it shares. */
export function choicesOfPage(choices: CollageChoices, index: number): CollageChoices {
  const all = pagesOf(choices);
  const alone = index === openPageIndex(choices) ? { ...choices, pages: null, aside: null } : inLookOf(choices, all[index]!);
  const edges = edgesAt(all, index);
  return {
    ...alone, ...((edges.left || edges.right) && { edges }),
    ...(choices.isBackgroundAcross && all.length > 1 && { pageAmong: { index, count: all.length } }),
    ...(choices.areThingsAcross && all.length > 1 && { fromBeside: thingsFromBeside(index === openPageIndex(choices) ? choices : withPages(choices, all, index)) }),
  };
}

export function withPages(shared: CollageChoices, all: readonly Page[], open: number): CollageChoices {
  return { ...inLookOf(shared, all[open]!), pages: all.length > 1 ? { before: all.slice(0, open), after: all.slice(open + 1) } : null, aside: shared.pages && all.length > 1 ? shared.aside : null };
}

/** No change for the person, so this is no step to undo. `places` are where the photos of the page that was open are. */
export function withPageOpen(choices: CollageChoices, index: number, places?: KeptPlaces): CollageChoices {
  const all = pagesOf(choices);
  const open = openPageIndex(choices);
  return index === open || !all[index] ? choices : withPages(choices, places ? all.with(open, { ...all[open]!, places }) : all, index);
}

/** Where the photos of a page were when it was last open. */
export const placesOfPage = (choices: CollageChoices, index: number): KeptPlaces | undefined => pagesOf(choices)[index]?.places;
