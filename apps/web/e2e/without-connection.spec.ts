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

const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".webp": "image/webp", ".json": "application/json", ".woff2": "font/woff2" };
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

test("after one visit, the page opens and reloads without a connection, with the kept collage, and still saves", async ({ page, context }) => {
  test.slow();
  await page.goto(address());
  await addPhotos(page);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await untilKept(page);
  disconnect();
  await reload(page);
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
  await page.close();

  const another = await context.newPage();
  another.on("pageerror", (error) => pageErrors.push(error));
  await another.goto(address()).catch((error: Error) => {
    if (isChromium || !error.message.includes("CONNECTION_REFUSED")) throw error;
  });
  await expect(another.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
  await expect(another.locator("#part-missing")).toBeHidden();
  await another.locator("#export").click();
  const [download] = await Promise.all([another.waitForEvent("download", { timeout: 30_000 }), another.locator("#save-picture").click()]);
  expect(await download.failure()).toBeNull();
  await expect(another.locator("#keeping")).toHaveText("Kept on this device");
});

test("a visit without photos is enough, and what was used of the rest is there too", async ({ page }) => {
  test.slow();
  await page.goto(address());
  await untilKept(page);
  expect((await keptNames(page)).filter((name) => name.startsWith("video-worker") || /^(caveat|pacifico)/.test(name))).toEqual([]); // It stays small.
  await addPhotos(page);
  const font = (await readdir(`${site.folder}/assets`)).find((name) => name.startsWith("caveat-latin-"))!;
  await page.evaluate((font) => fetch(`/assets/${font}`), font);
  await expect.poll(() => keptNames(page)).toContain(font);
  await page.waitForTimeout(1500); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 });
  disconnect();
  await reload(page);
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
});

test("a new version opens at once and takes the place of the one before, which goes", async ({ page }) => {
  test.slow();
  await page.goto(address());
  await untilKept(page);
  const before = await mainScript(page);
  disconnect();
  await publishAnother();
  await reload(page);
  expect(await mainScript(page)).toBe(before);
  await expect(page.locator("#empty")).toBeVisible();
  await connect();
  await reload(page);
  expect(await mainScript(page)).toBe("index-NEWERONE.js");
  await untilKept(page);
  await expect.poll(() => keptNames(page)).not.toContain(before);
  disconnect();
  await reload(page);
  expect(await mainScript(page)).toBe("index-NEWERONE.js");
  await expect(page.locator("#empty")).toBeVisible();
});

test("a new version that isn't there completely leaves the one before for a visit without a connection", async ({ page }) => {
  test.slow();
  await page.goto(address());
  await untilKept(page);
  const before = await mainScript(page);
  await publishAnother();
  const missing = (await readdir(`${site.folder}/assets`)).find((name) => name.startsWith("photomosaic-worker"))!;
  await writeFile(`${site.folder}/offline-worker.js`, (await readFile(`${site.folder}/offline-worker.js`, "utf8")).replaceAll(missing, "photomosaic-worker-NEWERONE.js"));
  site.asked = [];
  await reload(page);
  expect(await mainScript(page)).toBe("index-NEWERONE.js");
  await expect.poll(() => site.asked, { timeout: 60_000 }).toContain("/assets/photomosaic-worker-NEWERONE.js");
  await page.waitForTimeout(500);
  expect(await keptScript(page)).toBe(before);
  disconnect();
  await reload(page);
  expect(await mainScript(page)).toBe(before);
  await expect(page.locator("#empty")).toBeVisible();
});

for (const answer of ["no page", "error"] as const) test(`when the website gives ${answer === "error" ? "an error" : "no answer"}, the kept page opens`, async ({ page }) => {
  test.slow();
  await page.goto(address());
  await untilKept(page);
  site.answer = answer;
  await page.reload({ timeout: 20_000 });
  await expect(page.locator("#empty")).toBeVisible();
});

