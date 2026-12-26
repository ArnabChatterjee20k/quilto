import { isSame, lettersOf } from "@quilto/engine";
import type { EditHistory, Layout } from "@quilto/engine";
import type { CollageChoices } from "./collage-choices.ts";

/** How long it works before the page goes on. A frame has more to do than this, and few photos are laid within it. */
const PART_MS = 12;

/**
 * Finds out which photo goes where in a new shape, in parts, while the page goes on. What was there before stays on screen until then.
 * Whatever comes next has to `finish` it first, so that everything is as if it had been done in one go.
 */
export interface ShapeLaying {
  readonly isUnderway: boolean;
  /** The choices when they are found quickly, or when `isHurried`. Also when nothing else differs from `before`: the places are known then, and it may be no step at all. Otherwise `written` with a layout of its own, and `onLaid` gets the others later. */
  begin(written: CollageChoices, steps: Iterator<void, CollageChoices>, isHurried?: boolean, before?: CollageChoices): CollageChoices;
  /** Does all that is left in one go. */
  finish(): void;
  /** Before a step from the choices of now to `next`: finishes it. Only other letters come instead of those that are still being laid, when nobody can come back to these because both are typed in one go. */
  settle(history: EditHistory<CollageChoices>, next: Layout | undefined, isTyping: (label: string | undefined) => boolean): void;
}

const withoutOrder = ({ layout, ...choices }: CollageChoices) => ({ ...choices, layout: { ...layout, order: undefined }, presetId: undefined });

/** `onLaid` gets the layout that `begin` returned, and the one with the photos laid. */
export function createShapeLaying(onLaid: (from: Layout, to: Layout) => void): ShapeLaying {
  let underway: { readonly layout: Layout; readonly steps: Iterator<void, CollageChoices> } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function work(until: number): void {
    clearTimeout(timer);
    if (!underway) return;
    const { layout, steps } = underway;
    let step = steps.next();
    while (!step.done && performance.now() < until) step = steps.next();
    if (!step.done) return goOnSoon();
    underway = undefined;
    onLaid(layout, step.value.layout);
  }
  function goOnSoon(): void {
    timer = setTimeout(() => work(performance.now() + PART_MS));
  }

  return {
    get isUnderway() {
      return underway !== undefined;
    },
    begin(written, steps, isHurried = false, before) {
      const until = isHurried || (before && isSame(withoutOrder(written), withoutOrder(before))) ? Infinity : performance.now() + PART_MS;
      let step = steps.next();
      while (!step.done && performance.now() < until) step = steps.next();
      if (step.done) return step.value;
      // The step before can have this very layout, such as with another size.
      const layout = { ...written.layout };
      underway = { layout, steps };
      clearTimeout(timer);
      goOnSoon();
      return { ...written, layout };
    },
    finish: () => work(Infinity),
    settle({ current: { layout: now }, gesture }, next, isTyping) {
      const isReplaced = isTyping(gesture?.label) && gesture?.state.layout !== now && now.kind === "shape" && next?.kind === "shape" && now.form === "letters" && next.form === "letters" && lettersOf(now) !== lettersOf(next);
      if (!isReplaced) return work(Infinity);
      clearTimeout(timer);
      underway = undefined;
    },
  };
}
