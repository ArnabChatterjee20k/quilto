import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { models } from "../src/anime-models.ts";
import { generatePhotos } from "./generated-photos.ts";

const openAnime = async (page: Page) => {
  await page.locator("#photo-colors-section > summary").click();
  await page.locator("#anime-part > summary").click();
};
const styleButton = (page: Page, name: string) => page.locator("#anime-styles").getByRole("button", { name, exact: true });
/** Without what lies over the collage: hints such as the one about blurry photos come whenever they are ready. */
const picture = async (page: Page) => (await page.locator("#collage").screenshot({ style: "#stage > :not(#collage) { visibility: hidden !important; }" })).toString("base64");
/** How many pixels look different. One drawn a second time can be a step lighter or darker, which nobody sees. */
const differenceOf = (page: Page, one: string, other: string) => page.evaluate(async (pictures) => {
  const [before, after] = await Promise.all(pictures.map(async (picture) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))]));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  }));
  let count = 0;
  for (let i = 0; i < before!.length; i += 4) if ([0, 1, 2].some((part) => Math.abs(before![i + part]! - after![i + part]!) > 3)) count++;
  return count;
}, [one, other]);
/** Once it looks the same twice, so with the sharper copies of the photos. */
const settledPicture = async (page: Page) => {
  let last = await picture(page);
  await expect.poll(async () => {
    const before = last;
    return differenceOf(page, before, last = await picture(page));
  }, { intervals: [700], timeout: 15_000 }).toBe(0);
  return last;
};

test("one click draws all photos, a loader lies over them, styles lie over each other, and each Undo takes one back", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [
    { name: "friend.jpg", width: 900, height: 900, color: "#7a9a6a", face: [0.5, 0.45, 0.2] },
    { name: "tree.jpg", width: 900, height: 600, color: "#3f6a2f" },
  ]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  const first = await settledPicture(page);
  await openAnime(page);
  const note = page.locator("#anime-note"), loader = page.locator("#anime-loader"), seen = [first];
  for (const style of ["Soft", "Manga", "90s"]) {
    await styleButton(page, style).click();
    await expect(loader).toBeVisible();
    await expect(loader).toContainText(`${style}: drawing photo`);
    await expect(note).toContainText(`${style} is on 2 photos.`, { timeout: 40_000 });
    await expect(loader).toBeHidden();
    await expect.poll(async () => differenceOf(page, seen.at(-1)!, await picture(page)), { timeout: 15_000 }).toBeGreaterThan(5000);
    seen.push(await settledPicture(page));
  }
  for (const [i, one] of seen.entries()) for (const other of seen.slice(i + 1)) expect(await differenceOf(page, one, other)).toBeGreaterThan(5000);
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  for (let i = 0; i < 3; i++) await page.locator("#undo").click();
  await expect.poll(async () => differenceOf(page, first, await picture(page)), { timeout: 15_000 }).toBe(0);
});

test("drawing can be stopped, and then the photos stay as they were", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 12 }, (_, i) => ({ name: `${i}.jpg`, width: 1200, height: 900, color: "teal" }))));
  await expect(page.locator("#photo-count")).toHaveText("12 photos");
  await openAnime(page);
  await styleButton(page, "Soft").click();
  await page.locator("#anime-loader").getByRole("button", { name: "Stop" }).click();
  await expect(page.locator("#anime-note")).toHaveText("Stopped. Your photos are as they were.");
  await expect(page.locator("#anime-loader")).toBeHidden();
  await expect(page.locator("#photo-count")).toHaveText("12 photos");
});