for (const as of ["sign in", "page"] as const) test(`a page that comes instead of ${as === "sign in" ? "everything, as in a hotel," : "a file"} is never kept`, async ({ page }) => {
  test.slow();
  await page.goto(address());
  await untilKept(page);
  const before = await mainScript(page);
  await publishAnother();
  if (as === "sign in") {
    site.answer = "sign in";
    await page.reload();
    await expect(page.locator("h1")).toHaveText("Sign in"); // As without this. Somebody has to be able to sign in.
    site.answer = "all";
  }
  await page.evaluate(() => caches.open("quilto-files").then(async (cache) => {
    for (const { url } of await cache.keys()) if (url.includes("photomosaic-worker")) await cache.delete(url);
  }));
  site.wrong = { name: "photomosaic-worker", as };
  site.asked = [];
  await page.goto(address());
  await expect.poll(() => site.asked.some((path) => path.includes("photomosaic-worker")), { timeout: 60_000 }).toBe(true);
  await page.waitForTimeout(500);
  expect((await keptNames(page)).filter((name) => name.includes("photomosaic-worker"))).toEqual([]);
  expect(await keptScript(page)).toBe(before);
  site.wrong = undefined;
  await page.reload();
  await untilKept(page);
  expect((await keptNames(page)).filter((name) => name.includes("photomosaic-worker"))).toHaveLength(1);
});

test("a page that is open during two updates goes on working and saving, and the old files go once it is closed", async ({ page, context }) => {
  test.slow();
  await page.goto(address());
  await addPhotos(page);
  await untilKept(page);
  const first = await mainScript(page);
  await page.evaluate(() => caches.open("another-website").then((cache) => cache.put("/theirs", new Response("Theirs"))));
  const newer = await context.newPage();
  newer.on("pageerror", (error) => pageErrors.push(error));
  for (const name of ["index-NEWERONE.js", "index-NEWERTWO.js"]) {
    await publishAnother(name);
    await newer.goto(address());
    expect(await mainScript(newer)).toBe(name);
    await untilKept(newer);
    await newer.waitForTimeout(500);
    expect(await keptNames(newer)).toContain(first);
  }
  disconnect();
  expect(await mainScript(page)).toBe(first);
  await page.bringToFront();
  await page.locator("#export").click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.locator("#save-picture").click({ timeout: 60_000 })]);
  expect(await download.failure()).toBeNull(); // Firefox without a graphics card needs long for it.
  await page.close();
  await connect();
  await reload(newer);
  await expect.poll(async () => (await keptNames(newer)).filter((name) => /^index-.*js$/.test(name)), { timeout: 60_000 }).toEqual(["index-NEWERTWO.js"]);
  expect(await newer.evaluate(() => caches.has("another-website"))).toBe(true);
});

test("one small file turns it off for everybody and removes what was kept, but no collage, also beside a page that is open", async ({ page, context }) => {
  test.slow();
  await page.goto(address());
  await addPhotos(page);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await untilKept(page);
  await page.evaluate(() => caches.open("another-website"));
  const open = await context.newPage();
  open.on("pageerror", (error) => pageErrors.push(error));
  await open.goto(address());
  await expect(open.locator("#empty")).toBeVisible();
  await cp(`${import.meta.dirname}/../site/offline-worker-off.js`, `${site.folder}/offline-worker.js`);
  for (let visit = 0; visit < 2; visit++) {
    await page.goto(address());
    await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
    site.asked = [];
    await expect.poll(() => page.evaluate(async () => [(await navigator.serviceWorker.getRegistrations()).length, ...await caches.keys()]), { timeout: 30_000 }).toEqual([0, "another-website"]);
    await expect.poll(() => site.asked, { timeout: 30_000 }).toContain("/offline-worker.js"); // The page still asks for it at each visit.
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), { timeout: 30_000 }).toBe(0);
  }
  await addPhotos(open); // It goes on as before.
  await reload(open);
  await expect(open.locator("#export")).toBeAttached();
});

