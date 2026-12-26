import type { CollageChoices } from "./collage-choices.ts";
import type { Editing } from "./editing.ts";

/** The undo step of a preset, which the swaps after it belong to. */
export const PRESET = "Preset";
/** Until then it looks again whether the person or the collage is at rest. */
const LOOK_AGAIN_MS = 16;

/** Swaps photos a moment after a preset, so that everybody is shown and the preset doesn't wait for it. */
export interface LaterSwaps {
  /** Call it after each preset for which everybody is wanted. */
  start(): void;
  readonly isRunning: boolean;
}

/**
 * All swaps come at once and in the preset's undo step. Whatever the person presses before that ends it: no photo may move under somebody's hand.
 * `isBusy` is until the preset is on screen, and while something is dragged. `swapped` runs after photos traded places, and `interrupted` when they won't any more.
 */
export function createLaterSwaps(
  editing: Pick<Editing, "choices" | "history" | "change" | "finishStep">, showInParts: (choices: CollageChoices, isWanted: () => boolean) => Promise<CollageChoices | undefined>,
  isBusy: () => boolean, swapped: () => void, interrupted: () => void,
): LaterSwaps {
  let running: AbortController | undefined;

  async function swapPhotos(mine: AbortController): Promise<void> {
    const { signal } = mine;
    while (isBusy() && !signal.aborted) await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
    const { choices, history: { undoSteps } } = editing;
    // Each new step makes another list, also undo. What a step does later to texts and stickers doesn't.
    const isWanted = () => !signal.aborted && !isBusy() && editing.history.undoSteps === undoSteps;
    const next = isWanted() ? await showInParts(choices, isWanted) : undefined;
    if (running !== mine) return; // Another preset came, and this is about that one now.
    if (!next || !isWanted()) return interrupted();
    if (next === choices) return;
    const { photoIds, placesTaken, largePhotoIds } = next;
    // Choosing the same preset again made no step.
    if (undoSteps.at(-1)?.label === PRESET) editing.finishStep({ photoIds, placesTaken, largePhotoIds });
    else editing.change(PRESET, { photoIds, placesTaken, largePhotoIds, presetId: choices.presetId });
    swapped();
  }

  return {
    start() {
      running?.abort();
      const mine = running = new AbortController();
      for (const press of ["pointerdown", "keydown"] as const) addEventListener(press, () => mine.abort(), { capture: true, signal: mine.signal });
      void swapPhotos(mine).finally(() => {
        mine.abort();
        if (running === mine) running = undefined;
      });
    },
    get isRunning() {
      return running !== undefined;
    },
  };
}
