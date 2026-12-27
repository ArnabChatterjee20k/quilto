/**
 * Lets the website open without a connection. The browser runs it beside the pages and asks it for every file. It is a plain script, because
 * not every browser runs a module here, so it imports nothing.
 *
 * The page itself always comes from the network when that answers, so that a new version wins. What was kept is only for when it doesn't.
 */
interface Lasting extends Event {
  waitUntil(until: Promise<unknown>): void;
}
interface Asking extends Lasting {
  readonly request: Request;
  readonly preloadResponse?: Promise<Response | undefined>;
  respondWith(answer: Promise<Response>): void;
}
const own = globalThis as unknown as {
  readonly registration: ServiceWorkerRegistration;
  readonly clients: { claim(): Promise<void> };
  skipWaiting(): Promise<void>;
  addEventListener(type: "install" | "activate", listener: (event: Lasting) => void): void;
  addEventListener(type: "fetch", listener: (event: Asking) => void): void;
  addEventListener(type: "message", listener: (event: Lasting & MessageEvent<KeepRequest>) => void): void;
};

/** What a page sends once it has started: the files it has loaded, by their addresses. */
export interface KeepRequest {
  readonly loaded: readonly string[];
}

/** The build puts the names of this version's files here (see `vite.config.ts`). */
const files = new Set("__FILES__".split(","));
/** Those without which a kept collage can't be opened or saved. Others are kept once somebody has used them. */
const needed = "__NEEDED__".split(",");

const CACHE = "quilto-files";
/** Longer than a slow phone needs for the first answer. Then the kept page opens instead. */
const TOO_LONG_MS = 5000;
const page = own.registration.scope;
const assets = `${page}assets/`;

own.addEventListener("install", () => void own.skipWaiting());
// With the preload, the browser asks for the page while this starts, so opening it doesn't take longer.
own.addEventListener("activate", (event) => event.waitUntil(Promise.all([own.clients.claim(), own.registration.navigationPreload?.enable()])));

own.addEventListener("fetch", (event) => {
  const { method, mode, url } = event.request;
  if (method !== "GET") return;
  if (mode === "navigate") event.respondWith(openPage(event));
  else if (url.startsWith(assets)) event.respondWith(readFile(event));
});

own.addEventListener("message", (event) => event.waitUntil(keepVersion(event.data.loaded).catch(() => {}))); // Without room or connection, what was kept before stays.

async function openPage(event: Asking): Promise<Response> {
  const asked = askNetwork(event);
  const answer = await Promise.race([asked.catch(() => undefined), new Promise<undefined>((resolve) => setTimeout(resolve, TOO_LONG_MS))]);
  if (answer && answer.status < 500) return answer;
  const { origin, pathname } = new URL(event.request.url);
  const isPage = [page, `${page}index.html`].includes(origin + pathname);
  return (isPage ? await keptAnswer(page) : undefined) ?? asked;
}

async function askNetwork({ request, preloadResponse }: Asking): Promise<Response> {
  return await preloadResponse ?? fetch(request);
}

/** A file has another name in each version, so a kept one is always right. */
async function readFile(event: Asking): Promise<Response> {
  const { request } = event;
  const address = withoutSearch(request.url);
  const kept = await keptAnswer(address);
  if (kept && request.cache !== "reload") return kept;
  try {
    const answer = await fetch(request);
    if (isFile(answer)) event.waitUntil(keep(address, answer.clone()).catch(() => {}));
    return answer;
  } catch (error) {
    if (kept) return kept;
    throw error;
  }
}

/** Keeps all of a version before its page, so that there is never a page without its files. */
async function keepVersion(loaded: readonly string[]): Promise<void> {
  const answer = await fetch(page, { cache: "no-cache" });
  if (!answer.ok) return;
  const text = await answer.text();
  const script = /<script type="module"[^>]* src="[^"]*assets\/([^"]+)"/.exec(text)?.[1];
  if (!script || !files.has(script)) return; // Another version was published just now. The next visit keeps that one.
  const seen = loaded.map(withoutSearch).filter((url) => url.startsWith(assets)).map((url) => url.slice(assets.length));
  for (const name of new Set([...needed, ...seen])) {
    if (!files.has(name) || await keptAnswer(assets + name)) continue;
    const file = await fetch(assets + name, { priority: "low" });
    if (!isFile(file)) return;
    await keep(assets + name, file);
  }
  const cache = await caches.open(CACHE);
  await cache.put(page, new Response(text, { headers: { "content-type": "text/html; charset=utf-8" } }));
  for (const { url } of await cache.keys()) if (url !== page && !files.has(url.slice(assets.length))) await cache.delete(url);
}

/** A page can come instead of a file. */
const isFile = (answer: Response) => answer.status === 200 && !answer.headers.get("content-type")?.startsWith("text/html");

const withoutSearch = (url: string) => url.replace(/[?#].*/, "");

const keep = async (address: string, answer: Response) => (await caches.open(CACHE)).put(address, answer);

/** Nothing when the storage doesn't work, as in some private windows. */
const keptAnswer = async (address: string) => {
  try {
    return await (await caches.open(CACHE)).match(address, { ignoreVary: true });
  } catch {
    return undefined;
  }
};
