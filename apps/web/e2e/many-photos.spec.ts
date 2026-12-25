import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

for (const [count, where] of [[200, "frame, behind another tab"], [200, "worker, behind another tab"]] as const)
  test(`${count} photos, ${where}`, async ({ playwright, baseURL, browserName }) => {
    test.setTimeout(900_000);
    const context = await playwright[browserName].launchPersistentContext(await mkdtemp(join(tmpdir(), "quilto-many-")), { baseURL: baseURL!, headless: false });
    const page = await context.newPage();
    if (where.startsWith("worker")) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "vendor", { get: () => "None" }));
    await page.addInitScript(() => {
      if (window !== top) return;
      const gaps: number[] = [];
      Object.assign(window, { gaps });
      let last = performance.now();
      const next = (now: number) => { gaps.push(now - last); last = now; requestAnimationFrame(next); };
      requestAnimationFrame(next);
    });
    const report = async (what: string, began: number) => console.log(`MANY ${count} ${where}, ${what}: ${((Date.now() - began) / 1000).toFixed(1)} s, ${await page.evaluate(() => {
      const gaps = (window as any).gaps.splice(0).sort((a: number, b: number) => b - a) as number[];
      return `longest ${gaps.slice(0, 4).map(Math.round).join(", ")} ms, ${gaps.filter((gap) => gap > 100).length} over 100 ms, ${document.visibilityState}`;
    })}`);
    await page.goto("/");
    const files = await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: 1200, height: 900, color: ["#c03030", "#30a050", "#3060d0"][i % 3]!, topColor: `#${(0x100000 + i * 4099).toString(16)}` })));
    const isBehind = where.includes("behind");
    await page.evaluate(() => void (window as any).gaps.splice(0));
    let began = Date.now();
    // In parts, because Playwright sends at most 50 MB at once.
    for (let i = 0; i < count; i += 200) {
      await page.locator("#choose-photos").setInputFiles(files.slice(i, i + 200));
      await expect(page.locator("#photo-count")).toHaveText(`${(i + 200).toLocaleString("en")} photos`, { timeout: 120_000 });
      if (isBehind && i === 0) { const [front] = await Promise.all([context.waitForEvent("page"), page.evaluate(() => void window.open("about:blank"))]); await front.bringToFront(); await page.waitForTimeout(3000); console.log("MANY hidden?", await page.evaluate(() => document.visibilityState + " " + document.hasFocus())); }
    }
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 400_000 });
    await report("until kept", began);
    if (isBehind) {
      await page.waitForTimeout(90_000);
      began = Date.now();
      await page.evaluate(() => (document.querySelector('[role=radio][value="mosaic"]') as HTMLElement).click());
      await page.waitForTimeout(500);
      await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 200_000 });
      await report("a click after 90 s there", began);
    }
    began = Date.now();
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText(`${count.toLocaleString("en")} photos`, { timeout: 200_000 });
    await page.waitForTimeout(8000);
    await report("opened again, with 8 s", began);
    await context.close();
  });
