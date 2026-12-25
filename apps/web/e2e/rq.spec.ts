import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
const pic = async (page: Page) => { await page.mouse.move(5, 5); await page.waitForTimeout(500); return page.locator("#collage").screenshot({ animations: "disabled" }); };
const diff = (page: Page, a: Buffer, b: Buffer, box?: number[]) => page.evaluate(async ([p, q, box]) => {
  const [one, other] = await Promise.all([p, q].map(async (base64) => { const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob()); const c = new OffscreenCanvas(image.width, image.height).getContext("2d")!; c.drawImage(image, 0, 0); const [x, y, w, h] = (box as number[]) ?? [0, 0, image.width, image.height]; return c.getImageData(x!, y!, w!, h!).data; }));
  let n = 0; for (let i = 0; i < one!.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(one![i + k]! - other![i + k]!) > 8)) n++; return Math.round(n / one!.length * 4 * 1000) / 10; }, [a.toString("base64"), b.toString("base64"), box ?? null] as const);
async function start(page: Page, count: number, series: number, hold: boolean) {
  await page.addInitScript((hold) => {
    const W = window.Worker; const w = window as any; w.asked = []; w.waits = []; w.done = 0; w.long = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => w.long.push(Math.round(e.duration)))).observe({ type: "longtask" });
    window.Worker = class extends W { constructor(u: any, o: any) { super(u, o); (this as any).u = String(u);
      if (String(u).includes("photomosaic")) this.addEventListener("message", () => w.asked.at(-1).took = Math.round(performance.now() - w.asked.at(-1).at)); }
      override postMessage(m: any, ...r: any[]) { const u = (this as any).u;
        if (u.includes("photomosaic")) { w.asked.push({ at: performance.now(), known: m.alike?.filter(Boolean).length, most: Math.max(0, ...(m.alike ?? []).map((s: any) => s?.size ?? 0)), before: !!m.before, locked: m.lockedCells.size }); }
        if (u.includes("alike") && hold && !w.go) return void w.waits.push(() => super.postMessage(m, ...r as [])); super.postMessage(m, ...r as []); }
      override terminate() { if ((this as any).u.includes("alike")) w.done++; super.terminate(); } } as any;
  }, hold);
  await page.route(/quilto_faces.*wasm/, () => {});
  await page.goto("/");
  const specs = Array.from({ length: Math.min(count, 300) }, (_, i) => { const s = Math.floor(i / series); return { name: `p${i}.jpg`, width: 120, height: 80, color: `hsl(${(s * 137) % 360} ${40 + (s * 31) % 50}% ${12 + ((s * 53) % 75)}%)`, scene: { place: s + 1, zoom: 1 + (i % series) * 0.004 } }; });
  const files = await generatePhotos(page, specs);
  await page.locator("input[type=file][multiple]").first().setInputFiles(Array.from({ length: count }, (_, i) => ({ ...files[i % files.length]!, name: `q${i}.jpg` })));
  await expect(page.locator("#status")).toContainText(/Added .* photos/, { timeout: 200_000 });
}
const w = (page: Page) => page.evaluate(() => { const x = window as any; const r = { asked: x.asked.map(({ at: _, ...rest }: any) => rest), long: x.long.filter((d: number) => d > 50), done: x.done }; x.asked.length = 0; x.long.length = 0; return r; });
const ready = async (page: Page, press: () => Promise<unknown>) => { await page.evaluate(() => (document.querySelector("#status")!.textContent = "")); await press(); await expect(page.locator("#status")).toHaveText("The photomosaic is ready", { timeout: 60_000 }); };
test("undo far back", async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 60, 6, true);
  await ready(page, () => page.locator('#layout [value="photomosaic"]').click());
  await page.locator("#keep-layout").click(); await page.locator("#keep-background").click();
  await page.waitForTimeout(1000);
  const first = await pic(page); console.log("RQ made", JSON.stringify((await w(page)).asked));
  await page.evaluate(() => { const x = window as any; x.go = true; for (const g of x.waits) g(); });
  await expect.poll(() => page.evaluate(() => (window as any).done), { timeout: 60_000 }).toBeGreaterThan(0);
  for (let i = 0; i < 22; i++) await ready(page, () => page.locator("#shuffle").click());
  await w(page);
  for (let i = 0; i < 22; i++) await page.locator("#undo").click();
  await page.waitForTimeout(8000);
  console.log("RQ undo of 22 %", await diff(page, first, await pic(page)), JSON.stringify((await w(page)).asked));
});
for (const series of [100]) test(`1000 in series of ${series}`, async ({ page }) => {
  test.setTimeout(500_000);
  await start(page, 1000, series, false);
  await expect.poll(() => page.evaluate(() => (window as any).done), { timeout: 300_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(3000); await w(page);
  await ready(page, () => page.locator('#layout [value="photomosaic"]').click());
  console.log("RQ 1000", series, "made", JSON.stringify(await w(page)));
  await page.locator("#keep-layout").click(); await page.waitForTimeout(1000); await w(page);
  for (let i = 0; i < 3; i++) { await ready(page, () => page.locator("#shuffle").click()); console.log("RQ 1000", series, "shuffle", JSON.stringify(await w(page))); }
  await page.locator("#keep-layout").click(); await page.waitForTimeout(500); await w(page);
  await page.locator("#shuffle").click(); await page.waitForTimeout(4000); console.log("RQ 1000 leaves", JSON.stringify(await w(page)));
});
