import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

/** Only numbers go to the log. */
async function measure(page: Page, name: string, bytes: Buffer, type: string) {
  console.log(`${name}: ${bytes.length} bytes, ${await page.evaluate(async ([base64, kind]) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))], { type: kind }));
    const canvas = document.createElement("canvas");
    Object.assign(canvas, { width: bitmap.width, height: bitmap.height });
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const sums = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) for (const channel of [0, 1, 2]) sums[channel]! += data[i + channel]!;
    return `${bitmap.width}x${bitmap.height}, mean color ${sums.map((sum) => ((sum / data.length) * 4).toFixed(1)).join(" ")}`;
  }, [bytes.toString("base64"), type] as const)}`);
}

test("storage", async ({ page }) => {
  await page.goto("/");
  console.log(await page.evaluate(async () => {
    const out: string[] = [];
    const db = await new Promise<IDBDatabase>((resolve, reject) => { const r = indexedDB.open("probe", 1); r.onupgradeneeded = () => r.result.createObjectStore("a"); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    for (const [name, value] of Object.entries({ blob: new Blob(["hello"]), "blob inside": { data: new Blob(["hello"]) }, buffer: new Uint8Array(5).buffer, text: "hello" }))
      for (const commits of [true, false]) {
        const end = await new Promise<string>((resolve) => {
          const said: string[] = [];
          const t = db.transaction(["a"], "readwrite");
          t.oncomplete = () => resolve([...said, "complete"].join(", "));
          t.onabort = () => resolve([...said, `abort ${t.error}`].join(", "));
          t.onerror = () => said.push("transaction error event");
          try {
            const put = t.objectStore("a").put(value, `${name}${commits}`);
            put.onsuccess = () => said.push("put ok");
            put.onerror = () => said.push(`put failed ${put.error}`);
            if (commits) t.commit();
          } catch (error) { said.push(`threw ${error}`); }
        });
        const there = await new Promise((resolve) => { const g = db.transaction("a").objectStore("a").get(`${name}${commits}`); g.onsuccess = () => resolve(g.result !== undefined); g.onerror = () => resolve(String(g.error)); });
        out.push(`${name}, commit ${commits}: ${end}; there: ${there}`);
      }
    return out.join("\n");
  }));
});

test("export", async ({ page, browserName }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  const colors = ["#c03030", "#30a050", "#3060d0", "#e0b030", "#8030c0", "#30b0b0"];
  const files = await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: i % 2 ? 900 : 1600, height: 1200, color, topColor: "#f0e8d8", noisy: true })));
  await page.locator("#choose-photos").setInputFiles(files);
  await expect(page.locator("#export")).toBeEnabled();
  await page.waitForTimeout(3000);
  await measure(page, "screen", await page.screenshot(), "image/png");
  await page.evaluate(() => {
    const w = window as any; w.said = []; const t0 = performance.now(); let last = t0;
    setInterval(() => { const now = performance.now(); if (now - last > 100) w.said.push(`${Math.round(now - t0)} stood still ${Math.round(now - last)}`); last = now; }, 10);
    for (const kind of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) addEventListener(kind, (e) => w.said.push(`${Math.round(performance.now() - t0)} ${kind} ${(e.target as Element).id}`), true);
  });
  const said = async (what: string) => console.log(`${what}\n  ${(await page.evaluate(() => (window as any).said.splice(0))).join("\n  ")}\n  dialog: ${await page.getByRole("dialog").count()}`);
  await page.locator("#export").click({ timeout: 8000 }).catch((error) => console.log(String(error).split("\n")[0]));
  await said("locator click");
  if (await page.getByRole("dialog").count() === 0) {
    await page.locator("#export").evaluate((element: HTMLElement) => element.click());
    await page.waitForTimeout(1000);
    await said("own click");
  }
  await measure(page, "dialog", await page.screenshot(), "image/png");
  for (const type of ["PNG", "JPEG"]) {
    if (await page.getByRole("dialog").count() === 0) await page.locator("#export").evaluate((element: HTMLElement) => element.click());
    await page.getByRole("radio", { name: type }).evaluate((element: HTMLElement) => element.click());
    const wait = page.waitForEvent("download", { timeout: 25_000 });
    await page.getByRole("button", { name: "Save image" }).evaluate((element: HTMLElement) => element.click());
    const download = await wait.catch(() => undefined);
    await said(`save ${type}: ${download?.suggestedFilename()}; ${await page.locator("#status").textContent()} ${await page.locator("#saving-result-text").textContent()}`);
    if (download) await measure(page, `saved ${browserName} ${type}`, await readFile(await download.path()), `image/${type.toLowerCase()}`);
  }
});
