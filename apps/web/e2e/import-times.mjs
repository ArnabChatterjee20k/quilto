import { firefox, webkit } from "@playwright/test";
import { createServer } from "node:http"; import { readFile, mkdir, writeFile, link, rm } from "node:fs/promises"; import { join, extname } from "node:path"; 
import { generatePhotos } from "./generated-photos.ts";
const browserArgs = { args: ["--enable-unsafe-swiftshader"] }; const folder = join(import.meta.dirname, "photos"); await rm(folder, { recursive: true, force: true }); await mkdir(folder);
{ const b = await (process.env.QUILTO_BROWSER === "webkit" ? webkit : firefox).launch(), p = await b.newPage(); const made = await generatePhotos(p, Array.from({ length: 8 }, (_, i) => ({ name: `s${i}.jpg`, width: i % 2 ? 4000 : 1600, height: i % 2 ? 3000 : 1200, color: `hsl(${i * 45} 50% 50%)` }))); for (const m of made) await writeFile(join(folder, m.name), m.buffer); await b.close(); }
const files = []; for (let i = 0; i < 1000; i++) { const f = join(folder, `p${i}.jpg`); await link(join(folder, `s${i % 8}.jpg`), f); files.push(f); }
const types = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".svg": "image/svg+xml", ".wasm": "application/wasm" };
const run = async (dist, skips) => {
  const server = createServer(async (q, s) => { const path = q.url.split("?")[0]; let body = await readFile(join(dist, path === "/" ? "index.html" : path)).catch(() => undefined); if (!body) return s.writeHead(404).end(); if (skips && /worker.*\.js$/.test(path)) body = `Object.defineProperty(OffscreenCanvasRenderingContext2D.prototype,"imageSmoothingQuality",{set(){}});\n${body}`; s.writeHead(200, { "content-type": types[extname(path)] ?? (path === "/" ? "text/html" : "application/octet-stream") }).end(body); }).listen(0, "127.0.0.1"); await new Promise((r) => server.once("listening", r));
  const b = await (process.env.QUILTO_BROWSER === "webkit" ? webkit : firefox).launch(), page = await b.newPage({ viewport: { width: 1200, height: 800 } }); page.on("pageerror", (e) => console.log("ERR", String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.locator("#choose-photos").waitFor({ state: "attached" });
  
  const start = Date.now(); await page.locator("#choose-photos").setInputFiles(files); await page.waitForFunction(() => document.querySelector("#status").textContent.includes("Added"), undefined, { polling: 100, timeout: 400000 });
  console.log("MEASURED import " + `${dist.split("/").at(-1)}${skips ? ", skipping" : ""}: ${((Date.now() - start) / 1000).toFixed(1)} s`); await b.close(); server.close();
};
for (const round of [1, 2, 3, 4, 5]) for (const d of ["dist-before", "dist-now"]) await run(join(import.meta.dirname, "..", d), false);
await rm(folder, { recursive: true }); process.exit(0);
