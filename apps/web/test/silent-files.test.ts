import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { countTogether, createFileChecks, unlessSilent } from "../src/silent-files.ts";
import type { FileChecks } from "../src/silent-files.ts";

type Answer = "at once" | "never" | "gone";

const answerLater = new Map<Blob, () => void>();
let askedCount = 0;

/** A file whose first byte is there at once, or only when `answerLater` is called, or not at all. */
function file(answer: Answer): Blob {
  const one = new Blob(["x"]);
  one.slice = () => {
    askedCount++;
    const part = new Blob(["x"]);
    part.arrayBuffer = () => answer === "at once" ? Promise.resolve(new ArrayBuffer(1))
      : answer === "gone" ? Promise.reject(new Error("gone"))
      : new Promise((resolve) => answerLater.set(one, () => resolve(new ArrayBuffer(1))));
    return part;
  };
  return one;
}

const files = (count: number, answer: Answer) => Array.from({ length: count }, () => file(answer));

/** As the worker does: looks at all again after each news. Returns when each was known, in seconds. */
function follow(all: readonly Blob[], how: Parameters<typeof createFileChecks>[1] = {}): { readonly checks: FileChecks; readonly knownAt: Map<Blob, number> } {
  const knownAt = new Map<Blob, number>();
  const start = Date.now();
  const look = () => {
    for (const one of checks.areManySilent ? [...all].reverse() : all) if (checks.check(one) !== undefined && !knownAt.has(one)) knownAt.set(one, (Date.now() - start) / 1000);
  };
  const checks = createFileChecks(look, how);
  look();
  return { checks, knownAt };
}

beforeEach(() => {
  vi.useFakeTimers();
  askedCount = 0;
});
afterEach(async () => {
  // They count for all.
  while (answerLater.size > 0) {
    for (const [one, answer] of answerLater) {
      answerLater.delete(one);
      answer();
    }
    await vi.advanceTimersByTimeAsync(200);
  }
  await vi.advanceTimersByTimeAsync(200);
  vi.useRealTimers();
});

test("tells which files can be read, and asks each once", async () => {
  const all = [...files(20, "at once"), file("gone")];
  const { checks } = follow(all);
  expect(all.map((one) => checks.check(one))).toEqual(all.map(() => undefined));
  await vi.advanceTimersByTimeAsync(0);
  expect(all.map((one) => checks.check(one))).toEqual([...Array(20).fill(true), false]);
  expect(askedCount).toBe(21);
  await vi.advanceTimersByTimeAsync(1000);
  expect(vi.getTimerCount()).toBe(0);
});

test("a silent file gets half a minute, and doesn't hold up the others", async () => {
  const silent = file("never"), good = files(20, "at once");
  const { checks, knownAt } = follow([silent, ...good]);
  await vi.advanceTimersByTimeAsync(0);
  expect(good.map((one) => knownAt.get(one))).toEqual(good.map(() => 0));
  await vi.advanceTimersByTimeAsync(29_000);
  expect(checks.isSilent(silent)).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(checks.check(silent)).toBe("silent");
});

