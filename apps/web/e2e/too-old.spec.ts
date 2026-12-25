import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

for (const [browser, script] of [
  ["Safari before 16.4", () => Reflect.deleteProperty(window, "OffscreenCanvas")],
  ["Firefox before 125", () => Reflect.deleteProperty(Intl, "Segmenter")],
  ["Chrome before 110", () => Reflect.deleteProperty(Array.prototype, "with")],
] as const)
  test(`${browser}: the page says that the browser is too old, and offers nothing that can't work`, async ({ page }) => {
    await page.addInitScript(script);
    await page.goto("/");
    const message = page.getByRole("alert");
    await expect(message).toContainText("This browser is too old for Quilto");
    await expect(message).toContainText("Update your browser");
    await expect(page.locator("#empty")).toBeHidden();
    await expect(page.getByRole("button")).toHaveCount(0);
    await page.setViewportSize({ width: 360, height: 640 });
    const box = (await message.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    await page.screenshot({ path: test.info().outputPath("too-old.png") });
  });

test("a browser that has everything sees nothing of it", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#empty")).toBeVisible();
  await expect(page.locator("#too-old")).toBeHidden();
});

test("without the functions that Safari 16.4 doesn't have yet, photos are added, removed and brought back", async ({ page }) => {
  test.slow();
  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  await page.addInitScript(() => {
    for (const [owner, name] of [
      [Element.prototype, "checkVisibility"], [HTMLElement.prototype, "showPopover"], [PointerEvent.prototype, "getCoalescedEvents"], [StorageManager.prototype, "estimate"],
    ] as const) Reflect.deleteProperty(owner, name);
  });
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["teal", "orange", "purple"].map((color) => ({ name: `${color}.jpg`, width: 300, height: 200, color }))));
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  const collage = page.locator("#collage");
  await collage.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("toolbar", { name: "Selected photo" }).getByRole("button", { name: "Remove" }).click();
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await expect(collage).toBeFocused();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#presets canvas, #presets img").first()).toBeVisible();
  expect(errors).toEqual([]);
});
