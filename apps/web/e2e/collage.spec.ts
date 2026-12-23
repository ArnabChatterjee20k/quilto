import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { fitView, placePhotos } from "@quilto/engine";
import type { Point } from "@quilto/engine";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoFile, PhotoSpec } from "./generated-photos.ts";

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

test("photos of mixed sizes fill every layout in the order they were chosen", async ({ page }) => {
  // The first photos are the biggest, so they finish decoding last.
  const sizes = colors.map((_, i) => (i < 3 ? [4000, 3000] : i % 2 ? [300, 500] : [640, 200]));
  await choose(page, await solidPhotos(page, sizes));
  await importFinished(page, "12 photos");
  await expectPhotoColors(page, colors, {}, sizes);
  for (const [name, layout] of [["Grid", { kind: "grid", columns: "auto" }], ["Columns", { kind: "masonry", columns: "auto" }], ["Mosaic", { kind: "mosaic", seed: 3 }]] as const) {
    await page.getByRole("radio", { name }).click();
    await expectPhotoColors(page, colors, { layout }, sizes);
  }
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
  await expect(page.locator("#skipped-summary")).toHaveText("2 photos couldn’t be opened");
  await page.getByText("Show names").click();
  await expect(page.getByText(brokenName)).toBeVisible();
  await expect(page.locator("#skipped li")).toHaveText([brokenName, "clip.mp4"]);
  await expectPhotoColors(page, colors.slice(0, 3), {}, [[300, 200], [200, 300], [300, 300]]);
});

test("only broken files leads back to the start", async ({ page }) => {
  await choose(page, [{ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("no") }]);
  await expect(page.locator("#skipped-summary")).toHaveText("1 photo couldn’t be opened: broken.png");
  await expect(page.getByRole("heading", { name: "Drop your photos here" })).toBeVisible();
  await expect(page.locator("#status")).toHaveText("1 photo couldn’t be opened");
  await expect(page.getByRole("button", { name: "Undo" })).toBeHidden();
  const choosePhotos = page.getByRole("button", { name: "Choose photos" });
  await expect(choosePhotos).toBeFocused();
  await page.getByRole("button", { name: "Dismiss" }).press("Enter");
  await expect(page.locator("#skipped")).toBeHidden();
  await expect(choosePhotos).toBeFocused();
});

test("zoom and arrow keys do nothing before there are photos", async ({ page }) => {
  for (const key of ["-", "-", "-", "ArrowRight"]) await page.keyboard.press(key);
  await choose(page, await solidPhotos(page, Array(4).fill([400, 400])));
  await importFinished(page, "4 photos");
  await expectPhotoColors(page, colors.slice(0, 4));
});

test("a folder that is still being read when starting over is not added", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await page.evaluate(() => {
    const slow = { name: "slow.jpg", isFile: true, file: (resolve: (file: File) => void) => Object.assign(window, { finishReading: () => resolve(new File([], "slow.jpg")) }) };
    const drop = new DragEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], items: [{ kind: "file", webkitGetAsEntry: () => slow }] } });
    document.body.dispatchEvent(drop);
  });
  await page.getByRole("button", { name: "Start over" }).click();
  await page.evaluate(() => (window as unknown as { finishReading(): void }).finishReading());
  await page.waitForTimeout(200);
  await expect(page.locator("#status")).toHaveText("All photos removed");
  await expect(page.locator("#skipped")).toBeHidden();
});

test("zooming keeps what is under the cursor in place, and 0 fits the canvas again", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([400, 400])));
  await importFinished(page, "4 photos");
  // Where the four photos meet, in two rows of two.
  const { x, y, width, height } = await wholeCanvas(page);
  const meeting = { x: x + width / 2, y: y + height / 2 };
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
  await expectColors(page, around(60));

  await page.keyboard.press("0");
  await expect.poll(() => zoomLevel(page)).toBe(levelBefore);
  await expectPhotoColors(page, colors.slice(0, 4));
});

