/** A press that comes while the page gets ready. */
let pressed: HTMLElement | undefined;
const keepPress = (event: MouseEvent) => {
  event.preventDefault();
  event.stopImmediatePropagation();
  pressed = event.target as HTMLElement;
};
addEventListener("click", keepPress, { capture: true });

const EMPTY_PICTURE = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";

/** Lets the browser answer and draw before the page goes on getting ready. A picture, because Chromium then counts the page as loaded only once it is ready. WebKit doesn't wait, and can go on at once. */
export function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    const picture = new Image();
    picture.onload = picture.onerror = () => resolve();
    picture.src = EMPTY_PICTURE;
  });
}

/** Call it when only the rest is left, which takes one turn. */
export function passPressOn(): void {
  removeEventListener("click", keepPress, { capture: true });
  if (pressed) setTimeout(() => pressed!.click());
}
