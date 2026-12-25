/** What a keyboard on the screen takes at least, in CSS pixels. A bar that appears at the bottom takes less. */
const SMALLEST_KEYBOARD = 120;

/**
 * Fits the page above a phone's keyboard while the person types in one of the `fields`, so they see what they type on the collage.
 * Phones lay their keyboard over the page and only say which part of it is still visible.
 */
export function makeRoomForKeyboard(...fields: readonly HTMLElement[]): void {
  const visible = window.visualViewport;
  if (!visible) return;
  const { body } = document;
  const follow = () => {
    const isOpen = fields.some((field) => field === document.activeElement) && visible.scale < 1.01 && innerHeight - visible.height > SMALLEST_KEYBOARD;
    body.toggleAttribute("data-keyboard", isOpen);
    body.style.setProperty("--visible-top", `${visible.offsetTop}px`);
    body.style.setProperty("--visible-height", `${visible.height}px`);
  };
  // A press takes the focus, and the page would grow back under the finger, so that the click goes elsewhere. What the button does decides instead.
  document.addEventListener("mousedown", (event) => {
    if (body.hasAttribute("data-keyboard") && (event.target as Element).closest("button")) event.preventDefault();
  });
  for (const type of ["resize", "scroll"] as const) visible.addEventListener(type, follow);
  for (const type of ["focus", "blur"] as const) for (const field of fields) field.addEventListener(type, follow);
}
