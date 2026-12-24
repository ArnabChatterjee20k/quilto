import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

// Playwright turns off that Back shows a page from the browser's memory, and the small Chromium for tests can't do it.
const isChromium = !process.env["QUILTO_BROWSER"];
test.use({ ...(isChromium && { channel: "chromium" }), launchOptions: { args: isChromium ? ["--enable-unsafe-swiftshader"] : [], ignoreDefaultArgs: ["--disable-back-forward-cache"] } });

test("a photo removed before the page was left has its original when Back and Undo bring it back", async ({ page }) => {
  test.slow();
  await page.route("**/other", (route) => route.fulfill({ contentType: "text/html", body: "<p>Another page</p>" }));
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color }))));
  const isKept = () => expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await isKept();
  await page.reload(); // From now on, the only files are the stored ones.
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await isKept();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await page.waitForTimeout(1000);
  await isKept();
  const originals = () => page.evaluate(() => new Promise<number>((resolve) => {
    const opening = indexedDB.open("quilto");
    opening.onsuccess = () => {
      const asked = opening.result.transaction("originals").objectStore("originals").count();
      asked.onsuccess = () => {
        opening.result.close();
        resolve(asked.result);
      };
    };
  }));
  await page.evaluate(() => void Object.assign(window, { isSamePage: true }));
  const other = new URL("/other", page.url()).href;
  await page.evaluate((other) => void setTimeout(() => (location.href = other)), other);
  await page.waitForURL(other);
  await page.waitForTimeout(1000);
  await page.evaluate(() => void setTimeout(() => history.back()));
  await page.waitForTimeout(3000);
  const isSamePage = await page.evaluate(() => "isSamePage" in window);
  console.log(`BACK same page ${isSamePage}, originals ${await originals()}`);
  test.skip(!isChromium && !isSamePage, "This browser loads the page again, and Undo is gone");
  expect(isSamePage).toBe(true);
  expect(await originals()).toBe(3);
  await page.locator("#undo").click();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await page.waitForTimeout(1000);
  await isKept();
  expect(await originals()).toBe(3);
});
