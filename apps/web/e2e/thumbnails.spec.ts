import { expect, test } from "@playwright/test";
import type { DecodedPhoto } from "../src/photo-worker.ts";
import { generatePhotos } from "./generated-photos.ts";

test("a photo that is shrunk while it is decoded looks the same as one shrunk afterwards", async ({ page }) => {
  await page.goto("/");
  const photos = await generatePhotos(page, [1, 3, 6, 8].map((orientation) => ({ name: `${orientation}.jpg`, width: 1500, height: 1000, color: "teal", topColor: "orange", orientation, noisy: true })));
  await page.locator("#choose-photos").setInputFiles(photos);
  await expect.poll(() => page.workers().some((worker) => worker.url().includes("photo-worker"))).toBe(true);
  const script = page.workers().find((worker) => worker.url().includes("photo-worker"))!.url();

  const results = await page.evaluate(async ({ script, photos }) => {
    const files = await Promise.all(photos.map(async ({ name, base64 }) => new File([await (await fetch(`data:image/jpeg;base64,${base64}`)).blob()], name)));
    /** As in WebKit on Linux. */
    const withoutWebGL = `const get = OffscreenCanvas.prototype.getContext;
      OffscreenCanvas.prototype.getContext = function (kind, ...rest) { return kind === "webgl2" ? null : get.call(this, kind, ...rest); };\n`;
    const tellAtOnce = `const create = createImageBitmap;
      self.createImageBitmap = (source, ...rest) => { if (source instanceof File && rest.length > 0) postMessage("at once"); return create(source, ...rest); };\n`;
    const code = await (await fetch(script)).text();
    async function thumbnails(before: string) {
      const worker = new Worker(URL.createObjectURL(new Blob([before, tellAtOnce, code], { type: "text/javascript" })));
      let atOnce = 0;
      const made = [];
      for (const file of files) {
        const { bitmap, width, height, sample } = await new Promise<DecodedPhoto & { bitmap: ImageBitmap }>((resolve) => {
          worker.onmessage = ({ data }) => {
            if (data === "at once") atOnce++;
            else if ("bitmap" in data) resolve(data);
          };
          worker.postMessage({ photoId: file.name, file });
        });
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
        context.drawImage(bitmap, 0, 0);
        const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
        made.push({ width, height, thumbnail: [bitmap.width, bitmap.height], pixels: [...data].join(), sample: [...sample!.pixels].join() });
      }
      worker.terminate();
      return { atOnce, made };
    }
    return [await thumbnails(""), await thumbnails(withoutWebGL)] as const;
  }, { script, photos: photos.map(({ name, buffer }) => ({ name, base64: buffer.toString("base64") })) });

  const [afterwards, whileDecoding] = results;
  expect([afterwards.atOnce, whileDecoding.atOnce]).toEqual([0, photos.length]);
  expect(whileDecoding.made).toEqual(afterwards.made);
  expect(whileDecoding.made.map(({ width, height, thumbnail }) => [width, height, ...thumbnail])).toEqual([
    [1500, 1000, 128, 85], [1500, 1000, 128, 85], [1000, 1500, 85, 128], [1000, 1500, 85, 128],
  ]);
});
