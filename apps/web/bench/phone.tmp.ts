import { chromium } from "playwright"; import { mkdtemp, writeFile } from "node:fs/promises"; import { tmpdir } from "node:os"; import { join } from "node:path"; import { build, preview } from "vite"; import { generatePhotos } from "../e2e/generated-photos.ts";
const root = join(import.meta.dirname, ".."); await build({ root, logLevel: "warn" }); const server = await preview({ root, logLevel: "warn", preview: { port: 4291 } });
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
for (const [name, size, slow] of [["phone, 4 times slower", { width: 390, height: 844 }, 4], ["computer", { width: 1440, height: 900 }, 1]] as const) {
 const page = await browser.newPage({ viewport: size, hasTouch: slow > 1, isMobile: slow > 1 }); page.setDefaultTimeout(30000); await page.goto(server.resolvedUrls!.local[0]!);
 const photos = await generatePhotos(page, Array.from({ length: 40 }, (_, i) => ({ name: `p${i}.jpg`, width: 1200, height: 900, color: `hsl(${i * 9} 60% 50%)` })));
 const folder = await mkdtemp(join(tmpdir(), "q-")); const paths: string[] = []; for (const [i, p] of photos.entries()) { paths.push(join(folder, `${i}.jpg`)); await writeFile(paths[i]!, (p as { buffer: Buffer }).buffer); }
 await page.locator("#choose-photos").setInputFiles(paths); await page.waitForFunction(() => document.body.textContent!.includes("40 photos")); await page.waitForTimeout(8000);
 if (slow > 1) { await page.locator("#panel-choice").getByRole("radio", { name: "Settings" }).click(); await page.waitForTimeout(500); }
 { const part = page.locator("aside > details", { has: page.locator("summary", { hasText: "Layout" }) }).first(); if (!(await part.evaluate((d) => (d as HTMLDetailsElement).open))) await part.locator("summary").first().click(); }
 await page.getByRole("radio", { name: "Shape", exact: true }).click(); await page.locator("#shape").getByRole("radio", { name: "Number or letters" }).click();
 const cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow }); const field = page.getByLabel("Your number or letters");
 await field.focus(); for (const words of ["AB", "प्रेम", "मा", "শ্রী♥", "ক"]) { await field.fill(""); await page.waitForTimeout(800);
  const ms = await page.evaluate(async (words) => { const f = document.activeElement as HTMLInputElement; let longest = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) longest = Math.max(longest, e.duration); }).observe({ type: "longtask" }); const from = performance.now(); f.value = words; f.dispatchEvent(new Event("input", { bubbles: true })); while (!document.querySelector("#change-letters")!.textContent!.includes(words) && performance.now() - from < 30000) await new Promise(requestAnimationFrame); const all = performance.now() - from; await new Promise((r) => setTimeout(r, 1000)); return [Math.round(all), Math.round(longest)]; }, words);
  console.log(`TIME ${name}: ${words} shown after ${ms[0]} ms, longest block ${ms[1]} ms`); }
 await page.screenshot({ path: `shot-${slow}.png` }); await page.close(); }
await browser.close(); await server.close(); process.exit(0);
