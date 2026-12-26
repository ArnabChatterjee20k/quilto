import { writeFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
test.use({ actionTimeout: 60_000 });
test("timing", async ({ page }) => {
  test.setTimeout(2_000_000);
  await page.goto("/");
  const photos = await generatePhotos(page, Array.from({ length: 30 }, (_, i) => ({ name: `${i}.jpg`, width: 4000, height: 3000, noisy: true, color: ["#7a7060", "#a0a0a0", "#e4e0d8", "#405060", "#c08050"][i % 5]!, topColor: ["#a0b0c0", "#706050", "#f0f0f0"][i % 3]! })));
  await page.locator("#choose-photos").setInputFiles(await Promise.all(photos.map(async ({ name, buffer }) => (await writeFile(`/tmp/${name}`, buffer), `/tmp/${name}`))));
  await expect(page.locator("#status")).toContainText("Added 30 photo", { timeout: 300_000 });
  await page.waitForTimeout(20_000);
  await page.locator("aside > details > summary", { hasText: "Filters and effects" }).click();
  const save = async () => {
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("radio", { name: "Large print" }).click({ timeout: 30_000 });
    await page.getByRole("radio", { name: "JPEG" }).click();
    const start = Date.now();
    await Promise.all([page.waitForEvent("download", { timeout: 300_000 }), page.getByRole("button", { name: "Save image" }).click()]);
    const took = Date.now() - start;
    await page.keyboard.press("Escape");
    return took;
  };
  const name = page.getByRole("button", { name: "Match photos" });
  const look = (name: string) => page.locator("#photo-looks").getByRole("radio", { name, exact: true });
  await look("Bright").click();
  await page.waitForTimeout(3000);
  await save();
  for (let round = 0; round < 8; round++) {
    await look("Original").click();
    await page.waitForTimeout(2000);
    console.log("TIME", round, "off", await save());
    await name.click();
    await page.waitForTimeout(2000);
    console.log("TIME", round, "match", await save());
    await name.click();
    await look("Bright").click();
    await page.waitForTimeout(2000);
    console.log("TIME", round, "Bright", await save());
  }
  console.log("TIME cores", await page.evaluate(() => navigator.hardwareConcurrency));
});
