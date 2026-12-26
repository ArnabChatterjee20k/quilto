import type { Picture, PhotoToDraw } from "./picture.ts";
import { canReadSoon } from "./silent-files.ts";

/** The files that are kept for these chosen ones, as far as they are kept in full. `areNeeded` when the chosen ones can't be read, so those have to stay. */
export type FindKept = (chosen: readonly File[], areNeeded: boolean) => Promise<ReadonlyMap<File, File>>;

/** Undefined while nothing is kept. Then the chosen files are all there is, and they are read without a check. */
let findKept: FindKept | undefined;
/** What is read from now on instead of a chosen file. */
const inPlaceOf = new WeakMap<File, File>();

/** Call it once, before anything is read. */
export function readFromKept(find: FindKept): void {
  findKept = find;
}

/**
 * The file to read for a chosen one: usually itself. A phone can take the access to it away, and people move and delete files.
 * When it doesn't answer soon either, the copy that Quilto keeps is there for it from then on.
 */
export async function readable(chosen: File): Promise<File> {
  const known = inPlaceOf.get(chosen);
  if (known) return known;
  if (!findKept || await canReadSoon(chosen)) return chosen;
  const kept = (await findKept([chosen], true)).get(chosen);
  if (kept) inPlaceOf.set(chosen, kept);
  return kept ?? chosen;
}

/** Calls `read` with that file: at once when it is known. */
export function whenReadable(chosen: File, read: (file: File) => void): void {
  const known = findKept ? inPlaceOf.get(chosen) : chosen;
  if (known) read(known);
  else void readable(chosen).then(read);
}

/** The picture with both files of each photo, so that drawing it can take the one that can be read. This reads nothing. */
export async function withKeptOriginals(picture: Picture): Promise<Picture> {
  if (!findKept) return picture;
  const { photos, backgroundPhoto } = picture;
  const chosen = [...new Set([...photos, ...(backgroundPhoto ? [backgroundPhoto] : [])].map(({ file }) => file))];
  const kept = await findKept(chosen.filter((file) => !inPlaceOf.has(file)), false);
  const both = (photo: PhotoToDraw): PhotoToDraw => {
    const known = inPlaceOf.get(photo.file);
    return known ? { ...photo, file: known } : { ...photo, kept: kept.get(photo.file) };
  };
  return { ...picture, photos: photos.map(both), backgroundPhoto: backgroundPhoto && both(backgroundPhoto) };
}
