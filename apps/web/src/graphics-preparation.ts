/** Builds ahead of time what the graphics need for the previews. Otherwise the collage would wait for it when it is drawn meanwhile. */
export interface GraphicsPreparation {
  readonly isUnderway: boolean;
  /** Does what is left, if it may. */
  goOn(): void;
  /** After the graphics stopped, nothing is prepared any more. */
  startAgain(): void;
}

/** So that a person gets their turn between two steps. */
const PAUSE_MS = 100;
/** Someone who doesn't stop doing things still wants to see the previews. */
const MOST_PATIENCE_MS = 10_000;

/**
 * One step follows the other, each when `isCalm`. A step can't be stopped, so nothing that `mayGoOn` rules out may start.
 * `onEnd` runs also when some steps are left.
 */
export function createGraphicsPreparation(steps: readonly (() => Promise<unknown>)[], mayGoOn: () => boolean, isCalm: () => boolean, onEnd: () => void): GraphicsPreparation {
  let isUnderway = false;
  let next = 0;

  async function goOn(): Promise<void> {
    if (isUnderway || next === steps.length || !mayGoOn()) return;
    isUnderway = true;
    const patientUntil = performance.now() + MOST_PATIENCE_MS;
    while (next < steps.length && mayGoOn()) {
      if (isCalm() || performance.now() > patientUntil) try {
        await steps[next++]!();
      } catch (error) {
        console.warn("The graphics were not prepared:", error); // It is built when it is needed.
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
    isUnderway = false;
    onEnd();
  }

  return {
    get isUnderway() {
      return isUnderway;
    },
    goOn: () => void goOn(),
    startAgain() {
      next = 0;
      void goOn();
    },
  };
}
