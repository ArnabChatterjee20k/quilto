/** Calls `onChange` when the first button or finger goes down, and when the last one is let go or the browser takes it over. */
export function listenForPress(onChange: (isPressed: boolean) => void): void {
  const pressed = new Set<number>();
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const)
    addEventListener(type, ({ buttons, isTrusted, isPrimary, pointerId }) => {
      if (!isTrusted) return; // The sliders send a copy of a tap's press, after the finger is up.
      const wasPressed = pressed.size > 0;
      if (type === "pointerdown" && isPrimary) pressed.clear(); // No other finger is down, whatever was missed.
      if (buttons !== 0) pressed.add(pointerId);
      else pressed.delete(pointerId);
      if (pressed.size > 0 !== wasPressed) onChange(pressed.size > 0);
    }, { capture: true });
}
