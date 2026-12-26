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
