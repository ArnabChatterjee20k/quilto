import { build } from "vite";
import type { RolldownOutput } from "rolldown";

// A small model of what keeping needs from a browser: a database, locks, `localStorage`, timers and files, for pages and
// the workers in them. All of it runs on one clock with one source of chance, so the same seed always does the same.
// When a page goes in WebKit, everything is lost that it hasn't written to the end by then, as measured for #779.

/** The same numbers for the same seed. */
export function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

export class ModelBlob {
  readonly bytes: Uint8Array;
  readonly type: string;
  constructor(parts: readonly unknown[] = [], { type = "" }: { type?: string } = {}) {
    const all = parts.map((part) => (part instanceof ModelBlob ? part.bytes : typeof part === "string" ? new TextEncoder().encode(part) : part instanceof ArrayBuffer ? new Uint8Array(part) : new Uint8Array((part as Uint8Array).buffer, (part as Uint8Array).byteOffset, (part as Uint8Array).byteLength)));
    this.bytes = new Uint8Array(all.reduce((sum, { length }) => sum + length, 0));
    let at = 0;
    for (const one of all) {
      this.bytes.set(one, at);
      at += one.length;
    }
    this.type = type;
  }
  get size() {
    return this.bytes.length;
  }
  slice(start?: number, end?: number) {
    return new ModelBlob([this.bytes.slice(start, end)]);
  }
  async arrayBuffer() {
    return this.bytes.slice().buffer;
  }
  async text() {
    return new TextDecoder().decode(this.bytes);
  }
}

export class ModelFile extends ModelBlob {
  readonly name: string;
  readonly lastModified: number;
  constructor(parts: readonly unknown[], name: string, { type = "", lastModified = 0 }: { type?: string; lastModified?: number } = {}) {
    super(parts, { type });
    this.name = name;
    this.lastModified = lastModified;
  }
}

type Key = string | readonly Key[];
interface Range {
  readonly lower: Key;
  readonly upper: Key;
}

function compare(one: Key, other: Key): number {
  if (typeof one === "string" || typeof other === "string") return typeof one !== "string" ? 1 : typeof other !== "string" ? -1 : one < other ? -1 : one > other ? 1 : 0;
  for (let i = 0; i < Math.min(one.length, other.length); i++) {
    const order = compare(one[i]!, other[i]!);
    if (order !== 0) return order;
  }
  return one.length - other.length;
}

const storeNames = ["collages", "pictures", "originals"] as const;
type StoreName = (typeof storeNames)[number];
type Stores = Record<StoreName, Map<string, { readonly key: Key; readonly value: unknown }>>;

interface Request {
  result?: unknown;
  error?: unknown;
  onsuccess?: () => void;
  onerror?: () => void;
}

class Transaction {
  oncomplete?: () => void;
  onabort?: () => void;
  readonly error = new Error("The transaction was aborted");
  readonly waiting: { readonly request: Request; run(stores: Stores): unknown }[] = [];
  isCommitted = false;
  readonly page: ModelPage;
  readonly begunAt: number;
  readonly names: readonly StoreName[];
  readonly isWriting: boolean;
  constructor(page: ModelPage, names: readonly StoreName[], isWriting: boolean) {
    [this.page, this.names, this.isWriting] = [page, names, isWriting];
    this.begunAt = page.browser.turn;
  }
  objectStore(name: StoreName) {
    const ask = (run: (stores: Stores) => unknown) => {
      const request: Request = {};
      this.waiting.push({ request, run });
      return request;
    };
    const within = (stores: Stores, range?: Range | Key) => [...stores[name].values()]
      .filter(({ key }) => !range || (isRange(range) ? compare(key, range.lower) >= 0 && compare(key, range.upper) <= 0 : compare(key, range) === 0))
      .sort((a, b) => compare(a.key, b.key));
    return {
      get: (key: Key) => ask((stores) => within(stores, key)[0]?.value),
      getKey: (key: Key) => ask((stores) => within(stores, key)[0]?.key),
      getAll: (range?: Range) => ask((stores) => within(stores, range).map(({ value }) => value)),
      getAllKeys: (range?: Range) => ask((stores) => within(stores, range).map(({ key }) => key)),
      put: (value: unknown, key: Key) => ask((stores) => void stores[name].set(JSON.stringify(key), { key, value })),
      delete: (range: Range | Key) => ask((stores) => {
        for (const { key } of within(stores, range)) stores[name].delete(JSON.stringify(key));
      }),
    };
  }
  commit() {
    this.isCommitted = true;
  }
}
const isRange = (range: Range | Key): range is Range => typeof range === "object" && "lower" in range;

