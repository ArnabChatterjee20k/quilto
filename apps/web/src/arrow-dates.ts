import type { Photo } from "@quilto/engine";
import { arrowByDateInSteps, isOrderDue } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";
import { createPhotoDates } from "./photo-dates.ts";
import type { PhotoLibrary } from "./photo-library.ts";

/** Keeps the photos of an arrow in the order of their dates, as long as "By date" is on. */
export interface ArrowDates {
  /** These choices with the photos in order, when that is due and all dates are known already. Stops after every small part of the work. */
  sorted(choices: CollageChoices): Generator<void, CollageChoices>;
  /** Sorts what waits for its dates, a part of the step before. Call it with every change, and when photos have come. */
  sort(): void;
  /** Whether fewer than two photos have a date. Not before the dates are read. */
  hasNone(choices: CollageChoices): boolean;
}

/** `lay` goes through the steps for the choices of now, and corrects them after that. */
export function createArrowDates(editing: Editing, library: PhotoLibrary, photosWithFaces: (choices: CollageChoices) => readonly Photo[], lay: (steps: Iterator<void, CollageChoices>) => void): ArrowDates {
  const dates = createPhotoDates(library.fileOf, sort);
  const takenAt = (photoId: string) => {
    const date = dates.of(photoId);
    return date && !date.isOfFile ? date.at : undefined; // Copying changes the dates of files.
  };
  const areKnown = ({ photoIds }: CollageChoices) => !dates.isReading && (dates.hasFailed || photoIds.every((id) => dates.of(id) !== undefined));
  function* sorted(choices: CollageChoices): Generator<void, CollageChoices> {
    return isOrderDue(choices) && areKnown(choices) ? yield* arrowByDateInSteps(choices, takenAt, photosWithFaces) : choices;
  }

  function sort(): void {
    if (!isOrderDue(editing.choices) || library.isImporting || library.isBringingBack || editing.history.gesture) return;
    dates.find(editing.choices.photoIds);
    lay(sorted(editing.choices));
  }

  return { sorted, sort, hasNone: (choices) => areKnown(choices) && choices.photoIds.filter((id) => takenAt(id) !== undefined).length < 2 };
}
