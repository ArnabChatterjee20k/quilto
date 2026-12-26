import { readFile, stat, utimes, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
for (const type of ["webp", "png", "jpeg"] as const) for (const isKept of [true, false]) test(`broken ${type} ${isKept ? "kept" : "not kept"}`, async ({ page }, info) => {
  test.setTimeout(200_000);
  await page.addInitScript(() => { let n = 0; const W = Worker; window.Worker = class extends W { constructor(url: string | URL, o?: WorkerOptions) { super(url, o); if (o?.name === "picture-worker") (window as any).started = ++n; } } as typeof Worker; });
  if (!isKept) await page.addInitScript(() => { IDBFactory.prototype.open = () => { throw new DOMException("no", "UnknownError"); }; });
  await page.goto("/");
  const others = await generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `${i}.jpg`, width: 900, height: 600, color })));
  const paths: string[] = [];
  for (const { name, buffer } of others) { const path = info.outputPath(name); await writeFile(path, buffer); paths.push(path); }
  const made = Buffer.from(await page.evaluate(async (type) => { const c = new OffscreenCanvas(900, 600), x = c.getContext("2d")!; for (let i = 0; i < 3000; i++) { x.fillStyle = `hsl(${i * 7} 80% 50%)`; x.fillRect((i * 97) % 900, (i * 61) % 600, 30, 30); } const b = await c.convertToBlob({ type: `image/${type}` }); let s = ""; for (const v of new Uint8Array(await b.arrayBuffer())) s += String.fromCharCode(v); return btoa(s); }, type), "base64");
  const isWebp = made.subarray(8, 12).toString() === "WEBP"; const path = info.outputPath(`broken.${type}`);
  // A PNG as iPhones write it: with an Exif part right after the header.
  const file = type === "png" ? Buffer.concat([made.subarray(0, 33), Buffer.from("0000001a65584966" + "4d4d002a00000008000101120003000000010001000000000000" + "00000000", "hex"), made.subarray(33)]) : made;
  await writeFile(path, file); await page.locator("#choose-photos").setInputFiles([...paths, path]);
  await expect(page.locator("#photo-count")).toHaveText("4 photos"); await page.waitForTimeout(isKept ? 4000 : 1500);
  const { atime, mtime } = await stat(path); const bad = Buffer.from(await readFile(path)); bad.fill(0, Math.floor(bad.length * (type === "jpeg" ? 0.02 : 0.1))); if (type !== "jpeg") {} await writeFile(path, bad); await utimes(path, atime, mtime);
  const start = Date.now(); await page.locator("#export").click(); await page.locator("#save-picture").click();
  await expect.poll(async () => (await page.locator("#saving-result").isVisible()) || (await page.locator("#new-version").isVisible()), { timeout: 150_000 }).toBe(true);
  console.log("@@", type, isWebp || type !== "webp" ? "" : "(no webp here)", isKept ? "kept" : "not kept", "|", ((Date.now() - start) / 1000).toFixed(1), "s | tries", await page.evaluate(() => (window as any).started), "|", (await page.locator("#saving-result-text").textContent())!.slice(0, 200));
});
