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
/** Until the next press somewhere else, or of a key. */
let ignored: (Tap & { readonly until: number }) | undefined;
/** Until then, the click of a press that was ignored means nothing either. After that a click can be one without a press, as some screen readers send them. */
let ignoringUntil = 0;
let reach = REACH;

/** Call it when a tap puts something else under the finger. A second one at that place does nothing for a moment. Elsewhere, and for keys, a swipe or a mouse that only moves, nothing changes. */
export function ignoreSecondTap(): void {
  ignored = tapped && { ...tapped, until: performance.now() + SECOND_TAP_MS };
}

const isSecond = ({ clientX, clientY, timeStamp }: MouseEvent) => ignored !== undefined && timeStamp < ignored.until && Math.hypot(clientX - ignored.x, clientY - ignored.y) <= reach;

addEventListener("pointerdown", (event) => {
  reach = event.pointerType === "mouse" ? MOUSE_REACH : REACH;
  const isIgnored = isSecond(event);
  ignoringUntil = isIgnored ? event.timeStamp + SECOND_TAP_MS : 0;
  if (isIgnored) event.stopPropagation();
  else ignored = undefined;
}, { capture: true });
for (const type of ["mousedown", "click", "dblclick"] as const) addEventListener(type, (event) => {
  // On a busy page, both presses come before the first click, so nothing was to be ignored then.
  if (event.detail > 0 && (event.timeStamp < ignoringUntil || isSecond(event))) { // A key's click has none.
    event.preventDefault(); // The focus and the selected text stay, too.
    event.stopPropagation();
  } else if (type === "click") tapped = event.detail > 0 ? { x: event.clientX, y: event.clientY } : undefined;
}, { capture: true });
addEventListener("keydown", () => (tapped = ignored = undefined), { capture: true });
