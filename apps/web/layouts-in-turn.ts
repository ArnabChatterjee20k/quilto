import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { cpus } from "node:os";
const { FR: root, ROUNDS = "3", PHOTOS = "1000" } = process.env, names = process.env.NAMES!.split(" ");
const { adjusting } = await import(process.env.ADJ!);
const { generatePhotos } = await import(process.env.GEN!);
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
const servers = names.map((name, i) => createServer(async (q, r) => { const path = new URL(q.url!, "http://x").pathname; try { const f = await readFile(join(root!, name, path.endsWith("/") ? path + "index.html" : path)); r.writeHead(200, { "content-type": types[extname(path.endsWith("/") ? ".html" : path)] ?? "text/html" }).end(f); } catch { r.writeHead(404).end(); } }).listen(4460 + i));
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
console.log("OUT", cpus()[0]!.model);
const gpu = async () => { const s = await browser.newBrowserCDPSession(); const { processInfo } = await s.send("SystemInfo.getProcessInfo"); await s.detach(); return processInfo.filter((p: any) => p.type === "GPU").reduce((n: number, p: any) => n + p.cpuTime, 0); };
const folder = await mkdtemp(join(tmpdir(), "quilto-frames-"));
const pages = [] as { name: string; page: any }[];
for (const name of names) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(() => {
    const w = window as any; w.isKeyToShow = false; w.shown = 0;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => request((time) => { const shows = w.isKeyToShow; w.isKeyToShow = false; callback(time); if (shows) { performance.mark("change-drawn"); w.shown++; } });
    window.addEventListener("keydown", () => { performance.mark("key-pressed"); w.isKeyToShow = true; }, { capture: true });
  });
  await page.goto(`http://localhost:${4460 + names.indexOf(name)}/?stats`);
  const files = await generatePhotos(page, Array.from({ length: 8 }, (_, i) => ({ width: 800, height: 600, name: `${i}.jpg`, color: `hsl(${i * 45} 50% 45%)`, noisy: true })));
  await page.locator("#choose-photos").setInputFiles(await Promise.all(Array.from({ length: +PHOTOS }, async (_, i) => { const path = join(folder, `${i}.jpg`); await writeFile(path, files[i % 8]!.buffer); return path; })));
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 200, timeout: 400_000 });
  await page.waitForTimeout(8000);
  pages.push({ name, page });
}

const blank = await browser.newPage(); await blank.goto("about:blank");
const refs = () => blank.evaluate(() => {
  const median = (run: () => number, times: number) => Array.from({ length: times }, () => { const from = performance.now(); (globalThis as any).kept = run(); return performance.now() - from; }).slice(times >> 2).sort((a, b) => a - b)[(times - (times >> 2)) >> 1]!;
  const sort = () => { const sizes = Float64Array.from({ length: 20_000 }, (_, i) => 1 + ((i * 7919) % 1000) / 1000); const places = new Map<number, { x: number; y: number }>(); let [x, y] = [0, 0]; for (const [i, size] of sizes.entries()) { x += size; if (x > 100) [x, y] = [0, y + Math.sqrt(size)]; places.set(i, { x, y }); } return [...places.values()].sort((a, b) => a.x - b.x || a.y - b.y).length; };
  const numbers = new Float64Array(200_000).map((_, i) => ((i * 7919) % 1000) / 1000);
  const sums = () => { let sum = 0; for (let k = 0; k < 6; k++) for (let i = 1; i < numbers.length; i++) sum = Math.sqrt(sum * 0.5 + numbers[i]! * numbers[i - 1]!) ; return sum; };
  const objects = () => { let all: { id: string; at: number[] }[] = []; for (let k = 0; k < 10; k++) all = Array.from({ length: 2000 }, (_, i) => ({ id: `photo-${i}`, at: [i, k, i + k, 1] })).filter(({ at }) => at[0]! % 3 > 0).map((one) => ({ ...one, at: one.at.map((n) => n * 1.5) })); return new Map(all.map(({ id, at }) => [id, at])).size; };
  document.body.innerHTML = `<div id="many">${"<p><span>one</span> <b>two</b></p>".repeat(1500)}</div>`; const many = document.getElementById("many")!;
  const dom = () => { let n = 0; for (let k = 0; k < 2; k++) { many.style.width = `${300 + ((n + k) % 7) * 20 + Math.random()}px`; n += many.offsetHeight; } return n; };
  return { sort: median(sort, 40), sums: median(sums, 24), objects: median(objects, 40), dom: median(dom, 24) };
});
const layouts = [["Grid", "Columns"], ["Rows", "Rows"], ["Columns", "Columns"], ["Large photos", undefined], ["In the middle", undefined], ["Scatter", undefined], ["Patchwork", undefined]] as const;
const press = async (page: any, name: string, keys: string[]) => {
  await (name === "Padding" || name === "Gap" ? (await adjusting(page, name)).slider : page.getByRole("slider", { name }).and(page.locator(":visible"))).focus();
  for (let i = 0; i < 10; i++) { const before = await page.evaluate(() => (window as any).shown); await page.keyboard.press(keys[i % 2]!); await page.waitForFunction((before: number) => (window as any).shown > before, before, { polling: 20 }); }
  return 10;
};
const middle = (all: number[]) => all.toSorted((a, b) => a - b)[all.length >> 1]!;
for (let round = 0; round < +ROUNDS; round++) {
  console.log("OUT refs", JSON.stringify(Object.fromEntries(Object.entries(await refs()).map(([name, ms]) => [name, +ms.toFixed(2)]))));
  const order = names.map((_, i) => pages[(i + round) % names.length]!);
  for (const { name, page } of round % 2 ? order.toReversed() : order) {
    await page.bringToFront(); await page.waitForTimeout(500);
    await browser.startTracing(page, { categories: ["blink.user_timing"] });
    const counts: [string, number][] = [];
    for (const [layout, count] of layouts) {
      await page.getByRole("radio", { name: layout, exact: true }).click();
      counts.push([layout, (await press(page, layout === "Scatter" ? "Padding" : "Gap", ["ArrowLeft", "ArrowRight"])) + (count ? await press(page, count, ["ArrowRight", "ArrowLeft"]) : 0)]);
    }
    const events = JSON.parse((await browser.stopTracing()).toString()).traceEvents.filter((e: any) => e.name === "key-pressed" || e.name === "change-drawn").sort((a: any, b: any) => a.ts - b.ts);
    const ms = events.flatMap((e: any, i: number) => e.name === "change-drawn" && events[i - 1]?.name === "key-pressed" ? [(e.tts - events[i - 1].tts) / 1000] : []);
    const each = counts.map(([layout, n]) => [layout, middle(ms.splice(0, n))] as const);
    console.log("OUT", name, each.reduce((sum, [, n]) => sum + n, 0).toFixed(1), each.map(([layout, n]) => `${layout} ${n.toFixed(1)}`).join(", "), ms.length ? `LEFT ${ms.length}` : "");
  }
}
await browser.close(); servers.forEach((server) => server.close());
