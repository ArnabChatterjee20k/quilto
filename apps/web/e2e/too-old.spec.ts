import { expect, test } from "@playwright/test";

for (const [browser, script] of [
  ["Safari before 16.4", () => Reflect.deleteProperty(window, "OffscreenCanvas")],
  ["Firefox before 115", () => Reflect.deleteProperty(Array.prototype, "with")],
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
