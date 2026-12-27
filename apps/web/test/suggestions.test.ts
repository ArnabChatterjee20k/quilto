import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FaceBox } from "@quilto/engine";
import type { DateRequest } from "../src/date-worker.ts";
import { createSuggestions } from "../src/suggestions.ts";

type Faces = readonly FaceBox[] | "to come" | undefined;
const face = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 } as FaceBox;

let asked: string[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // The clock is real, for the test of the speed.
  asked = [];
  vi.stubGlobal("Worker", class {
    onmessage?: (event: { data: unknown }) => void;
    addEventListener() {}
    terminate() {}
    postMessage({ photoId }: DateRequest) {
      asked.push(photoId);
      setTimeout(() => this.onmessage?.({ data: { photoId, at: new Date(2026, 5, 13, 12).getTime(), isOfFile: false } }), 5);
    }
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function started(count: number) {
  const ids = Array.from({ length: count }, (_, i) => `photo-${i}`);
  const state = { isImporting: false, isInUse: false, faces: (() => []) as (id: string) => Faces, sooner: [] as (readonly string[])[] };
  const onReady = vi.fn();
  const suggestions = createSuggestions({
    fileOf: (id) => new File([], id),
    photosOf: (photoIds) => photoIds.map((id) => ({ id, width: 1500, height: 1000 })),
    get isImporting() {
      return state.isImporting;
    },
    findFacesSooner: (photoIds) => state.sooner.push(photoIds),
    foundFacesOf: (id) => state.faces(id),
  }, () => [], () => "gallery", () => state.isInUse, onReady);
  return { ids, state, onReady, suggestions };
}

test("nothing is read while photos arrive or the page is in use", () => {
  const { ids, state, onReady, suggestions } = started(12);
  state.isImporting = true;
  suggestions.goOn(ids);
  vi.advanceTimersByTime(1000);
  state.isImporting = false;
  state.isInUse = true;
  suggestions.goOn(ids);
  vi.advanceTimersByTime(1000);
  expect([asked.length, state.sooner.length]).toEqual([0, 0]);
  state.isInUse = false;
  suggestions.goOn(ids);
  vi.advanceTimersByTime(1000);
  expect(asked).toHaveLength(12);
  expect(onReady).toHaveBeenCalledOnce();
  expect(suggestions.suggested).toHaveLength(30);
});

test("dates are read in parts, so use of the page stops the next part", () => {
  const { ids, state, onReady, suggestions } = started(130);
  suggestions.goOn(ids);
  expect(asked).toHaveLength(0); // The frame that calls it has enough to do.
  vi.advanceTimersByTime(0);
  state.isInUse = true;
  vi.advanceTimersByTime(2000);
  expect(asked).toHaveLength(48);
  state.isInUse = false;
  suggestions.goOn(ids);
  vi.advanceTimersByTime(2000);
  expect(asked).toHaveLength(130);
  expect(onReady).toHaveBeenCalledOnce();
  expect(state.sooner).toHaveLength(1);
  expect(state.sooner[0]).toHaveLength(24);
});

test("they stay the same for the same photos in any order, and are found anew for others", () => {
  const { ids, state, onReady, suggestions } = started(12);
  suggestions.goOn(ids);
  vi.advanceTimersByTime(1000);
  const before = suggestions.suggested;
  state.faces = () => [face, face];
  suggestions.goOn(ids.toReversed());
  expect(suggestions.suggested).toBe(before);
  suggestions.goOn(ids.slice(1));
  expect(suggestions.suggested).toBeUndefined();
  vi.advanceTimersByTime(1000);
  expect(onReady).toHaveBeenCalledTimes(2);
  expect(suggestions.suggested).not.toEqual(before);
});

test("another order of thousands of photos holds nothing up", () => {
  const { ids, state, suggestions } = started(5000);
  suggestions.goOn(ids);
  vi.advanceTimersByTime(60_000);
  expect(suggestions.suggested).toHaveLength(30);
  state.isInUse = true;
  const orders = Array.from({ length: 20 }, (_, i) => (i % 2 ? ids.toReversed() : [...ids]));
  const start = performance.now();
  for (const order of orders) suggestions.goOn(order);
  expect(performance.now() - start).toBeLessThan(400); // About a millisecond each. Putting them in order again would take hundreds.
});

test("somebody who waits gets some without faces that take long, but the wait begins after the import", () => {
  const { ids, state, suggestions } = started(12);
  state.faces = () => "to come";
  state.isImporting = true;
  suggestions.goOn(ids);
  suggestions.noteWaiting(true);
  vi.advanceTimersByTime(16_000);
  state.isImporting = false;
  suggestions.goOn(ids);
  vi.advanceTimersByTime(1000);
  expect(suggestions.suggested).toBeUndefined();
  vi.advanceTimersByTime(15_000);
  expect(suggestions.suggested).toHaveLength(30);
});

test("six are there at once without a face, a date or a color, and the others come behind them", () => {
  const { ids, state, onReady, suggestions } = started(12);
  state.isImporting = true;
  suggestions.goOn(ids);
  expect(suggestions.first).toBeUndefined();
  state.isImporting = false;
  state.isInUse = true; // Somebody presses other things meanwhile.
  suggestions.goOn(ids);
  const first = suggestions.first!;
  expect(new Set(first.map(({ presetId }) => presetId)).size).toBe(6);
  expect(first.map(({ presetId }) => presetId)).not.toContain("gallery"); // The collage has it already.
  expect(asked).toEqual([]);
  state.isInUse = false;
  state.faces = () => [face, face, face]; // Others would fit better now.
  suggestions.goOn(ids);
  vi.advanceTimersByTime(1000);
  expect(onReady).toHaveBeenCalledOnce();
  expect(suggestions.suggested!.slice(0, 6)).toEqual(first);
  expect(new Set(suggestions.suggested!.map(({ presetId }) => presetId)).size).toBe(suggestions.suggested!.length);
  expect(suggestions.suggested!.length).toBeGreaterThan(6);
  suggestions.goOn(ids.slice(1));
  expect(suggestions.first).not.toBe(first);
});
