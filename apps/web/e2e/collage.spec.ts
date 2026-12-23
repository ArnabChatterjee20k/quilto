import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { fitView, placePhotos } from "@quilto/engine";
import type { Collage, Point } from "@quilto/engine";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoFile, PhotoSpec } from "./generated-photos.ts";

/** What a fresh page starts with. */
const startingCollage: Collage = {
  canvas: { width: 2160, height: 2160 },
  layout: { kind: "grid", columns: "auto" },
  gap: 12,
  margin: 48,
  cornerRadius: 6,
  background: [1, 1, 1, 1],
};
const colors = ["#d02020", "#20a040", "#2050d0", "#d0a020", "#8020c0", "#20b0b0", "#e06090", "#505050", "#a06030", "#90c030", "#3080f0", "#f07020"];

let pageErrors: Error[];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test("photos of mixed sizes fill the grid in the order they were chosen", async ({ page }) => {
  // The first photos are the biggest, so they finish decoding last.
  const files = await solidPhotos(page, colors.map((_, i) => (i < 3 ? [4000, 3000] : i % 2 ? [300, 500] : [640, 200])));
  await choose(page, files);
  await importFinished(page, "12 photos");
  await expectPhotoColors(page, colors);
});

test("a photo with EXIF rotation is shown upright", async ({ page }) => {
  await choose(page, await generatePhotos(page, [
    { name: "turned.jpg", width: 800, height: 600, topColor: "#d02020", color: "#2050d0", orientation: 6 },
  ]));
  await importFinished(page, "1 photo");
  const { x, y, width } = await wholeCanvas(page);
  const middle = y + width / 2;
  // Turning clockwise moves the stored top to the right.
  await expectColors(page, [
    [{ x: x + width * 0.2, y: middle }, "#2050d0"],
    [{ x: x + width * 0.8, y: middle }, "#d02020"],
  ]);
});

test("a broken file is listed by name and the rest are kept in order", async ({ page }) => {
  const [first, second, third] = (await solidPhotos(page, [[300, 200], [200, 300], [300, 300]])) as [PhotoFile, PhotoFile, PhotoFile];
  const brokenName = "<img src=x onerror=alert(1)>.jpg";
  await choose(page, [
    first,
    { name: brokenName, mimeType: "image/jpeg", buffer: Buffer.from("not a photo") },
    second,
    { name: "clip.mp4", mimeType: "video/mp4", buffer: Buffer.from("not a photo") },
    third,
  ]);
  await importFinished(page, "3 photos");
  await expect(page.getByText("Couldn’t open 2 files", { exact: true })).toBeVisible();
  await expect(page.locator("#skipped li")).toHaveText([brokenName, "clip.mp4"]);
  await expectPhotoColors(page, colors.slice(0, 3));
});

test("only broken files leads back to the start", async ({ page }) => {
  await choose(page, [{ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("no") }]);
  await expect(page.locator("#skipped summary")).toHaveText("Couldn’t open 1 file");
  await expect(page.getByRole("heading", { name: "Make a collage" })).toBeVisible();
  await expect(page.locator("#status")).toHaveText("Couldn’t open 1 file");
});

test("zooming keeps what is under the cursor in place, and 0 fits the canvas again", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([400, 400])));
  await importFinished(page, "4 photos");
  // Where the four photos of a 2 by 2 grid meet.
  const { x, y, width } = await wholeCanvas(page);
  const meeting = { x: x + width / 2, y: y + width / 2 };
  const around = (distance: number): [Point, string][] => [
    [{ x: meeting.x - distance, y: meeting.y - distance }, colors[0]!],
    [{ x: meeting.x + distance, y: meeting.y - distance }, colors[1]!],
    [{ x: meeting.x - distance, y: meeting.y + distance }, colors[2]!],
    [{ x: meeting.x + distance, y: meeting.y + distance }, colors[3]!],
  ];

  // Off center first, so zooming at the middle of the window would not pass.
  await page.mouse.move(meeting.x, meeting.y);
  await page.mouse.wheel(150, -120);
  meeting.x -= 150;
  meeting.y += 120;
  await page.mouse.move(meeting.x, meeting.y);
  const levelBefore = await zoomLevel(page);
  await page.keyboard.down("Control");
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await expect.poll(() => zoomLevel(page)).toBeGreaterThan(levelBefore * 3);
  await expectColors(page, around(40));

  await page.keyboard.press("0");
  await expect.poll(() => zoomLevel(page)).toBe(levelBefore);
  await expectPhotoColors(page, colors.slice(0, 4));
});

