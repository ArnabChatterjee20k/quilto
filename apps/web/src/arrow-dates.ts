import type { Photo } from "@quilto/engine";
import { isOrderDue, withArrowByDate } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { createPhotoDates } from "./photo-dates.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** Keeps the photos of an arrow in the order of their dates, as long as "By date" is on. */
export interface ArrowDates {
  /** These choices with the photos in order, when that is due and all dates are known already. */
  sorted(choices: CollageChoices): CollageChoices;
  /** Sorts what waits for its dates, a part of the step before. Call it with every change, and when photos have come. */
  sort(): void;
  /** Whether fewer than two photos have a date. Not before the dates are read. */
  hasNone(choices: CollageChoices): boolean;
}

export function createArrowDates(editing: Editing, library: PhotoLibrary, photosWithFaces: (choices: CollageChoices) => readonly Photo[]): ArrowDates {
  const dates = createPhotoDates(library.fileOf, sort);
  const takenAt = (photoId: string) => {
    const date = dates.of(photoId);
    return date && !date.isOfFile ? date.at : undefined; // Copying changes the dates of files.
  };
  const areKnown = ({ photoIds }: CollageChoices) => !dates.isReading && (dates.hasFailed || photoIds.every((id) => dates.of(id) !== undefined));
  const sorted = (choices: CollageChoices) => (isOrderDue(choices) && areKnown(choices) ? withArrowByDate(choices, takenAt, photosWithFaces) : choices);

  function sort(): void {
    if (!isOrderDue(editing.choices) || library.isImporting || library.isBringingBack || editing.history.gesture) return;
    dates.find(editing.choices.photoIds);
    editing.correct(sorted);
  }

  return { sorted, sort, hasNone: (choices) => areKnown(choices) && choices.photoIds.filter((id) => takenAt(id) !== undefined).length < 2 };
}
