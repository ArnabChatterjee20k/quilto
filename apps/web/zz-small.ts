import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { cpus } from "node:os";
const { FR: root, ROUNDS = "3", PHOTOS = "1000" } = process.env, names = process.env.NAMES!.split(" ");
const { generatePhotos } = await import(process.env.GEN!);
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
const servers = names.map((name, i) => createServer(async (q, r) => { const path = new URL(q.url!, "http://x").pathname; try { const f = await readFile(join(root!, name, path.endsWith("/") ? path + "index.html" : path)); r.writeHead(200, { "content-type": types[extname(path.endsWith("/") ? ".html" : path)] ?? "text/html" }).end(f); } catch { r.writeHead(404).end(); } }).listen(4460 + i));
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
console.log("OUT", cpus()[0]!.model);
const gpu = async () => { const s = await browser.newBrowserCDPSession(); const { processInfo } = await s.send("SystemInfo.getProcessInfo"); await s.detach(); return processInfo.filter((p: any) => p.type === "GPU").reduce((n: number, p: any) => n + p.cpuTime, 0); };
const folder = await mkdtemp(join(tmpdir(), "quilto-frames-"));
const pages = [] as { name: string; page: any }[];
for (const name of names) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.addInitScript(() => { const link = WebGL2RenderingContext.prototype.linkProgram; (window as any).links = 0; WebGL2RenderingContext.prototype.linkProgram = function (program) { (window as any).links++; link.call(this, program); }; });
  await page.goto(`http://localhost:${4460 + names.indexOf(name)}/?stats`);
  const files = await generatePhotos(page, Array.from({ length: 8 }, (_, i) => ({ width: 800, height: 600, name: `${i}.jpg`, color: `hsl(${i * 45} 50% 45%)`, noisy: true })));
  await page.locator("#choose-photos").setInputFiles(await Promise.all(Array.from({ length: +PHOTOS }, async (_, i) => { const path = join(folder, `${i}.jpg`); await writeFile(path, files[i % 8]!.buffer); return path; })));
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 200, timeout: 400_000 });
  await page.waitForTimeout(8000);
  pages.push({ name, page });
}
const frames = (page: any, movement: string) => page.evaluate(async (movement: string) => {
  const canvas = document.querySelector("#collage")!, box = canvas.getBoundingClientRect(), middle = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  const next = () => new Promise(requestAnimationFrame); await next(); const from = performance.now();
  for (let i = 0; i < 120; i++) { const turn = (i / 120) * 2 * Math.PI; canvas.dispatchEvent(new WheelEvent("wheel", { ...(movement === "panning" ? { deltaX: 20 * Math.cos(turn), deltaY: 20 * Math.sin(turn) } : { deltaY: i < 60 ? -5 : 5, ctrlKey: true }), ...middle, bubbles: true, cancelable: true })); await next(); }
  await next(); return (performance.now() - from) / 121;
}, movement);
const { adjusting } = await import(process.env.ADJ!);
const setRow = async (page: any, row: string, value: string) => { const { number } = await adjusting(page, row); await number.fill(value); await page.keyboard.press("Enter"); };
const layout = (page: any, name: string) => page.getByRole("radio", { name, exact: true }).and(page.locator(":visible")).first().click();
const section = async (page: any, name: string) => { await page.locator("aside > details", { has: page.locator("summary", { hasText: name }) }).first().evaluate((d: HTMLDetailsElement) => { d.removeAttribute("name"); d.open = true; }); };
const styles: Record<string, (page: any) => Promise<void>> = {
  "Rows plain": async (page) => { await section(page, "Layout"); await layout(page, "Rows"); await setRow(page, "Shadow", "0"); },
  "Rows shadow": (page) => setRow(page, "Shadow", "40"),
  "Rows shadow and border": (page) => setRow(page, "Border", "10"),
  "Scatter shadow and border": async (page) => { await section(page, "Layout"); await layout(page, "Scatter"); await page.waitForTimeout(1000); console.log("OUT kept", await (await adjusting(page, "Shadow")).number.inputValue(), await (await adjusting(page, "Border")).number.inputValue()); },
};
for (const [style, choose] of Object.entries(styles)) for (const at of ["fitted", "closer"]) {
  for (const { page } of pages) {
    await page.bringToFront();
    if (at === "fitted") { await page.getByRole("button", { name: "Fit" }).click(); await choose(page); await page.waitForTimeout(6000); }
    else { await page.evaluate(() => { const canvas = document.querySelector("#collage")!, box = canvas.getBoundingClientRect(); for (let i = 0; i < 30; i++) canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: -8, ctrlKey: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, bubbles: true, cancelable: true })); }); await page.waitForTimeout(4000); }
  }
  for (let round = 0; round < +ROUNDS; round++) for (const { name, page } of round % 2 ? pages.toReversed() : pages) {
    await page.bringToFront(); await page.waitForTimeout(700);
    const line = [style, at, name];
    for (const movement of ["panning", "zooming"]) { const g = await gpu(), links = await page.evaluate(() => (window as any).links); const ms = await frames(page, movement); await page.waitForTimeout(500); line.push(movement, `${(1000 / ms).toFixed(1)} fps`, `${(((await gpu()) - g) * 1000 / 121).toFixed(1)} ms of graphics`, `${(await page.evaluate(() => (window as any).links)) - links} programs`); }
    console.log("OUT", line.join(" "));
  }
  if (process.env.SHOTS) for (const { name, page } of pages) { await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env.SHOTS}/${style}-${at}-${name}.png` }); }
}
for (let round = 0; round < 14; round++) for (const { name, page } of round % 2 ? pages.toReversed() : pages) {
  await page.bringToFront(); await page.reload(); await page.waitForFunction(() => performance.getEntriesByName("collage-back").length > 0, undefined, { polling: 100, timeout: 60_000 });
  console.log("OUT start", name, Math.round(await page.evaluate(() => performance.getEntriesByName("collage-back")[0]!.startTime)), "ms"); await page.waitForTimeout(3000);
}
await browser.close(); servers.forEach((server) => server.close());
