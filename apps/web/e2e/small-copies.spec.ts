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
    Object.assign(window, { copies, found: [] });
    window.smallCopies = {
      async read(key) {
        const copy = copies.get(key);
        if (copy) window.found.push(key);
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

/** The faces that were found are added to each copy, which is read once more for that. Before, there was none to read. */
const expectOwnCopies = (page: Page, count: number) => expect.poll(() => page.evaluate((count) => {
  const keys = [...window.copies.keys()];
  return keys.length === count && window.found.join() === keys.join();
}, count), { timeout: 20_000 }).toBe(true);

/** The same name, size and second for all, each in its own folder. They end alike, too. */
async function alike(photos: readonly { readonly buffer: Buffer }[]): Promise<string[]> {
  const bytes = Math.max(...photos.map(({ buffer }) => buffer.length)) + 5000;
  return Promise.all(photos.map(async ({ buffer }, i) => {
    const path = test.info().outputPath(`${i}`, "a.jpg");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, Buffer.concat([buffer, Buffer.alloc(bytes - buffer.length)]));
    await utimes(path, 1_700_000_000, 1_700_000_000);
    return path;
  }));
}

const note = (page: Page) => page.locator("[data-small-copies]").filter({ visible: true });

test("photos that were added before come from their small copies, and a broken copy is made again", async ({ page }) => {
  await withStore(page);
  const files = await photosOnDisk(page);
  await choose(page, files);
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect.poll(() => page.evaluate(() => [...window.copies.values()].map((copy) => copy[1])), { timeout: 20_000 }).toEqual([1, 1, 1]); // With their faces.
  await expect(note(page)).toContainText("Thumbnails of 3 photos stay on this device, with where the faces are, also after you delete a collage. So the same photos open faster. They take 3.8 MB, and your collages don’t need them.");

  const broken = await page.evaluate(() => {
    const [key, copy] = [...window.copies][0]!;
    window.copies.set(key, copy.slice(0, 40));
    window.found = [];
    return key;
  });
  await removeAllPhotos(page);
  await choose(page, files);
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#status")).toContainText("Added 3 photos");
  expect(await page.evaluate(() => new Set(window.found).size)).toBe(3);
  await expect.poll(() => page.evaluate((key) => window.copies.get(key)!.length, broken)).toBeGreaterThan(100);
});

test("another photo with the same name, size and second gets a small copy of its own", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit says the dates of files in whole seconds.");
  await withStore(page);
  const [path] = await photosOnDisk(page);
  for (const [i, seconds] of [1_700_000_000.25, 1_700_000_000.75].entries()) {
    await utimes(path!, seconds, seconds);
    await choose(page, [path!]);
    await expect(page.locator("#photo-count")).toHaveText(i === 0 ? "1 photo" : "2 photos");
    await expectOwnCopies(page, i + 1);
  }
});

test("two photos that only their bytes tell apart each get their own small copy, and neither is called the other", async ({ page }) => {
  await withStore(page);
  const paths = await alike(await generatePhotos(page, photos.map((photo) => ({ ...photo, height: 800 }))));
  for (const [i, path] of paths.entries()) {
    await choose(page, [path]);
    await expectOwnCopies(page, i + 1);
  }
  await page.waitForTimeout(500); // It would be said by now.
  await expect(page.locator("#added-twice")).toBeHidden();
  await choose(page, [paths[1]!]);
  await expect(page.locator("#added-twice")).toContainText("a.jpg was already in the collage");
  expect(await page.evaluate(() => window.copies.size)).toBe(3);
  expect(await page.evaluate(() => window.found.filter((key) => key === [...window.copies.keys()][1]).length)).toBe(2);
});

