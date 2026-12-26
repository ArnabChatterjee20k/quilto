declare global {
  interface Navigator {
    /** Only in Chromium. */
    readonly scheduling?: { isInputPending(): boolean };
  }
}

const EMPTY_PICTURE = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";

/**
 * Lets the browser answer a press that waits before the page goes on getting ready. Only then, because in each turn the browser also draws the
 * page anew, and all together would be ready later. The turn is a picture, because the page counts as loaded only after it.
 */
export async function nextTurn(): Promise<void> {
  if (!navigator.scheduling?.isInputPending()) return;
  await new Promise<void>((resolve) => {
    const picture = new Image();
    picture.onload = picture.onerror = () => resolve();
    picture.src = EMPTY_PICTURE;
  });
}
