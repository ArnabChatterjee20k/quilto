import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

test("cut off", async ({ playwright, baseURL, browserName }) => {
  test.setTimeout(1_500_000);
  const totals: Record<string, { sessions: number; back: number; named: number; unnamed: number; withNamed: number; hung: number }> = {};
  for (let round = 0; round < 80; round++) {
    const where = browserName !== "webkit" ? "worker" : round % 2 === 0 ? "frame" : "worker";
    const wait = Math.floor(round / 2) * 15; // The same waits for both.
    const context = await playwright[browserName].launchPersistentContext(await mkdtemp(join(tmpdir(), "quilto-cut-")), { baseURL: baseURL! });
    const page = await context.newPage();
    page.on("dialog", (dialog) => void dialog.accept());
    if (browserName === "webkit" && where === "worker") await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "vendor", { get: () => "None" }));
    const add = (count: number, from: number) => generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${from + i}.jpg`, width: 600, height: 700, color: ["#c03030", "#30a050", "#3060d0"][i % 3]!, topColor: `#${(0x100000 + (from + i) * 4099).toString(16)}` })));
    const total = (totals[where] ??= { sessions: 0, back: 0, named: 0, unnamed: 0, withNamed: 0, hung: 0 });
    total.sessions++;
    await page.goto("/");
    await page.locator("#choose-photos").setInputFiles(await add(3, 0));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    const more = await add(6, 3);
    await page.locator("#choose-photos").setInputFiles(more);
    await page.waitForTimeout(wait);
    const shownBefore = await page.locator("#photo-count").textContent();
    await page.reload();
    const isBack = await expect(page.locator("#photo-count")).toHaveText(/^[3-9] photos$/, { timeout: 8000 }).then(() => true, () => false);
    if (!isBack) total.hung++;
    else {
      await page.waitForTimeout(500);
      const count = parseInt((await page.locator("#photo-count").textContent())!);
      const note = (await page.locator("#kept-note-text").textContent()) ?? "";
      const named = Number(/(\d+) photos? couldn’t be brought back/.exec(note)?.[1] ?? (/couldn’t be brought back/.test(note) ? 1 : 0));
      total.back += count - 3; total.named += named; total.unnamed += 9 - count - named; total.withNamed += named > 0 ? 1 : 0;
      console.log(`CUT ${browserName} ${where} after ${wait} ms (${shownBefore}): ${count} back, ${named} named: ${note.slice(0, 110)}`);
    }
    await context.close();
  }
  console.log(`CUT TOTAL ${browserName}`, JSON.stringify(totals));
});