interface Lock {
  readonly name: string;
  readonly page: ModelPage;
}

interface ModelEvent {
  readonly at: number;
  readonly order: number;
  readonly page: ModelPage | undefined;
  run(): void;
}

/** Pages of it share what is stored. */
export class ModelBrowser {
  readonly random: () => number;
  readonly isWebKit: boolean;
  now = 1_700_000_000_000;
  /** Counts the events. What began in one of them can't be told from what else happened in it. */
  turn = 0;
  readonly saved = new Map<string, string>();
  stores: Stores = { collages: new Map(), pictures: new Map(), originals: new Map() };
  /** How long the database takes to open. */
  answersAfter = () => 1 + this.random() * 30;
  /** How long each of its steps takes. */
  stepTakes = () => this.random() * 4;
  onStored = () => {};
  #events: ModelEvent[] = [];
  #order = 0;
  #transactions: Transaction[] = [];
  #running = new Set<Transaction>();
  #locks: Lock[] = [];
  #waitingForLocks: { lock: Lock; take(lock: Lock): void }[] = [];
  #ids = 0;

  constructor(random: () => number, isWebKit: boolean) {
    [this.random, this.isWebKit] = [random, isWebKit];
  }

  later(page: ModelPage | undefined, delay: number, run: () => void): number {
    const order = ++this.#order;
    this.#events.push({ at: this.now + Math.max(0, delay), order, page, run });
    return order;
  }

  cancel(order: number | undefined): void {
    this.#events = this.#events.filter((event) => event.order !== order);
  }

