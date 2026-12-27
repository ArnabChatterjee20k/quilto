import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { cpus } from "node:os";
const { FR: root, PORT = "4471", CASES = "" } = process.env, names = process.env.NAMES!.split(" ");
const { adjusting } = await import(process.env.ADJ!);
const { generatePhotos } = await import(process.env.GEN!);
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2" };
const servers = names.map((name, i) => createServer(async (q, r) => { const path = new URL(q.url!, "http://x").pathname; try { const f = await readFile(join(root!, name, path.endsWith("/") ? path + "index.html" : path)); r.writeHead(200, { "content-type": types[extname(path.endsWith("/") ? ".html" : path)] ?? "text/html" }).end(f); } catch { r.writeHead(404).end(); } }).listen(+PORT + i));
console.log("OUT", cpus()[0]!.model);
for (const name of names) {
  const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  page.setDefaultTimeout(60_000);
  let times: string[] = [];
  page.on("console", (message) => { if (message.text().startsWith("TIMES")) times.push(message.text()); else if (message.type() !== "info") console.log("PAGE", message.text().slice(0, 200)); });
  await page.goto(`http://localhost:${+PORT + names.indexOf(name)}/`);
  const files = await generatePhotos(page, Array.from({ length: 22 }, (_, i) => ({ width: i % 3 ? 1600 : 1200, height: i % 3 ? 1200 : 1600, name: `${i}.jpg`, color: `hsl(${i * 45} 50% 45%)`, noisy: true })));
  await page.locator("#choose-photos").setInputFiles(files);
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { polling: 200, timeout: 100_000 });
  const setRow = async (row: "Shadow" | "Gap" | "Padding", value: string) => { const { number } = await adjusting(page, row); await number.fill(value); await page.keyboard.press("Enter"); };
  const openSection = (label: string) => page.locator("aside > details", { has: page.locator("summary", { hasText: label }) }).first().evaluate((section: HTMLDetailsElement) => { section.removeAttribute("name"); section.open = true; });
  const make = async (what: string, look: string, group: string) => {
    if (CASES && !new RegExp(CASES).test(what)) return;
    await page.waitForTimeout(3000);
    times = [];
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.locator("#export-kind").getByRole("radio", { name: "Video" }).click();
    await page.locator("#video-look-group").getByRole("radio", { name: group }).click();
    await page.locator("#video-look").getByRole("radio", { name: look, exact: true }).click();
    await page.locator("#video-length").getByRole("radio", { name: "5 seconds" }).click();
    const note = await page.locator("#video-note").textContent();
    await page.waitForTimeout(1500);
    const from = Date.now();
    const saving = page.waitForEvent("download", { timeout: 900_000 });
    await page.getByRole("button", { name: "Save video" }).click();
    await saving;
    const all = Date.now() - from;
    await page.waitForTimeout(300);
    for (const line of times) {
      const found = JSON.parse(line.slice(line.indexOf("{"))) as Record<string, number>;
      console.log("OUT", name, "|", what, "|", look, "|", line.startsWith("TIMES smaller") ? "GIVEN UP" : `${(all / 1000).toFixed(1)} s from click to file`, "|", found.size ?? note!.slice(0, 20), "|", Object.entries(found).filter(([key]) => !["size", "pictures"].includes(key)).sort().map(([key, ms]) => `${key} ${/^[a-e]\d? /.test(key) ? (ms / 150).toFixed(1) : `${Math.round(ms)} ALL`}`).join(", "));
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    if (await page.locator("dialog[open]").count()) await page.keyboard.press("Escape");
  };
  await setRow("Shadow", "0");
  await make("1 plain", "Fly in", "Arrive");
  await make("1 plain", "Slow zoom", "Camera");
  await setRow("Shadow", "40");
  await make("2 shadow", "Fly in", "Arrive");
  await openSection("Background");
  const surfaces = page.getByRole("radio", { name: "Surface", exact: true });
  if (await surfaces.count()) {
    await surfaces.click();
    await page.locator("#background-choices").getByRole("radio", { name: "Light oak", exact: true }).check();
    await page.waitForTimeout(8000);
    await make("3 surface", "Fly in", "Arrive");
    await make("3 surface", "Slow zoom", "Camera");
  } else {
    await page.getByRole("radio", { name: "Glow", exact: true }).click();
    await page.waitForTimeout(3000);
    await make("3 glow", "Fly in", "Arrive");
    await make("3 glow", "Slow zoom", "Camera");
  }
  await page.locator("#light-section > summary").click();
  await page.locator("#light-kind").getByRole("radio", { name: "Palm leaf", exact: true }).click();
  await page.waitForTimeout(4000);
  await make("4 with a light", "Fly in", "Arrive");
  await make("4 with a light", "Light", "Movement");
  await browser.close();
}
servers.forEach((server) => server.close());
