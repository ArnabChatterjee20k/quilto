import { chosenIn } from "./picture.ts";
import type { Picture, PhotoToDraw } from "./picture.ts";
import { HeldUpPhotos, UnreadablePhotos } from "./picture-problem.ts";
import { canReadSoon, isAnyUnanswered, readableOnes } from "./silent-files.ts";

/** The files that are kept for these chosen ones, as far as they are kept in full. `areNeeded` when the chosen ones can't be read, so those have to stay. */
export type FindKept = (chosen: readonly File[], areNeeded: boolean) => Promise<ReadonlyMap<File, File>>;

/** Undefined while nothing is kept. Then the chosen files are all there is, and they are read without a check. */
let findKept: FindKept | undefined;
/** What is read from now on instead of a chosen file. */
const inPlaceOf = new WeakMap<File, File>();
const fellSilent = new WeakSet<File>();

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
  await readKeptInsteadOf([chosen]);
  return inPlaceOf.get(chosen) ?? chosen;
}

/** For a file that fell silent while it was drawn. */
export function noteSilent(chosen: File): void {
  fellSilent.add(chosen);
  void readKeptInsteadOf([chosen]);
}

/** From now on, the kept copies are read instead of these, as far as there are any. For files that don't answer: each question would take one of the browser's places for reading for good. */
export async function readKeptInsteadOf(chosen: readonly File[]): Promise<void> {
  if (!findKept || chosen.length === 0) return;
  for (const [file, kept] of await findKept(chosen, true)) inPlaceOf.set(file, kept);
}

/** Calls `read` with that file: at once when it is known. */
export function whenReadable(chosen: File, read: (file: File) => void): void {
  const known = findKept ? inPlaceOf.get(chosen) : chosen;
  if (known) read(known);
  else void readable(chosen).then(read);
}

/**
 * The picture with files that can be read, and the kept copy of each for when its file goes away while it is drawn. Before any work is done,
 * so that all photos of which there is neither can be named at once. The page does this and not the worker that draws, because each
 * save has a new worker, and only the page knows which files were asked before and didn't answer.
 */
export async function withReadableFiles(picture: Picture): Promise<Picture> {
  const { photos, backgroundPhoto } = picture;
  const chosen = [...new Set(chosenIn(picture))];
  const asked = chosen.filter((file) => !inPlaceOf.has(file));
  const kept = (await findKept?.(asked, false)) ?? new Map<File, File>();
  // One without a kept copy gets more time.
  const [answered, awaited] = await Promise.all([readableOnes(asked.filter((file) => kept.has(file)), { hurries: true }), readableOnes(asked.filter((file) => !kept.has(file)))]);
  // One that couldn't be asked, behind many silent ones, may well be readable. Without a kept copy, the save tries it, but only once.
  const isWorthTrying = (file: File) => awaited.heldUp.has(file) && !fellSilent.has(file);
  const gone = new Set(asked.filter((file) => !answered.readable.has(file) && !awaited.readable.has(file) && !isWorthTrying(file)));
  await readKeptInsteadOf([...gone]);
  const { readable: readableKept } = await readableOnes(chosen.flatMap((file) => inPlaceOf.get(file) ?? []), { areStored: true });
  // The storage can lose a copy, and the chosen file can be back by then.
  const withoutCopy = chosen.filter((file) => inPlaceOf.has(file) && !readableKept.has(inPlaceOf.get(file)!));
  const { readable: back, unreadable: stillGone } = await readableOnes(withoutCopy, { hurries: true });
  for (const file of back) inPlaceOf.delete(file);
  const unreadable = chosen.filter((file) => (inPlaceOf.has(file) ? !readableKept.has(inPlaceOf.get(file)!) : gone.has(file) && !back.has(file)));
  const names = unreadable.map(({ name }) => name);
  const isAnyGone = unreadable.some((file) => [answered, awaited].some((asked) => asked.unreadable.has(file)) || stillGone.has(file));
  if (unreadable.length > 0) throw isAnyGone || !isAnyUnanswered(chosen) ? new UnreadablePhotos(names) : new HeldUpPhotos(names);
  const readable = (photo: PhotoToDraw): PhotoToDraw => {
    const instead = inPlaceOf.get(photo.file);
    return instead ? { ...photo, file: instead } : { ...photo, kept: kept.get(photo.file) };
  };
  return { ...picture, photos: photos.map(readable), backgroundPhoto: backgroundPhoto && readable(backgroundPhoto) };
}
