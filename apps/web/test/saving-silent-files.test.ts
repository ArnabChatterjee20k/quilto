import { beforeEach, expect, test, vi } from "vitest";
import type { Picture } from "../src/picture.ts";

let asked = 0;
const never = () => new Promise<ArrayBuffer>(() => {});

function file(name: string, isSilent: boolean): File {
  const one = new File(["x"], name);
  if (isSilent) one.slice = () => {
    asked++;
    return Object.assign(new Blob(), { arrayBuffer: never });
  };
  return one;
}

const pictureOf = (files: readonly File[]) => ({ photos: files.map((each) => ({ file: each, width: 1, height: 1 })) }) as unknown as Picture;

/** What is kept, and what is silent, is known for as long as the page is there. */
async function open(kept: ReadonlyMap<File, File>) {
  vi.resetModules();
  const originals = await import("../src/kept-originals.ts");
  const find = vi.fn(async (chosen: readonly File[], _areNeeded: boolean) => new Map(chosen.flatMap((each) => (kept.has(each) ? [[each, kept.get(each)!] as const] : []))));
  originals.readFromKept(find);
  return { ...originals, find };
}

beforeEach(() => {
  vi.useFakeTimers();
  asked = 0;
  return () => vi.useRealTimers();
});

test("ten pictures in a row are made from the kept copies, and no silent file is asked twice", async () => {
  const chosen = Array.from({ length: 130 }, (_, i) => file(`${i}.jpg`, true));
  const kept = new Map(chosen.map((each) => [each, file(each.name, false)]));
  const { withReadableFiles, find } = await open(kept);
  for (let i = 0; i < 10; i++) {
    const saving = withReadableFiles(pictureOf(chosen));
    await vi.advanceTimersByTimeAsync(i === 0 ? 60_000 : 0);
    expect((await saving).photos.map((photo) => photo.file)).toEqual([...kept.values()]);
  }
  expect(asked).toBeLessThanOrEqual(110);
  expect(find).toHaveBeenCalledWith(chosen, true); // So those copies stay.
});

test("files that answer are used themselves, and those without a kept copy are named", async () => {
  const [good, silent, alone] = [file("good.jpg", false), file("silent.jpg", true), file("alone.jpg", true)];
  const kept = new Map([[good, file("good.jpg", false)], [silent, file("silent.jpg", false)]]);
  const { withReadableFiles } = await open(kept);
  const saving = withReadableFiles(pictureOf([good, silent]));
  await vi.advanceTimersByTimeAsync(10_000);
  const { photos } = await saving;
  expect(photos[0]).toMatchObject({ file: good, kept: kept.get(good) });
  expect(photos[1]!.file).toBe(kept.get(silent));

  const failing = withReadableFiles(pictureOf([good, silent, alone])).catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(40_000);
  expect(await failing).toMatchObject({ names: ["alone.jpg"] });
});

test("photos that don't answer behind others are told from those that are gone", async () => {
  const [silent, other, gone] = [file("silent.jpg", true), file("other.jpg", true), new File(["x"], "gone.jpg")];
  gone.slice = () => Object.assign(new Blob(), { arrayBuffer: () => Promise.reject(new DOMException("", "NotFoundError")) });
  const { withReadableFiles } = await open(new Map());
  const { createFileChecks } = await import("../src/silent-files.ts");
  const save = async (files: readonly File[]) => {
    const failing = withReadableFiles(pictureOf(files)).catch((error: Error) => error.constructor.name);
    await vi.advanceTimersByTimeAsync(80_000);
    return failing;
  };
  expect(await save([silent])).toBe("UnreadablePhotos");
  createFileChecks(() => {}).check(other); // It is being added.
  expect(await save([silent])).toBe("HeldUpPhotos");
  expect(await save([silent, gone])).toBe("UnreadablePhotos"); // Waiting wouldn't bring this one.
});
