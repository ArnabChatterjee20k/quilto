import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

// Without padding, the copies of both are so large that they go to the graphics in several parts.
for (const count of [1, 2]) test(`a story with ${count === 1 ? "one photo" : "two photos"} as large as a phone takes becomes a video`, async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#7f9ab0", "#b0907f"].slice(0, count).map((color, i) => ({ name: `phone-${i}.jpg`, width: 4032, height: 3024, color, topColor: "#dde4e8", noisy: true }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 60_000 });
  await page.locator("#size-section > summary").click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await page.locator("#adjust-section > summary").click();
  await page.getByRole("textbox", { name: "Padding as a number" }).fill("0");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.locator("#export-kind").getByRole("radio", { name: "Video" }).click();
  await page.locator("#video-length").getByRole("radio", { name: "5 seconds" }).click();
  await expect(page.locator("#video-note")).toContainText("1080 × 1920 pixels");
  const saving = page.waitForEvent("download", { timeout: 200_000 });
  await page.getByRole("button", { name: "Save video" }).click();
  await saving;
  await expect(page.locator("#saving-result")).toContainText("Your video is now in");
});