test("two photos that only their bytes tell apart each get their own face", async ({ page }) => {
  test.slow();
  await withStore(page);
  const paths = await alike(await generatePhotos(page, [0.2, 0.8].map((y) => ({ name: "a.jpg", width: 1200, height: 3000, topColor: "#d02020", color: "#2050d0", face: [0.5, y, 0.14] as const }))));
  /** How far down the faces are that are kept with the collage, by photo. */
  const faces = () => page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const opening = indexedDB.open("quilto");
      opening.onsuccess = () => resolve(opening.result);
    });
    const pictures = await new Promise<Blob[]>((resolve) => {
      const all = database.transaction("pictures").objectStore("pictures").getAll();
      all.onsuccess = () => resolve(all.result);
    });
    database.close();
    const texts = await Promise.all(pictures.map((picture) => picture.text()));
    return texts.flatMap((text) => /"faces":\[{[^}]*"y":([\d.]+)/.exec(text)?.[1] ?? []).map((y) => Math.round(Number(y) * 10) / 10);
  });
  for (const [i, path] of paths.entries()) {
    await choose(page, [path]);
    await expect.poll(async () => (await faces()).length, { timeout: 20_000 }).toBe(i + 1);
  }
  const [top, bottom] = await faces();
  expect(top).toBeLessThan(0.4);
  expect(bottom).toBeGreaterThan(0.6);
});

test("a photo that comes from its small copy is at its faces at once, without looking for them again", async ({ page }) => {
  test.slow();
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
  // So long that no size on offer shows more than about 2,500 of its pixels from top to bottom, and the red half stays out of sight around the face. A shorter one shows some of it.
  const [photo] = await generatePhotos(page, [{ name: "face.jpg", width: 1200, height: 6000, topColor: "#d02020", color: "#2050d0", face: [0.5, 0.8, 0.14] }]);
  const path = test.info().outputPath(photo!.name);
  await writeFile(path, photo!.buffer);
  const searches = () => page.evaluate(() => (window as unknown as { searches: number[] }).searches);
  await choose(page, [path]);
  await expect.poll(searches, { timeout: 20_000 }).toEqual([1]);
  // The face is in the blue part. Without it, much of the red one above shows.
  const redPart = async () => {
    const png = (await page.locator("#collage").screenshot()).toString("base64");
    return page.evaluate(async (png) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      let red = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i]! > 180 && data[i + 1]! < 80 && data[i + 2]! < 80) red++;
      return red / (data.length / 4);
    }, png);
  };
  await expect.poll(redPart, { timeout: 20_000 }).toBeLessThan(0.001);
  await expect.poll(() => page.evaluate(() => [...window.copies.values()][0]![1])).toBe(1); // The faces are with the copy.
  await page.evaluate(() => void (window.found = []));
  await removeAllPhotos(page);
  await choose(page, [path]);
  await expect(page.locator("#status")).toHaveText(/^Added 1 photo/);
  expect(await redPart()).toBeLessThan(0.001);
  await page.waitForTimeout(2000); // Longer than the first search waited.
  expect(await searches()).toEqual([1]);
  expect(await page.evaluate(() => window.found.length)).toBe(1); // The second time it came from its small copy.
});

test("the small copies are removed on request, also from the start screen", async ({ page }) => {
  await withStore(page);
  await expect(note(page)).toBeHidden();
  await choose(page, await photosOnDisk(page));
  await expect(note(page)).toBeVisible();
  await removeAllPhotos(page);
  const remove = note(page).getByRole("button", { name: "Remove the thumbnails" });
  await page.evaluate(() => {
    const { removeAll } = window.smallCopies!;
    window.smallCopies!.removeAll = () => {
      window.smallCopies!.removeAll = removeAll;
      return Promise.reject(new Error("The disk is busy"));
    };
  });
  await remove.click();
  await expect(note(page)).toContainText("The thumbnails couldn’t be removed. Thumbnails of 3 photos");
  await expect(page.locator("#status")).toHaveText("The thumbnails couldn’t be removed.");

  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(note(page).locator("span")).toHaveText("The thumbnails are removed. Your collages are as before.");
  await expect(page.locator("#status")).toHaveText("The thumbnails are removed. Your collages are as before.");
  await expect(remove).toBeHidden();
  await expect(note(page)).toBeFocused(); // Tab goes on from here.
  expect(await page.evaluate(() => window.copies.size)).toBe(0);

  await choose(page, await photosOnDisk(page));
  await expect(note(page)).toContainText("Thumbnails of 3 photos");
  await expect(note(page)).not.toContainText("removed");
  await expect(remove).toBeVisible();
});

test("a browser has no such place, so nothing about it is shown", async ({ page }) => {
  await page.goto("/");
  await choose(page, await photosOnDisk(page));
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await page.waitForTimeout(1500);
  await expect(note(page)).toBeHidden();
});