test("dragging beside the photos or with the middle button pans, and resizing the window only refits an untouched view", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[400, 400]]));
  await importFinished(page, "1 photo");
  const fitted = await zoomLevel(page);
  await page.setViewportSize({ width: 1000, height: 500 });
  await expect.poll(() => zoomLevel(page)).toBeLessThan(fitted);
  const small = await zoomLevel(page);

  const { x, y, width, height } = await wholeCanvas(page);
  const middle = { x: x + width / 2, y: y + height / 2 };
  await drag(page, middle, { x: middle.x + 60, y: middle.y + 40 }, "middle");
  await drag(page, { x: 20, y: 440 }, { x: 80, y: 440 });
  const moved = { x: middle.x + 120, y: middle.y + 40 };
  const corner = { x: x + 4, y: y + 4 };
  await expectColors(page, [[corner, "#161617"], [{ x: corner.x + 120, y: corner.y + 40 }, "#ffffff"], [moved, colors[0]!]]);

  await page.setViewportSize({ width: 1200, height: 800 });
  await expectColors(page, [[corner, "#161617"], [moved, colors[0]!]]);
  expect(await zoomLevel(page)).toBe(small);
});

test("two fingers pinch to zoom", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[400, 400]]));
  await importFinished(page, "1 photo");
  const before = await zoomLevel(page);
  const { x, y, width, height } = await wholeCanvas(page);
  const middle = { x: x + width / 2, y: y + height / 2 };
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
  await page.getByRole("slider", { name: "Space around the edge" }).press("Home");
  const stage = (await page.locator("#stage").boundingBox())!;
  const top = stage.y + 20;
  await page.mouse.move(200, 200);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(-400, -400);
  await expectColors(page, [[{ x: stage.width - 20, y: stage.y + stage.height - 100 }, colors[0]!]]);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(400, 400);
  await expectColors(page, [[{ x: 20, y: top }, colors[0]!]]);

  // A smaller window must not lose it either.
  for (let i = 0; i < 30; i++) await page.mouse.wheel(-400, -400);
  await page.setViewportSize({ width: 900, height: 500 });
  await expectColors(page, [[{ x: 900 - 321 - 20, y: 500 - 90 }, colors[0]!]]);
});

