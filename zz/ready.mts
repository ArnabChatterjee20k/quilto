// ready.mts <builds,> <rounds>: 4G and a 4x slower processor, one after the other in turn; when it can be pressed and when all is ready.
import { createRequire } from "node:module";
const { chromium } = createRequire(process.cwd() + "/apps/web/")("@playwright/test");
import { createServer } from "node:http"; import { readFile } from "node:fs/promises"; import { extname } from "node:path"; import { gzipSync } from "node:zlib";
const builds = process.argv[2]!.split(","), rounds = Number(process.argv[3]), D = process.argv[4] ?? "/tmp/claude-0/s/914301735501/scratchpad/lp/";
const types: Record<string,string> = { ".html":"text/html",".js":"text/javascript",".css":"text/css",".wasm":"application/wasm",".woff2":"font/woff2" };
const cache = new Map<string, Buffer>();
const servers = builds.map((v) => createServer(async (q, r) => { let p = q.url!.split("?")[0]!; if (p === "/") p = "/index.html"; const k = v + p; try { const zip = /\.(html|js|css|wasm)$/.test(p); let b = cache.get(k); if (!b) { b = await readFile(D + v + p); if (zip) b = gzipSync(b); cache.set(k, b); } r.setHeader("content-type", types[extname(p)] ?? "application/octet-stream"); if (zip) r.setHeader("content-encoding", "gzip"); r.end(b); } catch { r.statusCode = 404; r.end(); } }).listen(0));
const b = await chromium.launch(); const out: Record<string, number[][]> = {};
const q = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]!; };
const say = (a: number[]) => `${Math.round(q(a, 0.5))} (quarter ${Math.round(q(a, 0.25))}-${Math.round(q(a, 0.75))}, all ${Math.round(q(a, 0))}-${Math.round(q(a, 1))})`;
for (let n = -1; n < rounds; n++) for (const i of n % 2 ? [...builds.keys()] : [...builds.keys()].reverse()) { const v = builds[i]!;
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const page = await c.newPage(); const s = await c.newCDPSession(page);
  await s.send("Network.enable"); await s.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 0.75e6 / 8 }); await s.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => { const t: any = ((window as any).t = {}); let opened = false; const click = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.id === "choose-photos") opened = true; else click.call(this); };
    const define = CustomElementRegistry.prototype.define; CustomElementRegistry.prototype.define = function (...a: any) { t.first ??= performance.now(); return define.apply(this, a); };
    const look = () => { const e = document.querySelector("#empty [data-choose=photos]") as HTMLElement | null; if (!t.press && e?.checkVisibility({ visibilityProperty: true } as any)) { opened = false; e.click(); if (opened) t.press = performance.now(); } };
    const ended = new MutationObserver(() => { if (!t.ready && document.body && !document.body.hasAttribute("data-opening") && document.querySelector("#preset-strip")?.childElementCount) t.ready = performance.now(); }); ended.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-opening"] });
    const again = () => { look(); if (!t.press) requestAnimationFrame(again); }; requestAnimationFrame(again); });
  await page.goto(`http://localhost:${(servers[i]!.address() as any).port}/`, { waitUntil: "commit" }); await page.waitForFunction(() => (window as any).t.ready && (window as any).t.press, null, { timeout: 90000 });
  const t = await page.evaluate(() => (window as any).t); if (n >= 0) (out[v] ??= []).push([t.press, t.ready, t.ready - t.first]); await c.close(); }
for (const v of builds) console.log("READY", v, "| pressed", say(out[v]!.map((x) => x[0]!)), "| ready", say(out[v]!.map((x) => x[1]!)), "| from first control to ready", say(out[v]!.map((x) => x[2]!)));
const [one, two] = builds.map((v) => out[v]!); if (two) console.log("READY differences in pairs", builds[1], "minus", builds[0], ": ready", say(two.map((x, i) => x[1]! - one![i]![1]!)), "| from first control", say(two.map((x, i) => x[2]! - one![i]![2]!)));
await b.close(); servers.forEach((s) => s.close());