test("a model is only downloaded when its style is clicked, and without it the photos stay as they were", async ({ page }) => {
  const asked: string[] = [];
  await page.route(/\/models\/|\/anime-ai-worker-|\/ort-/, (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.request().url().includes("/models/") ? route.abort() : route.continue();
  });
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "tree.jpg", width: 900, height: 600, color: "#3f6a2f" }]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await openAnime(page);
  await styleButton(page, "Soft").click();
  await expect(page.locator("#anime-note")).toContainText("Soft is on 1 photo.", { timeout: 40_000 });
  expect(asked).toEqual([]);
  await styleButton(page, "Ink").click();
  await expect(page.locator("#anime-note")).toHaveText("Ink couldn’t be loaded, so your photos are as they were. Check your connection, or try another style.");
  expect(asked.filter((path) => path.includes("/models/"))).toEqual([`/models/${models.ink.photo.name}`]);
  await expect(page.locator("#anime-loader")).toBeHidden();
});

test("every AI style has a model with its name", async ({ page }) => {
  await page.goto("/");
  const styles = await page.locator("#anime-styles [data-ai]").evaluateAll((buttons) => buttons.map((button) => (button as HTMLElement).dataset.style));
  expect(styles.toSorted()).toEqual(Object.keys(models).toSorted());
});

test("an AI style draws the photos, and its model is kept for the next time", async ({ page }) => {
  test.skip(!existsSync(`${import.meta.dirname}/../dist/models/${models.ink.photo.name}`), "The models aren't there. `npm run anime-models` downloads them.");
  test.slow();
  let askedCount = 0;
  await page.route(/\/models\//, (route) => (askedCount++, route.continue()));
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "friend.jpg", width: 500, height: 500, color: "#7a9a6a", face: [0.5, 0.45, 0.2] }]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await openAnime(page);
  for (let i = 0; i < 2; i++) {
    await styleButton(page, "Ink").click();
    await expect(page.locator("#anime-loader")).toBeVisible();
    await expect(page.locator("#anime-note")).toContainText("Ink is on 1 photo.", { timeout: 45_000 });
  }
  expect(askedCount).toBe(1);
});

test("every style shows a picture of its own over its name, which only comes when Anime is opened", async ({ page }) => {
  const asked: string[] = [];
  page.on("response", (answer) => answer.url().includes("anime-samples") && asked.push(`${answer.status()} ${answer.headers()["content-type"]}`));
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "tree.jpg", width: 900, height: 600, color: "#3f6a2f" }]));
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await page.locator("#photo-colors-section > summary").click();
  await page.waitForTimeout(500);
  expect(asked).toEqual([]);
  await page.locator("#anime-part > summary").click();
  await expect.poll(() => asked).toEqual(["200 image/webp"]);
  const buttons = page.locator("#anime-styles button"), places = await buttons.evaluateAll((all) => all.map((button) => {
    const sample = button.querySelector("i")!, { top, bottom, width } = sample.getBoundingClientRect(), name = document.createRange();
    name.selectNodeContents(button.lastChild!);
    return { at: getComputedStyle(sample).backgroundPosition, isOverName: bottom <= name.getBoundingClientRect().top, isSquare: Math.abs(bottom - top - width) < 1, fits: button.scrollWidth <= button.clientWidth };
  }));
  expect(new Set(places.map(({ at }) => at)).size).toBe(10);
  for (const place of places) expect(place).toMatchObject({ isOverName: true, isSquare: true, fits: true });
});

test("with This photo, only the picked photo is drawn, also by a second style, and All photos draws the others too", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [
    { name: "tree.jpg", width: 900, height: 900, color: "#3f6a2f" },
    { name: "sea.jpg", width: 900, height: 900, color: "#2f5f9a" },
  ]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await page.locator("#anime-part > summary").click();
  const scope = page.locator("#anime-part > summary > span"), note = page.locator("#anime-note");
  await expect(scope).toHaveText("This photo");
  /** Of both halves of the collage, how many pixels have a color. Manga has none. */
  const colored = async () => page.evaluate(async (picture) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))]));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data, width } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let [green, blue] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 1]! > data[i + 2]! + 25) green++;
      if (data[i + 2]! > data[i]! + 50) blue++;
    }
    return { green: green > width * 20, blue: blue > width * 20 };
  }, await picture(page));
  await expect.poll(colored).toEqual({ green: true, blue: true });
  for (const style of ["Soft", "Manga"]) {
    await styleButton(page, style).click();
    await expect(note).toContainText(`${style} is on 1 photo.`, { timeout: 40_000 });
    await expect(scope).toHaveText("This photo"); // It stays picked.
  }
  await expect.poll(colored, { timeout: 15_000 }).toEqual({ green: false, blue: true });
  await page.locator("#colors-for").getByRole("radio", { name: "All photos" }).click();
  await expect(scope).toHaveText("All photos");
  await styleButton(page, "Manga").click();
  await expect(note).toContainText("Manga is on 2 photos.", { timeout: 40_000 });
  await expect.poll(colored, { timeout: 15_000 }).toEqual({ green: false, blue: false });
});

