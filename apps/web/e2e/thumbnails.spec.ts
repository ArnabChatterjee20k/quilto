import { expect, test } from "@playwright/test";
import type { DecodedPhoto } from "../src/photo-worker.ts";
import { generatePhotos } from "./generated-photos.ts";

const farthest = (one: readonly number[], other: readonly number[]) => Math.max(...one.map((value, at) => Math.abs(value - other[at]!)));

test("a photo that is shrunk while it is decoded, or never decoded in full, looks the same as one shrunk afterwards", async ({ page, browserName }) => {
  await page.goto("/");
  const photos = await generatePhotos(page, [1, 3, 6, 8].map((orientation) => ({ name: `${orientation}.jpg`, width: 1500, height: 1000, color: "teal", topColor: "orange", orientation, noisy: true })));
  await page.locator("#choose-photos").setInputFiles(photos);
  await expect.poll(() => page.workers().some((worker) => worker.url().includes("photo-worker"))).toBe(true);
  const script = page.workers().find((worker) => worker.url().includes("photo-worker"))!.url();

  const results = await page.evaluate(async ({ script, photos }) => {
    const files = await Promise.all(photos.map(async ({ name, base64 }) => new File([await (await fetch(`data:image/jpeg;base64,${base64}`)).blob()], name, { type: "image/jpeg" })));
    /** As in WebKit on Linux. */
    const withoutWebGL = `const get = OffscreenCanvas.prototype.getContext;
      OffscreenCanvas.prototype.getContext = function (kind, ...rest) { return kind === "webgl2" ? null : get.call(this, kind, ...rest); };\n`;
    const tellAtOnce = `const create = createImageBitmap;
      self.createImageBitmap = (source, ...rest) => { if (source instanceof File) postMessage("whole file"); if (source instanceof File && rest[0]) postMessage("at once"); return create(source, ...rest); };\n`;
    const code = await (await fetch(script)).text();
    async function thumbnails(before: string, isLean = false) {
      const worker = new Worker(URL.createObjectURL(new Blob([before, tellAtOnce, code], { type: "text/javascript" })));
      let atOnce = 0;
      let decoded = 0;
      const made = [];
      for (const file of files) {
        const { bitmap, width, height, sample } = await new Promise<DecodedPhoto & { bitmap: ImageBitmap }>((resolve) => {
          worker.onmessage = ({ data }) => {
            if (data === "at once") atOnce++;
            else if (data === "whole file") decoded++;
            else if ("bitmap" in data) resolve(data);
          };
          worker.postMessage({ photoId: file.name, file, isLean });
        });
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
        context.drawImage(bitmap, 0, 0);
        const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
        made.push({ width, height, thumbnail: [bitmap.width, bitmap.height], pixels: [...data, ...sample!.pixels] });
      }
      const [file] = files;
      const copy = { request: 1, photoId: file!.name, x: 300, y: 250, width: 900, height: 600, copyWidth: 192, copyHeight: 128 };
      const sharp = await new Promise<ImageBitmap>((resolve) => {
        worker.onmessage = ({ data }) => data.bitmap && !data.sample && resolve(data.bitmap);
        worker.postMessage({ photoId: file!.name, file, isLean, copy });
      });
      const context = new OffscreenCanvas(sharp.width, sharp.height).getContext("2d")!;
      context.drawImage(sharp, 0, 0);
      worker.terminate();
      return { atOnce, decoded, made, sharp: [...context.getImageData(0, 0, sharp.width, sharp.height).data] };
    }
    return [await thumbnails(""), await thumbnails(withoutWebGL), await thumbnails("", true)] as const;
  }, { script, photos: photos.map(({ name, buffer }) => ({ name, base64: buffer.toString("base64") })) });

  const [afterwards, whileDecoding, lean] = results;
  expect([afterwards.atOnce, whileDecoding.atOnce]).toEqual([0, photos.length]);
  for (const [i, { pixels }] of whileDecoding.made.entries()) {
    const differences = pixels.map((value, at) => Math.abs(value - afterwards.made[i]!.pixels[at]!));
    expect(Math.max(...differences)).toBeLessThanOrEqual(browserName === "webkit" ? 8 : 3); // Of 255. Nobody can see that.
  }
  expect([afterwards.decoded, lean.decoded]).toEqual([photos.length, browserName === "webkit" ? photos.length : 0]); // WebKit can't read a photo smaller than it is.
  for (const [i, { pixels }] of lean.made.entries()) expect(farthest(pixels, afterwards.made[i]!.pixels)).toBeLessThanOrEqual(6);
  expect(farthest(lean.sharp, afterwards.sharp)).toBeLessThanOrEqual(12); // Hardly smaller than it is read, so its noise is smoothed in another way.
  for (const { made } of [whileDecoding, lean]) expect(made.map(({ width, height, thumbnail }) => [width, height, ...thumbnail])).toEqual([
    [1500, 1000, 128, 86], [1500, 1000, 128, 86], [1000, 1500, 86, 128], [1000, 1500, 86, 128],
  ]);
});
