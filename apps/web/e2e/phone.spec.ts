import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
test.skip(process.env["QUILTO_BROWSER"] === "firefox", "Playwright has no phone with Firefox");

test("a new person sees in one look what Quilto is and Choose photos, on every phone and sideways", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#empty")).toBeVisible();
  const drawings = page.locator("#sample-photos i").first();
  for (const [width, height] of [[390, 844], [412, 730], [390, 664], [360, 640], [375, 553], [360, 560], [320, 568], [320, 454], [844, 390], [844, 340], [667, 331], [568, 270]] as const) {
    await page.setViewportSize({ width, height });
    for (const part of [page.getByRole("heading", { name: "Add your photos" }), page.locator("#empty p").first(), page.getByRole("button", { name: "Choose photos" })])
      await expect(part, `${width} x ${height}`).toBeInViewport({ ratio: 1 });
    if (height >= 640) await expect(drawings, `${width} x ${height}`).toBeVisible();
  }
});
