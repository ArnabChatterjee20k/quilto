import { rm, writeFile } from "node:fs/promises";
import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
const say = (...words: unknown[]) => console.log("DBG", ...words.map((word) => typeof word === "string" ? word : JSON.stringify(word)));
for (const [count, waitMs] of [[2, 0], [2, 30_000], [40, 0], [40, 30_000]] as const) test(`look: ${count} gone after ${waitMs}`, async ({ page }, info) => {
  test.setTimeout(240_000);
  await page.goto("/");
  const files = await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: 1200, height: 800, color: "#a02030" })));
  const paths = files.map(({ name }) => info.outputPath(name)); for (const [i, p] of paths.entries()) await writeFile(p, files[i]!.buffer);
  await page.locator("#choose-photos").setInputFiles(paths);
  await page.locator("#keeping").filter({ hasText: "Kept on this device" }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(waitMs);
  for (const p of paths) await rm(p);
  const from = Date.now();
  const stored = () => page.evaluate(async () => {
    const ask = (r: IDBRequest) => new Promise<any>((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
    const names = (await indexedDB.databases()).map(({ name }) => name!); let good = 0, all = 0;
    for (const name of names) { const db = await ask(indexedDB.open(name)); if (db.objectStoreNames.contains("originals")) for (const file of await ask(db.transaction("originals").objectStore("originals").getAll())) { all++; if (await file.slice(0, 1).arrayBuffer().then(() => true, () => false)) good++; } db.close(); }
    return `${good}/${all}`;
  });
  for (let i = 0; i < 4; i++) {
    say(count, waitMs, `after ${Date.now() - from} ms stored`, await stored());
    await page.getByRole("button", { name: "Export" }).click(); await page.getByRole("radio", { name: "Quick share" }).click(); await page.getByRole("button", { name: "Save image" }).click();
    await page.waitForTimeout(8000); say(count, waitMs, `after ${Date.now() - from} ms`, await page.evaluate(() => document.querySelector("#saving-result-text")?.textContent), await stored());
    await page.waitForTimeout(8000);
  }
});
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
test("look: memory", async ({ page }, info) => {
  test.setTimeout(400_000);
  await page.goto("/");
  const [one] = await generatePhotos(page, [{ name: "a.jpg", width: 1600, height: 1200, color: "#a02030" }]);
  const paths: string[] = []; for (let i = 0; i < 150; i++) { const path = info.outputPath(`${i}.jpg`); await writeFile(path, Buffer.concat([one!.buffer, randomBytes(8_000_000)])); paths.push(path); }
  const most: Record<string, number> = {};
  const look = () => { for (const line of execSync("ps -axo rss=,comm=").toString().split("\n")) { const [, rss, name] = /(\d+)\s+.*?([^/]*)$/.exec(line.trim()) ?? []; if (name && /WebKit/.test(name)) most[name] = Math.max(most[name] ?? 0, Math.round(Number(rss) / 1024)); } };
  look(); say("memory before", most); const timer = setInterval(look, 300);
  const from = Date.now(); await page.locator("#choose-photos").setInputFiles(paths);
  await page.evaluate(() => { const w = window as any; w.longest = 0; let last = performance.now(); const step = () => { const now = performance.now(); w.longest = Math.max(w.longest, now - last); last = now; requestAnimationFrame(step); }; requestAnimationFrame(step); });
  await page.locator("#keeping").filter({ hasText: "Kept on this device" }).waitFor({ timeout: 300_000 });
  clearInterval(timer); say("memory most", most, `kept after ${Date.now() - from} ms`, `longest frame ${await page.evaluate(() => Math.round((window as any).longest))}`);
});
