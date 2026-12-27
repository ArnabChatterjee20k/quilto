import type { KeepRequest } from "./offline-worker.ts";

let isRoomForPhotos = false;

/**
 * Has the browser keep the website's files, so that it opens without a connection. Call it when the page is at rest. It does nothing where
 * the browser can't, as in some private windows, nor in the desktop app, which brings its files along.
 */
export async function keepForLater(): Promise<void> {
  if (isRoomForPhotos || import.meta.env.DEV || window.saveFile !== undefined || !("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}offline-worker.js`);
    await registration.update(); // Each version has its own.
    const worker = registration.installing ?? registration.waiting ?? registration.active;
    if (!worker) return;
    // From then on it sees each file that the page asks for. Those before are told. While a page of an earlier version is open, the worker of that one sees them.
    const isReady = () => worker.state === "activated" || (worker.state === "installed" && registration.active !== null);
    if (!isReady()) await new Promise<void>((resolve) => worker.addEventListener("statechange", () => isReady() && resolve()));
    const loaded = performance.getEntriesByType("resource").map(({ name }) => name);
    worker.postMessage((isRoomForPhotos ? { needsRoom: true } : { loaded }) satisfies KeepRequest);
  } catch {
    // It stays as it was. The next visit tries again.
  }
}

/** Gives up those files until the next visit, because a photo doesn't fit on the device. The photo is tried again after a while. */
export function makeRoomForPhotos(): void {
  if (isRoomForPhotos) return;
  isRoomForPhotos = true;
  if (!("serviceWorker" in navigator)) return;
  void navigator.serviceWorker.getRegistration().then((registration) => {
    for (const worker of [registration?.active, registration?.waiting]) worker?.postMessage({ needsRoom: true } satisfies KeepRequest);
  }, () => {});
}
