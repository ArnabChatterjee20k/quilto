import { firefox, webkit } from "playwright"; import { mkdtemp, writeFile } from "node:fs/promises"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { build, preview } from "vite"; import { generatePhotos } from "../e2e/generated-photos.ts";
const root = join(import.meta.dirname, ".."); await build({ root, logLevel: "error" }); const server = await preview({ root, logLevel: "error", preview: { port: 4291 } });
for (const [name, kind] of Object.entries({ firefox, webkit })) { const browser = await kind.launch();
 const page = await browser.newPage({ viewport: { width: 1280, height: 800 } }); page.setDefaultTimeout(150000);
 await page.addInitScript(() => { const w = window as any; w.used = {}; const note = (n: string, ms: number) => { const u = (w.used[n] ??= [0, 0, 0]); u[0]++; u[1] += ms; u[2] = Math.max(u[2], ms); }; w.note = note;
  const wrap = (proto: any, label: string, names?: string[]) => { for (const n of names ?? Object.getOwnPropertyNames(proto)) { const d = Object.getOwnPropertyDescriptor(proto, n); if (typeof d?.value !== "function" || n === "constructor") continue; const f = d.value; proto[n] = function (...a: any[]) { const t = performance.now(); try { return f.apply(this, a); } finally { note(`${label}.${n}`, performance.now() - t); } }; } };
  wrap(WebGL2RenderingContext.prototype, "gl"); wrap(CanvasRenderingContext2D.prototype, "2d", ["putImageData", "drawImage", "getImageData", "fill", "fillText", "clip", "stroke"]); wrap(HTMLCanvasElement.prototype, "canvas", ["getContext"]);
  const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => raf((t) => { const s = performance.now(); f(t); note("frame callback", performance.now() - s); });
  let last = performance.now(); const tick = (): void => { const now = performance.now(); note("between frames", now - last); last = now; raf(tick); }; raf(tick);
  const st = window.setTimeout.bind(window); (window as any).setTimeout = (f: any, ms?: number, ...a: any[]) => st(typeof f === "function" ? (...b: any[]) => { const s = performance.now(); f(...b); note("timer callback", performance.now() - s); } : f, ms, ...a); });
 await page.goto(server.resolvedUrls!.local[0]!);
 const photos = await generatePhotos(page, Array.from({ length: 12 }, (_, i) => ({ name: `p${i}.jpg`, width: 1200, height: 900, color: `hsl(${i * 30} 60% 50%)` }))); const folder = await mkdtemp(join(tmpdir(), "q-")); const paths: string[] = []; for (const [i, p] of photos.entries()) { paths.push(join(folder, `${i}.jpg`)); await writeFile(paths[i]!, (p as { buffer: Buffer }).buffer); }
 await page.evaluate(() => { (window as any).used = {}; }); const from = Date.now(); await page.locator("#choose-photos").setInputFiles(paths);
 await page.waitForFunction(() => document.body.textContent!.includes("12 photos")); const shown = Date.now() - from;
 for (let step = 0; step < 14; step++) { const busy = await page.locator("#preset-strip").getAttribute("aria-busy"); const r = await page.evaluate(() => { const u = (window as any).used; (window as any).used = {}; return Object.entries(u as Record<string, number[]>).sort((a, b) => b[1][1]! - a[1][1]!).slice(0, 14).map(([n, [c, s, m]]) => `${n} ${c}x ${Math.round(s!)}ms max ${Math.round(m!)}`).join(" | "); });
  console.log(`TIME ${name} ${((Date.now() - from) / 1000).toFixed(1)}s photos after ${shown} busy=${busy}: ${r}`); if (busy === "false" && step > 1) break; await page.waitForTimeout(4000); }
 console.log("TIME gpu", name, await page.evaluate(() => { const g = document.createElement("canvas").getContext("webgl2")!; return String(g.getParameter(g.RENDERER)); }));
 await browser.close(); }
await server.close(); process.exit(0);
