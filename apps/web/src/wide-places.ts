import type { Photo } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";
import { photosCuttingFaces } from "./cut-faces.ts";
import type { PhotosInPlaces } from "./cut-faces.ts";

/** More of them, and a grid doesn't look like one any more. */
export const MOST_WIDE = 2;
/** Each is tried in the grid, so not many are. */
const MOST_TRIED = 4;
/** With fewer photos a wide place leaves too little for the others, and with more nobody sees who is on them. */
const [FEWEST, MOST] = [4, 60];
/** Width over height. Narrower photos lose more in a wide place than in a usual one. */
const WIDE = 1.2;

/**
 * The grid of a preset with two places for photos whose people would be cut in one. Only for faces that are known by now: what is found
 * later moves nothing. `placedIn` tells where the photos of these choices are.
 */
export function withWidePlaces(choices: CollageChoices, photos: readonly Photo[], placedIn: (choices: CollageChoices) => PhotosInPlaces): CollageChoices {
  const { layout } = choices;
  if (layout.kind !== "grid" || layout.strips || choices.isFreeform || photos.length < FEWEST || photos.length > MOST) return choices;
  let before = placedIn(choices), cut = photosCuttingFaces(before);
  const together = cut.filter((i) => photos[i]!.width / photos[i]!.height >= WIDE && (before.crops[i]?.faces?.length ?? 0) > 1);
  // The widest groups first.
  const spread = (i: number) => {
    const faces = before.crops[i]!.faces!;
    return Math.max(...faces.map(({ x, width }) => x + width)) - Math.min(...faces.map(({ x }) => x));
  };
  let next = choices;
  const wide: number[] = [];
  for (const photo of together.sort((one, other) => spread(other) - spread(one)).slice(0, MOST_TRIED)) {
    if (wide.length === MOST_WIDE) break;
    const tried: CollageChoices = { ...choices, layout: { ...layout, wide: [...wide, photo] } };
    const placed = placedIn(tried), stillCut = photosCuttingFaces(placed);
    if (stillCut.includes(photo) || stillCut.length >= cut.length) continue;
    [next, before, cut] = [tried, placed, stillCut];
    wide.push(photo);
  }
  return next;
}
