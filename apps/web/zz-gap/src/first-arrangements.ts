import type { Arrangement } from "@quilto/engine";

/** How many arrangements before it one keeps, each made for another size and then changed by hand. */
export const MOST_FIRSTS = 3;

/** The arrangement with no more than `most` before it. The same object if it has no more. */
export function withFirsts(arrangement: Arrangement, most: number): Arrangement {
  const { madeFrom, ...rest } = arrangement;
  if (!madeFrom) return arrangement;
  if (most <= 0) return rest;
  const first = withFirsts(madeFrom.first, most - 1);
  return first === madeFrom.first ? arrangement : { ...arrangement, madeFrom: { ...madeFrom, first } };
}

/** The arrangement with another photo in the place of one, also in those that it was made from. */
export function withPhoto(arrangement: Arrangement, goneId: string, newId: string): Arrangement {
  const replaced = (tiles: Arrangement["tiles"]) => tiles.map((tile) => (tile.photoId === goneId ? { ...tile, photoId: newId } : tile));
  const { madeFrom, startedIn, tiles } = arrangement;
  return {
    ...arrangement, tiles: replaced(tiles), ...(startedIn && { startedIn: { ...startedIn, photoIds: startedIn.photoIds.map((id) => (id === goneId ? newId : id)) } }),
    ...(madeFrom && { madeFrom: { first: withPhoto(madeFrom.first, goneId, newId), tiles: replaced(madeFrom.tiles) } }),
  };
}
