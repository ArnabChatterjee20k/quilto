/**
 * Tries the built site where it will be, in a folder of a server: node test/site.ts [folder with the built site]
 * Adds photos, saves the picture and comes back. Exits with 1 when something is missing or a photo is sent anywhere.
 */
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const BASE = "/quilto/";

const server = await preview({ base: BASE, build: { outDir: resolve(process.argv[2] ?? "dist") }, preview: { port: 0 }, logLevel: "warn" });
const address = server.resolvedUrls!.local[0]!;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  const problems: string[] = [];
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

  const license = await page.request.get(new URL("licenses/yunet.txt", address).href);
  if (!license.ok()) problems.push("the license of the face finder is missing");
  if (problems.length > 0) throw new Error(problems.join("\n"));
  console.log(`The site works at ${address}`);
} finally {
  await browser.close();
  await server.close();
}
