import { expect, test } from "@playwright/test";
import { generatePhotos, taken } from "./generated-photos.ts";
for (const round of [1, 2]) for (const first of [false, true]) test.describe(`${first ? "first" : "later"} ${round}`, () => {
  if (first) test.use({ storageState: { cookies: [], origins: [] } });
  test(`thousand`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const photos = (await generatePhotos(page, Array.from({ length: 1000 }, (_, i) => ({ name: `p${i}.jpg`, width: i % 2 ? 900 : 600, height: i % 2 ? 600 : 900, color: `hsl(${i * 37 % 360} 60% 50%)` })))).map((photo, i) => taken(photo, `2026:05:${10 + (i % 5)} 12:00:00`));
    await page.evaluate(() => {
      const found = ((window as any).found = { tasks: [] as [number, number][], done: 0, start: 0, drawn: 0 });
      new PerformanceObserver((list) => { for (const { startTime, duration } of list.getEntries()) found.tasks.push([startTime, duration]); }).observe({ type: "longtask" });
      document.querySelector("#choose-photos")!.addEventListener("change", () => (found.start = performance.now()), true);
      const count = document.querySelector("#photo-count")!, progress = document.querySelector<HTMLElement>("#import-progress")!, strip = document.querySelector("#preset-strip")!;
      let seen = false;
      const look = () => {
        if (!progress.hidden) seen = true;
        if (!found.done && seen && count.textContent!.includes("1,000") && progress.hidden) found.done = performance.now();
        if (found.done && !found.drawn && performance.now() - found.done > 200 && strip.ariaBusy === "false" && !strip.hasAttribute("data-looking")) found.drawn = performance.now();
        requestAnimationFrame(look);
      };
      look();
    });
    await page.locator("#choose-photos").setInputFiles(photos);
    await expect.poll(() => page.evaluate(() => (window as any).found.drawn), { timeout: 200_000, intervals: [1000] }).toBeGreaterThan(0);
    await page.waitForTimeout(3000);
    const { tasks, start, done, drawn } = await page.evaluate(() => (window as any).found);
    const after = tasks.filter(([at]: number[]) => at > done - 50), before = tasks.filter(([at]: number[]) => at > start && at <= done - 50);
    console.log(`RESULT ${first} import ${Math.round(done - start)} ms, pictures ${Math.round(drawn - done)} ms later, tasks over 50: ${before.length} during (longest ${Math.round(Math.max(0, ...before.map((t: number[]) => t[1]!)))}), ${after.length} after: ${after.map((t: number[]) => Math.round(t[1]!) + "@" + Math.round(t[0]! - done)).join(" ")}`);
  });
});