  /** Lets this much time go by. */
  async pass(ms: number): Promise<void> {
    const until = this.now + ms;
    while (true) {
      await settled();
      let next: ModelEvent | undefined;
      for (const event of this.#events) if (event.at <= until && (!next || event.at < next.at || (event.at === next.at && event.order < next.order))) next = event;
      if (!next) break;
      this.#events.splice(this.#events.indexOf(next), 1);
      this.now = Math.max(this.now, next.at);
      this.turn++;
      if (next.page?.isAway) next.page.waiting.push(next.run);
      else if (!next.page?.isGone) next.run();
    }
    this.now = until;
  }

  newId(): string {
    return `id-${String(++this.#ids).padStart(6, "0")}`;
  }

  begin(transaction: Transaction): void {
    this.#transactions.push(transaction);
    this.later(undefined, 0, () => this.#runNext());
  }

  /** One that writes has its stores for itself, and all begin in their order. */
  #runNext(): void {
    this.#transactions.forEach((transaction, i) => {
      if (this.#running.has(transaction)) return;
      if (this.#transactions.slice(0, i).some((earlier) => (earlier.isWriting || transaction.isWriting) && earlier.names.some((name) => transaction.names.includes(name)))) return;
      this.#running.add(transaction);
      const own = { ...this.stores };
      for (const name of transaction.names) own[name] = new Map(this.stores[name]);
      this.#step(transaction, own);
    });
  }

  #step(transaction: Transaction, stores: Stores): void {
    this.later(undefined, this.stepTakes(), () => {
      if (!this.#transactions.includes(transaction)) return;
      const next = transaction.waiting.shift();
      if (next) {
        next.request.result = next.run(stores);
        if (!transaction.page.isGone) next.request.onsuccess?.();
        return this.#step(transaction, stores);
      }
      if (transaction.isWriting) for (const name of transaction.names) this.stores[name] = stores[name];
      this.#end(transaction);
      if (transaction.isWriting) this.onStored();
      if (!transaction.page.isGone) transaction.oncomplete?.();
    });
  }

  #end(transaction: Transaction): void {
    this.#transactions.splice(this.#transactions.indexOf(transaction), 1);
    this.#running.delete(transaction);
    this.later(undefined, 0, () => this.#runNext());
  }

  /** What isn't committed ends. In WebKit, neither is what began just now, and of the rest only some gets through. */
  letGo(page: ModelPage): void {
    for (const transaction of this.#transactions.filter((one) => one.page === page))
      if (!transaction.isCommitted || (this.isWebKit && (transaction.begunAt === this.turn || this.random() < 0.5))) this.#end(transaction);
    this.#waitingForLocks = this.#waitingForLocks.filter(({ lock }) => lock.page !== page);
    for (const lock of this.#locks.filter((one) => one.page === page)) this.#release(lock);
  }

  #release(lock: Lock): void {
    this.#locks = this.#locks.filter((one) => one !== lock);
    const i = this.#waitingForLocks.findIndex(({ lock: { name } }) => !this.#locks.some((one) => one.name === name));
    if (i < 0) return;
    const [next] = this.#waitingForLocks.splice(i, 1);
    this.#locks.push(next!.lock);
    this.later(next!.lock.page, 0, () => next!.take(next!.lock));
  }

  locksOf(page: ModelPage) {
    return {
      query: async () => ({ held: this.#locks.map(({ name }) => ({ name })) }),
      request: (name: string, ...rest: unknown[]) => new Promise((resolve, reject) => {
        const run = rest.at(-1) as (lock: Lock | null) => unknown;
        const { ifAvailable = false, signal } = (rest.length > 1 ? rest[0] : {}) as { ifAvailable?: boolean; signal?: { after: number } };
        const lock: Lock = { name, page };
        const take = (taken: Lock | null) => void (async () => run(taken))().finally(() => taken && this.#release(taken)).then(resolve, reject);
        if (!this.#locks.some((one) => one.name === name)) {
          this.#locks.push(lock);
          return this.later(page, 0, () => take(lock));
        }
        if (ifAvailable) return this.later(page, 0, () => take(null));
        const waiting = { lock, take };
        this.#waitingForLocks.push(waiting);
        if (signal) this.later(page, signal.after, () => {
          if (!this.#waitingForLocks.includes(waiting)) return;
          this.#waitingForLocks.splice(this.#waitingForLocks.indexOf(waiting), 1);
          reject(new Error("It took too long"));
        });
      }),
    };
  }
}

/** Until nothing is left to do but wait for the clock. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

type Listener = (event: object) => void;

/** One page of a tab, from its start until it goes. */
export class ModelPage {
  readonly browser: ModelBrowser;
  /** The tab's own storage. */
  readonly tab: Map<string, string>;
  isGone = false;
  isVisible = true;
  /** Another address is shown, and Back can bring it again. */
  isAway = false;
  /** What happens for it meanwhile. */
  readonly waiting: (() => void)[] = [];
  onReload = () => {};
  /** In a browser other than WebKit, the worker still does what it was told. */
  #worker: ModelPage | undefined;
  #listeners = new Map<string, Listener[]>();

  constructor(browser: ModelBrowser, tab: Map<string, string>) {
    [this.browser, this.tab] = [browser, tab];
  }

  tell(type: string, event: object = {}): void {
    for (const listener of this.#listeners.get(type) ?? []) listener(event);
  }

  setVisible(isVisible: boolean): void {
    this.isVisible = isVisible;
    this.tell("visibilitychange");
  }

  /** Closed, reloaded or left. */
  go(): void {
    this.setVisible(false);
    this.tell("pagehide", { persisted: false });
    this.end();
    const worker = this.#worker;
    if (worker) this.browser.later(undefined, 20, () => worker.end());
  }

  /** To another address. In WebKit, the page hears only after `pagehide` that it is hidden, sometimes in the same millisecond. */
  async goAway(hiddenAfter: number): Promise<void> {
    this.tell("pagehide", { persisted: true });
    this.browser.now += hiddenAfter;
    this.setVisible(false);
    await settled();
    this.isAway = true;
  }

  comeBack(): void {
    this.isAway = false;
    for (const run of this.waiting.splice(0)) this.browser.later(this, 0, run);
    this.setVisible(true);
    this.tell("pageshow", { persisted: true });
  }

  kill(): void {
    this.#worker?.end();
    this.end();
  }

  end(): void {
    this.isGone = true;
    this.browser.letGo(this);
  }

  /** What the scripts of keeping use of a browser. */
  globals(): Record<string, unknown> {
    const { browser } = this;
    const storage = (map: Map<string, string>) => new Proxy({
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
    }, { ownKeys: () => [...map.keys()], getOwnPropertyDescriptor: (_, key) => (map.has(key as string) ? { enumerable: true, configurable: true, value: map.get(key as string) } : undefined) });
    const addEventListener = (type: string, listener: Listener) => void this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
    const isVisible = () => this.isVisible;
    const startWorker = () => this.#startWorker();
    return {
      window: {}, document: { addEventListener, get visibilityState() { return isVisible() ? "visible" : "hidden"; } },
      addEventListener, localStorage: storage(browser.saved), sessionStorage: storage(this.tab), location: { href: "http://quilto.test/", reload: () => this.onReload() },
      navigator: { vendor: browser.isWebKit ? "Apple Computer, Inc." : "Google Inc.", locks: browser.locksOf(this), storage: { persist: async () => true, estimate: async () => ({ usage: 0, quota: 1e12 }) } },
      setTimeout: (run: () => void, delay = 0) => browser.later(this, delay, run), clearTimeout: (timer: number) => browser.cancel(timer),
      performance: { now: () => browser.now }, Date: class extends Date { static override now() { return browser.now; } }, crypto: { randomUUID: () => browser.newId() },
      AbortSignal: { timeout: (after: number) => ({ after }) }, Blob: ModelBlob, File: ModelFile, createImageBitmap: async () => ({ close() {} }), console: { ...console, warn() {} },
      IDBKeyRange: { bound: (lower: Key, upper: Key): Range => ({ lower, upper }) },
      indexedDB: {
        open: () => {
          const request: Request = { result: { transaction: (names: StoreName | readonly StoreName[], mode?: string) => {
            const transaction = new Transaction(this, typeof names === "string" ? [names] : names, mode === "readwrite");
            browser.begin(transaction);
            return transaction;
          } } };
          browser.later(this, browser.answersAfter(), () => request.onsuccess?.());
          return request;
        },
      },
      Worker: function () { return startWorker(); }, startInFrame: startWorker,
    };
  }

  #startWorker() {
    // The frame of WebKit goes with its page.
    const inside = new ModelPage(this.browser, this.tab);
    this.#worker = inside;
    let isEnded = false;
    const outside = {
      onmessage: undefined as ((event: { data: unknown }) => void) | undefined,
      postMessage: (data: unknown) => void this.browser.later(inside, 0, () => inside.tell("message", { data })),
      terminate: () => {
        isEnded = true;
        inside.end();
      },
    };
    run(scripts!.worker, { ...inside.globals(), postMessage: (data: unknown) => this.browser.later(this, 0, () => isEnded || outside.onmessage?.({ data })) });
    return outside;
  }
}

let scripts: { readonly page: string; readonly worker: string } | undefined;

/** Runs a script with these in place of the browser's own. */
const run = (script: string, globals: Record<string, unknown>) => new Function(...Object.keys(globals), `${script}\nreturn typeof script === "undefined" ? undefined : script;`)(...Object.values(globals)) as unknown;

/** Runs `createCollageKeeping` in this page. */
export function keepingIn<Module>(page: ModelPage): Module {
  return run(scripts!.page, page.globals()) as Module;
}

export async function buildKeeping(): Promise<void> {
  const bundle = async (entry: string) => {
    const built = await build({
      configFile: false, logLevel: "error",
      plugins: [{
        name: "model", enforce: "pre",
        resolveId: (id) => (id.endsWith("?worker&url") ? "\0url" : id.endsWith("/worker-in-frame.ts") ? "\0frame" : undefined),
        load: (id) => (id === "\0url" ? `export default "keeping-worker.js";` : id === "\0frame" ? "export const runInFrame = () => startInFrame();" : undefined),
      }],
      build: { write: false, minify: false, target: "esnext", lib: { entry, formats: ["iife"], name: "script", fileName: "script" } },
    }) as RolldownOutput[];
    return built[0]!.output[0].code;
  };
  const source = (name: string) => new URL(`../src/${name}.ts`, import.meta.url).pathname;
  scripts = { page: await bundle(source("collage-keeping")), worker: await bundle(source("keeping-worker")) };
}
