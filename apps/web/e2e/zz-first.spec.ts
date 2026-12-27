import { test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { adjusting } from "./adjusting.ts";
import { generatePhotos } from "./generated-photos.ts";
import { kept } from "./kept.ts";
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
test("first picture with a shadow", async ({ context }) => {
  test.setTimeout(1_500_000);
  const out = (...words: unknown[]) => console.log("OUT", process.env.QUILTO_BROWSER, ...words);
  const names = ["main", "small"], pages: { name: string; page: Page }[] = [];
  const servers = names.map((name, i) => createServer(async (q, r) => { const path = new URL(q.url!, "http://x").pathname; try { const f = await readFile(join(process.env.FR!, name, path.endsWith("/") ? path + "index.html" : path)); r.writeHead(200, { "content-type": types[extname(path.endsWith("/") ? ".html" : path)] ?? "application/octet-stream" }).end(f); } catch { r.writeHead(404).end(); } }).listen(4460 + i));
  for (const [i, name] of names.entries()) {
    const page = await context.newPage();
    page.on("pageerror", (error) => out(name, "PAGE ERROR", error.message.slice(0, 200)));
    page.on("console", (message) => { if (["error", "warning"].includes(message.type())) out(name, "SAYS", message.text().slice(0, 200)); });
    await page.addInitScript(() => {
      const found = Object.assign(window, { links: [] as number[], failed: [] as string[] });
      const link = WebGL2RenderingContext.prototype.linkProgram;
      WebGL2RenderingContext.prototype.linkProgram = function (program) { link.call(this, program); found.links.push(performance.now()); setTimeout(() => { if (!this.isProgram(program) || this.getProgramParameter(program, this.LINK_STATUS)) return; found.failed.push(String(this.getProgramInfoLog(program))); }, 3000); };
    });
    await page.goto(`http://localhost:${4460 + i}/`);
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 60 }, (_, k) => ({ width: k % 3 ? 900 : 600, height: 700, name: `${k}.jpg`, color: `hsl(${k * 47} 50% 45%)` }))));
    await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 200, timeout: 200_000 });
    const { number } = await adjusting(page, "Shadow");
    await number.fill("40"); await number.press("Enter");
    await page.waitForTimeout(3000); await kept(page);
    pages.push({ name, page });
  }
  const back: Record<string, number[]> = { main: [], small: [] };
  for (let round = 0; round < 14; round++) for (const { name, page } of round % 2 ? pages.toReversed() : pages) {
    await page.bringToFront(); await page.reload();
    await page.waitForFunction(() => performance.getEntriesByName("collage-back").length > 0, undefined, { polling: 50, timeout: 90_000 });
    await page.waitForTimeout(4500);
    const [at, links, failed] = await page.evaluate(() => { const w = window as unknown as { links: number[]; failed: string[] }; return [performance.getEntriesByName("collage-back")[0]!.startTime, w.links, w.failed] as const; });
    back[name]!.push(Math.round(at));
    if (round < 2 || failed.length) out(name, "round", round, "back", Math.round(at), "programs at", links.map(Math.round).join(" "), "failed", JSON.stringify(failed));
  }
  const median = (all: number[]) => all.toSorted((a, b) => a - b)[all.length >> 1];
  for (const name of names) out("first", name, "all", back[name]!.join(" "), "median", median(back[name]!), "as first of the pair", median(back[name]!.filter((_, i) => (i % 2 === 0) === (name === "main"))), "as second", median(back[name]!.filter((_, i) => (i % 2 === 1) === (name === "main"))));
  const shots: string[] = [];
  for (const { page } of pages) { await page.bringToFront(); await page.waitForTimeout(1500); shots.push((await page.locator("#collage").screenshot()).toString("base64")); }
  out("pictures differ:", await pages[0]!.page.evaluate(async (shots) => {
    const [one, other] = await Promise.all(shots.map(async (png) => { const b = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()); const c = new OffscreenCanvas(b.width, b.height).getContext("2d")!; c.drawImage(b, 0, 0); return c.getImageData(0, 0, b.width, b.height); }));
    let [differ, most] = [0, 0]; for (let i = 0; i < one!.data.length; i++) { const d = Math.abs(one!.data[i]! - other!.data[i]!); if (d) differ++; most = Math.max(most, d); }
    return `${differ} of ${one!.data.length} values, by ${most} at most`;
  }, shots));
  servers.forEach((server) => server.close());
});
