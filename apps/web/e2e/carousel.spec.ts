import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { pagesOf, start } from "./spread-pages.ts";

const phone = { width: 390, height: 844 };
const design = (page: Page, name: string) => page.locator("#carousel-designs").getByRole("button", { name, exact: true });

async function openCarousel(page: Page): Promise<void> {
  await page.evaluate(() => (document.querySelector<HTMLDetailsElement>("#carousel-section")!.open = true));
  if (page.viewportSize()!.width < 480) await page.locator("#panel-choice [value=settings]").click();
  await expect(design(page, "Loud")).toBeEnabled();
}

async function choose(page: Page, name: string, title = ""): Promise<void> {
  await page.locator("#carousel-title").fill(title);
  await design(page, name).click();
  await expect(page.locator("#status")).toContainText(`${name}: your photos are on`);
}

async function savedPage(page: Page, index: number): Promise<string> {
  await pagesOf(page).nth(index).click();
  await page.locator("#export").click();
  await page.getByRole("radio", { name: "PNG" }).click();
  await page.getByRole("radio", { name: "This page", exact: true }).click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
  return (await readFile(await file.path())).toString("base64");
}

/** How different the last column of one file is from the first one of the next, and what is usual between columns there. As a mean of all pixels, from 0 to 255. */
const seamOf = (page: Page, files: readonly string[]) => page.evaluate(async (files) => {
  const [one, other] = await Promise.all(files.map(async (file) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob());
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    context.drawImage(image, 0, 0);
    return (x: number) => context.getImageData(x < 0 ? image.width + x : x, 0, 1, image.height).data;
  }));
  const step = (first: Uint8ClampedArray, second: Uint8ClampedArray) => first.reduce((sum, value, i) => sum + Math.abs(value - second[i]!), 0) / first.length;
  const dark = one!(-1).reduce((count, value, i, all) => count + (i % 4 === 0 && value + all[i + 1]! + all[i + 2]! < 240 ? 1 : 0), 0);
  return { across: step(one!(-1), other!(0)), usual: Math.max(step(one!(-2), one!(-1)), step(other!(0), other!(1))), dark };
}, files);

test("one tap puts all photos on slides, and the title and photos go on from one file to the next", async ({ page }) => {
  await start(page, [5, 5, 5]);
  await openCarousel(page);
  // Its background is the same everywhere, so only what goes over the edge can differ there.
  await choose(page, "Front page", "WWWWWWW");
  await expect(pagesOf(page)).toHaveCount(4);
  await expect(page.locator("#photo-count")).toContainText("of 15 photos");
  const [second, third] = [await savedPage(page, 1), await savedPage(page, 2)];
  const seam = await seamOf(page, [second, third]);
  expect(seam.dark).toBeGreaterThan(20); // Black letters on white.
  expect(seam.across).toBeLessThan(seam.usual * 1.5 + 2);
});

test("another design takes the place of the last one, and undo brings one page back", async ({ page }) => {
  await start(page, [6, 6, 6]);
  await openCarousel(page);
  await expect(pagesOf(page)).toHaveCount(0);
  await choose(page, "Daisies", "Lake");
  await expect(page.locator("#carousel-title")).toHaveValue("Lake");
  const stickers = page.locator("details > summary").filter({ hasText: "Stickers" });
  await expect(stickers).toContainText("2 stickers");
  await choose(page, "Loud"); // Neither the title nor the flowers stay.
  await expect(stickers).toContainText("None");
  await choose(page, "Daisies", "Lake");
  await expect(stickers).toContainText("2 stickers");
  await page.keyboard.press("Escape");
  for (let i = 0; i < 3; i++) await page.locator("#undo").click();
  await expect(pagesOf(page).first()).toBeHidden();
  await expect(stickers).toContainText("None");
});

test("slides are there after a reload, and a title that comes over is picked on its own page", async ({ page }) => {
  await start(page, [5, 5, 5]);
  await openCarousel(page);
  await choose(page, "Loud", "Summer days");
  const count = await pagesOf(page).count();
  await expect(page.locator("#keeping")).toHaveText(/^Kept on this device/, { timeout: 30_000 });
  await page.reload();
  await expect(pagesOf(page)).toHaveCount(count);
  await pagesOf(page).nth(2).click();
  await expect(page.locator("#photo-count")).toContainText("Page 3");
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  await page.mouse.click(x + width * 0.36, y + height * 0.47);
  await expect(page.locator("#photo-count")).toContainText("Page 2");
});

test("on a phone the designs are in Settings, and two photos are enough", async ({ page }) => {
  await start(page, [1], phone);
  await page.evaluate(() => (document.querySelector<HTMLDetailsElement>("#carousel-section")!.open = true));
  await page.locator("#panel-choice [value=settings]").click();
  await expect(page.locator("#carousel-hint")).toHaveText("Add at least 2 photos to make a carousel.");
  await expect(design(page, "Loud")).toBeDisabled();
  await start(page, [1, 1], phone);
  await openCarousel(page);
  await choose(page, "Comic strip", "Hi");
  await expect(pagesOf(page)).toHaveCount(2);
});

test("the title goes on on the screen too, and One page has nothing of the slides", async ({ page }) => {
  await start(page, [5, 5, 5]);
  await openCarousel(page);
  await choose(page, "Front page", "WWWWWWW");
  await pagesOf(page).nth(2).click();
  await expect(page.locator("#photo-count")).toContainText("Page 3");
  const letters = () => page.locator("#texts").evaluate((canvas: HTMLCanvasElement) => (canvas.hidden ? 0 : canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data.reduce((count, value, i) => count + (i % 4 === 3 && value > 200 ? 1 : 0), 0)));
  await expect.poll(letters).toBeGreaterThan(500);
  await page.evaluate(() => (document.querySelector<HTMLDetailsElement>("#pages-section")!.open = true));
  // Pages were made elsewhere, before this section was opened for the first time.
  await page.locator("#pages-switch").getByRole("radio", { name: "One page" }).click();
  await expect(pagesOf(page).first()).toBeHidden();
  await expect.poll(letters).toBe(0);
  await page.locator("#pages-switch").getByRole("radio", { name: "Several pages" }).click();
  await expect(pagesOf(page)).toHaveCount(4);
});

test("moods show the designs that suit them", async ({ page }) => {
  await start(page, [4, 4]);
  await openCarousel(page);
  const moods = page.locator("#carousel-moods");
  await moods.getByRole("button", { name: "Love" }).click();
  await expect(design(page, "Just us")).toBeVisible();
  await expect(design(page, "Loud")).toBeHidden();
  await moods.getByRole("button", { name: "All" }).click();
  await expect(design(page, "Loud")).toBeVisible();
});
