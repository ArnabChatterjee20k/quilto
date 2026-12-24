import { writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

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
  await expect(note(page)).toContainText("Small copies of 3 photos are kept on this device, also after you start over, so the same photos open faster. They take 3.8 MB.");

  const broken = await page.evaluate(() => {
    const [key, copy] = [...window.copies][0]!;
    window.copies.set(key, copy.slice(0, 40));
    return key;
  });
  await page.getByRole("button", { name: "Start over" }).click();
  await choose(page, files);
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#status")).toContainText("Added 3 photos");
  expect(await page.evaluate(() => window.found.length)).toBe(3);
  await expect.poll(() => page.evaluate((key) => window.copies.get(key)!.length, broken)).toBeGreaterThan(100);
});

test("the small copies are removed on request, also from the start screen", async ({ page }) => {
  await withStore(page);
  await expect(note(page)).toBeHidden();
  await choose(page, await photosOnDisk(page));
  await expect(note(page)).toBeVisible();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.locator("#empty")).toBeVisible();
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
