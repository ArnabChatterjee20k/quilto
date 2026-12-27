import { photoIdsOfAllPages } from "./collage-choices.ts";
import { formatFor, isDate, pictureIdsOf, readCollage, writtenDown } from "./kept-collage.ts";
import type { KeptCollage } from "./kept-collage.ts";

// A collage as one file, with its photos: the mark, the length of the text, the text, and then for each picture what
// `packPicture` makes of it and its original.

/** The digit goes up when an older Quilto would misread the file. */
const MARK = "QUILTO1\n";
export const COLLAGE_ENDING = ".quilto";
/** Only some systems know it. */
export const COLLAGE_TYPE = "application/x-quilto";
/** For the text of 100,000 photos, which is more than anyone has, about 30 MB are enough. */
const MOST_TEXT_BYTES = 32_000_000;
/** How many objects and lists may be in each other. Quilto writes less than 10. */
const DEEPEST_TEXT = 20;
/** Of one small copy with what is known about its photo. The most that Quilto itself makes is a little less. */
const MOST_PICTURE_BYTES = 300_000;
export const USUAL_PICTURE_BYTES = 15_000;
/** Of all of them together, because they are in memory while the collage is open. */
const MOST_BYTES_OF_PICTURES = 1_000_000_000;
/** No browser shows a photo that is larger than this. */
export const MOST_ORIGINAL_BYTES = 1_000_000_000;
const numbers = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
/** Such as "12 MB" or "1.5 GB". */
export const sizeText = (bytes: number) => (bytes < 1e9 ? `${numbers.format(Math.ceil(bytes / 1e6))} MB` : `${numbers.format(bytes / 1e9)} GB`);
const START_BYTES = MARK.length + 4;

export interface PictureInFile {
  readonly id: string;
  /** Of what is known about it, with its small copy. Zero when nothing is. */
  readonly pictureBytes: number;
  /** Zero when only the small copy is there. */
  readonly originalBytes: number;
  /** Of the original. */
  readonly type: string;
  readonly lastModified: number;
}

export interface CollageInFile {
  /** Only what `readCollage` can use. */
  readonly collage: Pick<KeptCollage, "choices" | "photoNames" | "places">;
  /** Now, when the file doesn't tell or has a day that is still to come. */
  readonly changedAt: number;
  readonly pictures: readonly (PictureInFile & { readonly start: number })[];
}

export type FileProblem = "foreign" | "damaged" | "newer" | "unreadable" | "no room" | "not kept";

export class UnusableFile extends Error {
  readonly problem: FileProblem;
  constructor(problem: FileProblem) {
    super(`The file is ${problem}`);
    this.problem = problem;
  }
}

/** Reads no photo for it: they are only read when the file is written somewhere. */
export function packCollageFile(collage: KeptCollage, pictures: readonly { readonly id: string; readonly picture?: Blob | undefined; readonly original?: Blob | undefined }[]): Blob {
  const listed = pictures.map(({ id, picture, original }): PictureInFile => ({
    id, pictureBytes: picture?.size ?? 0, originalBytes: original?.size ?? 0, type: original?.type ?? "", lastModified: original instanceof File ? original.lastModified : 0,
  }));
  // Pages that wait behind a single one can't be seen, so nobody would know that others get to read them.
  const choices = collage.choices.pages ? collage.choices : { ...collage.choices, aside: null };
  const text = new TextEncoder().encode(JSON.stringify({ collage: { ...collage, choices: writtenDown(choices), format: formatFor(choices) }, pictures: listed }));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, text.length, true);
  return new Blob([MARK, length.buffer, text, ...pictures.flatMap(({ picture, original }) => [picture ?? "", original ?? ""])]);
}

/**
 * Checks everything but the pictures, as strictly as if a stranger wrote it. Nothing of the text goes past here unchecked, and
 * the pictures are only read when their sizes are usual. Throws an `UnusableFile`.
 */
export async function readCollageFile(size: number, read: (start: number, end: number) => Promise<ArrayBuffer>): Promise<CollageInFile> {
  const start = await read(0, Math.min(size, START_BYTES));
  const mark = new TextDecoder().decode(start.slice(0, MARK.length));
  if (mark !== MARK) throw new UnusableFile(/^QUILTO[2-9]\n$/.test(mark) ? "newer" : "foreign");
  if (start.byteLength < START_BYTES) throw new UnusableFile("damaged");
  const picturesStart = START_BYTES + new DataView(start).getUint32(MARK.length, true);
  if (picturesStart > size || picturesStart > MOST_TEXT_BYTES) throw new UnusableFile("damaged");
  const bytes = await read(START_BYTES, picturesStart);
  if (isTooDeep(new Uint8Array(bytes))) throw new UnusableFile("damaged");
  const text = new TextDecoder().decode(bytes);
  try {
    const { collage, pictures } = JSON.parse(text) as { collage: Record<string, unknown>; pictures: { readonly id: string }[] };
    if (!Array.isArray(pictures)) throw new UnusableFile("damaged");
    const found = readCollage(collage, new Set(pictures.map(({ id }) => id)));
    if (found.kind === "newer") throw new UnusableFile("newer");
    const needed = pictureIdsOf(found.choices);
    if (needed.size === 0) throw new UnusableFile("damaged");
    let end = picturesStart;
    let bytesOfPictures = 0;
    const listed = pictures.map((value) => {
      const { id, pictureBytes, originalBytes, type, lastModified } = value as unknown as Record<string, unknown>;
      // Each only once.
      if (typeof id !== "string" || !needed.delete(id) || !isSize(pictureBytes) || !isSize(originalBytes)) throw new UnusableFile("damaged");
      bytesOfPictures += pictureBytes;
      if (pictureBytes > MOST_PICTURE_BYTES || originalBytes > MOST_ORIGINAL_BYTES || bytesOfPictures > MOST_BYTES_OF_PICTURES) throw new UnusableFile("damaged");
      const start = end;
      end += pictureBytes + originalBytes;
      return {
        id, start, pictureBytes, originalBytes, lastModified: isDate(lastModified) ? lastModified : 0,
        type: typeof type === "string" && /^image\/[\w.+-]{1,50}$/.test(type) ? type : "",
      };
    });
    // Also when the end is missing, as after a copy that was stopped.
    if (end !== size) throw new UnusableFile("damaged");
    const { choices, places, changedAt, nameOf } = found;
    const now = Date.now();
    return {
      collage: { choices, photoNames: photoIdsOfAllPages(choices).map((id) => nameOf.get(id) ?? ""), places },
      changedAt: isDate(changedAt) && changedAt > 0 && changedAt <= now ? changedAt : now, pictures: listed,
    };
  } catch (error) {
    throw error instanceof UnusableFile ? error : new UnusableFile("damaged");
  }
}

/** Before the text is parsed. */
function isTooDeep(text: Uint8Array): boolean {
  let depth = 0;
  let isInWords = false;
  for (let i = 0; i < text.length; i++) {
    const byte = text[i];
    if (byte === 0x22) isInWords = !isInWords; // "
    else if (isInWords) i += byte === 0x5c ? 1 : 0; // After a backslash, the next one is part of the words.
    else if (byte === 0x5b || byte === 0x7b) { // [ or {
      if (++depth > DEEPEST_TEXT) return true;
    } else if (byte === 0x5d || byte === 0x7d) depth--; // ] or }
  }
  return false;
}

const isSize = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