test("dragging pans, and resizing the window only refits an untouched view", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[400, 400]]));
  await importFinished(page, "1 photo");
  const fitted = await zoomLevel(page);
  await page.setViewportSize({ width: 1000, height: 500 });
  await expect.poll(() => zoomLevel(page)).toBeLessThan(fitted);
  const small = await zoomLevel(page);

  const { x, y, width } = await wholeCanvas(page);
  const middle = { x: x + width / 2, y: y + width / 2 };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + width * 0.6, middle.y, { steps: 4 });
  await page.mouse.up();
  await expectColors(page, [[middle, "#111113"], [{ x: middle.x + width * 0.6, y: middle.y }, colors[0]!]]);

  await page.setViewportSize({ width: 1200, height: 800 });
  await expectColors(page, [[{ x: middle.x + width * 0.6, y: middle.y }, colors[0]!]]);
  expect(await zoomLevel(page)).toBe(small);
});

test("two fingers pinch to zoom", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[400, 400]]));
  await importFinished(page, "1 photo");
  const before = await zoomLevel(page);
  const { x, y, width } = await wholeCanvas(page);
  const middle = { x: x + width / 2, y: y + width / 2 };
  const fingers = (apart: number) => [
    { id: 1, x: middle.x - apart / 2, y: middle.y },
    { id: 2, x: middle.x + apart / 2, y: middle.y },
  ];
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(100) });
  for (const apart of [140, 170, 200]) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(apart) });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(async () => Math.abs((await zoomLevel(page)) - before * 2)).toBeLessThanOrEqual(2);
});

test("the collage can't be moved out of sight", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[400, 400]]));
  await importFinished(page, "1 photo");
  const stage = (await page.locator("#stage").boundingBox())!;
  const nearEdge = 20;
  await page.mouse.move(stage.width / 2, stage.height / 2);
  await page.mouse.down();
  await page.mouse.move(1190, 795, { steps: 4 });
  await page.mouse.up();
  await expectColors(page, [[{ x: stage.width - nearEdge, y: stage.height - nearEdge - 60 }, colors[0]!]]);

  await page.mouse.move(200, 200);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(400, 400);
  await expectColors(page, [[{ x: nearEdge, y: nearEdge }, colors[0]!]]);

  // A smaller window must not lose it either.
  for (let i = 0; i < 30; i++) await page.mouse.wheel(-400, -400);
  await page.setViewportSize({ width: 800, height: 500 });
  await expectColors(page, [[{ x: 800 - 296 - nearEdge, y: 500 - nearEdge - 60 }, colors[0]!]]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("swiping up over the settings scrolls them and changes nothing, but sideways drags and taps move sliders", async ({ page }) => {
    await choose(page, await solidPhotos(page, colors.map(() => [200, 200])));
    await importFinished(page, "12 photos");
    const settings = page.getByRole("complementary");
    const values = () => page.locator("ui-slider").evaluateAll((sliders) => sliders.map((slider) => `${slider.id} ${(slider as HTMLElement & { value: number }).value}`));
    const background = () => page.getByRole("textbox", { name: "Color code" }).inputValue();
    const before = [...(await values()), await background()];
    const session = await page.context().newCDPSession(page);
    const swipe = async (from: Point, dx: number, dy: number) => {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      for (let i = 1; i <= 8; i++)
        await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + (dx * i) / 8, y: from.y + (dy * i) / 8 }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const controls = page.locator("ui-slider-control, ui-color-picker-slider");
    for (const control of await controls.all()) {
      await control.evaluate((element) => element.scrollIntoView({ block: "center" }));
      const box = (await control.boundingBox())!;
      const scrolled = () => settings.evaluate((element) => element.scrollTop);
      const start = await scrolled();
      // The last one is near the end, where only down is left to scroll.
      const up = await settings.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop > 60);
      await swipe({ x: box.x + box.width * 0.8, y: box.y + box.height / 2 }, 6, up ? -120 : 120);
      await expect.poll(async () => Math.abs((await scrolled()) - start)).toBeGreaterThan(40);
      expect([...(await values()), await background()]).toEqual(before);
    }

    const gap = page.locator("#gap ui-slider-control");
    await gap.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const { x, y, width, height } = (await gap.boundingBox())!;
    const gapText = page.locator("#gap ui-slider-value");
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await expect(gapText).toHaveText("80 px");
    await swipe({ x: x + width / 2, y: y + height / 2 }, width / 4, 10);
    await expect(gapText).toHaveText(/^12\d px$/);
  });
});

