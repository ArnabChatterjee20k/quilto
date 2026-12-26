import { chromium } from "@playwright/test"; import { build, preview } from "vite"; import { join } from "node:path"; import { mkdtemp, link, writeFile } from "node:fs/promises"; import { tmpdir } from "node:os";
import { generatePhotos } from "../e2e/generated-photos.ts"; import { adjusting } from "../e2e/adjusting.ts";
const root = join(import.meta.dirname, ".."); await build({ root, logLevel: "warn", build: { minify: false, outDir: "/tmp/profile-dist", emptyOutDir: true } });
const server = await preview({ root, logLevel: "warn", preview: { port: 4291 }, build: { outDir: "/tmp/profile-dist" } }); const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try { const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(120000); await page.goto(server.resolvedUrls!.local[0]!);
 const N = Number(process.argv[2]); const some = await generatePhotos(page, Array.from({ length: 8 }, (_, i) => ({ name: `p${i}.jpg`, width: 1600, height: 1200, color: `hsl(${i * 40} 60% 50%)` })));
 const folder = await mkdtemp(join(tmpdir(), "q-")); const paths: string[] = []; for (const [i, p] of some.entries()) await writeFile(join(folder, `s${i}.jpg`), (p as { buffer: Buffer }).buffer);
 for (let i = 0; i < N; i++) { const to = join(folder, `n${i}.jpg`); await link(join(folder, `s${i % 8}.jpg`), to); paths.push(to); }
 await page.locator("#choose-photos").setInputFiles(paths); await page.waitForTimeout(3000); await page.waitForFunction((n) => document.body.textContent!.includes(`${n} photos`) || document.body.textContent!.includes(`${n.toLocaleString("en")} photos`), N); await page.waitForTimeout(15000);
 const cdp = await page.context().newCDPSession(page); await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 250 });
 const press = async (label: string, slider: import("@playwright/test").Locator, keys: string[]) => { await slider.focus(); const rows: string[] = []; const seenIn: [number, string][] = [];
  for (let i = 0; i < 16; i++) { await cdp.send("Profiler.start"); await page.keyboard.press(keys[i % 2]!); await page.waitForTimeout(i % 4 === 3 ? 400 : 60); const { profile } = await cdp.send("Profiler.stop");
   const byId = new Map(profile.nodes.map((n) => [n.id, n])); const parent = new Map<number, number>(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id); const self = new Map<string, number>(), total = new Map<string, number>(); let busy = 0;
   profile.samples!.forEach((id, k) => { const f = byId.get(id)!.callFrame.functionName || "(anonymous)"; if (f === "(idle)" || f === "(program)") return; const d = profile.timeDeltas![k]! / 1000; busy += d; self.set(f, (self.get(f) ?? 0) + d); const seen = new Set<string>(); for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) { const cf = byId.get(at)!.callFrame; const name = `${cf.functionName || "(anonymous)"}:${cf.lineNumber}`; if (!seen.has(name)) { seen.add(name); total.set(name, (total.get(name) ?? 0) + d); } } });
   const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(" | "); rows.push(busy.toFixed(0)); seenIn.push([busy, `self: ${top(self, 14)}\n    total: ${top(total, 40)}`]); }
  seenIn.sort((a, b) => b[0] - a[0]); console.log(`\n${label}: ${rows.join(" ")}\n longest: ${seenIn[0]![1]}\n middle: ${seenIn[8]![1]}`); };
 await press("Gap", (await adjusting(page, "Gap")).slider, ["ArrowLeft", "ArrowRight"]);
 await page.locator("aside > details > summary", { hasText: "Background" }).click(); await page.locator("#pattern-on-top > summary").click(); await page.locator("#patterns-on-top label", { hasText: "Graffiti" }).click(); await page.waitForTimeout(15000);
 for (const name of ["Strength", "Size", "Turn"]) await press(name, page.getByRole("slider", { name }).and(page.locator(":visible")), name === "Turn" ? ["ArrowRight", "ArrowLeft"] : ["ArrowLeft", "ArrowRight"]);
} finally { await browser.close(); await server.close(); }
process.exit(0);
