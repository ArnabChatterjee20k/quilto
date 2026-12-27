import type { KeepRequest } from "./offline-worker.ts";

/**
 * Has the browser keep the website's files, so that it opens without a connection. Call it when the page is at rest. It does nothing where
 * the browser can't, as in some private windows, nor in the desktop app, which brings its files along.
 */
export async function keepForLater(): Promise<void> {
  if (import.meta.env.DEV || window.saveFile !== undefined || !("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}offline-worker.js`);
    await registration.update(); // Each version has its own.
    const worker = registration.installing ?? registration.waiting ?? registration.active;
    if (!worker) return;
    // From then on it sees each file that the page asks for. Those before are told.
    if (worker.state !== "activated") await new Promise<void>((resolve) => worker.addEventListener("statechange", () => worker.state === "activated" && resolve()));
    const loaded = performance.getEntriesByType("resource").map(({ name }) => name);
    worker.postMessage({ loaded } satisfies KeepRequest);
  } catch {
    // It stays as it was. The next visit tries again.
  }
}
