import { afterEach, beforeEach, expect, test, vi } from "vitest";

/** What the server does with each request. */
let answers: (() => Promise<Response>)[] = [];
const asked: string[] = [];
const caches: (RequestCache | undefined)[] = [];
const file = () => Promise.resolve(new Response("file", { headers: { "content-type": "text/javascript" } }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules(); // Each test starts with a page that holds nothing.
  vi.stubEnv("DEV", false);
  vi.stubGlobal("window", {});
  asked.length = caches.length = 0;
  answers = [];
  vi.stubGlobal("fetch", (address: string, { signal, cache }: RequestInit) => {
    asked.push(address);
    caches.push(cache);
    return Promise.race([(answers.shift() ?? file)(), new Promise((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)))]);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("a part is asked for once, and then it is there for good", async () => {
  const { encoder } = await import("../src/parts.ts");
  expect(encoder.url).toBeUndefined();
  const both = await Promise.all([encoder.load(), encoder.load()]);
  expect(both[0]).toMatch(/^blob:/);
  expect([both[1], encoder.url, await encoder.load()]).toEqual([both[0], both[0], both[0]]);
  expect(asked).toHaveLength(1);
});

test("a connection that stalls ends in a missing part, and the next try is a new one", async () => {
  const [{ encoder }, { MissingPart }] = await Promise.all([import("../src/parts.ts"), import("../src/picture-problem.ts")]);
  answers = [() => new Promise(() => {})];
  const failed = expect(encoder.load()).rejects.toBeInstanceOf(MissingPart);
  await vi.advanceTimersByTimeAsync(15_000);
  await failed;
  expect(await encoder.load()).toMatch(/^blob:/);
});

test("a page instead of the file, or no file, is a missing part", async () => {
  const [{ encoder }, { MissingPart }] = await Promise.all([import("../src/parts.ts"), import("../src/picture-problem.ts")]);
  const page = () => Promise.resolve(new Response("<html>", { headers: { "content-type": "text/html" } }));
  const nothing = () => Promise.resolve(new Response("", { status: 404 }));
  answers = [page, nothing, nothing];
  for (let i = 0; i < 2; i++) await expect(encoder.load()).rejects.toBeInstanceOf(MissingPart);
});

test("a wrong answer that the browser kept is asked for again, past the browser", async () => {
  const { encoder } = await import("../src/parts.ts");
  answers = [() => Promise.resolve(new Response("", { status: 404 }))];
  expect(await encoder.load()).toMatch(/^blob:/);
  expect(caches).toEqual(["force-cache", "reload"]);
});

test("after a failure the next try goes past the browser, too", async () => {
  const { encoder } = await import("../src/parts.ts");
  answers = [() => Promise.reject(new TypeError("offline"))];
  await expect(encoder.load()).rejects.toThrow();
  await encoder.load();
  expect(caches).toEqual(["force-cache", "reload"]);
});

test("whoever joins a request that is stuck gets one of their own", async () => {
  const { loadPartsAhead, pictureWorker } = await import("../src/parts.ts");
  answers = [() => new Promise(() => {})];
  const ahead = loadPartsAhead();
  await vi.advanceTimersByTimeAsync(10_000);
  const joined = pictureWorker.load();
  await vi.advanceTimersByTimeAsync(5000);
  expect(await joined).toMatch(/^blob:/);
  await ahead;
});

test("without a connection the parts are not asked for all the time, but at once when it is back", async () => {
  const { collageFileWorker, loadPartsAhead, noteConnection } = await import("../src/parts.ts");
  answers = [() => Promise.reject(new TypeError("offline"))];
  await loadPartsAhead();
  await loadPartsAhead();
  expect(asked).toHaveLength(1);
  noteConnection();
  await loadPartsAhead();
  expect(asked).toHaveLength(7);
  expect(collageFileWorker.url).toMatch(/^blob:/);
});

test("an app that has all files at hand gives whole addresses, because a worker made from another part can't complete them", async () => {
  vi.stubGlobal("window", { saveFile() {} });
  const { encoder } = await import("../src/parts.ts");
  expect(URL.canParse(encoder.url!)).toBe(true);
});
