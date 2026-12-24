import type { DateRequest, PhotoDate } from "./date-worker.ts";
import { isStandIn } from "./missing-originals.ts";

const FILES_PER_MESSAGE = 8;

/** When photos were taken. Read only when someone wants to know, because most people never do. */
export interface PhotoDates {
  /** Reads the dates that are missing. `onDates` runs once all are there. */
  find(photoIds: readonly string[]): void;
  /** Undefined while it is being read, and null for a photo without its original. */
  of(photoId: string): number | null | undefined;
  /** The oldest first, and photos without a date last. Undefined while some are being read. */
  sorted<T extends { readonly id: string }>(photos: readonly T[]): readonly T[] | undefined;
}

export function createPhotoDates(fileOf: (photoId: string) => File, onDates: () => void): PhotoDates {
  /** With the file, because a photo can get its original later. */
  const dates = new Map<string, { readonly file: File; date: number | null | undefined }>();
  const unread: DateRequest[] = [];
  let underway = 0;
  let worker: Worker | undefined;

  function readNext(): void {
    if (unread.length === 0) return;
    if (!worker) {
      worker = new Worker(new URL("./date-worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<readonly PhotoDate[]>) => {
        for (const { photoId, date } of data) {
          const entry = dates.get(photoId);
          if (entry) entry.date = date;
        }
        if (--underway === 0 && unread.length === 0) onDates();
      };
    }
    underway++;
    worker.postMessage(unread.splice(0, FILES_PER_MESSAGE));
    setTimeout(readNext); // In a task of its own, so that input can come between.
  }

  return {
    find(photoIds) {
      const isReading = unread.length > 0;
      for (const photoId of photoIds) {
        const file = fileOf(photoId);
        if (dates.get(photoId)?.file === file) continue;
        const isMissing = isStandIn(file);
        dates.set(photoId, { file, date: isMissing ? null : undefined });
        if (!isMissing) unread.push({ photoId, file });
      }
      if (!isReading) readNext();
    },
    of: (photoId) => dates.get(photoId)?.date,
    sorted(photos) {
      if (photos.some(({ id }) => dates.get(id)?.date === undefined)) return undefined;
      const dateOf = ({ id }: { readonly id: string }) => dates.get(id)!.date ?? Infinity;
      return photos.toSorted((a, b) => (dateOf(a) === dateOf(b) ? 0 : dateOf(a) - dateOf(b)));
    },
  };
}
