// While photos arrive on a phone: how long until a tap on a preset, or a setting, shows on screen? args: build root photosDir
import { chromium } from "@playwright/test"; import { preview } from "vite"; import { readdirSync } from "node:fs";
const [build, dir] = process.argv.slice(2);
const files = readdirSync(dir).filter((n) => /jpe?g$/i.test(n)).slice(0, 130).map((n) => `${dir}/${n}`);
const server = await preview({ configFile: false, build: { outDir: build }, logLevel: "error", preview: { host: "127.0.0.1", port: 0 } });
const b = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
const ctx = await b.newContext({ viewport: { width: 412, height: 780 }, deviceScaleFactor: 2.625, hasTouch: true, isMobile: true }); const page = await ctx.newPage();
await page.goto(server.resolvedUrls.local[0]); await page.waitForTimeout(2000);
await page.evaluate(() => {
  window.log = []; window.t0 = 0; window.longest = 0;
  new PerformanceObserver((l) => l.getEntries().forEach((e) => (longest = Math.max(longest, e.duration)))).observe({ type: "longtask" });
  window.act = async (what, run, shows) => { const t = performance.now(); run(); const r = performance.now() - t; await new Promise((go) => requestAnimationFrame(() => setTimeout(go))); const shown = performance.now() - t; const ok = shows(); log.push(`${((t - t0) / 1000).toFixed(1)} s, ${document.querySelector("#photo-count")?.textContent}: ${what} ran ${r.toFixed(0)} ms, next frame after ${shown.toFixed(0)} ms, chosen: ${ok}, arriving still: ${performance.getEntriesByName("import-finished").length === 0}`); };
});
await page.evaluate(() => document.querySelector("#choose-photos").addEventListener("change", () => (t0 = performance.now()), { capture: true, once: true }));
const cdp = await ctx.newCDPSession(page); await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 1000 }); await cdp.send("Profiler.start");
await page.locator("#choose-photos").setInputFiles(files);
await page.waitForFunction(() => performance.getEntriesByName("first-thumbnail").length, undefined, { polling: 20 });
await page.evaluate(async () => {
  const presets = () => [...document.querySelectorAll("#preset-strip ui-segmented-control-item")]; let i = 1;
  while (!performance.getEntriesByName("import-finished").length && log.length < 60) {
    const item = presets()[i++ % presets().length]; if (!item) { await new Promise((r) => setTimeout(r, 50)); continue; }
    await act(`preset ${item.getAttribute("value")}`, () => item.click(), () => document.querySelector("#preset-name").textContent + " / " + (item.getAttribute("aria-checked") ?? item.hasAttribute("data-checked")));
    await new Promise((r) => setTimeout(r, 200));
    const range = document.querySelector("#gap input[type=range], input#gap"); if (range) await act(`setting ${range.id || range.name}`, () => { range.value = String(+range.min + ((i * 7) % (range.max - range.min))); range.dispatchEvent(new Event("input", { bubbles: true })); }, () => document.querySelector("#gap ui-slider-value").textContent);
    await new Promise((r) => setTimeout(r, 200));
  }
});
{ const { profile: p } = await cdp.send("Profiler.stop"); const by = {}; const n = new Map(p.nodes.map((x) => [x.id, x])); p.samples.forEach((id, i) => { const f = n.get(id).callFrame; const k = f.functionName + " " + f.url.split("/").pop() + ":" + f.lineNumber + ":" + f.columnNumber; by[k] = (by[k] ?? 0) + p.timeDeltas[i] / 1000; }); console.log("== self time\n" + Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `self ${Math.round(v)} ms ${k}`).join("\n")); }
console.log("== while arriving"); console.log((await page.evaluate(() => [...log, `longest task ${longest} ms`])).join("\n"));
await page.waitForFunction(() => performance.getEntriesByName("import-finished").length && document.querySelector("#keeping").textContent !== "Keeping a copy…", undefined, { timeout: 300000 }); await page.waitForTimeout(8000);
await page.evaluate(async () => { log = []; longest = 0; const presets = [...document.querySelectorAll("#preset-strip ui-segmented-control-item")];
  for (let i = 1; i < 12; i++) { const item = presets[i]; await act(`preset ${item.getAttribute("value")}`, () => item.click(), () => document.querySelector("#preset-name").textContent); await new Promise((r) => setTimeout(r, 200)); const range = document.querySelector("#gap input[type=range]"); await act("setting", () => { range.value = String((i * 7) % 50); range.dispatchEvent(new Event("input", { bubbles: true })); }, () => document.querySelector("#gap ui-slider-value").textContent); await new Promise((r) => setTimeout(r, 200)); } });
console.log("== after"); console.log((await page.evaluate(() => [...log, `longest task ${longest} ms`])).join("\n")); await page.screenshot({ path: `${dir}/../busy.png` }).catch(() => {}); await b.close(); await server.close(); process.exit(0);
