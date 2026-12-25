import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createGraphicsPreparation } from "../src/graphics-preparation.ts";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const LONG = 1000;

function setUp() {
  const state = { mayGoOn: true, isCalm: true, isActive: false, done: [] as string[], ends: 0 };
  let finish: (() => void) | undefined;
  const step = (name: string) => () => {
    state.done.push(name);
    return new Promise<void>((resolve) => (finish = resolve));
  };
  const failing = async () => {
    state.done.push("failing");
    throw new Error("No graphics");
  };
  const preparation = createGraphicsPreparation([step("a"), failing, step("b")], () => state.mayGoOn, () => state.isCalm, () => state.isActive, () => state.ends++);
  return { state, preparation, async finishStep() {
    finish!();
    await vi.advanceTimersByTimeAsync(LONG);
  } };
}

test("takes one step after the other, and goes on after one that fails", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const { state, preparation, finishStep } = setUp();
  preparation.goOn();
  preparation.goOn();
  await vi.advanceTimersByTimeAsync(LONG);
  expect(state.done).toEqual(["a"]);
  expect(preparation.isUnderway).toBe(true);
  await finishStep();
  expect(state.done).toEqual(["a", "failing", "b"]);
  await finishStep();
  expect(preparation.isUnderway).toBe(false);
  expect(state.ends).toBe(1);
  preparation.goOn();
  expect(state.done.length).toBe(3);
});

test("starts nothing new once it may not, and does the rest later", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const { state, preparation, finishStep } = setUp();
  state.mayGoOn = false;
  preparation.goOn();
  expect(preparation.isUnderway).toBe(false);
  state.mayGoOn = true;
  preparation.goOn();
  state.mayGoOn = false; // Photos were chosen.
  await finishStep();
  expect(state.done).toEqual(["a"]);
  expect(preparation.isUnderway).toBe(false);
  expect(state.ends).toBe(1);
  state.mayGoOn = true;
  preparation.goOn();
  await vi.advanceTimersByTimeAsync(LONG);
  expect(state.done).toEqual(["a", "failing", "b"]);
});

test("waits until it's calm, but not forever", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const { state, preparation, finishStep } = setUp();
  state.isCalm = false;
  preparation.goOn();
  await vi.advanceTimersByTimeAsync(900);
  expect(state.done).toEqual([]);
  expect(preparation.isUnderway).toBe(true);
  await vi.advanceTimersByTimeAsync(200); // The previews wait for the first step, so it is soon.
  expect(state.done).toEqual(["a"]);
  await finishStep();
  await vi.advanceTimersByTimeAsync(7000);
  expect(state.done).toEqual(["a"]);
  await vi.advanceTimersByTimeAsync(2000);
  expect(state.done).toContain("b");
});

test("starts nothing while somebody does something, however long that takes", async () => {
  const { state, preparation } = setUp();
  state.isActive = true;
  preparation.goOn();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(state.done).toEqual([]);
  state.isActive = false;
  await vi.advanceTimersByTimeAsync(100);
  expect(state.done).toEqual(["a"]);
});

test("does everything again after the graphics stopped, also in the middle of a step", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const { state, preparation, finishStep } = setUp();
  preparation.goOn();
  preparation.startAgain();
  await finishStep();
  expect(state.done).toEqual(["a", "a"]);
  await finishStep();
  await finishStep();
  expect(state.done).toEqual(["a", "a", "failing", "b"]);
  expect(preparation.isUnderway).toBe(false);
});
