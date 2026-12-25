import { copyFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

/** The pictures stay in the test's folder, to look at them side by side. */
test("photos are added, shown and saved as a picture, and are still there in the next visit", async ({ page, browserName }) => {
  test.slow();
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`error: ${error}`));
  page.on("console", (message) => ["error", "warning"].includes(message.type()) && problems.push(`${message.type()}: ${message.text()}`));
  const pictures = (name: string) => test.info().outputPath(`${browserName}-${name}`);
  try {
    await page.goto("/");
    await expect(page.locator("#empty")).toBeVisible();
    const colors = ["#c03030", "#30a050", "#3060d0", "#e0b030", "#8030c0", "#30b0b0"];
    const files = await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: i % 2 ? 900 : 1600, height: 1200, color, topColor: "#f0e8d8", noisy: true })));
    await page.locator("#choose-photos").setInputFiles(files);
    await expect(page.locator("#photo-count")).toHaveText("6 photos");
    await expect(page.locator("#export")).toBeEnabled();
    await page.screenshot({ path: pictures("screen.png") });

    for (const type of ["PNG", "JPEG"]) {
      await page.locator("#export").click();
      await page.getByRole("radio", { name: type }).click();
      const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), page.getByRole("button", { name: "Save image" }).click()]);
      await copyFile(await download.path(), pictures(`saved.${type.toLowerCase()}`));
      await expect(page.locator("#saving")).toBeHidden();
    }

    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText("6 photos");
    await expect(page.locator("#export")).toBeEnabled();
    await page.screenshot({ path: pictures("next-visit.png") });
  } finally {
    if (problems.length > 0) console.log(`The page said:\n${problems.join("\n")}`);
  }
});
