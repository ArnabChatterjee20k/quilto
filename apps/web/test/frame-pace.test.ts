import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createFramePace } from "../src/frame-pace.ts";

/** What the browser does: runs the frame, then puts it on the screen, then delivers messages. */
let frames: (() => void)[] = [];
let messages: (() => void)[] = [];
function browserFrame(costMs: number): void {
  for (const frame of frames.splice(0)) frame();
  vi.advanceTimersByTime(costMs);
  for (const message of messages.splice(0)) message();
}

beforeEach(() => {
  vi.useFakeTimers();
  frames = [];
  messages = [];
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));
  vi.stubGlobal("MessageChannel", class {
    port1: { onmessage?: () => void } = {};
    port2 = { postMessage: () => messages.push(() => this.port1.onmessage!()) };
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("arriving photos wait as long as the last frame took, also when they came during it", () => {
  const draw = vi.fn();
  const pace = createFramePace(draw);
  pace.whenFree();
  expect(frames).toHaveLength(1); // Nothing was drawn before, so there is nothing to wait for.
  draw.mockImplementationOnce(() => pace.whenFree());
  browserFrame(200);
  vi.advanceTimersByTime(199);
  expect(frames).toHaveLength(0);
  vi.advanceTimersByTime(1);
  expect(frames).toHaveLength(1);
  browserFrame(4);
  vi.advanceTimersByTime(4);
  pace.whenFree();
  expect(frames).toHaveLength(1);
  expect(draw).toHaveBeenCalledTimes(2);
});

test("after a frame that was held up, arriving photos wait half a second and no longer", () => {
  const pace = createFramePace(() => {});
  pace.soon();
  browserFrame(60_000);
  pace.whenFree();
  vi.advanceTimersByTime(499);
  expect(frames).toHaveLength(0);
  vi.advanceTimersByTime(1);
  expect(frames).toHaveLength(1);
});

test("what a person does never waits, and takes the photos along", () => {
  const draw = vi.fn();
  const pace = createFramePace(draw);
  pace.soon();
  browserFrame(500);
  pace.whenFree();
  expect(frames).toHaveLength(0);
  pace.soon();
  pace.soon();
  expect(frames).toHaveLength(1);
  browserFrame(500);
  vi.advanceTimersByTime(5000);
  expect(frames).toHaveLength(0); // The photos were drawn with it.
  expect(draw).toHaveBeenCalledTimes(2);
});

test("photos that arrive again and again are drawn, however often a person changes something", () => {
  const draw = vi.fn();
  const pace = createFramePace(draw);
  for (let i = 0; i < 50; i++) {
    pace.whenFree();
    if (i % 3 === 0) pace.soon();
    vi.advanceTimersByTime(30);
    browserFrame(20);
  }
  vi.advanceTimersByTime(100);
  browserFrame(1);
  expect(draw.mock.calls.length).toBeGreaterThan(30);
});
