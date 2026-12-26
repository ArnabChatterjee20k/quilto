import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, extname } from "node:path";
import { cpus } from "node:os";
const { FR: root, ROUNDS = "3", PHOTOS = "1000" } = process.env, names = process.env.NAMES!.split(" ");
const { generatePhotos } = await import(process.env.GEN!);
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
const servers = names.map((name, i) => createServer(async (q, r) => { const path = new URL(q.url!, "http://x").pathname; try { const f = await readFile(join(root!, name, path.endsWith("/") ? path + "index.html" : path)); r.writeHead(200, { "content-type": types[extname(path.endsWith("/") ? ".html" : path)] ?? "text/html" }).end(f); } catch { r.writeHead(404).end(); } }).listen(4460 + i));
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
console.log("OUT", cpus()[0]!.model);
const gpu = async () => { const s = await browser.newBrowserCDPSession(); const { processInfo } = await s.send("SystemInfo.getProcessInfo"); await s.detach(); return processInfo.filter((p: any) => p.type === "GPU").reduce((n: number, p: any) => n + p.cpuTime, 0); };
const folder = await mkdtemp(join(tmpdir(), "quilto-frames-"));
const pages = [] as { name: string; page: any }[];
for (const name of names) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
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
for (const style of ["plain", "bordered"]) {
  if (style === "bordered") pages.splice(pages.findIndex(({ name }) => name === "old"), names.includes("old") ? 1 : 0);
  if (style === "bordered") for (const { page } of pages) { await page.locator("#adjust-section > summary").click(); await page.getByRole("textbox", { name: "Border as a number" }).fill("20"); await page.keyboard.press("Enter"); await page.waitForTimeout(5000); }
  for (let round = 0; round < +ROUNDS; round++) for (const { name, page } of round % 2 ? pages.toReversed() : pages) {
    await page.bringToFront(); await page.waitForTimeout(700);
    const line = [style, name];
    for (const movement of ["panning", "zooming"]) { const g = await gpu(); const ms = await frames(page, movement); await page.waitForTimeout(300); line.push(movement, `${(1000 / ms).toFixed(1)} fps`, `${(((await gpu()) - g) * 1000 / 121).toFixed(1)} ms of graphics`); }
    console.log("OUT", line.join(" "));
  }
}
await browser.close(); servers.forEach((server) => server.close());
