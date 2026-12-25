import { beforeAll, beforeEach, expect, test, vi } from "vitest";

const listeners = new Map<string, (event: unknown) => void>();
let now = 0;
let ignoreSecondTap: () => void;

beforeAll(async () => {
  vi.stubGlobal("addEventListener", (type: string, listener: (event: unknown) => void) => listeners.set(type, listener));
  vi.stubGlobal("performance", { now: () => now });
  ({ ignoreSecondTap } = await import("../src/second-tap.ts"));
  return () => vi.unstubAllGlobals();
});
beforeEach(() => {
  now += 10_000;
  listeners.get("keydown")!({});
});

/** Whether the page gets it. */
function send(type: "pointerdown" | "click", { x = 100, detail = 1 } = {}): boolean {
  let isStopped = false;
  listeners.get(type)!({ clientX: x, clientY: 100, pointerType: "touch", timeStamp: now, detail, preventDefault() {}, stopPropagation: () => (isStopped = true) });
  return !isStopped;
}

function openWithTap(): void {
  send("pointerdown");
  send("click");
  ignoreSecondTap();
}

test("a second tap at the same place is ignored for a moment, and one elsewhere counts", () => {
  openWithTap();
  now += 100;
  expect([send("pointerdown"), send("click")]).toEqual([false, false]);
  now += 400;
  expect([send("pointerdown"), send("click")]).toEqual([true, true]);

  openWithTap();
  now += 100;
  expect([send("pointerdown", { x: 160 }), send("click", { x: 160 })]).toEqual([true, true]);
});

test("the click of an ignored press is ignored too, also a little later", () => {
  openWithTap();
  now += 390;
  expect(send("pointerdown")).toBe(false);
  now += 80;
  expect(send("click")).toBe(false);
});

test("a click without a press counts after an ignored press, as screen readers send them", () => {
  openWithTap();
  now += 100;
  expect([send("pointerdown"), send("click")]).toEqual([false, false]);
  now += 500;
  expect(send("click", { x: 300 })).toBe(true);
});

test("a second click is ignored also when both presses came before the first", () => {
  send("pointerdown");
  send("pointerdown");
  send("click");
  ignoreSecondTap();
  expect(send("click")).toBe(false);
  expect(send("click", { detail: 0 })).toBe(true); // A key's.
});
