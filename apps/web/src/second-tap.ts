/** The second of two quick taps comes within this time. */
const SECOND_TAP_MS = 400;
/** And within so many CSS pixels of the first. The photos begin 55 below the middle of the bar. A mouse stays closer. */
const REACH = 40;
const MOUSE_REACH = 10;

interface Tap {
  readonly x: number;
  readonly y: number;
}

/** The last one, unless a key was pressed since. */
let tapped: Tap | undefined;
let ignored: (Tap & { readonly until: number }) | undefined;
/** Its click means nothing either. */
let isIgnoring = false;

/** Call it when a tap puts something else under the finger. A second one at that place does nothing for a moment. Elsewhere, and for keys, a swipe or a mouse that only moves, nothing changes. */
export function ignoreSecondTap(): void {
  ignored = tapped && { ...tapped, until: performance.now() + SECOND_TAP_MS };
}

addEventListener("pointerdown", (event) => {
  const { clientX, clientY, pointerType, timeStamp } = event;
  const reach = pointerType === "mouse" ? MOUSE_REACH : REACH;
  isIgnoring = ignored !== undefined && timeStamp < ignored.until && Math.hypot(clientX - ignored.x, clientY - ignored.y) <= reach;
  if (isIgnoring) event.stopPropagation();
}, { capture: true });
for (const type of ["mousedown", "click", "dblclick"] as const) addEventListener(type, (event) => {
  if (isIgnoring && event.detail > 0) { // A key's click has none.
    event.preventDefault(); // The focus and the selected text stay, too.
    event.stopPropagation();
  } else if (type === "click") tapped = event.detail > 0 ? { x: event.clientX, y: event.clientY } : undefined;
}, { capture: true });
addEventListener("keydown", () => (tapped = undefined), { capture: true });
