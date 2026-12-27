import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { kept } from "./kept.ts";
import { pagesOf, spread, start, openPagesSection } from "./spread-pages.ts";

/** What only several pages need, and opening a collage file. It comes after Export and All photos. */
const LATER = /\/assets\/tools-[^/]*\.js/;

async function hold(page: Page): Promise<() => void> {
  let bring = () => {};
  const mayCome = new Promise<void>((resolve) => (bring = resolve));
  await page.context().route(LATER, async (route) => {
    await mayCome;
    await route.continue();
  });
  return bring;
}

test("a kept collage with several pages is asked for with its tools, and is first seen as it was", async ({ page }) => {
  await start(page, [3, 2]);
  await spread(page, 2);
  await pagesOf(page).nth(1).click();
  await kept(page);
  const bring = await hold(page);
  const asked = page.waitForRequest(LATER);
  await page.context().route(/\/assets\/keeping-worker-/, async (route) => {
    await asked; // They come beside the storage, not after it has told what the collage is.
    await route.continue();
  });
  await page.reload();
  await asked;
  await expect(page.locator("#opening")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  await expect(page.locator("#photo-count")).toBeHidden();
  await expect(page.locator("#page-strip")).toBeHidden();
  bring();
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 2, 2 of 5 photos", { timeout: 20_000 });
  await expect(pagesOf(page)).toHaveCount(2);
  await expect(page.locator("#opening")).toBeHidden();
  for (let i = 0; i < 2; i++) await expect(pagesOf(page).nth(i).locator("img")).toBeVisible();
});

test("without them, the page says so while such a collage waits, and Try again brings it", async ({ page }) => {
  test.slow();
  await start(page, [3, 2]);
  await spread(page, 2);
  await kept(page);
  await page.context().route(LATER, (route) => route.fulfill({ status: 404, body: "" }));
  await page.reload();
  const message = page.locator("#part-missing");
  await expect(message).toHaveText(/^\s*The rest of Quilto couldn’t be loaded\. Check your connection\. Your collage is still on this device and opens as soon as the rest is there\.\s*Try again\s*$/, { timeout: 20_000 });
  await page.waitForTimeout(700); // By now, "Opening your collage…" would be there.
  await expect(page.locator("#opening")).toBeHidden();
  for (const [width, height] of [[1280, 800], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await expect(message).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: test.info().outputPath(`waits-${width}.png`) });
  }
  await expect(message.getByRole("button")).toBeInViewport({ ratio: 1 });
  await page.context().unroute(LATER);
  await message.getByRole("button").click();
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 2, 3 of 5 photos", { timeout: 20_000 });
  await expect(message).toBeHidden();
});

test("a collage on one page doesn’t wait for them, and what needs them is gray until they come", async ({ page }) => {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c04030", "#3060c0", "#30a060"].map((color, i) => ({ name: `${i}.jpg`, width: 300, height: 200, color }))));
  await kept(page);
  const bring = await hold(page);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
  await expect(page.locator("#export")).toBeEnabled({ timeout: 20_000 });
  await openPagesSection(page);
  const several = page.locator("#pages-switch").getByRole("radio", { name: "Several pages" });
  await expect(several).toBeDisabled();
  bring();
  await expect(several).toBeEnabled({ timeout: 20_000 });
  await several.click();
  await expect(page.locator("#photo-count")).toHaveText(/^Page 1 of 2, /);
});

test("a collage file that is chosen before they are there opens once they are", async ({ page }) => {
  const bring = await hold(page);
  await page.goto("/");
  await page.locator("#choose-collage-file").setInputFiles({ name: "Lake.quilto", mimeType: "application/octet-stream", buffer: Buffer.from("something else") });
  await page.waitForTimeout(300);
  await expect(page.locator("#open-file-dialog")).toBeHidden();
  bring();
  await expect(page.locator("#open-file-title")).toHaveText("Lake can’t be opened", { timeout: 20_000 });
});
