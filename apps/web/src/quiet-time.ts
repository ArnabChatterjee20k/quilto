export interface QuietTime {
  /** Nobody has done anything for a second. Moving the mouse alone doesn't count. */
  readonly isQuiet: boolean;
}

const QUIET_MS = 1000;

/** `onQuiet` runs each time when the person has stopped. */
export function createQuietTime(onQuiet: () => void): QuietTime {
  let lastInputAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function noteInput(event: Event): void {
    if (event.type === "pointermove" && (event as PointerEvent).buttons === 0) return;
    lastInputAt = performance.now();
    timer ??= setTimeout(check, QUIET_MS);
  }
  function check(): void {
    const left = lastInputAt + QUIET_MS - performance.now();
    timer = left > 0 ? setTimeout(check, left) : undefined;
    if (left <= 0) onQuiet();
  }
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "wheel", "keydown", "keyup", "input"])
    addEventListener(type, noteInput, { capture: true, passive: true });

  return {
    get isQuiet() {
      return performance.now() - lastInputAt >= QUIET_MS;
    },
  };
}
