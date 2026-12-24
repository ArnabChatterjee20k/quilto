import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createQuietTime } from "../src/quiet-time.ts";

let listeners: Record<string, (event: { type: string; buttons?: number }) => void> = {};
const happens = (type: string, buttons?: number) => listeners[type]!({ type, ...(buttons !== undefined && { buttons }) });

beforeEach(() => {
  vi.useFakeTimers();
  listeners = {};
  vi.stubGlobal("addEventListener", (type: string, listener: (event: { type: string }) => void) => (listeners[type] = listener));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("it is quiet at first, and again a second after the last wheel step, scrolling, key, word or drag", () => {
  for (const [type, buttons] of [["wheel"], ["scroll"], ["keydown"], ["input"], ["pointermove", 1]] as const) {
    const onQuiet = vi.fn();
    const time = createQuietTime(1000, onQuiet);
    expect(time.isQuiet).toBe(true);
    for (let i = 0; i < 20; i++) {
      happens(type, buttons);
      vi.advanceTimersByTime(900);
      expect(time.isQuiet).toBe(false);
    }
    expect(onQuiet).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(time.isQuiet).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(onQuiet).toHaveBeenCalledTimes(1);
  }
});

test("moving the mouse without a button changes nothing", () => {
  const time = createQuietTime(1000, () => {});
  happens("pointermove", 0);
  expect(time.isQuiet).toBe(true);
});

test("when it runs, it is quiet, however the clock rounds", () => {
  let now = 0;
  vi.stubGlobal("performance", { now: () => now });
  for (let i = 0; i < 2000; i++) {
    const wasQuiet: boolean[] = [];
    const time = createQuietTime(500, () => wasQuiet.push(time.isQuiet));
    const start = (now = i * 1234.1 + 0.1 * (i % 7));
    happens("wheel");
    now = start + 500;
    vi.advanceTimersByTime(500);
    now += 1;
    vi.advanceTimersByTime(5);
    expect(wasQuiet).toEqual([true]);
  }
});
