import type { Renderer, SharperCopy } from "@quilto/renderer";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CopyRequest } from "../src/photo-decoder.ts";
import { createSharperPhotos } from "../src/sharper-photos.ts";

const copyOf = (photoId: string, request: number) => ({ photoId, request }) as SharperCopy;
const STILL = 150;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setUp() {
  /** What the renderer still misses. */
  let missing: SharperCopy[] = [];
  const listeners = new Map<string, (event: { buttons: number; isTrusted: boolean }) => void>();
  vi.stubGlobal("addEventListener", (type: string, listener: (event: { buttons: number; isTrusted: boolean }) => void) => listeners.set(type, listener));
  const state = { isImporting: false, isBringingBack: false, isFrameDue: false, asked: 0, partsLeft: 0, uploaded: [] as number[], closed: [] as number[] };
  const waiting: { request: CopyRequest; done(bitmap: ImageBitmap | null): void }[] = [];
  const renderer = {
    updateSharperCopies: () => (state.asked++, missing),
    setSharperCopy: (copy: SharperCopy) => {
      if (state.partsLeft > 0) return state.partsLeft-- > 0;
      state.uploaded.push(copy.request);
      missing = missing.filter(({ request }) => request !== copy.request);
      return false;
    },
  } as unknown as Renderer;
  const decoder = {
    prepare() {},
    makeThumbnails() {},
    makeSharperCopies(requests: readonly CopyRequest[], onMade: (copy: SharperCopy, bitmap: ImageBitmap | null) => void) {
      waiting.splice(0, Infinity, ...requests.map((request) => ({ request, done: (bitmap: ImageBitmap | null) => onMade(request.copy, bitmap) })));
    },
    get unfinishedCopyCount() {
      return waiting.length;
    },
  };
  const photos = { get isImporting() { return state.isImporting; }, get isBringingBack() { return state.isBringingBack; }, fileOf: (id: string) => new File([], id) };
  const sharper = createSharperPhotos(renderer, photos, decoder, () => {}, () => state.isFrameDue);
  return {
    sharper, state,
    miss: (...copies: SharperCopy[]) => (missing = copies),
    point: (type: string, buttons: number, isTrusted = true) => listeners.get(type)?.({ buttons, isTrusted }),
    waiting: () => waiting.map(({ request }) => request.copy.request),
    finish(isReadable = true) {
      const { request, done } = waiting.shift()!;
      done(isReadable ? ({ close: () => state.closed.push(request.copy.request) } as unknown as ImageBitmap) : null);
    },
  };
}

test("asks once everything has been still for a moment, not while something moves", () => {
  const { sharper, state, miss, waiting } = setUp();
  miss(copyOf("a", 1));
  for (let i = 0; i < 5; i++) {
    sharper.postpone();
    vi.advanceTimersByTime(STILL - 1);
  }
  expect(state.asked).toBe(0);
  vi.advanceTimersByTime(1);
  expect(state.asked).toBe(1);
  expect(waiting()).toEqual([1]);
  sharper.postpone();
  expect(waiting()).toEqual([]);
});

test("waits for a drag to end, and for an import", () => {
  const { sharper, state, point } = setUp();
  point("pointerdown", 1);
  vi.advanceTimersByTime(STILL * 3);
  expect(state.asked).toBe(0);
  point("pointerup", 0);
  state.isImporting = true;
  vi.advanceTimersByTime(STILL);
  expect(state.asked).toBe(0);
  state.isImporting = false;
  sharper.postpone();
  vi.advanceTimersByTime(STILL);
  expect(state.asked).toBe(1);
});

test("waits for thumbnails that are brought back, and goes on by itself", () => {
  const { sharper, state } = setUp();
  state.isBringingBack = true;
  sharper.postpone();
  vi.advanceTimersByTime(STILL * 5);
  expect(state.asked).toBe(0);
  state.isBringingBack = false;
  vi.advanceTimersByTime(STILL);
  expect(state.asked).toBe(1);
});

test("waits for a frame that is due, because it can bring another view", () => {
  const { sharper, state } = setUp();
  sharper.postpone();
  state.isFrameDue = true;
  vi.advanceTimersByTime(STILL * 3);
  expect(state.asked).toBe(0);
  state.isFrameDue = false; // It brought nothing new, so nobody postpones.
  vi.advanceTimersByTime(STILL);
  expect(state.asked).toBe(1);
});

test("a touch that the browser takes over counts as let go", () => {
  const { state, point } = setUp();
  point("pointerdown", 1);
  point("pointercancel", 0);
  vi.advanceTimersByTime(STILL);
  expect(state.asked).toBe(1);
});

test("a press that the page sent itself doesn't count", () => {
  const { state, point } = setUp();
  point("pointerdown", 1);
  point("pointerup", 0);
  point("pointerdown", 1, false);
  vi.advanceTimersByTime(STILL);
  expect(state.asked).toBe(1);
});

test("uploads one at a time, never while something moves, and asks again until nothing is missing", () => {
  const { sharper, state, miss, point, finish, waiting } = setUp();
  miss(copyOf("a", 1), copyOf("b", 2), copyOf("c", 3));
  sharper.postpone();
  vi.advanceTimersByTime(STILL);
  finish();
  finish();
  expect(sharper.uploadNext()).toBe(true);
  expect(state).toMatchObject({ uploaded: [1], closed: [1], asked: 1 });

  point("pointerdown", 1);
  expect(sharper.uploadNext()).toBe(false);
  expect(state.uploaded).toEqual([1]);
  point("pointerup", 0);
  vi.advanceTimersByTime(STILL);
  expect(waiting()).toEqual([3]); // 2 is made already and is not made again.
  sharper.uploadNext();
  finish();
  sharper.uploadNext();
  expect(state).toMatchObject({ uploaded: [1, 2, 3], closed: [1, 2, 3], asked: 3 });
});

test("a copy that comes in parts is kept until the last one, also when something moves in between", () => {
  const { sharper, state, miss, finish } = setUp();
  miss(copyOf("a", 1));
  sharper.postpone();
  vi.advanceTimersByTime(STILL);
  finish();
  state.partsLeft = 2;
  expect(sharper.uploadNext()).toBe(true);
  sharper.postpone();
  expect(sharper.uploadNext()).toBe(false);
  expect(state).toMatchObject({ partsLeft: 1, closed: [] });
  vi.advanceTimersByTime(STILL);
  expect(sharper.uploadNext()).toBe(true);
  expect(sharper.isDone).toBe(false);
  expect(sharper.uploadNext()).toBe(false);
  expect(state).toMatchObject({ uploaded: [1], closed: [1] });
  expect(sharper.isDone).toBe(true);
});

test("skips a photo whose file can't be read any more instead of asking for ever", () => {
  const { sharper, state, miss, finish, waiting } = setUp();
  miss(copyOf("gone", 1));
  sharper.postpone();
  vi.advanceTimersByTime(STILL);
  finish(false);
  expect(state.asked).toBe(2);
  expect(waiting()).toEqual([]);
});
