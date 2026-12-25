import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

async function addPhotos(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c04030", "#3060c0"].map((color, i) => ({ name: `${i}.jpg`, width: 300, height: 200, color }))));
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await expect(page.locator("#keeping")).toContainText("Kept on this device");
}

/** The file that saves isn't there any more. */
const takeAway = (page: Page) => page.context().route(/picture-worker/, (route) => route.fulfill({ status: 404, body: "" }));

async function save(page: Page): Promise<void> {
  await page.locator("#export").click();
  await page.locator("#save-picture").click();
}

test("when a new version took away a file, the page says so, and is right again after loading it once more", async ({ page }) => {
  await addPhotos(page);
  await takeAway(page);
  await page.route("/", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/(<script type="module"[^>]* src="[^"]*index-)[\w-]+/, "$1NEWERONE") });
  });
  const message = page.locator("#new-version");
  await expect(message).toBeHidden();
  await save(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. There is a new version of Quilto. Load the page again, then export.");
  await expect(message).toContainText("There is a new version of Quilto.");
  await message.getByRole("button", { name: "Dismiss" }).click();
  await expect(message).toBeHidden();
  await save(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. There is a new version of Quilto. Load the page again, then export.");
  await expect(message).toBeVisible();

  await page.unroute("/");
  await page.context().unroute(/picture-worker/);
  // What was just begun comes along: photos that are being added, and words that are being typed.
  const more = await generatePhotos(page, Array.from({ length: 30 }, (_, i) => ({ name: `more-${i}.jpg`, width: 1600, height: 1200, color: `hsl(${i * 12} 60% 50%)` })));
  await page.locator("#add-text").click();
  await page.locator("#text-words").pressSequentially("Hello");
  await page.locator("#choose-photos").setInputFiles(more);
  await page.locator("#text-words").press("End");
  await page.locator("#text-words").pressSequentially(" you");
  await message.getByRole("button", { name: "Load again" }).evaluate((button: HTMLElement) => button.click()); // Under the progress of the photos.
  await page.waitForEvent("load");
  await expect(page.locator("#photo-count")).toHaveText("32 photos");
  await expect(page.locator("#collage-texts, #texts").first()).toContainText("Hello you");
  await expect(message).toBeHidden();
  const download = page.waitForEvent("download");
  await save(page);
  await download;
});

test("without a new version, a file that can't be read is only a problem of this try", async ({ page }) => {
  await addPhotos(page);
  await takeAway(page);
  await save(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. Something went wrong. Try again, or pick a smaller size.");
  await expect(page.locator("#new-version")).toBeHidden();
});
