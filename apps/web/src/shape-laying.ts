import type { CollageChoices } from "./collage-choices.ts";

/** How long it works before the page goes on. A frame has more to do than this, and few photos are laid within it. */
const PART_MS = 12;

/** Finds out which photo goes where in a new shape, in parts, while the page goes on. What was there before stays on screen until then. */
export interface ShapeLaying {
  readonly isUnderway: boolean;
  /** The choices when they are found quickly, or when `isHurried`. Otherwise `written`, and `onLaid` gets the others later. */
  begin(written: CollageChoices, steps: Iterator<void, CollageChoices>, isHurried: boolean): CollageChoices;
  /** Does all that is left in one go, for somebody who needs it now. */
  finish(): void;
}

/** `isWanted` says whether these choices are still there, now or in an undo step. */
export function createShapeLaying(isWanted: (written: CollageChoices) => boolean, onLaid: (written: CollageChoices, laid: CollageChoices) => void): ShapeLaying {
  /** The newest last. Somebody waits for that one. */
  let waiting: { readonly written: CollageChoices; readonly steps: Iterator<void, CollageChoices> }[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  function work(until: number): void {
    clearTimeout(timer);
    while (waiting.length > 0) {
      const one = waiting.at(-1)!;
      if (!isWanted(one.written)) {
        waiting.pop();
        continue;
      }
      let step = one.steps.next();
      while (!step.done && performance.now() < until) step = one.steps.next();
      if (!step.done) break;
      waiting.pop();
      onLaid(one.written, step.value);
    }
    if (waiting.length > 0) timer = setTimeout(() => work(performance.now() + PART_MS));
  }

  return {
    get isUnderway() {
      return waiting.length > 0;
    },
    begin(written, steps, isHurried) {
      const until = isHurried ? Infinity : performance.now() + PART_MS;
      let step = steps.next();
      while (!step.done && performance.now() < until) step = steps.next();
      if (step.done) return step.value;
      waiting.push({ written, steps });
      clearTimeout(timer);
      timer = setTimeout(() => work(performance.now() + PART_MS));
      return written;
    },
    finish: () => work(Infinity),
  };
}
