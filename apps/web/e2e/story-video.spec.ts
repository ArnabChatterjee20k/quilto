import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

// Without padding, the copies of both are so large that they go to the graphics in several parts.
for (const count of [1, 2]) test(`a story with ${count === 1 ? "one photo" : "two photos"} as large as a phone takes becomes a video`, async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#7f9ab0", "#b0907f"].slice(0, count).map((color, i) => ({ name: `phone-${i}.jpg`, width: 4032, height: 3024, color, topColor: "#dde4e8", noisy: true }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 60_000 });
  await page.locator("#size-section > summary").click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await page.locator("#adjust-section > summary").click();
  await page.getByRole("textbox", { name: "Padding as a number" }).fill("0");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.locator("#export-kind").getByRole("radio", { name: "Video" }).click();
  await page.locator("#video-length").getByRole("radio", { name: "5 seconds" }).click();
  await expect(page.locator("#video-note")).toContainText("1080 × 1920 pixels");
  const saving = page.waitForEvent("download", { timeout: 200_000 });
  await page.getByRole("button", { name: "Save video" }).click();
  await saving;
  await expect(page.locator("#saving-result")).toContainText("Your video is now in");
});

test("a dark title without anything behind it can be read on dark photos while the camera is close", async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 6 }, (_, i) => ({ name: `${i}.jpg`, width: 600, height: 600, color: `hsl(${i * 50} 60% 12%)` }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 60_000 });
  await page.locator("#size-section > summary").click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  await page.keyboard.type("SUMMER");
  await page.locator("#text-backing").getByRole("radio", { name: "Nothing" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.locator("#export-kind").getByRole("radio", { name: "Video" }).click();
  await page.locator("#video-look-group").getByRole("radio", { name: "Camera" }).click();
  await page.locator("#video-look").getByRole("radio", { name: "Tour" }).click();
  const saving = page.waitForEvent("download", { timeout: 200_000 });
  await page.getByRole("button", { name: "Save video" }).click();
  const moving = (await readFile(await (await saving).path())).toString("base64");
  const seen = await page.evaluate(async (moving) => {
    const video = Object.assign(document.createElement("video"), { src: `data:video/mp4;base64,${moving}`, muted: true });
    await new Promise((resolve, reject) => Object.assign(video, { onloadeddata: resolve, onerror: () => reject(new Error(video.error?.message)) }));
    const [width, height] = [video.videoWidth, Math.round(video.videoHeight / 3)];
    /** How bright each pixel of the upper part is, as contrasts are counted. */
    const brightnessAt = async (second: number) => {
      await new Promise((resolve) => {
        video.requestVideoFrameCallback(() => resolve(undefined)); // Once it is painted, which can be after the seek.
        video.addEventListener("seeked", () => setTimeout(resolve, 2000), { once: true });
        video.currentTime = second;
      });
      const context = new OffscreenCanvas(width, height).getContext("2d")!;
      context.drawImage(video, 0, 0);
      const { data } = context.getImageData(0, 0, width, height);
      const light = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
      return Float32Array.from({ length: width * height }, (_, i) => 0.2126 * light(data[i * 4]!) + 0.7152 * light(data[i * 4 + 1]!) + 0.0722 * light(data[i * 4 + 2]!));
    };
    const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;
    const first = await brightnessAt(0.01), isInk = (i: number) => first[i]! < 0.1;
    // The first rows with ink are the title's, and then comes a row without.
    const rows = Array.from({ length: height }, (_, row) => first.subarray(row * width, (row + 1) * width).some((value) => value < 0.1));
    const top = rows.indexOf(true), bottom = rows.indexOf(false, top);
    const [letters, edge, all]: [number[], number[], number[]] = [[], [], []];
    for (let y = top; y < bottom; y++) for (let x = 6; x < width - 6; x++) {
      const i = y * width + x;
      all.push(i);
      if (isInk(i)) letters.push(i);
      else if (!isInk(i - 1) && !isInk(i + 1) && (isInk(i - 4) || isInk(i + 4))) edge.push(i);
    }
    const pictures = [];
    for (let second = 2; second <= 6; second += 0.5) {
      const now = await brightnessAt(second), of = (pixels: number[]) => median(pixels.map((i) => now[i]!));
      pictures.push({ contrast: (of(edge) + 0.05) / (of(letters) + 0.05), behind: of(all) });
    }
    return { letters: letters.length, tall: bottom - top, pictures };
  }, moving);
  expect(seen.letters).toBeGreaterThan(500);
  expect(seen.tall).toBeGreaterThan(20);
  expect(Math.min(...seen.pictures.map(({ behind }) => behind))).toBeLessThan(0.2); // A photo is under the title at least once.
  expect(Math.min(...seen.pictures.map(({ contrast }) => contrast))).toBeGreaterThan(4.5);
});
