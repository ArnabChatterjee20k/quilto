/** Decoded, a photo of 12 megapixels takes 48 MB. A phone holds only so many at once, in all workers of a page together. */
const LARGE_AT_ONCE = 2;

/** Waits until this worker may decode a large photo, and gives what ends its turn. It ends by itself when the worker does. Each `page` counts for itself, because a phone can stop one in the background in the middle of its turn. */
export function waitForTurn(page: string): Promise<() => void> {
  return new Promise((resolve) => {
    if (!navigator.locks) return resolve(() => {});
    // Whichever is free first. The other requests are withdrawn, or end at once.
    const others = new AbortController();
    for (let i = 0; i < LARGE_AT_ONCE; i++) navigator.locks.request(`quilto-large-photo-${page}-${i}`, { signal: others.signal }, () => {
      if (others.signal.aborted) return undefined;
      others.abort();
      return new Promise<void>((endTurn) => resolve(endTurn));
    }).catch(() => {});
  });
}
