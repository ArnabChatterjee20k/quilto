import { copyFile, mkdir, utimes, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { removeAllPhotos } from "./removing-photos.ts";

test.beforeEach(({ page }) => page.goto("/"));

test("after an import the page tells which photos were there already, and takes the new ones out in one step", async ({ page }) => {
  const paths = await onDisk(page, 15);
  const [note, status] = [page.locator("#added-twice"), page.locator("#status")];
  await add(page, paths.slice(0, 10), 10);
  await expect(status).toHaveText("Added 10 photos");
  await lock(page);

  await add(page, paths.slice(5), 20);
  await expect(note).toContainText("5 of these photos were already in the collage");
  await expect(status).toHaveText("Added 10 photos. 5 of these photos were already in the collage");
  await note.getByText("Show names").click();
  await expect(note.getByRole("listitem")).toHaveText(["photo-5.jpg", "photo-6.jpg", "photo-7.jpg", "photo-8.jpg", "photo-9.jpg"]);

  await note.getByRole("button", { name: "Take them out" }).press("Enter");
  await expect(note).toBeHidden();
  await expect(page.locator("#photo-count")).toHaveText("15 photos");
  await expect(status).toHaveText("5 photos taken out");
  await expect(page.locator("#collage")).toBeFocused();
  // The copies were 10 to 14.
  await expect.poll(() => keptIds(page)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 16, 17, 18, 19].map((i) => `photo-${i}`));
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#photo-count")).toHaveText("20 photos");
  await expect(note).toContainText("5 of these photos were already in the collage");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.locator("#photo-count")).toHaveText("15 photos");
  await expect(note).toBeHidden();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Take out 5 photos");
});

test("photos that were all there already are told of as such, and stay when nothing is done", async ({ page }) => {
  const paths = await onDisk(page, 3);
  const note = page.locator("#added-twice");
  await add(page, paths, 3);
  await add(page, paths, 6);
  await expect(note).toContainText("All 3 photos were already in the collage");
  await add(page, paths.slice(1, 2), 7);
  await expect(note).toContainText("photo-1.jpg was already in the collage");
  await expect(note.getByText("Show names")).toBeHidden();
  await note.getByRole("button", { name: "Take it out" }).click();
  await expect(page.locator("#photo-count")).toHaveText("6 photos");

  await add(page, paths.slice(0, 2), 8);
  await expect(note).toContainText("Both photos were already in the collage");
  await note.getByRole("button", { name: "Dismiss" }).press("Enter");
  await expect(note).toBeHidden();
  await expect(page.locator("#collage")).toBeFocused();
  await expect(page.locator("#photo-count")).toHaveText("8 photos");

  // Another file with the same name is another photo, and so is one that isn't in the collage any more.
  await writeFile(paths[0]!, (await generatePhotos(page, [{ name: "x", width: 500, height: 300, color: "#112233" }]))[0]!.buffer);
  await add(page, paths.slice(0, 1), 9);
  await expect(page.locator("#status")).toHaveText("Added 1 photo");
  await removeAllPhotos(page);
  await add(page, paths, 3);
  await page.waitForTimeout(500);
  await expect(note).toBeHidden();
});

test("a photo with the same name, size and second is told of only when one of the dates has no finer part", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit says the dates of files in whole seconds.");
  const [path] = await onDisk(page, 1);
  const [note, status] = [page.locator("#added-twice"), page.locator("#status")];
  const addAt = async (seconds: number, count: number) => {
    // Each from its own folder, because the browser can't read a file any more whose date has changed.
    const copy = test.info().outputPath(String(seconds), basename(path!));
    await mkdir(dirname(copy), { recursive: true });
    await copyFile(path!, copy);
    await utimes(copy, seconds, seconds);
    await add(page, [copy], count);
    await expect(status).toHaveText(/^Added 1 photo/);
  };
  await addAt(1_700_000_000.25, 1);
  await addAt(1_700_000_000.75, 2);
  await page.waitForTimeout(500);
  await expect(note).toBeHidden();
  await removeAllPhotos(page);
  await addAt(1_700_000_005.25, 1);
  await addAt(1_700_000_005, 2); // As WebKit would give it.
  await expect(note).toContainText("photo-0.jpg was already in the collage");
});

