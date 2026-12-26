import { expect, test } from "@playwright/test";
import { generatePhotos, taken } from "./generated-photos.ts";
for (const phone of [false, true]) for (const round of [1, 2, 3]) test(`twelve ${phone} ${round}`, async ({ page }) => {
  if (phone) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const photos = (await generatePhotos(page, Array.from({ length: 12 }, (_, i) => ({ name: `p${i}.jpg`, width: i % 2 ? 900 : 600, height: i % 2 ? 600 : 900, color: `hsl(${i * 37 % 360} 60% 50%)` })))).map((photo, i) => taken(photo, `2026:05:${10 + (i % 5)} 12:00:00`));
  await page.locator("#choose-photos").setInputFiles(photos);
  const strip = page.locator("#preset-strip");
  await page.waitForTimeout(4000);
  for (const name of ["For you", "All", "For you"]) {
    await page.evaluate(() => { const all = ((window as any).tasks = [] as number[]); new PerformanceObserver((list) => all.push(...list.getEntries().map(({ duration }) => Math.round(duration)))).observe({ type: "longtask" }); (window as any).at = performance.now(); });
    await page.locator("#preset-groups").getByRole("radio", { name, exact: true }).click();
    await page.waitForTimeout(100);
    await expect(strip).not.toHaveAttribute("data-looking");
    await expect(strip).toHaveAttribute("aria-busy", "false");
    console.log(`RESULT ${phone ? "phone" : "computer"} ${name}: ${await page.evaluate(() => Math.round(performance.now() - (window as any).at))} ms, tasks over 50: ${await page.evaluate(() => (window as any).tasks.join(" ") || "none")}`);
    await page.waitForTimeout(2000);
  }
});
