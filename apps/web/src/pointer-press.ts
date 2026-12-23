/** Calls `onChange` when the first button or finger goes down, and when it is let go or the browser takes it over. */
export function listenForPress(onChange: (isPressed: boolean) => void): void {
  let isPressed = false;
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const)
    addEventListener(type, ({ buttons, isTrusted }) => {
      if (!isTrusted) return; // The sliders send a copy of a tap's press, after the finger is up.
      if (isPressed === (buttons !== 0)) return;
      isPressed = buttons !== 0;
      onChange(isPressed);
    }, { capture: true });
}
