import { existsSync } from "node:fs";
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
