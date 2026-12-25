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
  test.skip(!isChromium && !isSamePage, "This browser loads the page again, and Undo is gone");
  expect(isSamePage).toBe(true);
  expect(await originals()).toBe(3);
  await page.locator("#undo").click();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await page.waitForTimeout(1000);
  await isKept();
  expect(await originals()).toBe(3);
});

test("a removed photo is gone at the next start in another tab, and Back loads its page again", async ({ page, context }) => {
  test.slow();
  await page.route("**/other", (route) => route.fulfill({ contentType: "text/html", body: "<p>Another page</p>" }));
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload(); // From now on, the only files are the stored ones.
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await page.waitForTimeout(1500);
  const other = new URL("/other", page.url()).href;
  await page.evaluate((other) => void setTimeout(() => (location.href = other)), other);
  await page.waitForURL(other);
  await page.waitForTimeout(1000);

  const second = await context.newPage();
  await second.addInitScript(() => sessionStorage.setItem("collage", "a new one"));
  await second.goto("/");
  await expect(second.locator("#kept-collages li")).toHaveCount(1);
  const originals = () => second.evaluate(() => new Promise<number>((resolve) => {
    const opening = indexedDB.open("quilto");
    opening.onsuccess = () => {
      const asked = opening.result.transaction("originals").objectStore("originals").count();
      asked.onsuccess = () => {
        opening.result.close();
        resolve(asked.result);
      };
    };
  }));
  await expect.poll(originals).toBe(2);
  await page.evaluate(() => void setTimeout(() => history.back()));
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await expect(page.locator("#undo")).toBeDisabled();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
});

for (const isDeleted of [false, true])
  test(`after Back, a collage that another tab ${isDeleted ? "deleted" : "opened"} meanwhile isn't written over`, async ({ page, context }) => {
    test.slow();
    await page.route("**/other", (route) => route.fulfill({ contentType: "text/html", body: "<p>Another page</p>" }));
    await page.goto("/");
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color }))));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    const other = new URL("/other", page.url()).href;
    await page.evaluate((other) => void setTimeout(() => (location.href = other)), other);
    await page.waitForURL(other);
    await page.waitForTimeout(1000);

    const second = await context.newPage();
    await second.goto("/");
    await second.waitForTimeout(4000);
    // Where the first page is gone for good, a new tab opens its collage at once.
    const isOpenThere = !(await second.locator("#collage").isHidden());
    if (isOpenThere && isDeleted) await second.locator("#new-collage").click();
    if (!isDeleted) {
      if (!isOpenThere) await second.locator("#kept-collages li button").first().click();
      await expect(second.locator("#photo-count")).toHaveText("2 photos");
      await second.getByRole("radio", { name: "Patchwork", exact: true }).click();
      await second.waitForTimeout(1500);
    } else {
      await second.getByRole("button", { name: /^Delete/ }).click();
      await expect(second.locator("#kept-collages")).toContainText("Deleted");
    }
    await page.evaluate(() => void setTimeout(() => history.back()));
    await expect(page.locator("#kept-collages")).toContainText(isDeleted ? "Deleted" : "Open in another tab", { timeout: 20_000 });
    await expect(page.locator("#collage")).toBeHidden();
    if (!isDeleted) {
      await second.reload();
      await expect(second.locator("#photo-count")).toHaveText("2 photos");
      await expect(second.getByRole("radio", { name: "Patchwork", exact: true })).toBeChecked();
    }
  });