test("behind many silent files the good ones are known soon, and all are done after half a minute", async () => {
  const silent = files(60, "never"), good = files(20, "at once");
  const { knownAt } = follow([...silent, ...good]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(Math.max(...good.map((one) => knownAt.get(one)!))).toBeLessThanOrEqual(11);
  expect(Math.max(...silent.map((one) => knownAt.get(one)!))).toBeLessThanOrEqual(30);
});

test("behind 80 silent files, others are held up but not called silent, and are asked when these answer", async () => {
  const silent = files(300, "never");
  const { checks } = follow(silent);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(askedCount).toBeLessThanOrEqual(80 + 25);
  expect(silent.filter((one) => checks.isSilent(one))).toHaveLength(askedCount);
  expect(silent.filter((one) => checks.isHeldUp(one))).toHaveLength(300 - askedCount);
  while (answerLater.size > 0) {
    const [one, answer] = [...answerLater][0]!;
    answerLater.delete(one);
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(checks.check(one)).toBe(true);
  }
  expect(silent.every((one) => checks.check(one) === true)).toBe(true);
  expect(askedCount).toBe(300);
});

test("files that can be read are found behind any number of silent ones, also when they come later", async () => {
  const all = [...files(300, "never"), ...files(30, "at once")];
  const { checks } = follow(all);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(all.slice(300).every((one) => checks.check(one) === true)).toBe(true);
  for (let i = 0; i < 5; i++) {
    const added = files(5, "at once");
    all.push(...added);
    for (const one of [...added].reverse()) checks.check(one);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(added.every((one) => checks.check(one) === true)).toBe(true);
  }
});

test("most good files between many silent ones are found, without a long wait", async () => {
  const all = Array.from({ length: 130 }, (_, i) => file(i % 13 < 2 ? "at once" : "never"));
  const { checks } = follow(all);
  await vi.advanceTimersByTimeAsync(50_000);
  expect(all.filter((one) => checks.check(one) === true).length).toBeGreaterThanOrEqual(18);
  expect(all.some((one) => checks.isHeldUp(one))).toBe(true); // So nobody waits for the rest.
  const added = file("at once");
  checks.check(added);
  await vi.advanceTimersByTimeAsync(0);
  expect(checks.check(added)).toBe(true);
});

test("never waits for more than 110, however many come and whoever asks", async () => {
  const all = files(200, "never");
  follow(all);
  for (let i = 0; i < 30; i++) {
    const { checks } = follow([...all, ...files(20, "never")], { hurries: true });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(checks.isHeldUp(all[150]!)).toBe(true);
  }
  expect(askedCount).toBeLessThanOrEqual(110);
  const stored = files(50, "at once");
  const { checks } = follow(stored, { areStored: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(stored.every((one) => checks.check(one) === true)).toBe(true);
});

test("the page and its worker count together, and neither takes all places from the other", async () => {
  const tell = vi.fn<(count: number) => void>();
  const noteOthers = countTogether(tell);
  noteOthers(100);
  const silent = files(50, "never"), good = files(30, "at once");
  const { checks } = follow([...silent, ...good]);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(good.every((one) => checks.check(one) === true)).toBe(true);
  expect(askedCount).toBeLessThanOrEqual(30 + 25);
  expect(tell).toHaveBeenLastCalledWith(askedCount - 30);
  noteOthers(0);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(askedCount).toBe(80);
  expect(tell).toHaveBeenLastCalledWith(50);
});

test("a late answer counts", async () => {
  const one = file("never");
  const { checks } = follow([one]);
  await vi.advanceTimersByTimeAsync(40_000);
  expect(checks.isSilent(one)).toBe(true);
  answerLater.get(one)!();
  await vi.advanceTimersByTimeAsync(0);
  expect(checks.check(one)).toBe(true);
  expect(checks.isSilent(one)).toBe(false);
});

test("in a hurry each gets only a few seconds", async () => {
  const one = file("never");
  const { knownAt } = follow([one], { hurries: true });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(knownAt.get(one)).toBe(3);
});

/** Three pieces, of which only the first ones come, each after some seconds. */
function largeFile(pieces: number, seconds: number): Blob {
  const large = { size: 2_500_000, slice: (start: number) => ({ arrayBuffer: () => new Promise((resolve) => start / 1_000_000 < pieces && setTimeout(resolve, seconds * 1000)) }) };
  return large as unknown as Blob;
}

/** What came of the reading, and after how many seconds. */
async function read(file: Blob, seconds: number, hurries = false): Promise<unknown> {
  vi.clearAllTimers();
  const start = Date.now();
  let outcome: unknown;
  void unlessSilent(file, new Promise((resolve) => setTimeout(resolve, seconds * 1000, "read")), hurries).then((what) => (outcome = [what, (Date.now() - start) / 1000]));
  await vi.advanceTimersByTimeAsync(200_000);
  expect(vi.getTimerCount()).toBeLessThanOrEqual(seconds > 200 ? 1 : 0);
  return outcome;
}

test("a photo that takes long isn't taken for a silent one while its file goes on answering", async () => {
  expect(await read(largeFile(0, 0), 2)).toEqual(["read", 2]);
  expect(await read(largeFile(3, 2), 25, true)).toEqual(["read", 25]);
  expect(await read(largeFile(3, 20), 80)).toEqual(["read", 80]);
});

test("a file that answers no more is silent, soon when there is another one", async () => {
  expect(await read(largeFile(1, 1), 1000, true)).toEqual(["silent", 7]);
  expect(await read(largeFile(1, 1), 1000)).toEqual(["silent", 34]);
});

test("a file that can be read, but of which nothing comes, is given up too", async () => {
  expect(await read(largeFile(3, 1), 1000, true)).toEqual(["silent", 36]);
});

test("the time in which a worker is too busy to hear an answer hardly counts", async () => {
  let answer = (_what: string) => {};
  let outcome: unknown;
  void unlessSilent(largeFile(0, 0), new Promise<string>((resolve) => (answer = resolve)), true).then((what) => (outcome = what));
  // After each time that it was busy, what is due runs before any answer.
  for (let i = 0; i < 4; i++) await vi.advanceTimersToNextTimerAsync();
  answer("read");
  await vi.advanceTimersByTimeAsync(0);
  expect(outcome).toBe("read");
});