test("no photo is lost: a copy stays when the older one was removed or replaced, or when the person did something with it", async ({ page }) => {
  test.slow();
  const paths = await onDisk(page, 7);
  const note = page.locator("#added-twice");
  const undo = page.getByRole("button", { name: "Undo" });
  await add(page, paths.slice(0, 6), 6);
  await add(page, paths.slice(0, 4), 10);
  await expect(note).toContainText("All 4 photos were already in the collage");

  await pick(page, 1);
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(note).toContainText("3 of these photos were already in the collage");
  await undo.click();
  await expect(note).toContainText("All 4 photos were already in the collage");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(note).toContainText("3 of these photos were already in the collage");

  await pick(page, 1); // The next one, photo-1.
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace with another photo" }).click();
  await (await chooser).setFiles(paths[6]!);
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await page.locator("[data-photo=done]").click();
  await expect(note).toContainText("2 of these photos were already in the collage");

  await lock(page, 8); // The copy of photo-2.
  await expect(note).toContainText("1 of these photos was already in the collage: photo-3.jpg");
  await pick(page, 9); // The copy of photo-3.
  await page.locator("[data-photo=caption]").click();
  await page.keyboard.type("Grandma");
  await expect(note).toBeHidden();
  await page.locator("[data-photo=done]").click();
  await undo.click();
  await expect(note).toContainText("photo-3.jpg");
  await note.getByRole("button", { name: "Take it out" }).click();
  await expect(page.locator("#photo-count")).toHaveText("8 photos");
  await expect(note).toBeHidden();
  // Without the first two photos and the copy of photo-3, and with the new one.
  await expect.poll(() => keptIds(page)).toEqual([10, 2, 3, 4, 5, 6, 7, 8].map((i) => `photo-${i}`));
});

for (const width of [360, 390])
  test(`at ${width} px, the message about photos that were there already fits below the collage`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const paths = await onDisk(page, 6);
    await add(page, paths.slice(0, 4), 4);
    await add(page, paths, 10);
    const note = page.locator("#added-twice");
    await expect(note).toBeVisible();
    const rows = new Set<number>();
    for (const button of [note.getByText("Show names"), ...(await note.getByRole("button").all())]) {
      const box = (await button.boundingBox())!;
      rows.add(Math.round((box.y + box.height / 2) / 10));
      expect(box.x).toBeGreaterThanOrEqual(12);
      expect(box.x + box.width).toBeLessThanOrEqual(width - 12);
      expect(box.height).toBeGreaterThanOrEqual(40);
    }
    expect(rows.size).toBe(1);
    await expect.poll(async () => {
      const bottom = await page.locator("#collage-edge").evaluate((edge: HTMLElement) => Number(edge.style.transform.match(/-?[\d.]+/g)![1]) + parseFloat(edge.style.height));
      return (await page.locator("#stage").boundingBox())!.y + bottom <= (await note.boundingBox())!.y;
    }).toBe(true);
  });

async function onDisk(page: Page, count: number): Promise<string[]> {
  const files = await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `photo-${i}.jpg`, width: i % 2 ? 300 : 200, height: 240, color: `hsl(${i * 37} 60% 45%)` })));
  const folder = test.info().outputPath("photos");
  await mkdir(folder, { recursive: true });
  return Promise.all(files.map(async ({ name, buffer }) => {
    const path = join(folder, name);
    await writeFile(path, buffer);
    return path;
  }));
}

/** Waits until the import has ended and its photos were compared. One that follows sooner is told of together with it. */
async function add(page: Page, paths: readonly string[], countAfter: number): Promise<void> {
  const status = page.locator("#status");
  await status.evaluate((line) => (line.textContent = ""));
  await page.locator("#choose-photos").setInputFiles(paths);
  await expect(page.locator("#photo-count")).toHaveText(countAfter === 1 ? "1 photo" : `${countAfter} photos`);
  await expect(page.locator("#import-progress")).toBeHidden({ timeout: 15_000 });
  await expect(status).toHaveText(/^Added /, { timeout: 15_000 }); // The count is there from the start.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
}

async function lock(page: Page, place = 1): Promise<void> {
  await pick(page, place);
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.locator("[data-photo=done]").click();
}

/** Clicks through the collage until it says that it is this photo. `place` counts from 1. */
async function pick(page: Page, place: number): Promise<void> {
  const [stage, status] = [(await page.locator("#stage").boundingBox())!, page.locator("#status")];
  await expect(async () => {
    const edge = await page.locator("#collage-edge").evaluate(({ style }: HTMLElement) => {
      const [x, y] = style.transform.match(/-?[\d.]+/g)!.map(Number) as [number, number];
      return { x, y, width: parseFloat(style.width), height: parseFloat(style.height) };
    });
    for (let y = 0.13; y < 0.9; y += 0.15)
      for (let x = 0.1; x < 0.95; x += 0.1) {
        await page.mouse.click(stage.x + edge.x + x * edge.width, stage.y + edge.y + y * edge.height);
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        if ((await status.textContent())!.startsWith(`Photo ${place} of`)) return;
      }
    throw new Error(`No photo ${place}`);
  }).toPass();
}

async function keptIds(page: Page): Promise<string[]> {
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  return page.evaluate(async () => {
    const ask = <Value>(request: IDBRequest<Value>) => new Promise<Value>((resolve) => (request.onsuccess = () => resolve(request.result)));
    const database = await ask(indexedDB.open("quilto"));
    const [collage] = await ask(database.transaction("collages").objectStore("collages").getAll()) as [{ data: Blob }];
    database.close();
    return JSON.parse(await collage.data.text()).choices.photoIds;
  });
}
