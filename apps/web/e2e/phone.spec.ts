import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
test.skip(process.env["QUILTO_BROWSER"] === "firefox", "Playwright has no phone with Firefox");

test("a new person sees in one look what Quilto is and Choose photos, on every phone and sideways", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#empty")).toBeVisible();
  const drawings = page.locator("#sample-photos i").first();
  for (const [width, height] of [[390, 844], [412, 730], [390, 664], [360, 640], [375, 553], [360, 560], [320, 568], [320, 454], [844, 390], [844, 340], [667, 331], [568, 270]] as const) {
    await page.setViewportSize({ width, height });
    for (const part of [page.getByRole("heading", { name: "Make a collage from your photos" }), page.locator("#empty p").first(), page.getByRole("button", { name: "Choose photos" })])
      await expect(part, `${width} x ${height}`).toBeInViewport({ ratio: 1 });
    if (height >= 640) await expect(drawings, `${width} x ${height}`).toBeVisible();
  }
});

const colors = ["#c03030", "#30a050", "#3060d0"];

async function openCollage(page: Page): Promise<void> {
  await page.route("**/other", (route) => route.fulfill({ contentType: "text/html", body: "<p>Another page</p>" }));
  await page.goto("/other");
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
}

const tab = (page: Page, name: string) => page.locator("#panel-choice").getByRole("radio", { name });

test("after Back to a page that is loaded anew, the marked tab is the one that is shown", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  await openCollage(page);
  await tab(page, "Settings").tap();
  await page.locator("#size-section > summary").tap();
  await page.locator("#size [value='50 × 70 cm']").tap();
  await tab(page, "Text").tap();
  await expect(page.locator("#text-section")).toBeVisible();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.goto("/other");
  await page.goBack();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(tab(page, "Presets")).toBeChecked();
  await expect(page.locator("#presets")).toBeVisible();
  await tab(page, "Settings").tap();
  await page.locator("#size-section > summary").tap();
  await expect(page.locator("#size [value='50 × 70 cm']")).toHaveAttribute("aria-checked", "true");
  await tab(page, "Text").tap();
  await expect(page.locator("#text-section")).toBeVisible();
  expect(errors).toEqual([]);
});

test("Back closes what is open, the last one first, and only then leaves Quilto", async ({ page }) => {
  test.slow();
  await openCollage(page);
  const steps = () => page.evaluate(() => history.length);
  const before = await steps();
  const [allPhotos, large, exporting] = [page.locator("#all-photos"), page.locator("#photo-look"), page.getByRole("dialog", { name: "Export your collage" })];

  await tab(page, "Settings").tap();
  await page.locator("#show-all-photos").tap();
  await expect(allPhotos).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.locator("#look-closer").press("Enter");
  await expect(large).toBeVisible();
  expect(await steps()).toBe(before + 3);
  await page.goBack();
  await expect(large).toBeHidden();
  await expect(allPhotos).toBeVisible();
  await page.goBack();
  await expect(allPhotos).toBeHidden();
  await expect(page.locator("aside")).toBeVisible();
  await page.goBack();
  await expect(tab(page, "Presets")).toBeChecked();
  await expect(page.locator("#presets")).toBeVisible();

  await page.locator("#export").tap();
  await expect(exporting).toBeVisible();
  await page.goBack();
  await expect(exporting).toBeHidden();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await page.goBack();
  await expect(page.getByText("Another page")).toBeVisible();
});

test("Back ends a crop, which stays, before it leaves Quilto", async ({ page }) => {
  await openCollage(page);
  const cropBar = page.getByRole("toolbar", { name: "Crop photo" });
  const undo = page.locator("#undo");
  const crop = async () => {
    await page.locator("#collage").press("Enter");
    await page.locator("#photo-toolbar").getByRole("button", { name: "Crop" }).tap();
    await expect(cropBar).toBeVisible();
  };

  await crop();
  await page.locator("#collage").press("+");
  await expect(undo).toHaveAttribute("title", "Undo: Crop photo");
  await page.goBack();
  await expect(cropBar).toBeHidden();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(undo).toHaveAttribute("title", "Undo: Crop photo");

  await page.locator("#collage").press("Escape");
  await crop();
  await cropBar.getByRole("button", { name: "Done" }).tap();
  await expect(cropBar).toBeHidden();
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  await page.goBack();
  await expect(page.getByText("Another page")).toBeVisible();
});

test("what was closed in another way leaves no step for Back, also when the page is loaded again meanwhile", async ({ page }) => {
  test.slow();
  await openCollage(page);
  const exporting = page.getByRole("dialog", { name: "Export your collage" });
  const state = () => page.evaluate(() => history.state);
  for (let i = 0; i < 2; i++) {
    await tab(page, "Text").tap();
    await page.locator("#export").tap();
    await expect(exporting).toBeVisible();
    await exporting.getByRole("button", { name: "Cancel" }).tap();
    await expect(exporting).toBeHidden();
    await tab(page, "Presets").tap();
    await expect.poll(state).toBeNull();
  }
  await tab(page, "Stickers").tap();
  await page.locator("#show-all-photos").tap();
  await expect(page.locator("#all-photos")).toBeVisible();
  expect(await state()).not.toBeNull();
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect.poll(state).toBeNull();
  await page.locator("#show-all-photos").tap();
  await page.locator("#new-collage").tap();
  await expect(page.locator("#empty")).toBeVisible();
  await expect.poll(state).toBeNull();
  await page.goBack();
  await expect(page.getByText("Another page")).toBeVisible();
});
