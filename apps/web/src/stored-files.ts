const stored = new WeakSet<File>();

/** This file came out of the storage. The person can't have moved or deleted it. */
export function noteStored(file: File): void {
  stored.add(file);
}

/** Safari, and every browser on an iPhone. */
export const isInWebKit = () => navigator.vendor?.startsWith("Apple") ?? false;

/**
 * WebKit can't read a stored file that was copied from another one once that is deleted, but only until the browser is started anew. New
 * copies don't have that, and older ones still can. So when it can't be read, nothing is lost.
 */
export const comesBackByRestart = (file: File) => isInWebKit() && stored.has(file);

/** The desktop app is no browser. */
export const restartIt = () => (window.saveFile ? "Close Quilto and open it again" : "Quit your browser completely and open it again");
