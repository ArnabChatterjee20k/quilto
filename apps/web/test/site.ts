/**
 * Tries the built site where it will be, in a folder of a server: node test/site.ts [folder with the built site]
 * Adds photos, saves the picture and comes back, also without a connection, looks for the icons and the link preview, and what the home screen needs.
 * Exits with 1 when something is missing or a photo is sent anywhere.
 */
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const BASE = "/quilto/";

// "mpa" answers 404 for a missing file, as GitHub does, and not with the page itself.
const server = await preview({ appType: "mpa", base: BASE, build: { outDir: resolve(process.argv[2] ?? "dist") }, preview: { port: 0 }, logLevel: "warn" });
const address = server.resolvedUrls!.local[0]!;
const browser = await chromium.launch();
const problems: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  page.on("pageerror", (error) => problems.push(`error in the page: ${error.message}`));
  page.context().on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  page.context().on("request", (request) => {
    const url = request.url();
    if (request.method() !== "GET" || (/^(https?|wss?):/.test(url) && !url.startsWith(address))) problems.push(`it asks for ${request.method()} ${url}`);
  });

  await page.goto(address);
  const photos = await generatePhotos(page, ["#c04030", "#3060c0", "#30a060", "#d0a020"].map((color, i) => ({ name: `${i + 1}.jpg`, width: 1200, height: 900, color })));
  await page.locator("#choose-photos").setInputFiles(photos);
  await page.locator("#photo-count", { hasText: "4 photos" }).waitFor();
  await page.locator("#status", { hasText: "Added" }).waitFor({ state: "attached" });

  await page.locator("#export").click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
  if (await download.failure() !== null) problems.push(`the picture isn't saved: ${await download.failure()}`);
  await page.keyboard.press("Escape");

  await page.locator("#keeping", { hasText: "Kept on this device" }).waitFor();
  await page.reload();
  await page.locator("#photo-count", { hasText: "4 photos" }).waitFor();

  // Also what wasn't needed here: every file that the page or one of its files names.
  const named = [""];
  for (const path of named) {
    const file = await page.request.get(new URL(path, address).href);
    if (!file.ok()) problems.push(`${file.status()} ${file.url()}`);
    if (!/\.(wasm|woff2)$/.test(path)) for (const [name] of (await file.text()).matchAll(/(?<=[/"'`(])(?<!fonts\/text\/)[\w-]+-[\w-]{8}\.(js|css|wasm|woff2)\b/g)) if (!named.includes(`assets/${name}`)) named.push(`assets/${name}`);
  }
  if (named.length < 40) problems.push(`only ${named.length} files were found`);

  const icons = await page.locator("link[rel=icon], link[rel=apple-touch-icon]").evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
  const previewPicture = await page.locator("meta[property='og:image']").getAttribute("content");
  if (icons.length !== 3 || !previewPicture?.startsWith(`https://arnabchatterjee20k.github.io${BASE}`)) problems.push(`icons: ${icons.join(" ")}, link preview: ${previewPicture}`);
  const manifestAddress = await page.locator("link[rel=manifest]").evaluate((link) => (link as HTMLLinkElement).href);
  const manifest = (await (await page.request.get(manifestAddress)).json()) as { start_url: string; scope: string; icons: { src: string }[] };
  for (const place of [manifest.start_url, manifest.scope]) if (new URL(place, manifestAddress).href !== address) problems.push(`from the home screen, ${place} isn't the site`);
  const pictures = [...icons, ...manifest.icons.map(({ src }) => new URL(src, manifestAddress).href), new URL(new URL(previewPicture ?? "").pathname, address).href];
  for (const url of pictures) {
    const picture = await page.request.get(url);
    if (!picture.headers()["content-type"]?.startsWith("image/")) problems.push(`${url} is no picture`); // Without the file, the server answers with the page.
  }

  const license = await page.request.get(new URL("licenses/yunet.txt", address).href);
  if (!license.ok()) problems.push("the license of the face finder is missing");

  // Not with waitForFunction, for which the promise itself would be an answer.
  const isKept = () => page.evaluate(async () => Boolean(await caches.match(location.href)));
  for (const end = Date.now() + 60_000; !(await isKept()) && Date.now() < end;) await page.waitForTimeout(250);
  // Other websites of the owner have the same address.
  const scopes = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map(({ scope }) => scope));
  if (scopes.join(" ") !== address) problems.push(`without a connection, it answers for ${scopes.join(" ")}`);
  await server.close();
  await page.reload();
  await page.locator("#photo-count", { hasText: "4 photos" }).waitFor();
  if (problems.length === 0) console.log(`The site works at ${address}`);
} catch (error) {
  problems.push(String(error)); // Often because of one of those before.
} finally {
  await browser.close();
  await server.close();
}
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
