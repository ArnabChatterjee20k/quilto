import { readFile, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { openRow } from "./export-rows.ts";
import { openFrames } from "./frames.ts";
import { generatePhotos } from "./generated-photos.ts";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const PARTS = ["picture-worker", "quilto_imaging", "collage-file-worker", "photomosaic-worker", "adjusting-worker", "encoding-worker", "later-stickers", "later-frame-drawings"];
const missing = "Nothing was saved. A part of Quilto couldn’t be loaded. Check your connection, then try again.";
const result = (page: Page) => page.locator("#saving-result-text");

test.beforeEach(({ page }) => page.addInitScript(() => delete window.showSaveFilePicker));

async function addPhotos(page: Page): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c04030", "#3060c0", "#40a060"].map((color, i) => ({ name: `${i}.jpg`, width: 1600, height: 1200, color }))));
  await expect(page.locator("#photo-count")).toHaveText(/^3 photos/);
  await expect(page.locator("#keeping")).toContainText("Kept on this device");
}

const areThere = (page: Page) => page.waitForFunction((parts) => {
  const read = performance.getEntriesByType("resource").filter((entry) => (entry as PerformanceResourceTiming).responseEnd > 0).map(({ name }) => name);
  return parts.every((part) => read.some((name) => name.includes(part)));
}, PARTS);

async function save(page: Page, button: string): Promise<Buffer> {
  await page.locator("#export").tap();
  if (button === "Save as a file…") await openRow(page, "collage-file");
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), page.getByRole("button", { name: button }).tap()]);
  return readFile(await download.path());
}

const SMILE = [246, 176, 50], TICKET = [247, 215, 140];

const countOf = (page: Page, picture: Buffer, color: readonly number[]) => page.evaluate(async ([picture, color]) => {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))]));
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) if (color.every((channel, c) => data[i + c] === channel)) count++;
  return count;
}, [picture.toString("base64"), color] as const);

test("once photos are there, pictures, collage files and a photomosaic need no connection", async ({ page, context }) => {
  test.slow();
  await page.goto("/");
  await page.waitForTimeout(1500);
  const asked = await page.evaluate(() => performance.getEntriesByType("resource").map(({ name }) => name));
  expect(asked.filter((name) => PARTS.some((part) => name.includes(part))), "loaded without photos").toEqual([]);
  await addPhotos(page);
  await page.locator("#panel-choice [value=text]").tap();
  await page.locator("#add-text").tap();
  await page.locator("#text-words").pressSequentially("Lake");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await areThere(page);
  await page.waitForTimeout(2000); // Until the font is held, too.
  await context.setOffline(true);
  // As ten minutes later, when the browser asks the server again for what it kept. That is off with a route, and nothing gets through this one.
  const askedFor: string[] = [];
  await context.route(/\/assets\//, (route) => (askedFor.push(route.request().url()), route.abort()));
  await page.locator("#panel-choice [value=stickers]").tap();
  await page.locator("#sticker-group").getByText("Everyday").tap(); // Its drawings have a file of their own.
  await page.getByRole("button", { name: "Add smile", exact: true }).tap();
  await page.locator("#panel-choice [value=settings]").tap();
  await openFrames(page, "Whole collage");
  await page.locator("#collage-frame-kind").getByRole("radio", { name: "Ticket", exact: true }).tap(); // So does its drawing.
  for (let i = 0; i < 2; i++) { // Each picture has a worker of its own.
    const picture = await save(page, "Save image");
    await writeFile(test.info().outputPath(`${i}.png`), picture);
    expect(await countOf(page, picture, SMILE), "pixels of the smile").toBeGreaterThan(1000);
    expect(await countOf(page, picture, TICKET), "pixels of the frame").toBeGreaterThan(20_000);
    await expect(result(page)).toHaveText("Your picture is now in Downloads");
  }
  expect((await save(page, "Save as a file…")).length).toBeGreaterThan(5000);
  await page.locator("#panel-choice [value=settings]").tap();
  await page.locator("aside > details > summary", { hasText: "Layout" }).tap();
  await page.locator('#layout [value="photomosaic"]').tap();
  await expect(page.locator("#status")).toContainText("The photomosaic is ready");
  await expect(page.locator("#mosaic-failed")).toBeHidden();
  expect(askedFor.filter((address) => /\.(woff2|wasm)$|(picture|file|mosaic|adjusting|encoding)-worker|later-(stickers|frame)/.test(address))).toEqual([]);
});

test("a part that is missing is said as that, for pictures, files and the photomosaic, and it works with the connection back", async ({ page, context }) => {
  test.slow();
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const parts = new RegExp(PARTS.join("|"));
  await page.route(parts, (route) => route.abort());
  await addPhotos(page);
  await context.setOffline(true);
  for (const button of ["Save image", "Save as a file…"]) {
    await page.locator("#export").tap();
    if (button === "Save as a file…") await openRow(page, "collage-file");
    await page.getByRole("button", { name: button }).tap();
    await expect(result(page)).toHaveText(missing);
    await page.locator("#dismiss-saving-result").tap();
  }
  await page.locator("#panel-choice [value=settings]").tap();
  await page.locator('#layout [value="photomosaic"]').tap();
  const failure = page.locator("#mosaic-failed");
  await expect(failure.locator("span")).toHaveText("A part of Quilto couldn’t be loaded. Check your connection.");
  await expect(failure).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath("photomosaic.png") });
  await page.unroute(parts);
  await context.setOffline(false);
  await failure.getByRole("button", { name: "Try again" }).tap();
  await expect(page.locator("#status")).toContainText("The photomosaic is ready");
  await expect(failure).toBeHidden();
  await page.locator('#layout [value="grid"]').tap(); // Saved sooner.
  await save(page, "Save image");
  await expect(result(page)).toHaveText("Your picture is now in Downloads");
});

