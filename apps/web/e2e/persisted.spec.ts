import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

for (const way of ["reload", "address", "close"])
  test(`keeping persisted ${way}`, async ({ page, context, browserName }) => {
    test.slow();
    await page.addInitScript(() => addEventListener("pagehide", ({ persisted }) => localStorage.setItem("persisted", String(persisted))));
    await page.goto("/");
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "a.jpg", width: 600, height: 400, color: "#c03030" }]));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    const other = await context.newPage();
    await other.goto("/");
    if (way === "reload") await page.reload();
    if (way === "address") await page.goto("about:blank");
    if (way === "close") await page.close();
    await other.waitForTimeout(2000);
    console.log(`PERSISTED ${browserName} ${way}: ${await other.evaluate(() => localStorage.getItem("persisted"))}`);
  });
