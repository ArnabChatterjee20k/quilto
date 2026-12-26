import { afterEach, expect, test, vi } from "vitest";
import { openPictureParts } from "../src/opened-parts.ts";
import { problemOf } from "../src/picture-problem.ts";
import type { Picture } from "../src/picture.ts";

afterEach(() => vi.unstubAllGlobals());

const parts = { fontFiles: new Map(), stickersUrl: "stickers", patternsUrl: "patterns", shade: undefined };
const picture = (more: object) => ({ stickers: [], collage: {}, ...more }) as unknown as Picture;

test("a picture and a video say so when their pattern or sticker can't be read, and ask for the file at the page's address", async () => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (address: string) => {
    asked.push(address);
    return new Response("", { status: 404 });
  });
  const problemWith = (more: object) => openPictureParts(picture(more), parts).then(() => undefined, problemOf);
  expect(await problemWith({})).toBeUndefined();
  expect(await problemWith({ collage: { patternOnTop: { pattern: "dots" } } })).toBeUndefined(); // It has no drawings.
  expect(asked).toEqual([]);
  expect(await problemWith({ collage: { patternOnTop: { pattern: "graffiti" } } })).toEqual({ kind: "missing part" });
  expect(await problemWith({ stickers: [{ drawing: "love-letter" }] })).toEqual({ kind: "no sticker" });
  expect(asked).toEqual(["patterns", "stickers"]);
});
