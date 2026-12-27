import { createReadStream, existsSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname } from "node:path";
import { createGzip } from "node:zlib";
import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
// As the website does: gzip, and the speed of a slow phone connection.
for (const kind of ["computer", "phone"]) for (let round = 0; round < 4; round++) for (const version of round % 2 ? ["after", "before"] : ["before", "after"]) test(`first ${kind} ${version} ${round}`, async ({ page, browser }) => {
  test.setTimeout(180_000);
  const dist = "/tmp/dist-" + version;
  const server = createServer((request, response) => {
    const path = dist + (request.url === "/" ? "/index.html" : new URL(request.url!, "http://x").pathname);
    if (!existsSync(path)) return void response.writeHead(404).end();
    const type = types[extname(path)] ?? "application/octet-stream";
    response.writeHead(200, { "content-type": type, "cache-control": "max-age=600", ...(/woff2/.test(type) ? {} : { "content-encoding": "gzip" }) });
    (/woff2/.test(type) ? createReadStream(path) : createReadStream(path).pipe(createGzip({ level: 9 }))).pipe(response);
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  await page.goto("/");
  const photo = await generatePhotos(page, [{ name: "a.jpg", width: 3000, height: 2000, color: "#b05040" }]);
  const context = await browser.newContext(kind === "phone" ? { viewport: { width: 390, height: 844 }, serviceWorkers: "allow" } : { serviceWorkers: "allow" });
  const open = await context.newPage();
  const cdp = await context.newCDPSession(open);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: kind === "phone" ? 150 : 40, downloadThroughput: (kind === "phone" ? 1.6e6 : 10e6) / 8, uploadThroughput: 1e5 });
  if (kind === "phone") await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await open.addInitScript(() => {
    const long: string[] = []; Object.assign(window, { long });
    new PerformanceObserver((list) => { for (const { startTime, duration } of list.getEntries()) long.push(Math.round(startTime) + "+" + Math.round(duration)); }).observe({ type: "longtask", buffered: true });
    let since = 0;
    const look = () => {
      const count = document.querySelector("#photo-count")?.textContent, canvas = document.querySelector<HTMLElement>("#collage");
      const isThere = count === "1 photo" && canvas && !canvas.hidden && document.querySelector<HTMLElement>("#import-progress")?.hidden;
      since = isThere ? since || performance.now() : 0;
      if (since && performance.now() - since > 300) (window as any).seenAt = since;
      else setTimeout(look, 10);
    };
    look();
    const ready = () => (document.querySelector<HTMLButtonElement>("#export")?.disabled === false ? void ((window as any).exportAt = performance.now()) : setTimeout(ready, 20));
    ready();
  });
  await open.goto(`http://localhost:${(server.address() as AddressInfo).port}/`, { waitUntil: "commit" });
  await open.waitForFunction(() => (window as any).earlyFiles);
  await open.locator("#choose-photos").setInputFiles(photo);
const state = () => open.evaluate(() => JSON.stringify([(window as any).seenAt, (window as any).exportAt, document.querySelector("#photo-count")?.textContent, document.querySelector<HTMLElement>("#collage")?.hidden, document.querySelector<HTMLElement>("#import-progress")?.hidden, document.querySelector<HTMLButtonElement>("#export")?.disabled]));
  for (let i = 0; i < 80 && !(await open.evaluate(() => (window as any).seenAt && (window as any).exportAt)); i++) await new Promise((done) => setTimeout(done, 1000));
  await new Promise((done) => setTimeout(done, 6000)); console.log("LONG", kind, version, await open.evaluate(() => (window as any).long.join(" ")));
  console.log(`RESULT ${kind} ${version} photo seen ${await open.evaluate(() => Math.round((window as any).seenAt))} ms, Export ready ${await open.evaluate(() => Math.round((window as any).exportAt))} ms`);
  for (let i = 0; i < 25 && !(await open.evaluate(async () => Boolean(await caches.match(location.origin + "/")))); i++) await new Promise((done) => setTimeout(done, 1000));
  const isKept = await open.evaluate(async () => Boolean(await caches.match(location.origin + "/")));
  await open.goto("about:blank");
  await open.goto(`http://localhost:${(server.address() as AddressInfo).port}/`, { waitUntil: "commit" });
  for (let i = 0; i < 60 && !(await open.evaluate(() => (window as any).seenAt)); i++) await new Promise((done) => setTimeout(done, 500));
  console.log(`RESULT again ${kind} ${version} kept ${isKept} photo seen ${await open.evaluate(() => Math.round((window as any).seenAt))} ms`);
  await context.close();
  server.close();
});
