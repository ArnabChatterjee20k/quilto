/** On a website, a new version can take away files that an open page still needs. Then only loading the page again helps. */
let onNewVersion = () => {};
let found: Promise<boolean> | undefined;

const WAIT_MS = 5000;

/** `run` is called once something fails because the page is out of date. */
export function listenForNewVersion(run: () => void): void {
  onNewVersion = run;
  addEventListener("vite:preloadError", () => void hasNewVersion()); // A part of the page itself couldn't be read.
}

/** Whether the website has another version than this page. For after something failed: it asks the server. */
export function hasNewVersion(): Promise<boolean> {
  if (!("document" in globalThis)) return Promise.resolve(false); // In a worker that started this one.
  found ??= (async () => {
    const answer = await fetch(location.href, { cache: "no-store", signal: AbortSignal.timeout(WAIT_MS) });
    const script = answer.ok && scriptOf(new DOMParser().parseFromString(await answer.text(), "text/html"));
    return Boolean(script) && script !== scriptOf(document);
  })().catch(() => false);
  const asked = found;
  return asked.then((isNew) => {
    if (isNew) onNewVersion(); // Each time, because the person can have dismissed it.
    else if (found === asked) found = undefined; // It can come later.
    return isNew;
  });
}

/** Its name is another one in each version. */
const scriptOf = (page: Document) => page.querySelector("script[type=module][src]")?.getAttribute("src");

/** Looks for a new version when the worker doesn't start or crashes. */
export function noteFailures(worker: Worker): Worker {
  worker.addEventListener("error", () => void hasNewVersion());
  return worker;
}
