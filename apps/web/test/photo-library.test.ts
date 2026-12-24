import type { Renderer } from "@quilto/renderer";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PhotoDecoder } from "../src/photo-decoder.ts";
import { createPhotoLibrary } from "../src/photo-library.ts";
import type { ShapeRequest, ShapeResult } from "../src/shape-worker.ts";

const files = (count: number) => Array.from({ length: count }, (_, i) => new File([], `${i}.jpg`));

/** Messages with files that the shape worker has not answered yet. */
let unanswered: (readonly ShapeRequest[])[] = [];
let answer: (data: readonly ShapeResult[]) => void;

beforeEach(() => {
  vi.useFakeTimers();
  unanswered = [];
  vi.stubGlobal("Worker", class {
    onmessage?: (event: { data: readonly ShapeResult[] }) => void;
    constructor() {
      answer = (data) => this.onmessage!({ data });
    }
    postMessage(files: readonly ShapeRequest[]) {
      unanswered.push(files);
    }
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function answerFirst(): void {
  answer(unanswered.shift()!.map(({ photoId }) => ({ photoId, width: 300, height: 200 })));
}

test("files go to the shape worker a few at a time, each message in its own task and several before the first answer", () => {
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, () => {}, () => {});
  library.add(files(1000));
  expect(unanswered).toHaveLength(1);
  vi.advanceTimersToNextTimer();
  expect(unanswered).toHaveLength(2);
  vi.runAllTimers();
  expect(unanswered.length).toBeGreaterThan(4);
  expect(unanswered.length).toBeLessThan(20);
  expect(Math.max(...unanswered.map((message) => message.length))).toBeLessThan(20);

  const before = unanswered.length;
  answerFirst();
  vi.runAllTimers();
  expect(unanswered).toHaveLength(before);
});

test("the layout changes once, when the shapes of all photos are known, also of ones added meanwhile", () => {
  const onShapes = vi.fn();
  const library = createPhotoLibrary({} as Renderer, {} as PhotoDecoder, () => {}, onShapes, () => {});
  const ids = library.add(files(300));
  vi.runAllTimers();
  answerFirst();
  ids.push(...library.add(files(50)));
  while (unanswered.length > 0) {
    expect(onShapes).not.toHaveBeenCalled();
    answerFirst();
    vi.runAllTimers();
  }
  expect(onShapes).toHaveBeenCalledTimes(1);
  expect(library.photosOf(ids).every(({ width, height }) => width === 300 && height === 200)).toBe(true);

  library.add(files(1));
  answerFirst();
  expect(onShapes).toHaveBeenCalledTimes(2);
});
