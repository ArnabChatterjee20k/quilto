import { rm, writeFile } from "node:fs/promises";
import { test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
const say = (...words: unknown[]) => console.log("DBG", ...words.map((word) => typeof word === "string" ? word : JSON.stringify(word)));
const add = async (page: Page, sizes: readonly (readonly [number, number])[]) => page.locator("#choose-photos").setInputFiles(await generatePhotos(page, sizes.map(([width, height], i) => ({ name: `p${i}.jpg`, width, height, color: "#2050d0" }))));
test("look: gone", async ({ page }, info) => {
  page.on("console", (m) => say("console", m.text().slice(0, 300))); page.on("pageerror", (e) => say("error", e.message));
  await page.route(/picture-worker/, async (route) => { const response = await route.fetch(); await route.fulfill({ response, body: `addEventListener("message", async ({ data }) => { if (!data.picture) return; for (const { file, kept } of data.picture.photos) { const read = (f) => f && Promise.race([f.slice(0, 1).arrayBuffer().then(() => "ok", String), new Promise((r) => setTimeout(r, 5000, "silent"))]); console.log("DBGW", file.name, file.size, await read(file), kept?.size, await read(kept)); } });\n${await response.text()}` }); });
  await page.goto("/");
  const files = await generatePhotos(page, [0, 1].map((i) => ({ name: `${i}.jpg`, width: 600, height: 400, color: "#a02030" })));
  const paths = files.map(({ name }) => info.outputPath(name)); for (const [i, p] of paths.entries()) await writeFile(p, files[i]!.buffer);
  await page.locator("#choose-photos").setInputFiles(paths);
  await page.locator("#keeping").filter({ hasText: "Kept on this device" }).waitFor();
  for (const isGone of [false, true]) {
    if (isGone) for (const p of paths) await rm(p);
    await page.getByRole("button", { name: "Export" }).click(); await page.getByRole("radio", { name: "Quick share" }).click(); await page.getByRole("button", { name: "Save image" }).click();
    for (let i = 0; i < 5; i++) { await page.waitForTimeout(2000); say("gone", isGone, i, await page.evaluate(() => [document.querySelector("#saving-text")?.textContent, document.querySelector("#saving-result-text")?.textContent])); }
  }
});
test.describe("look: phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
  test("look: tap", async ({ page }) => {
    await page.goto("/"); await add(page, [[3000, 2000]]); await page.waitForTimeout(1500);
    await page.getByRole("button", { name: "All photos" }).tap(); await page.waitForTimeout(800);
    const { x, y, width } = (await page.locator("#photo-list").boundingBox())!; const cell = (width - 44) / 3;
    say("tap", await page.evaluate(() => [navigator.maxTouchPoints, Object.getOwnPropertyDescriptor(navigator, "maxTouchPoints") !== undefined]), [x + 12 + cell - 19, y + 8 + (cell * 0.85 + cell * 2 / 3) / 2 - 19]);
    await page.touchscreen.tap(x + 12 + cell - 19, y + 8 + (cell * 0.85 + cell * 2 / 3) / 2 - 19); await page.waitForTimeout(1500);
    say("tapped", await page.evaluate(() => [document.querySelectorAll("#look-photos [data-photo=large]").length, document.querySelector("#look-title")?.textContent]));
  });
});
