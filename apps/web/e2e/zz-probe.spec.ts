import { cp, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

test.use({ serviceWorkers: "allow" });

const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".woff2": "font/woff2" };
const isChromium = !process.env["QUILTO_BROWSER"];

/** A website of its own, because the connection has to go for the browser itself, too. */
let site: { folder: string; server: Server; port: number; answer: "all" | "no page" | "error" | "sign in"; wrong: { name: string; as: "sign in" | "page" } | undefined; asked: string[] };
let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  const folder = await mkdtemp(join(tmpdir(), "quilto-site-"));
  await cp(`${import.meta.dirname}/../dist`, folder, { recursive: true });
  const server = createServer(async ({ url }, response) => {
    const path = new URL(url!, "http://localhost").pathname;
    site.asked.push(path);
    if (path === "/" && site.answer === "no page") return; // Nothing comes, and nothing fails.
    if (path === "/" && site.answer === "error") return void response.writeHead(503, { "content-type": "text/html" }).end("Unavailable");
    const signIn = () => void response.writeHead(302, { location: "/sign-in" }).end(); // As in a hotel.
    if (path === "/sign-in") return void response.writeHead(200, { "content-type": "text/html" }).end("<h1>Sign in</h1>");
    if (path === "/" && site.answer === "sign in") return signIn();
    if (site.wrong && path.startsWith(`/assets/${site.wrong.name}`)) return site.wrong.as === "sign in" ? signIn() : void response.writeHead(200, { "content-type": "text/html" }).end("<h1>Sign in</h1>");
    const file = await readFile(site.folder + (path === "/" ? "/index.html" : path)).catch(() => undefined);
    response.writeHead(file ? 200 : 404, { "content-type": types[path === "/" ? ".html" : extname(path)] ?? "application/octet-stream", "cache-control": "no-cache" }).end(file);
  });
  site = { folder, server, port: 0, answer: "all", wrong: undefined, asked: [] };
  await connect();
});
test.afterEach(async () => {
  disconnect();
  await rm(site.folder, { recursive: true });
  // WebKit also counts each file that can't be loaded.
  expect(pageErrors.filter((error) => !/Load failed|Cannot load http/.test(String(error)))).toEqual([]);
});

async function connect(): Promise<void> {
  await new Promise<void>((resolve) => site.server.listen(site.port, resolve));
  site.port = (site.server.address() as AddressInfo).port;
}
function disconnect(): void {
  site.server.close();
  site.server.closeAllConnections();
}
/**
 * Opens the page anew. Playwright's Firefox fails for the request that found no connection, also when the kept page opens instead of it, so
 * there it counts what opens.
 */
async function reload(page: Page): Promise<void> {
  await page.evaluate(() => Object.assign(window, { isBefore: true }));
  await page.reload().catch((error: Error) => {
    if (isChromium || !error.message.includes("CONNECTION_REFUSED")) throw error;
  });
  await page.waitForFunction(() => !("isBefore" in window) && document.querySelector("script[type=module][src]"), null, { timeout: 20_000 });
}
const address = () => `http://localhost:${site.port}/`;

/** Its main script has another name, as after a change. */
async function publishAnother(newName = "index-NEWERONE.js"): Promise<void> {
  const name = (await readdir(`${site.folder}/assets`)).find((name) => /^index-.*\.js$/.test(name))!;
  await rename(`${site.folder}/assets/${name}`, `${site.folder}/assets/${newName}`);
  const paths = (await readdir(site.folder, { recursive: true })).filter((path) => /\.(js|html)$/.test(path));
  for (const path of paths) {
    const text = await readFile(join(site.folder, path), "utf8");
    if (text.includes(name)) await writeFile(join(site.folder, path), text.replaceAll(name, newName));
  }
}

const mainScript = (page: Page) => page.evaluate(() => document.querySelector<HTMLScriptElement>("script[type=module][src]")!.src.split("/").pop()!);
/** The main script of the page that opens without a connection. */
const keptScript = (page: Page) => page.evaluate(async () => {
  const answer = await caches.match(location.origin + "/");
  return /assets\/(index-[^"]+\.js)/.exec(await answer?.text() ?? "")?.[1];
});
const keptNames = (page: Page) => page.evaluate(async () => (await (await caches.open("quilto-files")).keys()).map(({ url }) => url.split("/").pop()!));
const untilKept = async (page: Page) => expect.poll(() => keptScript(page), { timeout: 60_000 }).toBe(await mainScript(page));

async function addPhotos(page: Page): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `${i}.jpg`, width: 900, height: 600, color, face: [0.5, 0.5, 0.3] }))));
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
}

for (const how of ["one page", "two pages", "two versions"]) test(`PROBE ${how} during two updates goes on working and saving, and the old files go once it is closed`, async ({ page, context }) => {
  test.slow();
  await page.goto(address());
  await addPhotos(page);
  await untilKept(page);
  const first = await mainScript(page);
  await page.evaluate(() => caches.open("another-website").then((cache) => cache.put("/theirs", new Response("Theirs"))));
  await page.evaluate(() => {
    const gaps: [number, number][] = [];
    let last = performance.now();
    Object.assign(window, { gaps });
    setInterval(() => { const now = performance.now(); if (now - last > 500) gaps.push([Math.round(performance.timeOrigin + last), Math.round(now - last)]); last = now; }, 50);
    navigator.serviceWorker.addEventListener("controllerchange", () => gaps.push([Date.now(), -1]));
  });
  const newer = await context.newPage();
  newer.on("pageerror", (error) => pageErrors.push(error));
  for (const name of ["index-NEWERONE.js", "index-NEWERTWO.js"]) {
    if (how === "one page") break;
    if (how === "two versions") await publishAnother(name);
    await newer.goto(address());
    await untilKept(newer);
    await newer.waitForTimeout(500);
    expect(await keptNames(newer)).toContain(first);
  }
  disconnect();
  expect(await mainScript(page)).toBe(first);
  await page.bringToFront();
  const start = Date.now();
  const after = () => Date.now() - start;
  await page.locator("#export").click();
  const opened = after();
  let clicked = 0;
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 100_000 }), page.locator("#save-picture").click({ timeout: 100_000 }).then(() => (clicked = after()))]);
  const came = after();
  await download.path();
  const gaps = await page.evaluate(() => (window as unknown as { gaps: [number, number][] }).gaps);
  console.log("PROBE", how, JSON.stringify({ opened, clicked, came, saved: after(), controllerChanges: gaps.filter(([, ms]) => ms < 0).length, before: gaps.filter(([at, ms]) => at < start && ms > 0).map(([, ms]) => ms), during: gaps.filter(([at, ms]) => at >= start - 500 && ms > 0).map(([at, ms]) => [at - start, ms]) }));
});
