/** The second of two quick taps comes within this time. */
const SECOND_TAP_MS = 400;
let cover: HTMLElement | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Call it when a tap puts something else under the finger. For a moment nothing on the page can be pressed there. Keys work all the time. */
export function ignoreSecondTap(): void {
  if (!cover) {
    cover = document.createElement("div");
    cover.id = "second-tap";
    // No click may follow when it is gone, and the focus stays where it is.
    for (const type of ["touchstart", "mousedown"]) cover.addEventListener(type, (event) => event.preventDefault(), { passive: false });
  }
  clearTimeout(timer);
  document.body.append(cover);
  timer = setTimeout(() => cover!.remove(), SECOND_TAP_MS);
}
