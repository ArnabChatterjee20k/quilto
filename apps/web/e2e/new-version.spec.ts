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

/** The page that is open stays the one of before. */
const publishAnother = (page: Page) => page.route("/", async (route) => {
  if (route.request().resourceType() === "document") return route.continue();
  const response = await route.fetch();
  await route.fulfill({ response, body: (await response.text()).replace(/(<script type="module"[^>]* src="[^"]*index-)[\w-]+/, "$1NEWERONE") });
});

async function save(page: Page): Promise<void> {
  await page.locator("#export").click();
  await page.locator("#save-picture").click();
}

test("when a new version took away a file, the page says so, and is right again after loading it once more", async ({ page }) => {
  await addPhotos(page);
  await takeAway(page);
  await publishAnother(page);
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
  await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await page.locator("#text-words").pressSequentially("Hello");
  await page.locator("#choose-photos").setInputFiles(more);
  await page.locator("#text-words").press("End");
  await page.locator("#text-words").pressSequentially(" you");
  const loaded = page.waitForEvent("load");
  await page.locator("#load-again").evaluate((button: HTMLElement) => button.click()); // The progress of the photos can take its place.
  await loaded;
  await expect(page.locator("#photo-count")).toHaveText("32 photos");
  await expect(page.locator("#text-summary")).toHaveText("Hello you");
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

test("after Back to a page of an earlier version, the collage is only one press away", async ({ page }) => {
  await addPhotos(page);
  await publishAnother(page);
  await page.context().route(/keeping-worker/, (route) => route.fulfill({ status: 404, body: "" }));
  await page.reload();
  const message = page.locator("#new-version");
  await expect(message).toBeVisible();
  await expect(page.locator("#kept-note")).toBeHidden();
  await page.screenshot({ path: test.info().outputPath("new-version.png") });
  await page.context().unroute(/keeping-worker/);
  await message.getByRole("button", { name: "Load again" }).click();
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await expect(message).toBeHidden();
});

test("a missing file of the worker is told at once, without trying other sizes", async ({ page }) => {
  await addPhotos(page);
  await page.context().route(/quilto_imaging/, (route) => route.fulfill({ status: 404, body: "" }));
  let started = 0;
  page.on("worker", (worker) => void (started += Number(worker.url().includes("picture-worker"))));
  await save(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. Something went wrong. Try again, or pick a smaller size.");
  expect(started).toBe(1);
  await publishAnother(page);
  await save(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. There is a new version of Quilto. Load the page again, then export.");
  expect(started).toBe(2);
});