for (const size of [{ width: 1440, height: 900 }, { width: 1024, height: 700 }, { width: 900, height: 600 }, { width: 390, height: 844 }, { width: 844, height: 390 }])
  test(`nothing covers the fitted collage at ${size.width} by ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    const [photo] = await solidPhotos(page, [[60, 60]]);
    const files = Array.from({ length: 40 }, (_, i) => ({ ...photo!, name: `${i}.jpg` }));
    await choose(page, [...files, { ...photo!, name: `${"long name ".repeat(30)}.jpg`, buffer: Buffer.from("no") }]);
    await importFinished(page, "40 photos");
    await page.getByRole("slider", { name: "Space around the edge" }).press("Home");
    for (const name of ["Square", "Photo 3:2", "Story 9:16"]) {
      await page.locator("#size").locator("xpath=ancestor::details").evaluate((section: HTMLDetailsElement) => (section.open = true));
      await page.getByRole("radio", { name }).click();
      for (const box of ["skipped", "import-progress", "photo-toolbar", "removed"]) {
        // Two boxes are never shown together, so each is checked on its own.
        await page.evaluate((shown) => {
          for (const element of document.querySelectorAll<HTMLElement>(".message")) element.hidden = element.id !== shown;
        }, box);
        const canvas = await wholeCanvas(page, { size: name });
        const stage = (await page.locator("#stage").boundingBox())!;
        expect(canvas.x).toBeGreaterThanOrEqual(stage.x);
        const covered = (await Promise.all(["#zoom", ".message:not([hidden])"].map((selector) => page.locator(selector).boundingBox())))
          .filter((shape) => shape !== null)
          .filter((shape) => shape.y < canvas.y + canvas.height && shape.x < canvas.x + canvas.width && shape.x + shape.width > canvas.x);
        expect(covered, `${name}, ${box}`).toEqual([]);
        const [zoom, message] = await Promise.all(["#zoom", ".message:not([hidden])"].map((selector) => page.locator(selector).boundingBox({ timeout: 500 }).catch(() => null)));
        if (zoom && message) expect(message.x + message.width).toBeLessThanOrEqual(zoom.x);
      }
      const corners = await wholeCanvas(page, { size: name });
      await expectColors(page, [1, 3].flatMap((i) => [1, 3].map((j) => [
        { x: corners.x + (i === 1 ? 4 : corners.width - 4), y: corners.y + (j === 1 ? 4 : corners.height - 4) }, colors[0]!,
      ] as const)));
    }
  });

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("swiping up over the settings scrolls them and changes nothing, but sideways drags and taps move sliders", async ({ page }) => {
    await choose(page, await solidPhotos(page, colors.map(() => [200, 200])));
    await importFinished(page, "12 photos");
    const settings = page.getByRole("complementary");
    const values = () => page.locator("ui-slider, ui-color-picker").evaluateAll((controls) => controls.map((control) => `${control.id} ${(control as HTMLElement & { value: unknown }).value}`));
    const openSection = (title: string) => settings.locator("summary", { hasText: title }).first().click();
    const before = await values();
    const session = await page.context().newCDPSession(page);
    const swipe = async (from: Point, dx: number, dy: number) => {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      for (let i = 1; i <= 8; i++)
        await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + (dx * i) / 8, y: from.y + (dy * i) / 8 }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    // A swipe keeps the settings rolling for a moment, and a touch in that time only stops them.
    const scrollTo = async (control: Locator) => {
      let last = -1;
      await expect(async () => {
        await control.evaluate((element) => element.scrollIntoView({ block: "center" }));
        await page.waitForTimeout(150);
        const now = await settings.evaluate((element) => element.scrollTop);
        const isStill = now === last;
        last = now;
        expect(isStill).toBe(true);
      }).toPass();
    };
    let checked = 0;
    for (const section of ["Background", "Layout"]) {
      await openSection(section);
      if (section === "Background") await openSection("Your own color");
      for (const control of await settings.locator("ui-slider-control, ui-color-picker-slider, ui-color-picker-area").all()) {
        if (!(await control.isVisible())) continue;
        await scrollTo(control);
        const box = (await control.boundingBox())!;
        const scrolled = () => settings.evaluate((element) => element.scrollTop);
        const start = await scrolled();
        // The last one is near the end, where only down is left to scroll.
        const up = await settings.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop > 60);
        await swipe({ x: box.x + box.width * 0.8, y: box.y + box.height / 2 }, 6, up ? -120 : 120);
        await expect.poll(async () => Math.abs((await scrolled()) - start)).toBeGreaterThan(40);
        expect(await values()).toEqual(before);
        checked++;
      }
    }
    expect(checked).toBe(5);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Add 12 photos");

    const gap = page.locator("#gap ui-slider-control");
    await scrollTo(gap);
    const { x, y, width, height } = (await gap.boundingBox())!;
    const gapText = page.locator("#gap ui-slider-value");
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await expect(gapText).toHaveText("25");
    await swipe({ x: x + width / 2, y: y + height / 2 }, width / 4, 10);
    await expect(gapText).toHaveText(/^3[78]$/);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(gapText).toHaveText("25");
  });

  test("a finger pans at once, and picks up a photo when it rests first", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
    await importFinished(page, "4 photos");
    const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) => session.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
    await touch("touchStart", first);
    await page.waitForTimeout(450);
    await touch("touchMove", second);
    await expect(page.locator("#swap-target-ring")).toBeVisible();
    await touch("touchEnd");
    await expectPhotoColors(page, [colors[1]!, colors[0]!, colors[2]!, colors[3]!]);
    await page.getByRole("button", { name: "Done" }).click();

    await touch("touchStart", first);
    await touch("touchMove", { x: first.x + 60, y: first.y });
    await touch("touchEnd");
    await expectColors(page, [[{ x: first.x + 60, y: first.y }, colors[1]!]]);
    await expect(page.locator("#photo-toolbar")).toBeHidden();
    await page.touchscreen.tap(first.x + 60, first.y);
    await expect(page.locator("#photo-toolbar")).toBeVisible();
  });
});

test("starting over during an import cancels it", async ({ page }) => {
  const [photo] = await generatePhotos(page, [{ name: "big.jpg", width: 3000, height: 2000, color: colors[0]! }]);
  await choose(page, Array.from({ length: 150 }, (_, i) => ({ ...photo!, name: `${i}.jpg` })));
  const progress = page.getByText(/^\d+ of 150$/);
  await expect(progress).toBeVisible();
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByRole("heading", { name: "Drop your photos here" })).toBeVisible();
  await expect(page.locator("#import-progress")).toBeHidden();

  await choose(page, await generatePhotos(page, [{ name: "after.jpg", width: 300, height: 300, color: colors[2]! }]));
  await importFinished(page, "1 photo");
  await page.waitForTimeout(500); // Long enough for a photo that was being decoded to finish.
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expectPhotoColors(page, [colors[2]!]);

  // Undo brings the cancelled import back, and it carries on by itself.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#photo-count")).toHaveText("150 photos");
  await expect(page.locator("#import-count")).toHaveText(/^\d+ of \d+$/); // Fewer than 150: the first ones were done.
});

test("photos added during an import go after the earlier ones", async ({ page }) => {
  const sizes = colors.map((_, i) => (i < 6 ? [4000, 3000] : [200, 200]));
  const files = await solidPhotos(page, sizes);
  await choose(page, files.slice(0, 6));
  await choose(page, files.slice(6));
  await importFinished(page, "12 photos");
  await expectPhotoColors(page, colors, {}, sizes);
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

  await page.getByRole("radio", { name: "Grid" }).click();
  const columns = page.getByRole("slider", { name: "Columns" });
  await columns.press("ArrowRight");
  await expectPhotoColors(page, colors.slice(0, 4), { layout: { kind: "grid", columns: 1 } });
  await columns.press("Home");
  await page.getByRole("slider", { name: "Space around the edge" }).press("End");
  await openSection(page, "Size");
  await page.getByRole("radio", { name: "Wide 16:9" }).click();
  await openSection(page, "Background");
  await page.getByRole("option", { name: "Brick" }).click();
  await expect(page.locator("#background-summary")).toHaveText("Brick");
  const wide = { layout: { kind: "grid", columns: "auto" }, size: "Wide 16:9", margin: 140 } as const;
  await expectPhotoColors(page, colors.slice(0, 4), wide);
  const corner = await wholeCanvas(page, wide);
  await expectColors(page, [[{ x: corner.x + 10, y: corner.y + 10 }, "#b9472f"]]);

  const [first, second] = (await photoMiddles(page, 4, wide)) as [Point, Point];
  const between = { x: (first.x + second.x) / 2, y: first.y };
  await expectColors(page, [[between, "#b9472f"]]);
  await openSection(page, "Layout");
  await page.getByRole("slider", { name: "Space between photos" }).press("Home");
  await expect(expectColors(page, [[between, "#b9472f"]])).rejects.toThrow();
  await page.keyboard.press("Control+z");

  await openSection(page, "Photo style");
  await page.getByRole("slider", { name: "Rounded corners" }).press("End");
  await expect(page.locator("#photo-style-summary")).toHaveText("Corners 80");
  const middle = (await photoMiddles(page, 4, wide))[0]!;
  const placements = placePhotos(Array.from({ length: 4 }, (_, i) => ({ id: `${i}`, width: 1, height: 1 })), collageFrom({ ...startingChoices, ...wide }, 4));
  await expectColors(page, [[{ x: corner.x + placements[0]! * corner.scale + 4, y: corner.y + placements[1]! * corner.scale + 4 }, "#b9472f"], [middle, colors[0]!]]);
  expect(await page.evaluate(() => performance.getEntriesByName("import-started").length)).toBe(0);
});

test("one settings section is open at a time", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await openSection(page, "Size");
  await expect(page.locator("aside > details[open]")).toHaveCount(1);
  await expect(page.getByRole("slider", { name: "Space between photos" })).toBeHidden();
});

test("the rows and columns sliders show the number drawn", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(11).fill([200, 200])));
  await importFinished(page, "11 photos");
  await expect(page.locator("#count ui-slider-value")).toHaveText(/^Auto \(\d\)$/);
  await page.getByRole("radio", { name: "Grid" }).click();
  const columns = page.getByRole("slider", { name: "Columns" });
  await columns.press("End");
  await expect(page.locator("#count ui-slider-value")).toHaveText("5");
  await expectPhotoColors(page, colors.slice(0, 11), { layout: { kind: "grid", columns: 5 } });
  await page.getByRole("radio", { name: "Mosaic" }).click();
  await expect(columns).toBeHidden();
});

test("one photo has no rows to choose", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await expect(page.getByRole("slider", { name: "Rows" })).toBeDisabled();
});

test("a slider drag is one undo step, and Escape takes it back", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const undo = page.getByRole("button", { name: "Undo" });
  const redo = page.getByRole("button", { name: "Redo" });
  const gap = page.locator("#gap ui-slider-value");
  const { x, y, width, height } = (await page.locator("#gap ui-slider-control").boundingBox())!;
  const at = (part: number): Point => ({ x: x + width * part, y: y + height / 2 });

  await drag(page, at(0.3), at(0.8));
  await expect(gap).toHaveText(/^4\d$/);
  const dragged = await gap.textContent();
  await expect(undo).toHaveAttribute("title", "Undo: Space between photos");
  await undo.click();
  await expect(gap).toHaveText("14");
  await expect(undo).toHaveAttribute("title", "Undo: Add 4 photos");
  await redo.click();
  await expect(gap).toHaveText(dragged!);
  await page.keyboard.press("Control+z");
  await expect(gap).toHaveText("14");
  await page.keyboard.press("Control+Shift+z");
  await expect(gap).toHaveText(dragged!);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+y");
  await expect(gap).toHaveText(dragged!);

  await page.mouse.move(at(0.8).x, at(0.8).y);
  await page.mouse.down();
  await page.mouse.move(at(0.2).x, at(0.2).y, { steps: 5 });
  await expect(gap).toHaveText(/^(8|9|10)$/);
  await page.keyboard.press("Escape");
  await expect(gap).toHaveText(dragged!);
  await page.mouse.move(at(0.5).x, at(0.5).y, { steps: 5 });
  await expect(gap).toHaveText(dragged!);
  await page.mouse.up();
  await expect(gap).toHaveText(dragged!);
  await undo.click();
  await expect(gap).toHaveText("14");
});

test("photos that arrive during a slider drag don't split it", async ({ page }) => {
  await choose(page, await solidPhotos(page, colors.map(() => [4000, 3000])));
  const { x, y, width, height } = (await page.locator("#gap ui-slider-control").boundingBox())!;
  await page.mouse.move(x + width * 0.3, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.5, y + height / 2, { steps: 3 });
  await importFinished(page, "12 photos");
  await page.mouse.move(x + width * 0.8, y + height / 2, { steps: 3 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#gap ui-slider-value")).toHaveText("14");
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Add 12 photos");
});

test("starting over can be undone", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.getByText("All photos removed").first()).toBeVisible();
  await page.locator("#undo-removal").click();
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  await expectPhotoColors(page, colors.slice(0, 4));
  await expect(page.locator("#removed")).toBeHidden();
});

test("photos swap by dragging, with the toolbar and with the keyboard, unless one is locked", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [red, green, blue, yellow] = colors as [string, string, string, string];
  const [first, second, third] = (await photoMiddles(page, 4)) as [Point, Point, Point];

  // From just beside the photo, where a press still counts.
  const { x, y, scale } = await wholeCanvas(page);
  const edge = { x: x + (startingChoices.margin * 2400 * scale) / 1000 - 1, y: y + (startingChoices.margin * 2400 * scale) / 1000 + 20 };
  await drag(page, edge, third);
  await expectPhotoColors(page, [blue, green, red, yellow]);
  await expect(page.locator("#status")).toHaveText("Swapped");

  await page.mouse.click(first.x, first.y);
  await page.getByRole("button", { name: "Swap" }).click();
  await expect(page.getByRole("button", { name: "Now pick another" })).toBeVisible();
  await page.mouse.click(second.x, second.y);
  await expectPhotoColors(page, [green, blue, red, yellow]);
  await page.keyboard.press("Escape");

  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#status")).toHaveText("Photo 1 of 4: photo 1.jpg");
  await page.getByRole("button", { name: "Swap" }).press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expectPhotoColors(page, [blue, green, red, yellow]);

  await page.getByRole("button", { name: "Lock place" }).click();
  await expect(page.getByRole("button", { name: "Swap" })).toBeDisabled();
  await page.getByRole("button", { name: "Done" }).click();
  await drag(page, first, second);
  await expectPhotoColors(page, [blue, green, red, yellow]);
  await page.keyboard.press("0");
  // The lock and the three swaps. The refused swap left no step.
  for (let i = 0; i < 4; i++) await page.keyboard.press("Control+z");
  await expectPhotoColors(page, [red, green, blue, yellow]);
});

test("Escape puts a carried photo back", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(second.x, second.y, { steps: 4 });
  await expect(page.locator("#swap-target-ring")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator("#swap-target-ring")).toBeHidden();
  await expectPhotoColors(page, colors.slice(0, 4));
});

test("a removed photo comes back with undo", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [, second] = (await photoMiddles(page, 4)) as [Point, Point];
  await page.mouse.click(second.x, second.y);
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expectPhotoColors(page, [colors[0]!, colors[2]!, colors[3]!]);
  await page.keyboard.press("Control+z");
  await expectPhotoColors(page, colors.slice(0, 4));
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

test("a photo shown large is drawn from the original's own pixels", async ({ page }) => {
  await page.goto("/?stats");
  // A panorama too: only its middle is shown, so its thumbnail holds few of the pixels needed.
  for (const [width, height] of [[2400, 1600], [4000, 1000]] as const) {
    await choose(page, await generatePhotos(page, [{ name: "halves.jpg", width, height, color: "#2050d0", topColor: "#ffffff" }]));
    await importFinished(page, "1 photo");
    const { x, y, width: canvasWidth, height: canvasHeight } = await wholeCanvas(page);
    const middle = { x: x + canvasWidth / 2, y: y + canvasHeight / 2 };
    // From the thumbnail, these two would be a mix of both colors.
    await expectColors(page, [[{ x: middle.x, y: middle.y - 2 }, "#ffffff"], [{ x: middle.x, y: middle.y + 2 }, "#2050d0"]]);
    expect(await sharperCopyCount(page)).toBe(1);
    await page.getByRole("button", { name: "Start over" }).click();
    await expect.poll(() => sharperCopyCount(page)).toBe(0);
  }
});

test("photos don't get sharper during a drag, and do after it", async ({ page }) => {
  await page.goto("/?stats");
  await choose(page, await solidPhotos(page, Array(4).fill([1200, 1200])));
  const { x, y, width, height } = (await page.locator("#gap ui-slider-control").boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await importFinished(page, "4 photos");
  await page.waitForTimeout(600);
  expect(await sharperCopyCount(page)).toBe(0);
  await page.mouse.up();
  await expect.poll(() => sharperCopyCount(page)).toBe(4);
});

test("a photo whose file is gone keeps its small picture", async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const [photo] = await solidPhotos(page, [[1200, 1200]]);
    const path = join(folder, "gone.jpg");
    await writeFile(path, photo!.buffer);
    const { x, y } = (await page.locator("#stage").boundingBox())!;
    await page.locator("#choose-photos").setInputFiles(path);
    await page.mouse.move(x + 100, y + 100);
    await page.mouse.down(); // Holds the sharper copy back until the file is gone.
    await importFinished(page, "1 photo");
    await rm(path);
    await page.mouse.up();
    await page.waitForFunction(() => performance.getEntriesByName("photos-sharp").length > 0 || null);
    await expectPhotoColors(page, [colors[0]!]);
  } finally {
    await rm(folder, { recursive: true });
  }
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

async function openSection(page: Page, title: string): Promise<void> {
  await page.locator("aside > details > summary", { hasText: title }).click();
}

async function drag(page: Page, from: Point, to: Point, button: "left" | "middle" = "left"): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up({ button });
}

async function importFinished(page: Page, count: string): Promise<void> {
  await expect(page.locator("#photo-count")).toHaveText(count);
  await expect(page.locator("#status")).toContainText("Added");
}

async function sharperCopyCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { rendererStats(): { sharperCopyCount: number } }).rendererStats().sharperCopyCount);
}

async function zoomLevel(page: Page): Promise<number> {
  return parseInt((await page.locator("#zoom-level").textContent())!);
}

/** Where the whole fitted canvas is on the page: above the space kept free for messages. */
async function wholeCanvas(page: Page, choices: Partial<CollageChoices> = {}) {
  const stage = (await page.locator("#stage").boundingBox())!;
  const [side, below] = stage.width < 600 ? [16, 72] : [28, 88];
  const { canvas } = collageFrom({ ...startingChoices, ...choices }, 1);
  const { scale, offsetX, offsetY } = fitView(canvas, { width: stage.width - side * 2, height: stage.height - side - below }, 0);
  return { x: stage.x + side + offsetX, y: stage.y + side + offsetY, width: canvas.width * scale, height: canvas.height * scale, scale };
}

/** Where the middle of each photo is on the page. */
async function photoMiddles(page: Page, count: number, choices: Partial<CollageChoices> = {}, sizes: readonly (readonly number[])[] = []): Promise<Point[]> {
  const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: sizes[i]?.[0] ?? 1, height: sizes[i]?.[1] ?? 1 }));
  const placements = placePhotos(photos, collageFrom({ ...startingChoices, ...choices }, count));
  const { x, y, scale } = await wholeCanvas(page, choices);
  return photos.map((_, i) => ({
    x: x + (placements[i * 4]! + placements[i * 4 + 2]! / 2) * scale,
    y: y + (placements[i * 4 + 1]! + placements[i * 4 + 3]! / 2) * scale,
  }));
}

/** Expects the fitted canvas to show photos of these colors, in this order. Photos are square unless `sizes` says otherwise. */
async function expectPhotoColors(page: Page, expected: readonly string[], choices: Partial<CollageChoices> = {}, sizes: readonly (readonly number[])[] = []): Promise<void> {
  const middles = await photoMiddles(page, expected.length, choices, sizes);
  await expectColors(page, expected.map((color, i) => [middles[i]!, color]));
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