test("starting over during an import cancels it", async ({ page }) => {
  const [photo] = await generatePhotos(page, [{ name: "big.jpg", width: 3000, height: 2000, color: colors[0]! }]);
  await choose(page, Array.from({ length: 150 }, (_, i) => ({ ...photo!, name: `${i}.jpg` })));
  const progress = page.getByText(/^\d+ of 150$/);
  await expect(progress).toBeVisible();
  const columns = page.getByRole("slider", { name: "Columns" });
  expect(Number(await columns.inputValue())).toBeGreaterThan(1);
  await expect(progress).toBeVisible();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(columns).toHaveJSProperty("value", "1");
  await expect(page.getByRole("heading", { name: "Make a collage" })).toBeVisible();
  await expect(page.locator("#import-progress")).toBeHidden();

  await choose(page, await generatePhotos(page, [{ name: "after.jpg", width: 300, height: 300, color: colors[2]! }]));
  await importFinished(page, "1 photo");
  await page.waitForTimeout(500); // Long enough for a photo that was being decoded to finish.
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expectPhotoColors(page, [colors[2]!]);
});

test("photos added during an import go after the earlier ones", async ({ page }) => {
  const files = await solidPhotos(page, colors.map((_, i) => (i < 6 ? [4000, 3000] : [200, 200])));
  await choose(page, files.slice(0, 6));
  await choose(page, files.slice(6));
  await importFinished(page, "12 photos");
  await expectPhotoColors(page, colors);
});

test("a dropped folder is read in name order", async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const files = await solidPhotos(page, Array(3).fill([200, 200]));
    await mkdir(join(folder, "trip", "10-end"), { recursive: true });
    await writeFile(join(folder, "trip", ".DS_Store"), "x");
    await writeFile(join(folder, "trip", "2.jpg"), files[0]!.buffer);
    await writeFile(join(folder, "trip", "9.jpg"), files[1]!.buffer);
    await writeFile(join(folder, "trip", "10-end", "1.jpg"), files[2]!.buffer);
    const session = await page.context().newCDPSession(page);
    const data = { items: [], files: [join(folder, "trip")], dragOperationsMask: 1 };
    // Over the settings panel: the whole window accepts files.
    for (const type of ["dragEnter", "dragOver", "drop"] as const)
      await session.send("Input.dispatchDragEvent", { type, x: 1100, y: 300, data });
    await importFinished(page, "3 photos");
    await expectPhotoColors(page, colors.slice(0, 3));
    await expect(page.locator("#skipped")).toBeHidden();
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("pasting adds photos", async ({ page }) => {
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(100, 100);
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#d02020";
    context.fillRect(0, 0, 100, 100);
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([await canvas.convertToBlob()], "pasted.png", { type: "image/png" }));
    document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await importFinished(page, "1 photo");
  await expectPhotoColors(page, [colors[0]!]);
});

test("settings change the picture without decoding again", async ({ page }) => {
  await page.evaluate(() => performance.clearResourceTimings());
  await choose(page, await solidPhotos(page, Array(4).fill([400, 400])));
  await importFinished(page, "4 photos");
  await page.evaluate(() => performance.clearMarks());

  await page.getByRole("slider", { name: "Columns" }).press("Home");
  await expect(page.getByRole("switch", { name: "Automatic columns" })).not.toBeChecked();
  await expectPhotoColors(page, colors.slice(0, 4), { ...startingCollage, layout: { kind: "grid", columns: 1 } });

  await page.getByRole("switch", { name: "Automatic columns" }).click();
  await page.getByRole("radio", { name: "16:9" }).click();
  await page.getByRole("slider", { name: "Margin" }).press("End");
  await page.getByRole("option", { name: /./ }).last().click();
  const wide = { ...startingCollage, canvas: { width: 3840, height: 2160 }, margin: 480 };
  await expectPhotoColors(page, colors.slice(0, 4), wide);
  const corner = await wholeCanvas(page, wide);
  await expectColors(page, [[{ x: corner.x + 10, y: corner.y + 10 }, "#000000"]]);
  expect(await page.evaluate(() => performance.getEntriesByType("mark").length)).toBe(0);
});

test("the columns control stops where more columns repeat a picture, and shows the number drawn", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(11).fill([200, 200])));
  await importFinished(page, "11 photos");
  const columns = page.getByRole("slider", { name: "Columns" });
  await columns.press("End");
  await expect(columns).toHaveJSProperty("value", "7");
  await expectPhotoColors(page, colors.slice(0, 11), { ...startingCollage, layout: { kind: "grid", columns: 7 } });

  // Seven columns were chosen, but four photos can't fill them.
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(columns).toBeDisabled();
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await expect(columns).toHaveJSProperty("value", "4");
  await columns.press("ArrowLeft");
  await expect(columns).toHaveJSProperty("value", "2");
  await expectPhotoColors(page, colors.slice(0, 4), { ...startingCollage, layout: { kind: "grid", columns: 2 } });
});

