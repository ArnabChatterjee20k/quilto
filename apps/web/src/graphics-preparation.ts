/** Builds ahead of time what the graphics need for the previews. Otherwise the collage would wait for it when it is drawn meanwhile. */
export interface GraphicsPreparation {
  /** Does what is left, if it may. */
  goOn(): void;
  /** The number of the step that is being done, from 0. */
  readonly underway: number | undefined;
  /** After the graphics stopped, nothing is prepared any more. */
  startAgain(): void;
}

/** So that a person gets their turn between two steps. */
const PAUSE_MS = 30;
/** On a slow machine something can be drawn all the time. */
const MOST_PATIENCE_MS = 10_000;

/**
 * One step follows the other, each when `isCalm`, and never while somebody `isActive`. A step can't be stopped, so nothing that `mayGoOn` rules out may start.
 */
export function createGraphicsPreparation(steps: readonly (() => Promise<unknown>)[], mayGoOn: () => boolean, isCalm: () => boolean, isActive: () => boolean): GraphicsPreparation {
  let isUnderway = false;
  let next = 0;
  let underway: number | undefined;

  async function goOn(): Promise<void> {
    if (isUnderway || next === steps.length || !mayGoOn()) return;
    isUnderway = true;
    const startedAt = performance.now();
    while (next < steps.length && mayGoOn()) {
      if (!isActive() && (isCalm() || performance.now() - startedAt > MOST_PATIENCE_MS)) try {
        underway = next++;
        await steps[underway]!();
      } catch (error) {
        console.warn("The graphics were not prepared:", error); // It is built when it is needed.
      }
      underway = undefined;
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
    isUnderway = false;
  }

  return {
    goOn: () => void goOn(),
    get underway() {
      return underway;
    },
    startAgain() {
      next = 0;
      void goOn();
    },
  };
}
