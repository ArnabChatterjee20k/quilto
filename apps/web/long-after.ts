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
const openOne = async (name: string) => {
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
  return page;
};

const press = async (page: any, name: string, keys: string[]) => {
  await (name === "Padding" || name === "Gap" ? (await adjusting(page, name)).slider : page.getByRole("slider", { name }).and(page.locator(":visible"))).focus();
  for (let i = 0; i < 20; i++) { const before = await page.evaluate(() => (window as any).shown); await page.keyboard.press(keys[i % 2]!); await page.waitForFunction((before: number) => (window as any).shown > before, before, { polling: 20 }); }
  return 10;
};

let done = 0; const all: number[] = [];
for (let round = 0; round < +ROUNDS; round++) { const page = await openOne(names[0]!); let name = ""; for (const layout of ["Grid", "Rows", "Columns", "Large photos", "In the middle", "Scatter", "Patchwork"]) {
  await browser.startTracing(page, { categories: ["blink.user_timing", "devtools.timeline", "v8", "disabled-by-default-v8.gc", "disabled-by-default-v8.cpu_profiler", "toplevel"] });
  await page.getByRole("radio", { name: layout, exact: true }).click();
  await press(page, layout === "Scatter" ? "Padding" : "Gap", ["ArrowLeft", "ArrowRight"]);
  const events = JSON.parse((await browser.stopTracing()).toString()).traceEvents as any[];
  const marks = events.filter((e) => e.name === "key-pressed" || e.name === "change-drawn").sort((a, b) => a.ts - b.ts);
  const { pid, tid } = marks[0]!;
  marks.forEach((mark, n) => {
    const from = marks[n - 1]; if (mark.name !== "change-drawn" || from?.name !== "key-pressed") return;
    const ms = (mark.tts - from.tts) / 1000; all.push(ms); done++;
    if (ms < 24) return;
    const inside = events.filter((e) => e.pid === pid && e.tid === tid && e.ph === "X" && e.ts >= from.ts && e.ts < mark.ts && (e.tdur ?? 0) > 1500).sort((a, b) => a.ts - b.ts);
    console.log("OUT LONG", layout, `press ${n >> 1}`, ms.toFixed(1), "wall", ((mark.ts - from.ts) / 1000).toFixed(1), inside.map((e) => `${e.name}${e.args?.data?.functionName ? ":" + e.args.data.functionName : ""}${e.args?.data?.type ? ":" + e.args.data.type : ""} ${(e.tdur / 1000).toFixed(1)}`).join(" | "));
    // The functions on the stack in the samples meanwhile.
    const profile = events.filter((e) => e.name === "ProfileChunk" && e.pid === pid); const nodes = new Map<number, any>(); let t = events.find((e) => e.name === "Profile" && e.pid === pid)?.args.data.startTime ?? 0; const self = new Map<string, number>();
    for (const chunk of profile.sort((a, b) => a.ts - b.ts)) { const { cpuProfile, timeDeltas } = chunk.args.data; for (const node of cpuProfile?.nodes ?? []) nodes.set(node.id, node); (cpuProfile?.samples ?? []).forEach((id: number, i: number) => { t += timeDeltas[i]; if (t < from.ts || t > mark.ts) return; let node = nodes.get(id); const names = [] as string[]; while (node && names.length < 5) { names.push(node.callFrame.functionName || "(anon)"); node = nodes.get(node.parent); } const key = names.join("<"); self.set(key, (self.get(key) ?? 0) + timeDeltas[i] / 1000); }); }
    console.log("OUT   ", [...self].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, ms]) => `${name} ${ms.toFixed(1)}`).join("; "));
  });
} await page.close(); }
all.sort((a, b) => a - b); console.log("OUT", done, "changes, median", all[all.length >> 1]!.toFixed(1), "99 %", all[Math.floor(all.length * 0.99)]!.toFixed(1), "most", all.slice(-5).map((n) => n.toFixed(1)).join(" "));
await browser.close(); servers.forEach((server) => server.close());
