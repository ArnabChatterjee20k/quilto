import type { DateAnswer, DateRequest, PhotoDate } from "./date-worker.ts";
import { readable } from "./kept-originals.ts";
import { isStandIn } from "./missing-originals.ts";
import { noteFailures } from "./new-version.ts";

/** Each file is one task, so that input can come between, and a few are read at once. */
const FILES_UNDERWAY = 16;

/** When photos were taken. Read only when someone wants to know, because most people never do. */
export interface PhotoDates {
  /** Reads the dates that are missing. `onDates` runs once all are there, or once reading them failed. Then nothing more is read until `stop`. */
  find(photoIds: readonly string[]): void;
  /** What was not read yet waits for the next `find`. */
  stop(): void;
  readonly isReading: boolean;
  readonly hasFailed: boolean;
  /** Undefined until it is read, and null for a photo without its original. */
  of(photoId: string): PhotoDate | null | undefined;
  /** The oldest first. Photos without a date come last, in the order that they had. */
  sorted<T extends { readonly id: string }>(photos: readonly T[]): readonly T[];
}

export function createPhotoDates(fileOf: (photoId: string) => File, onDates: () => void): PhotoDates {
  /** With the file, because a photo can get its original later. */
  const dates = new Map<string, { readonly file: File; date: PhotoDate | null | undefined }>();
  const unread: DateRequest[] = [];
  let underway = 0;
  let hasFailed = false;
  let worker: Worker | undefined;

  function giveUp(): void {
    worker!.terminate();
    worker = undefined;
    for (const [photoId, { date }] of dates) if (date === undefined) dates.delete(photoId);
    unread.length = underway = 0;
    hasFailed = true;
    onDates();
  }

  function readNext(): void {
    const next = underway < FILES_UNDERWAY ? unread.shift() : undefined;
    if (!next) return;
    if (!worker) {
      worker = noteFailures(new Worker(new URL("./date-worker.ts", import.meta.url), { type: "module" }));
      worker.onmessage = ({ data: { photoId, at, isOfFile } }: MessageEvent<DateAnswer>) => {
        const entry = dates.get(photoId);
        if (entry) entry.date = { at, isOfFile };
        underway--;
        if (unread.length > 0) readNext();
        else if (underway === 0) onDates();
      };
      worker.onerror = giveUp;
    }
    underway++;
    const asked = worker;
    void readable(next.file).then((file) => asked.postMessage({ ...next, file } satisfies DateRequest));
    setTimeout(readNext);
  }

  return {
    find(photoIds) {
      if (hasFailed) return;
      for (const photoId of photoIds) {
        const file = fileOf(photoId);
        if (dates.get(photoId)?.file === file) continue;
        const isMissing = isStandIn(file);
        dates.set(photoId, { file, date: isMissing ? null : undefined });
        if (!isMissing) unread.push({ photoId, file });
      }
      readNext();
    },
    stop() {
      hasFailed = false;
      for (const { photoId } of unread) dates.delete(photoId);
      unread.length = 0;
    },
    get isReading() {
      return unread.length + underway > 0;
    },
    get hasFailed() {
      return hasFailed;
    },
    of: (photoId) => dates.get(photoId)?.date,
    sorted(photos) {
      const at = new Map(photos.map(({ id }) => [id, dates.get(id)?.date?.at ?? Infinity]));
      return photos.toSorted((a, b) => (at.get(a.id) === at.get(b.id) ? 0 : at.get(a.id)! - at.get(b.id)!));
    },
  };
}
