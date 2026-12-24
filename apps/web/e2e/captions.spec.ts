import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const colors = ["#d02020", "#20a040", "#2050d0", "#d0a020", "#8020c0", "#20b0b0"];
let pageErrors: Error[];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("#status")).toContainText("Added");
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test("a caption stays on its photo through a reload, Shuffle, other layouts and Undo", async ({ page }) => {
  test.slow();
  await expect(page.locator("#captions")).toBeHidden();
  await openWithCaption(page, 2, "Grandma");
  await expectOnPhoto(page, colors[2]!);
  await page.locator("#shuffle").click();
  await page.locator("#preset-strip").getByRole("radio", { name: "Gallery", exact: true }).click(); // The shuffled look can change the colors.
  await expectOnPhoto(page, colors[2]!);
  for (const layout of ["Circles", "Honeycomb", "Mosaic", "Grid", "Freeform"]) { // In Scatter another photo can lie on it.
    await page.getByRole("radio", { name: layout, exact: true }).click();
    await expectOnPhoto(page, colors[2]!);
  }
  await page.locator("#undo").click();
  await expectOnPhoto(page, colors[2]!);
});

test("it moves with the collage, and is sharp again when that stands still", async ({ page }) => {
  await openWithCaption(page, 2, "Grandma");
  await expectOnPhoto(page, colors[2]!);
  const before = (await ink(page))!;
  await page.locator("#collage").hover();
  await page.mouse.wheel(60, 40);
  await expect.poll(async () => (await ink(page))?.x).toBeCloseTo(before.x - 60, 0);
  await expectOnPhoto(page, colors[2]!);
  await expect(page.locator("#captions")).not.toHaveAttribute("style", /matrix/);
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(async () => (await ink(page))?.width).toBeGreaterThan(before.width * 1.1);
  await expect(page.locator("#captions")).not.toHaveAttribute("style", /matrix/);
  await expectOnPhoto(page, colors[2]!);
});

test("it is gone while a photo is cropped", async ({ page }) => {
  await openWithCaption(page, 2, "Grandma");
  const { x, y } = (await ink(page))!;
  await page.mouse.dblclick(x, y - 30);
  await expect(page.locator("#captions")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator("#captions")).toBeVisible();
  await expectOnPhoto(page, colors[2]!);
});

test("the saved picture has it at the same place with the same letters", async ({ page }) => {
  await openWithCaption(page, 2, "Grandma and Mia");
  await expectOnPhoto(page, colors[2]!);
  const shown = (await ink(page))!;
  const stage = (await page.locator("#stage").boundingBox())!;
  const edge = await page.locator("#collage-edge").evaluate(({ style }: HTMLElement, stage) => {
    const [left, top] = style.transform.match(/-?[\d.]+/g)!.map(Number) as [number, number];
    return { x: left + stage.x, y: top + stage.y, width: parseFloat(style.width), height: parseFloat(style.height) };
  }, stage);
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  await page.getByRole("radio", { name: "Full quality" }).click();
  const fonts: string[] = [];
  page.on("request", (request) => request.url().includes(".woff2") && fonts.push(request.url()));
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  expect(fonts).toEqual([expect.stringContaining("montserrat-latin")]); // Read by the worker that saves.
  const base64 = (await readFile(await download.path())).toString("base64");
  const saved = await page.evaluate(async ({ base64, middle, width }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    // One row of pixels in the lower rim of the box, below the letters.
    const row = context.getImageData(0, Math.round(middle[1]! * bitmap.height), bitmap.width, 1).data;
    const isBox = (x: number) => [0, 1, 2].every((at) => row[x * 4 + at]! > 245);
    const start = Math.round(middle[0]! * bitmap.width);
    let [left, right] = [start, start];
    while (isBox(left - 1)) left--;
    while (isBox(right + 1)) right++;
    return { width: (right - left) / bitmap.width / width, middle: (right + left) / 2 / bitmap.width };
  }, { base64, middle: [(shown.x - edge.x) / edge.width, (shown.y + shown.height * 0.4 - edge.y) / edge.height], width: shown.width / edge.width });
  expect(saved.width).toBeGreaterThan(0.9); // Its corners are round.
  expect(saved.width).toBeLessThan(1.02);
  expect(saved.middle).toBeCloseTo((shown.x - edge.x) / edge.width, 2);
});

/** Writes it into the kept collage. */
async function openWithCaption(page: Page, index: number, words: string): Promise<void> {
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 });
  await page.evaluate(async ({ index, words }) => {
    const ask = <Value>(request: IDBRequest<Value>) => new Promise<Value>((resolve) => (request.onsuccess = () => resolve(request.result)));
    const database = await ask(indexedDB.open("quilto"));
    const [key] = await ask(database.transaction("collages").objectStore("collages").getAllKeys());
    const collage = await ask(database.transaction("collages").objectStore("collages").get(key!)) as { data: Blob };
    const stored = JSON.parse(await collage.data.text());
    stored.choices.captions = { [stored.choices.photoIds[index]]: words };
    await ask(database.transaction("collages", "readwrite").objectStore("collages").put({ ...collage, data: new Blob([JSON.stringify(stored)]) }, key));
    database.close();
  }, { index, words });
  await page.reload();
  await expect(page.locator("#captions")).toBeVisible();
}

/** The middle and size of everything drawn for captions, in CSS pixels of the page. */
function ink(page: Page): Promise<{ x: number; y: number; width: number; height: number } | undefined> {
  return page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    const canvas = document.querySelector<HTMLCanvasElement>("#captions")!;
    const { data, width, height } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let [left, right, top, bottom] = [width, -1, height, -1];
    for (let i = 3, at = 0; i < data.length; i += 4, at++) {
      if (data[i]! < 128) continue;
      [left, right] = [Math.min(left, at % width), Math.max(right, (at % width) + 1)];
      [top, bottom] = [Math.min(top, Math.floor(at / width)), Math.floor(at / width) + 1];
    }
    if (right < 0) return undefined;
    const { x, y, width: shown } = canvas.getBoundingClientRect(); // Also when it is moved along.
    const scale = shown / width;
    return { x: x + ((left + right) / 2) * scale, y: y + ((top + bottom) / 2) * scale, width: (right - left) * scale, height: (bottom - top) * scale };
  });
}

/** The photo on all sides of the caption has this color. */
async function expectOnPhoto(page: Page, color: string): Promise<void> {
  await expect.poll(async () => {
    const at = await ink(page);
    if (!at) return [];
    const { x, y, width, height } = at;
    const points = [[x - width / 2 - 3, y], [x + width / 2 + 3, y], [x, y - height / 2 - 3], [x, y + height / 2 + 2]];
    const screen = (await page.screenshot()).toString("base64");
    return page.evaluate(async ({ screen, points }) => {
      const context = new OffscreenCanvas(innerWidth, innerHeight).getContext("2d")!;
      context.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${screen}`)).blob()), 0, 0, innerWidth, innerHeight);
      return points.map(([x, y]) => `#${[...context.getImageData(Math.round(x!), Math.round(y!), 1, 1).data].slice(0, 3).map((value) => (Math.round(value / 16) * 16).toString(16).padStart(2, "0")).join("")}`);
    }, { screen, points });
  }, { timeout: 15_000 }).toEqual(Array(4).fill(rounded(color)));
}

const rounded = (color: string) => `#${[...Buffer.from(color.slice(1), "hex")].map((value) => (Math.round(value / 16) * 16).toString(16).padStart(2, "0")).join("")}`;
