import type { CollageSticker, CollageText } from "@quilto/engine";
import { inLookOf, textsOf } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";

/** Texts and stickers of the pages beside one that hang over their edge, with places on this one. */
export interface ThingsFromBeside {
  readonly texts: readonly CollageText[];
  readonly stickers: readonly CollageSticker[];
}

const NOTHING: ThingsFromBeside = { texts: [], stickers: [] };
/** Half of its longer side reaches at most this far when it is turned. */
const DIAGONAL = Math.SQRT1_2;

/** What comes over to the page from both sides. The same lists until something about them changes. */
export function thingsFromBeside(choices: CollageChoices): ThingsFromBeside {
  const { areThingsAcross, pages, fromBeside } = choices;
  if (!areThingsAcross) return NOTHING;
  if (!pages) return fromBeside ?? NOTHING;
  const [before, after] = [pages.before.at(-1), pages.after[0]];
  const [left, right] = [before && textsOf(inLookOf(choices, before)), after && textsOf(inLookOf(choices, after))];
  return {
    texts: together(left && over(left, -1), right && over(right, 1)),
    stickers: together(before && over(before.stickers, -1), after && over(after.stickers, 1)),
  };
}

export const textsOnPage = (choices: CollageChoices): readonly CollageText[] => together(thingsFromBeside(choices).texts, textsOf(choices));
export const stickersOnPage = (choices: CollageChoices): readonly CollageSticker[] => together(thingsFromBeside(choices).stickers, choices.stickers);

type Thing = CollageText | CollageSticker;
const overFrom = new WeakMap<readonly Thing[], Map<-1 | 1, readonly Thing[]>>();
const moved = new WeakMap<Thing, Map<-1 | 1, Thing>>();

function over<Each extends Thing>(things: readonly Each[], pages: -1 | 1): readonly Each[] {
  const known = overFrom.get(things) ?? new Map<-1 | 1, readonly Thing[]>();
  overFrom.set(things, known);
  if (!known.has(pages)) {
    known.set(pages, things.filter((thing) => {
      if ("titleAt" in thing && thing.titleAt) return false; // It is in the strip of its own page.
      const half = "drawing" in thing ? thing.size * DIAGONAL : (thing.width / 2) + (thing.angle ? thing.size : 0);
      return pages < 0 ? thing.x + half > 1 : thing.x - half < 0;
    }).map((thing) => {
      const places = moved.get(thing) ?? new Map<-1 | 1, Thing>();
      moved.set(thing, places);
      if (!places.has(pages)) places.set(pages, { ...thing, x: thing.x + pages });
      return places.get(pages)!;
    }));
  }
  return known.get(pages) as readonly Each[];
}

const joinedWith = new WeakMap<readonly Thing[], WeakMap<readonly Thing[], readonly Thing[]>>();
function together<Each extends Thing>(first: readonly Each[] = [], last: readonly Each[] = []): readonly Each[] {
  if (first.length === 0) return last;
  if (last.length === 0) return first;
  const known = joinedWith.get(first) ?? new WeakMap<readonly Thing[], readonly Thing[]>();
  joinedWith.set(first, known);
  if (!known.has(last)) known.set(last, [...first, ...last]);
  return known.get(last) as readonly Each[];
}