test("one photo has no columns to choose", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await expect(page.getByRole("slider", { name: "Columns" })).toBeDisabled();
});

test("dropped files and folders that can't be read are listed by name", async ({ page }) => {
  const [photo] = await solidPhotos(page, [[200, 200]]);
  await page.evaluate((base64) => {
    const good = new File([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))], "good.jpg", { type: "image/jpeg" });
    const file = (name: string, read: (resolve: (file: File) => void, reject: () => void) => void) => ({ name, isFile: true, file: read });
    const folder = (name: string, batches: unknown[][] | null) => ({
      name, isFile: false,
      createReader: () => ({
        readEntries: (resolve: (entries: unknown[]) => void, reject: () => void) => (batches ? resolve(batches.shift() ?? []) : reject()),
      }),
    });
    const trip = folder("trip", [[folder("private", null), file("locked.jpg", (_, reject) => reject())], [file("good.jpg", (resolve) => resolve(good))]]);
    const drop = new DragEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], items: [{ kind: "file", webkitGetAsEntry: () => trip }] } });
    document.body.dispatchEvent(drop);
  }, photo!.buffer.toString("base64"));
  await importFinished(page, "1 photo");
  await expect(page.locator("#skipped li")).toHaveText(["locked.jpg", "private"]);
  await expectPhotoColors(page, [colors[0]!]);
});

async function solidPhotos(page: Page, sizes: readonly (readonly number[])[]): Promise<PhotoFile[]> {
  return generatePhotos(page, sizes.map(([width, height], i): PhotoSpec => ({
    name: `photo ${i}.jpg`, width: width!, height: height!, color: colors[i]!,
  })));
}

async function choose(page: Page, files: PhotoFile[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /^(Choose|Add) photos$/ }).first().click();
  await (await chooser).setFiles(files);
}

async function importFinished(page: Page, count: string): Promise<void> {
  await expect(page.locator("#photo-count")).toHaveText(count);
  await expect(page.locator("#status")).toContainText("Added");
}

async function zoomLevel(page: Page): Promise<number> {
  return parseInt((await page.locator("#zoom-level").textContent())!);
}

/** Where the whole fitted canvas is on the page. */
async function wholeCanvas(page: Page, collage = startingCollage) {
  const stage = (await page.locator("#stage").boundingBox())!;
  const { scale, offsetX, offsetY } = fitView(collage.canvas, stage, 32);
  return { x: stage.x + offsetX, y: stage.y + offsetY, width: collage.canvas.width * scale, scale };
}

/** Expects the fitted canvas to show photos of these colors, in this order. */
async function expectPhotoColors(page: Page, expected: readonly string[], collage = startingCollage): Promise<void> {
  const placements = placePhotos(expected.map((_, i) => ({ id: `${i}`, width: 1, height: 1 })), collage);
  const { x, y, scale } = await wholeCanvas(page, collage);
  await expectColors(page, expected.map((color, i) => [
    {
      x: x + (placements[i * 4]! + placements[i * 4 + 2]! / 2) * scale,
      y: y + (placements[i * 4 + 1]! + placements[i * 4 + 3]! / 2) * scale,
    },
    color,
  ]));
}

/** Reads a screenshot, so it checks what a person sees. */
async function expectColors(page: Page, expected: readonly (readonly [Point, string])[]): Promise<void> {
  await expect(async () => {
    const screenshot = (await page.screenshot()).toString("base64");
    const seen = await page.evaluate(async ({ screenshot, points }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${screenshot}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      return points.map(({ x, y }) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]);
    }, { screenshot, points: expected.map(([point]) => point) });
    const wrong = expected
      .map(([point, color], i) => ({ at: point, color, seen: `#${Buffer.from(seen[i]!).toString("hex")}`, off: colorDistance(color, seen[i]!) }))
      .filter(({ off }) => off > 12);
    expect(wrong).toEqual([]);
  }).toPass({ timeout: 4_000 });
}

function colorDistance(hex: string, seen: readonly number[]): number {
  return Math.max(...[...Buffer.from(hex.slice(1), "hex")].map((channel, i) => Math.abs(channel - seen[i]!)));
}
