import { expect, test } from "vitest";
import { markOf } from "../src/file-mark.ts";

const SIZE = 60_000;
const fileWith = (...changed: number[]) => {
  const bytes = new Uint8Array(SIZE);
  for (const place of changed) bytes[place] = 1;
  return new File([bytes], "a.jpg", { lastModified: 1_700_000_000_000 });
};

test("two files with other bytes at the start, within or at the end have another mark, and the same bytes the same one", async () => {
  const marks = await Promise.all([[], [600], [SIZE / 3], [SIZE - 1]].map((changed) => markOf(fileWith(...changed))));
  expect(new Set(marks).size).toBe(4);
  expect(await markOf(fileWith(600))).toBe(marks[1]);
});

test("a small or empty file has a mark too", async () => {
  expect(await markOf(new File(["ab"], "a"))).not.toBe(await markOf(new File(["ac"], "a")));
  expect(await markOf(new File([], "a"))).toMatch(/^[0-9a-f]{64}$/);
});

test("a file that can't be read is tried again", async () => {
  const file = fileWith();
  file.slice = () => { throw new Error("gone"); };
  await expect(markOf(file)).rejects.toThrow("gone");
  Reflect.deleteProperty(file, "slice");
  expect(await markOf(file)).toBe(await markOf(fileWith()));
});
