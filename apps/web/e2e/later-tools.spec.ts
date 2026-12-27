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
  await expect(message).toHaveText(/^\s*The rest of Quilto couldn’t be loaded\. Check your connection\. Your collage is still on this device and opens as soon as the rest is there\.\s*Try again\s*Dismiss\s*$/, { timeout: 20_000 });
  await expect(message.getByRole("button", { name: "Dismiss" })).toBeHidden();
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

test("in a new version, Load again loads the page although a collage waits", async ({ page }) => {
  test.slow();
  await start(page, [3, 2]);
  await spread(page, 2);
  await kept(page);
  let isMissing = true;
  let hasPressed = false;
  await page.context().route(LATER, (route) => (isMissing ? route.fulfill({ status: 404, body: "" }) : route.continue()));
  await page.context().route((url) => url.pathname === "/", async (route) => {
    if (hasPressed) isMissing = false; // As in the new version.
    const answer = await route.fetch();
    const text = await answer.text();
    // Only for the page's question about a new version, which is no visit.
    await route.fulfill({ response: answer, body: !route.request().isNavigationRequest() ? text.replace(/assets\/index-[^"]*\.js/g, "assets/index-another1.js") : text });
  });
  await page.reload();
  const message = page.locator("#part-missing");
  await expect(message).toHaveText(/^\s*There is a new version of Quilto\. Your collage is still on this device and opens once the page is loaded again\.\s*Load again\s*Dismiss\s*$/, { timeout: 25_000 });
  await page.evaluate(() => Object.assign(window, { isSamePage: true }));
  hasPressed = true;
  await Promise.all([page.waitForEvent("load"), page.locator("#load-again").click()]);
  expect(await page.evaluate(() => "isSamePage" in window)).toBe(false);
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 2, 3 of 5 photos", { timeout: 20_000 });
  await expect(page.locator("#leave-dialog")).toBeHidden();
});

test("a collage that the storage had late and that waits for them opens, and nothing goes into a second storage", async ({ page }) => {
  test.slow();
  await start(page, [3, 2]);
  await spread(page, 2);
  await kept(page);
  await page.addInitScript(() => {
    const { setTimeout } = window;
    window.setTimeout = ((run: TimerHandler, ms?: number, ...args: unknown[]) => setTimeout(run, ms === 55_000 ? 4000 : ms, ...args)) as typeof window.setTimeout;
  });
  const bring = await hold(page);
  let answer = () => {};
  const mayAnswer = new Promise<void>((resolve) => (answer = resolve));
  await page.context().route(/\/assets\/keeping-worker-/, async (route) => {
    await mayAnswer;
    await route.continue();
  });
  await page.reload();
  const note = page.locator("#kept-note");
  await expect(note).toContainText("Quilto goes on waiting", { timeout: 20_000 });
  answer();
  await page.waitForTimeout(6000); // Longer than the long wait.
  await expect(note).not.toContainText("second one");
  bring();
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 2, 3 of 5 photos", { timeout: 20_000 });
  expect(await page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name))).not.toContain("quilto-second");
});

for (const [name, change] of [["says so of a collage on one page", "one page"], ["names one that is gone", "gone"], ["is missing", "none"], ["can’t be read", "refused"]] as const) {
  test(`a collage opens as it was when the note about the last one with pages ${name}`, async ({ page }) => {
    test.slow();
    await start(page, [3, 2]);
    if (change !== "one page") await spread(page, 2);
    await kept(page);
    const NOTE = "last-collage-with-pages";
    const noted = () => page.evaluate((id) => [localStorage.getItem(id), localStorage.getItem("last-open-collage")] as const, NOTE);
    const [before, open] = await noted();
    expect(open).toBeTruthy();
    expect(before).toBe(change === "one page" ? null : open);
    if (change === "refused") {
      await page.addInitScript((id) => {
        const { getItem } = Storage.prototype;
        Storage.prototype.getItem = function (name) {
          if (name === id) throw new DOMException("no", "SecurityError");
          return getItem.call(this, name);
        };
      }, NOTE);
    } else await page.evaluate(([id, value]) => (value === undefined ? localStorage.removeItem(id) : localStorage.setItem(id, value)), [NOTE, change === "one page" ? open! : change === "gone" ? "no-such-collage" : undefined] as const);
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText(change === "one page" ? "5 photos" : "Page 1 of 2, 3 of 5 photos", { timeout: 20_000 });
    await expect(page.locator("#export")).toBeEnabled({ timeout: 20_000 });
    if (change === "refused") return;
    await page.getByRole("radio", { name: "Grid" }).click();
    await kept(page);
    expect((await noted())[0]).toBe(change === "one page" ? null : open); // Right again.
  });
}
