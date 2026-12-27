/** Decides when the next frame is drawn. */
export interface FramePace {
  /** Draws in the next frame. For everything a person does. */
  soon(): void;
  /**
   * Draws once the page has been free for as long as the last frame took, half a second at most. For photos that arrive
   * by themselves: where drawing is slow, a frame for each would leave no time for decoding the next ones, and a person
   * would wait for them.
   */
  whenFree(): void;
}

/** A frame can last long for other reasons too, such as a question of the browser that is open. */
const LONGEST_WAIT_MS = 500;

export function createFramePace(draw: () => void): FramePace {
  let isRequested = false;
  let isWanted = false;
  let isDrawing = false;
  let startedAt = 0;
  let freeAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // The browser puts a frame on the screen after our part of it, and can wait there for the graphics. A message comes after that.
  const afterFrame = new MessageChannel();
  afterFrame.port1.onmessage = () => {
    isDrawing = false;
    const now = performance.now();
    freeAt = now + Math.min(now - startedAt, LONGEST_WAIT_MS);
    if (isWanted) wait();
  };

  function soon(): void {
    if (isRequested) return;
    isRequested = true;
    clearTimeout(timer);
    requestAnimationFrame(() => {
      isRequested = isWanted = false;
      isDrawing = true;
      startedAt = performance.now();
      afterFrame.port2.postMessage(undefined);
      draw();
    });
  }

  function wait(): void {
    clearTimeout(timer);
    const left = freeAt - performance.now();
    if (left <= 0) soon();
    else timer = setTimeout(soon, left);
  }

  return {
    soon,
    whenFree() {
      if (isWanted || isRequested) return;
      isWanted = true;
      if (!isDrawing) wait();
    },
  };
}
