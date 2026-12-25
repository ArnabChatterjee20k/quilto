/** Movement, in CSS pixels, that tells a drag from a tap. */
const DRAG_DISTANCE = 6;

/**
 * Lets a finger scroll the page from on top of a horizontal slider. A slider moves as soon as it is touched,
 * so the touch is held back until it turns out to be a tap or a sideways drag. The CSS also needs `touch-action: pan-y`.
 */
export function scrollOverSliders(sliders: Iterable<HTMLElement>): void {
  for (const slider of sliders) {
    let held: PointerEvent | undefined;
    const passOn = () => {
      const touch = held!;
      held = undefined;
      touch.target!.dispatchEvent(new PointerEvent("pointerdown", touch));
    };
    slider.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "touch" || !event.isTrusted) return;
      event.stopImmediatePropagation();
      if (event.isPrimary) held = event;
    }, { capture: true });
    slider.addEventListener("pointermove", (event) => {
      if (held?.pointerId !== event.pointerId) return;
      const sideways = Math.abs(event.clientX - held.clientX);
      if (sideways >= DRAG_DISTANCE && sideways > Math.abs(event.clientY - held.clientY)) passOn();
    }, { capture: true });
    slider.addEventListener("pointerup", (event) => {
      if (held?.pointerId !== event.pointerId) return;
      if (Math.abs(event.clientY - held.clientY) < DRAG_DISTANCE) passOn();
      else held = undefined; // A swipe with nothing left to scroll.
    }, { capture: true });
    // Once it moves the slider. Otherwise Chrome lets a flick glide on, and the next tap only stops that.
    slider.addEventListener("touchmove", (event) => !held && event.cancelable && event.preventDefault(), { passive: false });
    // The browser took the touch over to scroll.
    slider.addEventListener("pointercancel", () => (held = undefined), { capture: true });
  }
}
