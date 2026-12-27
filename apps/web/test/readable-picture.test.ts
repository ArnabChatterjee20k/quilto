import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { noteContent, noteSilent, readFromKept, readable, withReadableFiles } from "../src/kept-originals.ts";
import type { PhotoToDraw, Picture } from "../src/picture.ts";
import { readableOnes } from "../src/silent-files.ts";

type Answer = "at once" | "never" | "gone";

/** A file that is read as `answers` says at that time. */
const answers = new Map<File, Answer>();
const waiting: (() => void)[] = [];

function file(name: string, answer: Answer): File {
  const one = new File(["x"], name);
  answers.set(one, answer);
  one.slice = () => {
    const part = new Blob(["x"]);
    part.arrayBuffer = () => {
      const now = answers.get(one);
      if (now === "gone") return Promise.reject(new Error("gone"));
      return now === "never" ? new Promise((resolve) => waiting.push(() => resolve(new ArrayBuffer(1)))) : Promise.resolve(new ArrayBuffer(1));
    };
    return part;
  };
  return one;
}

const pictureOf = (files: readonly File[]) => ({ photos: files.map((one): PhotoToDraw => ({ file: one, width: 1, height: 1 })), backgroundPhoto: undefined }) as unknown as Picture;

/** Which files a save draws, or the names of those that can't be read. */
async function save(files: readonly File[]): Promise<readonly File[] | readonly string[]> {
  const saving = withReadableFiles(pictureOf(files)).then(({ photos }) => photos.map((photo) => photo.file), ({ names }: { names: readonly string[] }) => names);
  await vi.advanceTimersByTimeAsync(200_000);
  return saving;
}

const kept = new Map<File, File>();
readFromKept(async (chosen) => new Map(chosen.flatMap((one) => (kept.has(one) ? [[one, kept.get(one)!] as const] : []))));

beforeEach(() => void vi.useFakeTimers());
afterEach(async () => {
  for (const answer of waiting.splice(0)) answer();
  await vi.advanceTimersByTimeAsync(1000);
  vi.useRealTimers();
});

test("photos that can't be asked behind many silent ones are tried, and named only once they fell silent", async () => {
  void readableOnes(Array.from({ length: 200 }, (_, i) => file(`silent ${i}`, "never")));
  await vi.advanceTimersByTimeAsync(200_000);
  const healthy = Array.from({ length: 20 }, (_, i) => file(`healthy ${i}`, "at once"));
  for (let i = 0; i < 10; i++) await save([file(`later ${i}`, "never")]); // They take the last places.
  expect(await save(healthy)).toEqual(healthy);
  noteSilent(healthy[3]!);
  noteSilent(healthy[4]!);
  expect(await save(healthy.slice(3))).toEqual(["healthy 3", "healthy 4"]);
});

test("a chosen file that is back is read again when its kept copy can't be read any more", async () => {
  const [chosen, copy] = [file("a.jpg", "gone"), file("", "at once")];
  kept.set(chosen, copy);
  expect(await save([chosen])).toEqual([copy]);
  answers.set(chosen, "at once");
  expect(await save([chosen])).toEqual([copy]);
  answers.set(copy, "gone");
  expect(await save([chosen])).toEqual([chosen]);
  answers.set(chosen, "gone");
  expect(await save([chosen])).toEqual(["a.jpg"]);
});

/** Reads as another program changes it, as in Firefox. */
function changingFile(name: string, content: string): { readonly file: File; change(to: string): void } {
  const one = new File([content], name);
  let now = content;
  one.slice = (from, to) => new Blob([now]).slice(from, to);
  return { file: one, change: (to) => void (now = to) };
}

test("a file into which something else was put is read from its kept copy, or named when there is none", async () => {
  vi.useRealTimers();
  const [withCopy, without, same] = [changingFile("a.jpg", "one"), changingFile("b.jpg", "two"), changingFile("c.jpg", "three")];
  const copy = file("", "at once");
  kept.set(withCopy.file, copy);
  const drawn = (files: readonly File[]) => withReadableFiles(pictureOf(files)).then(({ photos }) => photos.map((photo) => photo.file), ({ names }: { names: readonly string[] }) => names);
  for (const one of [withCopy, without, same]) noteContent(one.file);
  expect(await drawn([withCopy.file, without.file, same.file])).toEqual([withCopy.file, without.file, same.file]);
  withCopy.change("One");
  without.change("Two");
  expect(await drawn([without.file, same.file])).toEqual(["b.jpg"]);
  expect(await readable(withCopy.file)).toBe(copy);
  expect(await drawn([withCopy.file, same.file])).toEqual([copy, same.file]);
  without.change("two");
  expect(await drawn([without.file])).toEqual([without.file]);
  vi.useFakeTimers(); // For `afterEach`.
});
