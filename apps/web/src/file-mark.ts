/** How many places of a file are read, and how much at each. */
const PLACES = 4;
const PLACE_BYTES = 4096;

const marks = new WeakMap<File, Promise<string>>();

/**
 * Tells two files apart that have the same name, size and date. The first, the last and some bytes between them are read, because a
 * whole photo takes too long. Other files can begin or end alike. Fails when the file can't be read.
 */
export function markOf(file: File): Promise<string> {
  let mark = marks.get(file);
  if (!mark) {
    marks.set(file, mark = readMark(file));
    mark.catch(() => marks.delete(file)); // It can work next time.
  }
  return mark;
}

/** The mark of what is in the file now, which can be something else than before. */
export async function readMark(file: File): Promise<string> {
  const last = Math.max(0, file.size - PLACE_BYTES);
  const places = Array.from({ length: PLACES }, (_, i) => Math.round((last * i) / (PLACES - 1)));
  const bytes = await new Blob(places.map((start) => file.slice(start, start + PLACE_BYTES))).arrayBuffer();
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
