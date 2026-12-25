export interface QuietTime {
  /** Nobody has done anything for `quietMs`. Moving the mouse alone doesn't count. */
  readonly isQuiet: boolean;
}

/** `onQuiet` runs each time when the person has stopped. */
export function createQuietTime(quietMs: number, onQuiet: () => void): QuietTime {
  let lastInputAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function noteInput(event: Event): void {
    if (event.type === "pointermove" && (event as PointerEvent).buttons === 0) return;
    lastInputAt = performance.now();
    timer ??= setTimeout(check, quietMs);
  }
  function check(): void {
    timer = isQuiet() ? undefined : setTimeout(check, lastInputAt + quietMs - performance.now());
    if (!timer) onQuiet();
  }
  const isQuiet = () => performance.now() - lastInputAt >= quietMs;
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "wheel", "keydown", "keyup", "input", "scroll", "blur"])
    addEventListener(type, noteInput, { capture: true, passive: true });

  return {
    get isQuiet() {
      return isQuiet();
    },
  };
}
