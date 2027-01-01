import { existsSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { models } from "../src/anime-models.ts";
import { generatePhotos } from "./generated-photos.ts";

const openAnime = async (page: Page) => {
  await page.locator("#photo-colors-section > summary").click();
  await page.locator("#anime-part > summary").click();
};
const styleButton = (page: Page, name: string) => page.locator("#anime-styles").getByRole("button", { name, exact: true });
const picture = async (page: Page) => (await page.locator("#collage").screenshot()).toString("base64");

test("one click draws all photos, a loader lies over them, styles lie over each other, and each Undo takes one back", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [
    { name: "friend.jpg", width: 900, height: 900, color: "#7a9a6a", face: [0.5, 0.45, 0.2] },
    { name: "tree.jpg", width: 900, height: 600, color: "#3f6a2f" },
  ]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.waitForTimeout(1000);
  const first = await picture(page);
  await openAnime(page);
  const note = page.locator("#anime-note"), loader = page.locator("#anime-loader"), seen = [first];
  for (const style of ["Soft", "Manga", "90s"]) {
    await styleButton(page, style).click();
    await expect(loader).toBeVisible();
    await expect(loader).toContainText(`${style}: drawing photo`);
    await expect(note).toContainText(`${style} is on 2 photos.`, { timeout: 40_000 });
    await expect(loader).toBeHidden();
    await expect.poll(() => picture(page), { timeout: 15_000 }).not.toBe(seen.at(-1));
    await page.waitForTimeout(1500); // Until the sharper copy is drawn, too.
    seen.push(await picture(page));
  }
  expect(new Set(seen).size).toBe(4);
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  for (let i = 0; i < 3; i++) await page.locator("#undo").click();
  await expect.poll(() => picture(page), { timeout: 15_000 }).toBe(first);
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