test("a reload right after the photos were drawn, or while they are kept, never leaves only small copies", async ({ page }) => {
  test.slow();
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 12 }, (_, i) => ({ name: `tree-${i}.jpg`, width: 900, height: 600, color: `hsl(${i * 30} 50% 40%)` }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  const note = page.locator("#anime-note"), loader = page.locator("#anime-loader");
  for (const until of ["it is done", "it keeps them"]) {
    await openAnime(page);
    await styleButton(page, "Manga").click();
    if (until === "it keeps them") await page.waitForFunction(() => document.querySelector("#anime-loader")!.textContent!.includes("keeping the new photos"), undefined, { polling: 5, timeout: 60_000 });
    else {
      await expect(note).toContainText("Manga is on 12 photos.", { timeout: 60_000 });
      await expect(loader).toBeHidden();
    }
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText("12 photos", { timeout: 15_000 });
    await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  }
});

test("when only small copies of anime photos are left, adding the first photos puts them back into their places, and they can be drawn and exported again", async ({ page }) => {
  test.slow();
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/");
  const files = await generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `tree-${i}.jpg`, width: 900, height: 600, color })));
  const folder = test.info().outputPath("trees");
  mkdirSync(folder, { recursive: true });
  const paths = files.map(({ name, buffer }, i) => {
    writeFileSync(join(folder, name), buffer);
    utimesSync(join(folder, name), 1_700_000_000 + i * 60, 1_700_000_000 + i * 60);
    return join(folder, name);
  });
  await page.locator("#choose-photos").setInputFiles(paths);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.locator("#layout").getByRole("radio", { name: "Circles", exact: true }).click();
  await openAnime(page);
  await styleButton(page, "Manga").click();
  await expect(page.locator("#anime-note")).toContainText("Manga is on 3 photos.", { timeout: 40_000 });
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  // As an earlier Quilto left it: no full photos, and nothing says which style it was.
  await page.goto("about:blank");
  await page.goto("/licenses/anime-models.txt");
  await page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((resolve) => { const open = indexedDB.open(name!); open.onsuccess = () => resolve(open.result); });
      if (!db.objectStoreNames.contains("originals")) { db.close(); continue; }
      await new Promise((resolve) => { const change = db.transaction("originals", "readwrite"); change.objectStore("originals").clear(); change.oncomplete = resolve; });
      db.close();
    }
  });
  await page.goto("/");
  await expect(page.locator("#kept-note")).toContainText("Of 3 photos only small copies are here.", { timeout: 15_000 });
  const exportNow = async () => {
    await page.locator("#export").click();
    await page.locator("#save-picture").click();
  };
  await exportNow();
  await expect(page.locator("#saving-result-text")).toContainText("Only a small copy of 3 anime photos was kept. Add the photos they were made from");
  await page.locator("#dismiss-saving-result").click();

  await page.locator("#choose-photos").setInputFiles([paths[2]!, paths[0]!, paths[1]!]); // In any order.
  await expect(page.locator("#kept-note")).toContainText("3 photos are back in their places.", { timeout: 20_000 });
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#layout").getByRole("radio", { name: "Circles", exact: true })).toBeChecked();
  await openAnime(page);
  await styleButton(page, "Manga").click();
  await expect(page.locator("#anime-note")).toContainText("Manga is on 3 photos.", { timeout: 40_000 });
  const download = page.waitForEvent("download");
  await exportNow();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
});
