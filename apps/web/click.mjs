// How long a click on a preset takes with 1,000 photos, before and after "Show everybody".
import { chromium } from "@playwright/test"; import { preview } from "vite"; import { generatePhotos } from "./e2e/generated-photos.ts"; import { mkdtempSync, writeFileSync, linkSync } from "node:fs"; import { tmpdir } from "node:os";
const count = Number(process.argv[3] ?? 1000), dir = mkdtempSync(`${tmpdir()}/click-`);
const server = await preview({ configFile: false, build: { outDir: process.argv[2] }, logLevel: "error", preview: { host: "127.0.0.1", port: 0 } });
const b = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] }); const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
const specs = Array.from({ length: 12 }, (_, i) => { const p = { name: `${i}.jpg`, color: ["#a0c0e0", "#90b8a8", "#b0b8d8"][i % 3] }; return i % 4 === 1 ? { ...p, width: 1200, height: 800, faces: [[0.17, 0.45, 0.13], [0.5, 0.45, 0.13], [0.83, 0.45, 0.13]] } : { ...p, ...(i % 2 ? { width: 800, height: 600 } : { width: 600, height: 800 }), face: [0.5, 0.35, 0.22] }; });
const files = await generatePhotos(page, specs); const paths = Array.from({ length: count }, (_, i) => `${dir}/${i}.jpg`);
// Distinct bytes, so that none is one that was added twice.
paths.forEach((p, i) => writeFileSync(p, Buffer.concat([files[i % 12].buffer, Buffer.from(String(i))])));
await page.goto(server.resolvedUrls.local[0]); await page.locator("#choose-photos").setInputFiles(paths);
const facesKnown = () => page.evaluate(async () => { const db = await new Promise((r) => { const q = indexedDB.open("quilto"); q.onsuccess = () => r(q.result); }); const all = await new Promise((r) => { const q = db.transaction("pictures").objectStore("pictures").getAll(); q.onsuccess = () => r(q.result); }); db.close(); return (await Promise.all(all.map((p) => (p instanceof Blob ? p.text() : "")))).filter((t) => t.includes('"faces":[{')).length; });
let known = -1; for (let i = 0; i < 60; i++) { await page.waitForTimeout(5000); const now = await facesKnown(); if (now === known && now > count / 2) break; known = now; } console.log(`${known} photos with faces of ${count}`);
await page.waitForTimeout(3000);
const walk = (name) => page.evaluate(async (name) => { const items = [...document.querySelectorAll("#preset-strip ui-segmented-control-item")]; const ms = [], each = []; for (let i = 0; i < items.length; i++) { const item = items[i]; const t = performance.now(); item.click(); const took = performance.now() - t; ms.push(took); if (took > 40) window.slow = [...(window.slow ?? []), item.getAttribute("value")]; each.push(`${item.getAttribute("value")} ${took.toFixed(0)}`); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 700))); } ms.sort((a, b) => a - b); return `${name}: median ${ms[ms.length >> 1].toFixed(0)} ms, 90 % ${ms[Math.floor(ms.length * 0.9)].toFixed(0)} ms, worst ${ms.at(-1).toFixed(0)} ms | ${each.join(", ")}`; }, name);
console.log(await walk("before")); console.log(await walk("before again"));
await page.locator('#preset-strip ui-segmented-control-item[value="snapshots"]').evaluate((i) => i.click()); await page.waitForTimeout(1500);
console.log("note:", (await page.locator("#everybody-note-text").textContent()), "| shown:", await page.locator("#everybody-note").isVisible());
await page.locator("#show-everybody").evaluate((x) => x.click()); await page.waitForTimeout(3000); console.log("after answer:", await page.locator("#everybody-note-text").textContent());
console.log(await walk("wanted")); console.log(await walk("wanted again")); console.log("wanted, left in Export:", await page.locator("#everybody-note-text").textContent()); await b.close(); await server.close(); process.exit(0);