test("without a connection, a picture is saved, and a font and videos that were never used say that they aren't there", async ({ page }) => {
  test.slow();
  await page.goto(address());
  await addPhotos(page);
  await untilKept(page);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  disconnect();
  await reload(page);
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });

  await page.getByRole("button", { name: "Export", exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 40_000 }), page.locator("#save-picture").click()]);
  expect(await download.failure()).toBeNull();
  await page.keyboard.press("Escape");
  if (isChromium) { // Not every browser makes videos, and software only small ones.
    await page.locator("#size-section > summary").click();
    await page.getByRole("radio", { name: "Your own" }).click();
    for (const [name, side] of [["Width", "2000"], ["Height", "500"]] as const) {
      await page.getByRole("textbox", { name }).fill(side);
      await page.keyboard.press("Enter");
    }
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.locator("#export-kind").getByRole("radio", { name: "Video" }).click();
    await page.locator("#save-picture").click();
    await expect(page.getByText("A part of Quilto couldn’t be loaded. Check your connection, then try again.").first()).toBeVisible({ timeout: 40_000 });
    await page.keyboard.press("Escape");
  }

  await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  await page.locator("#add-text").click();
  await page.locator("#text-words").fill("Lake");
  await expect(page.locator("#font-missing")).toHaveText(/^This font needs a connection the first time/, { timeout: 20_000 });
});

test("when a photo doesn't fit, or the browser clears the files, Quilto works as without them", async ({ page, context }) => {
  test.slow();
  // No browser refuses a photo when told how much room there is, so this refuses it for as long as the files are there.
  await context.route("**/keeping-worker-*.js", async (route) => route.fulfill({ contentType: "text/javascript", headers: { "cache-control": "no-store" }, body: `{
    let hasFiles = false;
    const look = async () => { hasFiles = await caches.has("quilto-files"); setTimeout(look, 100); };
    look();
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (...entry) {
      if (this.name === "originals" && hasFiles) { this.transaction.abort(); throw new DOMException("", "QuotaExceededError"); }
      return put.apply(this, entry);
    }; }
    ${await readFile(site.folder + new URL(route.request().url()).pathname, "utf8")}` }));
  await page.goto(address());
  await untilKept(page);
  await page.waitForTimeout(300);
  await addPhotos(page);
  await expect.poll(() => page.evaluate(() => caches.has("quilto-files")), { timeout: 30_000 }).toBe(false); // The room is for photos.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 60_000 }); // Now they fit.
  await context.unroute("**/keeping-worker-*.js");
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
  await expect(page.locator(".message:visible")).toHaveCount(0);
  await untilKept(page);
  await page.evaluate(() => caches.delete("quilto-files")); // As browsers do.
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
  await untilKept(page);
});

test("without room for the files, or where the browser refuses, everything else works", async ({ page, context }) => {
  test.slow();
  if (isChromium) {
    const session = await context.newCDPSession(page);
    await session.send("Storage.overrideQuotaForOrigin", { origin: address().slice(0, -1), quotaSize: 600_000 });
    await page.goto(address());
    await expect.poll(() => site.asked.filter((path) => path === "/").length, { timeout: 60_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(9000);
    expect(await page.evaluate(() => caches.has("quilto-files"))).toBe(false); // Not half of it either.
    await expect(page.locator("#empty")).toBeVisible();
    await session.send("Storage.overrideQuotaForOrigin", { origin: address().slice(0, -1) });
  }
  const refused = await context.newPage();
  refused.on("pageerror", (error) => pageErrors.push(error));
  await refused.addInitScript(() => {
    navigator.serviceWorker.register = () => Promise.resolve().then(() => {
      Object.assign(window, { hasTried: true });
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
  });
  await refused.goto(address());
  await refused.waitForFunction(() => "hasTried" in window, null, { timeout: 30_000 });
  await addPhotos(refused);
});

test("the desktop app keeps no files, because it brings them along", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    window.saveFile = async () => undefined as never;
  });
  await page.goto(address());
  await expect(page.locator("#export")).toBeVisible({ visible: false });
  await page.waitForTimeout(9000);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});
