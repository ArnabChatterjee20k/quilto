import { readdirSync, readFileSync } from "node:fs";
import { test } from "@playwright/test";
const dir = new URL("./zz-jpegs/", import.meta.url);
for (const part of [0, 1, 2, 3]) test(`which JPEGs are named ${part}`, async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  for (const name of readdirSync(dir).sort().filter((_, i) => i % 4 === part)) {
    const context = await browser.newContext({ baseURL: baseURL! }); const page = await context.newPage();
    try {
      await page.goto("/");
      await page.locator("#choose-photos").setInputFiles([{ name, mimeType: name.endsWith("png") ? "image/png" : "image/jpeg", buffer: readFileSync(new URL(name, dir)) }]);
      await page.waitForFunction(() => !document.querySelector<HTMLElement>("#skipped")!.hidden || document.querySelector("#keeping")!.textContent!.startsWith("Kept"), null, { timeout: 60_000 }).catch(() => undefined);
      const raw = await page.evaluate(async (bytes) => {
        try {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))]));
          const canvas = new OffscreenCanvas(20, 20), context = canvas.getContext("2d")!; context.drawImage(bitmap, 0, 0, 20, 20);
          const at = (y: number) => [...context.getImageData(10, y, 1, 1).data].join(",");
          return `${bitmap.width}x${bitmap.height} top ${at(1)} end ${at(19)}`;
        } catch (error) { return String(error).slice(0, 60); }
      }, readFileSync(new URL(name, dir)).toString("base64"));
      console.log("@@", name, "|", await page.locator("#photo-count").textContent(), "|", await page.locator("#skipped").isVisible() ? await page.locator("#skipped-summary").textContent() : "not named", "|", raw);
    } catch (error) { console.log("@@", name, "failed", String(error).slice(0, 100)); }
    await context.close();
  }
});