test("a connection that stalls doesn't hold a save for ever", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  let isStalled = true;
  await page.route(/quilto_imaging/, (route) => (isStalled ? undefined : route.continue()));
  await addPhotos(page);
  await page.locator("#export").tap();
  await page.getByRole("button", { name: "Save image" }).tap();
  await expect(page.locator("#saving")).toBeVisible();
  await expect(result(page)).toHaveText(missing, { timeout: 45_000 });
  isStalled = false;
  await save(page, "Save image");
  await expect(result(page)).toHaveText("Your picture is now in Downloads");
});

const isFontThere = (page: Page, name: string) => page.evaluate((name) => [...document.fonts].some(({ family, status }) => family.replaceAll('"', "") === `quilto-${name}` && status === "loaded"), name);

test("once there is a text, its other fonts and looks need no connection either", async ({ page, context }) => {
  await page.goto("/");
  await addPhotos(page);
  await page.waitForTimeout(1500);
  expect(await isFontThere(page, "anton")).toBe(false); // Nobody has written anything.
  await page.locator("#panel-choice [value=text]").tap();
  await page.locator("#add-text").tap();
  await page.locator("#text-words").fill("Lake");
  await expect.poll(() => isFontThere(page, "anton")).toBe(true);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText(/^3 photos/);
  await expect.poll(() => isFontThere(page, "anton"), { timeout: 20_000 }).toBe(true); // Without opening the texts.
  await context.setOffline(true);
  await context.route(/\/assets\//, (route) => route.abort());
  await page.locator("#panel-choice [value=text]").tap();
  await page.locator("#text-list button").tap();
  await page.locator("#text-looks").getByRole("radio", { name: "Poster" }).tap();
  await expect(page.locator("#text-looks").getByRole("radio", { name: "Poster" })).toBeChecked();
  await expect(page.locator("#font-missing")).toBeHidden();
});

test("a font that can't come without a connection says so, until it is there", async ({ page, context }) => {
  await page.goto("/");
  await addPhotos(page);
  await context.setOffline(true);
  await context.route(/\.woff2/, (route) => route.abort());
  await page.locator("#panel-choice [value=text]").tap();
  await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  await page.locator("#add-text").tap();
  await page.locator("#text-words").fill("Lake");
  const note = page.locator("#font-missing");
  await expect(note).toHaveText(/^This font needs a connection the first time/);
  await page.locator("#text-looks").getByRole("radio", { name: "Poster" }).tap();
  await expect(page.locator("#text-looks").getByRole("radio", { name: "Poster" })).toBeChecked();
  await expect(note).toBeVisible();
  await context.unroute(/\.woff2/);
  await context.setOffline(false);
  await expect.poll(() => isFontThere(page, "anton")).toBe(true);
  await expect(note).toBeHidden();
});
