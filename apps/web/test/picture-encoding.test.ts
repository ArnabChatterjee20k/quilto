import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startEncoding } from "../src/picture-encoding.ts";

vi.mock("../../../crates/imaging/web/picture-encoder.ts", () => ({
  PictureEncoder: { create: async () => ({ writeStrip: (rgba: Uint8ClampedArray) => Uint8Array.of(rgba[0]!, 100), finish: () => Uint8Array.of(200) }) },
}));

/** Answers when it is told to. */
class FakeWorker {
  static last: FakeWorker;
  static hasScript: boolean | "silent" = true;
  onmessage!: (event: { data: unknown }) => void;
  onerror!: (event: { message: string; preventDefault(): void }) => void;
  readonly requests: unknown[] = [];
  isStopped = false;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(request: unknown) {
    this.requests.push(request);
    if (this.requests.length === 1) queueMicrotask(() => {
      if (FakeWorker.hasScript === "silent") return;
      if (FakeWorker.hasScript) this.answer("ready");
      else this.crash();
    });
  }
  answer(data: unknown) {
    this.onmessage({ data });
  }
  crash() {
    this.onerror({ message: "crashed", preventDefault() {} });
  }
  terminate() {
    this.isStopped = true;
  }
}

beforeEach(() => {
  FakeWorker.hasScript = true;
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
});
afterEach(() => vi.unstubAllGlobals());

const strip = (value: number) => new Uint8ClampedArray(100).fill(value);

async function start({ side = 4000, most = 250, onBytes }: { side?: number; most?: number; onBytes?: () => void } = {}) {
  const file: number[] = [];
  const encoding = await startEncoding({} as WebAssembly.Module, { width: side, height: side, dpi: 300, format: "png" }, onBytes ?? ((bytes) => file.push(...bytes)), "worker.js", most);
  return { file, encoding };
}

const isDone = async (promise: Promise<unknown>) => {
  let done = false;
  void promise.then(() => (done = true), () => {});
  await new Promise((resolve) => setTimeout(resolve));
  return done;
};

it("lets the drawing go on until too much is waiting, and writes in order", async () => {
  const { file, encoding } = await start();
  const written = [1, 2, 3].map((value) => encoding.write(strip(value)));
  expect(await Promise.all(written.map(isDone))).toEqual([true, true, false]);
  FakeWorker.last.answer(Uint8Array.of(1));
  await written[2];
  const finished = encoding.finish();
  FakeWorker.last.answer(Uint8Array.of(2));
  FakeWorker.last.answer(Uint8Array.of(3));
  expect(await isDone(finished)).toBe(false);
  FakeWorker.last.answer(Uint8Array.of(4));
  await finished;
  expect(file).toEqual([1, 2, 3, 4]);
  encoding.dispose();
  expect(FakeWorker.last.isStopped).toBe(true);
});

it("encodes in between for a small picture, when nothing may wait, and when the worker doesn't start or never says so", async () => {
  for (const [options, hasScript] of [[{ side: 500 }, true], [{ most: 0 }, true], [{}, false], [{}, "silent"]] as const) {
    FakeWorker.hasScript = hasScript;
    const { file, encoding } = await start(options);
    await encoding.write(strip(7));
    await encoding.finish();
    expect(file).toEqual([7, 100, 200]);
  }
});

it("ends with what went wrong, while it waits and afterwards", async () => {
  const { encoding } = await start({ most: 50 });
  const written = encoding.write(strip(1));
  FakeWorker.last.crash();
  await expect(written).rejects.toThrow("crashed");
  await expect(encoding.write(strip(2))).rejects.toThrow("crashed");
  await expect(encoding.finish()).rejects.toThrow("crashed");
});

it("ends when the file can't be written, as with a full disk", async () => {
  const full = new DOMException("The disk is full", "QuotaExceededError");
  const { encoding } = await start({ most: 50, onBytes: () => { throw full; } });
  const written = encoding.write(strip(1));
  FakeWorker.last.answer(Uint8Array.of(1));
  await expect(written).rejects.toBe(full);
  expect(FakeWorker.last.isStopped).toBe(true);
});
