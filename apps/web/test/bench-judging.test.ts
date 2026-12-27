import { expect, it } from "vitest";
import { measureUntilSure } from "../bench/judging.ts";

/** The longest tasks of the runs, one after the other. */
async function judged(...longestMs: readonly (readonly [importing: number, after: number])[]) {
  const left = [...longestMs];
  const verdictOf = (ms: number) => (ms <= 50 ? "met" : "not met");
  const { runs, verdicts } = await measureUntilSure(async () => left.shift()!, ([importing, after]) => ({ importing: verdictOf(importing), after: verdictOf(after) }));
  return [runs.length, verdicts.importing, verdicts.after];
}

it("measures once when all targets are met", async () => {
  expect(await judged([48.9, 20])).toEqual([1, "met", "met"]);
});

it("doesn't let one unlucky run miss a target, but a task that is long again does", async () => {
  expect(await judged([51.4, 20], [39, 20], [48, 20])).toEqual([3, "met", "met"]);
  expect(await judged([51.4, 20], [39, 20], [51, 20])).toEqual([3, "not met", "met"]);
  expect(await judged([80, 20], [81, 20], [79, 20])).toEqual([3, "not met", "met"]);
});

it("judges each target by itself", async () => {
  expect(await judged([20, 90], [70, 90], [20, 90])).toEqual([3, "met", "not met"]);
});
