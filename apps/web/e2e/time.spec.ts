import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
for (const count of [2, 12]) test(`how long the previews take with ${count} photos`, async ({ page }) => {
  test.setTimeout(400_000); await page.goto("/");
  const some = await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color: `hsl(${i * 30} 60% 50%)` })));
  await page.evaluate(() => { const w = window as unknown as { ticks: number[] }; w.ticks = []; let last = performance.now(); const tick = () => { const now = performance.now(); w.ticks.push(now - last); last = now; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  const start = Date.now(); await page.locator("#choose-photos").setInputFiles(some);
  await page.waitForFunction(() => document.querySelector("#preset-strip")?.getAttribute("aria-busy") === "true", undefined, { timeout: 60_000 }); const busy = Date.now();
  await page.waitForFunction(() => document.querySelector("#preset-strip")?.getAttribute("aria-busy") === "false", undefined, { timeout: 300_000 });
  const ticks = await page.evaluate(() => (window as unknown as { ticks: number[] }).ticks.sort((a, b) => b - a));
  console.log(`RESULT ${count} photos: first shown as working after ${busy - start} ms, done after ${Date.now() - start} ms, longest pauses ${ticks.slice(0, 6).map(Math.round)}, frames ${ticks.length}`);
});
