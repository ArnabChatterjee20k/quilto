const EMPTY_PICTURE = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";
/** The picture usually takes a few milliseconds. */
const LONGEST_MS = 50;

/**
 * Lets the browser answer and draw before the page goes on getting ready. A picture and not a message or `scheduler.yield()`, because Chromium
 * then counts the page as loaded only once it is ready. It can stay away, as when someone turned pictures off, so the page never waits longer
 * than a moment for it. WebKit doesn't wait, and can go on at once.
 */
export function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, LONGEST_MS);
    const picture = new Image();
    picture.onload = picture.onerror = () => resolve();
    picture.src = EMPTY_PICTURE;
  });
}
