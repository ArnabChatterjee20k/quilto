import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { waitForTurn } from "../src/large-photos.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve));

/** As in browsers: a request that waits can be withdrawn, and one that is granted can't. Not every Node has them. */
const held = new Set<string>();
beforeEach(() => {
  held.clear();
  const waiting: { name: string; signal: AbortSignal; run: () => unknown; reject: (reason: unknown) => void }[] = [];
  const grant = () => {
    for (const request of [...waiting]) {
      if (held.has(request.name)) continue;
      waiting.splice(waiting.indexOf(request), 1);
      if (request.signal.aborted) {
        request.reject(request.signal.reason);
        continue;
      }
      held.add(request.name);
      void Promise.resolve(request.run()).then(() => (held.delete(request.name), queueMicrotask(grant)));
    }
  };
  const request = (name: string, { signal }: { signal: AbortSignal }, run: () => unknown) => new Promise((_, reject) => {
    waiting.push({ name, signal, run, reject });
    queueMicrotask(grant);
  });
  vi.stubGlobal("navigator", { locks: { request } });
});
afterEach(() => void vi.unstubAllGlobals());

test("two large photos at most have their turn, and the next one comes when either ends", async () => {
  const turns: (() => void)[] = [];
  for (let i = 0; i < 5; i++) void waitForTurn("a").then((endTurn) => turns.push(endTurn));
  await settle();
  expect(turns.length).toBe(2);
  // Another tab doesn't wait for this one, which can be stopped in the background.
  const [endOther] = await Promise.all([waitForTurn("b"), waitForTurn("b")]);
  endOther();
  turns[1]!();
  await settle();
  expect(turns.length).toBe(3);
  turns[2]!();
  turns[0]!();
  await settle();
  expect(turns.length).toBe(5);
  turns[3]!();
  turns[4]!();
  await settle();
  expect(held.size).toBe(1); // Of the other tab.
});

test("without locks in the browser, nobody waits", async () => {
  vi.stubGlobal("navigator", {});
  expect(await Promise.all([1, 2, 3].map(() => waitForTurn("a")))).toHaveLength(3);
});
