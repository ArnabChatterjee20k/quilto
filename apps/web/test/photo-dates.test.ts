import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DateAnswer, DateRequest } from "../src/date-worker.ts";
import { standInFor } from "../src/missing-originals.ts";
import { createPhotoDates } from "../src/photo-dates.ts";

let asked: DateRequest[] = [];
let answer: (answer: DateAnswer) => void;
let fail: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  vi.stubGlobal("Worker", class {
    addEventListener() {}
    set onmessage(listen: (event: { data: DateAnswer }) => void) {
      answer = (data) => listen({ data });
    }
    set onerror(listen: () => void) {
      fail = listen;
    }
    terminate(): void {}
    postMessage(request: DateRequest): void {
      asked.push(request);
    }
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the oldest is first, and photos without a date come last, in the order that they had", () => {
  const files = new Map([["lost", standInFor("lost.jpg")], ...["b", "unread", "a"].map((id) => [id, new File([], id)] as const)]);
  const dates = createPhotoDates((id) => files.get(id)!, () => {});
  dates.find(["lost", "b", "a"]);
  vi.runAllTimers();
  expect(asked.map(({ photoId }) => photoId)).toEqual(["b", "a"]);
  answer({ photoId: "b", at: 2, isOfFile: false });
  answer({ photoId: "a", at: 1, isOfFile: false });
  expect(dates.of("lost")).toBeNull();
  expect(dates.of("unread")).toBeUndefined();
  expect(dates.sorted(["lost", "b", "unread", "a"].map((id) => ({ id }))).map(({ id }) => id)).toEqual(["a", "b", "lost", "unread"]);
});

test("after a stop only what is underway is read, and the rest when it is wanted again", () => {
  const ids = Array.from({ length: 40 }, (_, i) => `${i}`);
  const files = new Map(ids.map((id) => [id, new File([], id)]));
  const onDates = vi.fn();
  const dates = createPhotoDates((id) => files.get(id)!, onDates);
  dates.find(ids);
  vi.runAllTimers();
  const underway = asked.length;
  expect(underway).toBeLessThan(40);
  dates.stop();
  for (let i = 0; i < underway; i++) answer({ photoId: asked[i]!.photoId, at: i, isOfFile: false });
  vi.runAllTimers();
  expect(asked.length).toBe(underway);
  expect(dates.isReading).toBe(false);

  onDates.mockClear();
  dates.find(ids);
  for (let i = underway; i < 40; i++) {
    vi.runAllTimers();
    answer({ photoId: asked[i]!.photoId, at: i, isOfFile: false });
  }
  expect(asked.map(({ photoId }) => photoId)).toEqual(ids);
  expect(onDates).toHaveBeenCalledOnce();
});

test("when they can't be read it ends, keeps what is known, and tries again only after a stop", () => {
  const ids = Array.from({ length: 40 }, (_, i) => `${i}`);
  const files = new Map(ids.map((id) => [id, new File([], id)]));
  const onDates = vi.fn(() => dates.find(ids)); // As the list does, which must not go round and round.
  const dates = createPhotoDates((id) => files.get(id)!, onDates);
  dates.find(ids);
  vi.runAllTimers();
  answer({ photoId: "0", at: 5, isOfFile: false });
  fail();
  vi.runAllTimers();
  expect(onDates).toHaveBeenCalledOnce();
  expect([dates.isReading, dates.hasFailed]).toEqual([false, true]);
  expect(dates.of("0")).toEqual({ at: 5, isOfFile: false });
  expect(dates.of("1")).toBeUndefined();

  dates.stop();
  asked = [];
  dates.find(ids);
  vi.runAllTimers();
  expect(dates.hasFailed).toBe(false);
  for (let i = 0; i < 39; i++) {
    answer({ photoId: asked[i]!.photoId, at: i, isOfFile: false });
    vi.runAllTimers();
  }
  expect(asked.map(({ photoId }) => photoId)).toEqual(ids.slice(1));
  expect(dates.isReading).toBe(false);
});
