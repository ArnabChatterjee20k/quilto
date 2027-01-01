/**
 * Lets the website open without a connection. The browser runs it beside the pages and asks it for every file. It is a plain script, because
 * not every browser runs a module here, so it imports nothing.
 *
 * The page itself always comes from the network when that answers, so that a new version wins. What was kept is only for when it doesn't.
 * It answers only for the page and its files, and stores nothing but under its own name: other websites of the same owner share the address.
 * To turn it off for everybody, see `KEEPS_FILES` in `vite.config.ts`.
 */
interface Lasting extends Event {
  waitUntil(until: Promise<unknown>): void;
}
interface Asking extends Lasting {
  readonly request: Request;
  respondWith(answer: Promise<Response>): void;
}
const own = globalThis as unknown as {
  readonly registration: ServiceWorkerRegistration;
  readonly clients: {
    claim(): Promise<void>;
    matchAll(options: { type: "window"; includeUncontrolled: true }): Promise<readonly { readonly url: string; readonly frameType: string }[]>;
  };
  addEventListener(type: "activate", listener: (event: Lasting) => void): void;
  addEventListener(type: "fetch", listener: (event: Asking) => void): void;
  addEventListener(type: "message", listener: (event: Lasting & MessageEvent<KeepRequest>) => void): void;
};

/** What a page sends: the files it has loaded, by their addresses, once it has started. Or that a photo doesn't fit on the device. */
export type KeepRequest = { readonly loaded: readonly string[] } | { readonly needsRoom: true };

/** The build puts the names of this version's files here (see `vite.config.ts`). */
const files = new Set("__FILES__".split(","));
/** Those without which a kept collage can't be opened or saved. Others are kept once somebody has used them. */
const needed = "__NEEDED__".split(",");

/** Also in `offline-worker-off.js`. */
const CACHE = "quilto-files";
/** With less than that, the room is for photos. Chromium always names more, so the page also says when a photo didn't fit. */
const LEAST_ROOM = 100_000_000;
/** Longer than a slow phone needs for the first answer. Then the kept page opens instead. */
const TOO_LONG_MS = 5000;
const page = own.registration.scope;
const assets = `${page}assets/`;

// While a page of an earlier version is open, the worker of that one goes on answering, for all pages. It does so as this one would. Taking its
// place at once would never end in Safari. A page's message reaches this one all the same.
own.addEventListener("activate", (event) => event.waitUntil(own.clients.claim()));

own.addEventListener("fetch", (event) => {
  const { method, mode, url } = event.request;
  if (method !== "GET") return;
  if (mode === "navigate") {
    const { origin, pathname } = new URL(url);
    if ([page, `${page}index.html`].includes(origin + pathname)) event.respondWith(openPage(event));
  } else if (url.startsWith(assets)) event.respondWith(readFile(event));
});

let isRoomForPhotos = false;
own.addEventListener("message", (event) => {
  isRoomForPhotos = "needsRoom" in event.data;
  event.waitUntil(("needsRoom" in event.data ? caches.delete(CACHE) : keepVersion(event.data.loaded)).catch((error: Error) => {
    if (error.name === "QuotaExceededError") return caches.delete(CACHE);
  }).catch(() => {})); // Without a connection, what was kept before stays.
});

async function openPage(event: Asking): Promise<Response> {
  const asked = fetch(event.request);
  const answer = await Promise.race([asked.catch(() => undefined), new Promise<undefined>((resolve) => setTimeout(resolve, TOO_LONG_MS))]);
  if (answer && answer.status < 500) return answer;
  return await keptAnswer(page) ?? asked;
}

/** A file has another name in each version, so a kept one is always right. */
async function readFile(event: Asking): Promise<Response> {
  const { request } = event;
  const address = withoutSearch(request.url);
  const kept = await keptAnswer(address);
  if (kept && request.cache !== "reload") return kept;
  try {
    const answer = await fetch(request);
    if (isRight(answer, address)) event.waitUntil(keepMore(address, answer.clone()).catch(() => {}));
    return answer;
  } catch (error) {
    if (kept) return kept;
    throw error;
  }
}

/** For what is kept while the room turns out to be needed. */
async function keepIfRoom(address: string, answer: Response): Promise<void> {
  if (!isRoomForPhotos) await keep(address, answer);
  if (isRoomForPhotos) await caches.delete(CACHE);
}

/** Keeps all of a version before its page, so that there is never a page without its files. */
async function keepVersion(loaded: readonly string[]): Promise<void> {
  const { quota, usage } = await navigator.storage.estimate();
  if (quota !== undefined && quota - (usage ?? 0) < LEAST_ROOM) return void (await caches.delete(CACHE));
  const answer = await fetch(page, { cache: "no-cache" });
  if (!isRight(answer, `${page}index.html`)) return;
  const text = await answer.text();
  const script = /<script type="module"[^>]* src="[^"]*assets\/([^"]+)"/.exec(text)?.[1];
  if (!script || !files.has(script)) return; // Another version was published just now. The next visit keeps that one.
  const seen = loaded.map(withoutSearch).filter((url) => url.startsWith(assets)).map((url) => url.slice(assets.length));
  for (const name of new Set([...needed, ...seen])) {
    if (!files.has(name) || await keptAnswer(assets + name)) continue;
    const file = await fetch(assets + name, { priority: "low" });
    if (!isRight(file, assets + name) || isRoomForPhotos) return;
    await keepIfRoom(assets + name, file);
  }
  if (isRoomForPhotos) return;
  await keepIfRoom(page, new Response(text, { headers: { "content-type": "text/html; charset=utf-8" } }));
  // A page of an earlier version can still need its files.
  const open = await own.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (open.filter(({ url, frameType }) => frameType === "top-level" && url.startsWith(page)).length > 1 || isRoomForPhotos) return;
  const cache = await caches.open(CACHE);
  for (const { url } of await cache.keys()) if (url !== page && !files.has(url.slice(assets.length))) await cache.delete(url);
}

const types: Readonly<Record<string, RegExp>> = { html: /^text\/html/, js: /^(text|application)\/javascript/, css: /^text\/css/, json: /^application\/json/, wasm: /^application\/wasm/, webp: /^image\/webp/, woff2: /^(font\/woff2|application\/font-woff2)/ };
/** It is what was asked for, and from this website. Something else can come instead, such as the page where a hotel asks to sign in. */
const isRight = (answer: Response, address: string) =>
  answer.status === 200 && answer.type === "basic" && !answer.redirected && Boolean(types[address.split(".").pop()!]?.test(answer.headers.get("content-type") ?? ""));

const withoutSearch = (url: string) => url.replace(/[?#].*/, "");

const keep = async (address: string, answer: Response) => (await caches.open(CACHE)).put(address, answer);

/** Only beside a version that is kept. Else there was no room. */
async function keepMore(address: string, answer: Response): Promise<void> {
  if (await caches.has(CACHE)) await keep(address, answer);
}

/** Nothing when the storage doesn't work, as in some private windows. */
const keptAnswer = async (address: string) => {
  try {
    return await caches.match(address, { cacheName: CACHE, ignoreVary: true });
  } catch {
    return undefined;
  }
};
