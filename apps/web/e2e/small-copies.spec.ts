import { mkdir, utimes, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { removeAllPhotos } from "./removing-photos.ts";

/** As a program around the page would, but in memory. */
async function withStore(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const copies = new Map<string, Uint8Array<ArrayBuffer>>();
    const found: string[] = [];
    Object.assign(window, { copies, found });
    window.smallCopies = {
      async read(key) {
        const copy = copies.get(key);
        if (copy) found.push(key);
        return copy ? copy.slice().buffer : new ArrayBuffer(0);
      },
      async keep(key, copy) { copies.set(key, copy.slice()); },
      size: async () => ({ count: copies.size, bytes: 1_250_000 * copies.size }),
      async removeAll() { copies.clear(); },
    };
  });
  await page.goto("/");
}

declare global {
  interface Window {
    copies: Map<string, Uint8Array<ArrayBuffer>>;
    found: string[];
  }
}

const photos = ["red", "green", "blue"].map((color, i) => ({ name: `${color}.jpg`, color, width: 1200, height: 800 + i * 100 }));
const choose = (page: Page, paths: readonly string[]) => page.locator("#choose-photos").setInputFiles(paths);

/** On the disk, so that they have the same date each time. */
async function photosOnDisk(page: Page): Promise<string[]> {
  return Promise.all((await generatePhotos(page, photos)).map(async ({ name, buffer }) => {
    const path = test.info().outputPath(name);
    await writeFile(path, buffer);
    return path;
  }));
}

const note = (page: Page) => page.locator("[data-small-copies]").filter({ visible: true });

test("photos that were added before come from their small copies, and a broken copy is made again", async ({ page }) => {
  await withStore(page);
  const files = await photosOnDisk(page);
  await choose(page, files);
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect.poll(() => page.evaluate(() => window.copies.size)).toBe(3);
  expect(await page.evaluate(() => window.found)).toEqual([]);
  await expect(note(page)).toContainText("Small copies of 3 photos are kept on this device, also after you delete the collage, so the same photos open faster. They take 3.8 MB.");

  const broken = await page.evaluate(() => {
    const [key, copy] = [...window.copies][0]!;
    window.copies.set(key, copy.slice(0, 40));
    return key;
  });
  await removeAllPhotos(page);
  await choose(page, files);
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#status")).toContainText("Added 3 photos");
  expect(await page.evaluate(() => window.found.length)).toBe(3);
  await expect.poll(() => page.evaluate((key) => window.copies.get(key)!.length, broken)).toBeGreaterThan(100);
});

test("another photo with the same name, size and second gets a small copy of its own", async ({ page }) => {
  await withStore(page);
  const [path] = await photosOnDisk(page);
  for (const [i, seconds] of [1_700_000_000.25, 1_700_000_000.75].entries()) {
    await utimes(path!, seconds, seconds);
    await choose(page, [path!]);
    await expect(page.locator("#photo-count")).toHaveText(i === 0 ? "1 photo" : "2 photos");
    await expect.poll(() => page.evaluate(() => window.copies.size)).toBe(i + 1);
  }
  expect(await page.evaluate(() => window.found)).toEqual([]);
});

test("two photos that only their bytes tell apart each get their own small copy, and neither is called the other", async ({ page }) => {
  await withStore(page);
  const paths = await Promise.all((await generatePhotos(page, photos.map((photo) => ({ ...photo, height: 800 })))).map(async ({ buffer }, i) => {
    const path = test.info().outputPath(`${i}`, "a.jpg");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, Buffer.concat([buffer, Buffer.alloc(90_000 - buffer.length)])); // They end alike.
    await utimes(path, 1_700_000_000, 1_700_000_000);
    return path;
  }));
  for (const [i, path] of paths.entries()) {
    await choose(page, [path]);
    await expect.poll(() => page.evaluate(() => window.copies.size)).toBe(i + 1);
  }
  expect(await page.evaluate(() => window.found)).toEqual([]);
  await page.waitForTimeout(500); // It would be said by now.
  await expect(page.locator("#added-twice")).toBeHidden();
  await choose(page, [paths[1]!]);
  await expect(page.locator("#added-twice")).toContainText("a.jpg was already in the collage");
  expect(await page.evaluate(() => [window.found.length, window.copies.size])).toEqual([1, 3]);
});

test("faces are also found in a photo that comes from its small copy", async ({ page }) => {
  await withStore(page);
  // Counts the searches, and how many of them found a face.
  await page.addInitScript(() => {
    const searches: number[] = [];
    Object.assign(window, { searches });
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (`${url}`.includes("face-worker")) this.addEventListener("message", ({ data }) => searches.push(data.faces.length));
      }
    };
  });
  await page.reload();
  const [photo] = await generatePhotos(page, [{ name: "face.jpg", width: 1200, height: 3000, topColor: "#d02020", color: "#2050d0", face: [0.5, 0.8, 0.14] }]);
  const path = test.info().outputPath(photo!.name);
  await writeFile(path, photo!.buffer);
  const searches = () => page.evaluate(() => (window as unknown as { searches: number[] }).searches);
  await choose(page, [path]);
  await expect.poll(searches, { timeout: 20_000 }).toEqual([1]);
  await removeAllPhotos(page);
  await choose(page, [path]);
  await expect.poll(searches, { timeout: 20_000 }).toEqual([1, 1]);
  expect(await page.evaluate(() => window.found.length)).toBe(1); // The second time it came from its small copy.
});

test("the small copies are removed on request, also from the start screen", async ({ page }) => {
  await withStore(page);
  await expect(note(page)).toBeHidden();
  await choose(page, await photosOnDisk(page));
  await expect(note(page)).toBeVisible();
  await removeAllPhotos(page);
  await note(page).getByRole("button", { name: "Remove them" }).click();
  await expect(note(page)).toBeHidden();
  await expect(page.locator("#status")).toHaveText("Small copies removed");
  expect(await page.evaluate(() => window.copies.size)).toBe(0);
});

test("a browser has no such place, so nothing about it is shown", async ({ page }) => {
  await page.goto("/");
  await choose(page, await photosOnDisk(page));
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await page.waitForTimeout(1500);
  await expect(note(page)).toBeHidden();
});
