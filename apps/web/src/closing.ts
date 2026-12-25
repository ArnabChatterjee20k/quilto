/** Keys are heard everywhere on the page. A file or a color can still be chosen in a window of the system that was open already. */
const CHANGING_EVENTS = ["keydown", "input", "change"];

/** Whether a program around the page closes it. Then nothing may change any more. */
export function isClosing(): boolean {
  return document.body.hasAttribute("data-closing");
}

/** Only #status stays on, for screen readers. */
export function switchPageOff(): void {
  document.body.toggleAttribute("data-closing", true);
  for (const part of document.body.children) if (part instanceof HTMLElement && part.id !== "status") part.inert = true;
  for (const type of CHANGING_EVENTS) addEventListener(type, (event) => event.stopImmediatePropagation(), { capture: true });
}
