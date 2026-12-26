import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
const dir = new URL("./zz-jpegs/", import.meta.url);
test("which JPEGs are named", async ({ page }) => {
  test.setTimeout(400_000);
  for (const name of readdirSync(dir).sort()) {
    await page.goto("/"); await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); }); await page.reload();
    await page.locator("#choose-photos").setInputFiles([{ name, mimeType: name.endsWith("png") ? "image/png" : "image/jpeg", buffer: readFileSync(new URL(name, dir)) }]);
    await expect.poll(async () => (await page.locator("#photo-count").textContent()) === "1 photo" || (await page.locator("#skipped").isVisible()), { timeout: 60_000 }).toBe(true).catch(() => undefined);
    console.log("##", name, "|", await page.locator("#photo-count").textContent(), "|", await page.locator("#skipped").isVisible() ? await page.locator("#skipped-summary").textContent() : "");
  }
});
