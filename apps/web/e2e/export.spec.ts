import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { fitView, photoInTile, placePhotos } from "@quilto/engine";
import type { Collage } from "@quilto/engine";
import { solid } from "../src/background-choices.ts";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { withFrame } from "../src/photo-style-choices.ts";
import { adjusting } from "./adjusting.ts";
import { beforeWorker } from "./before-worker.ts";
import { openRow } from "./export-rows.ts";
import { holdFaceFinder } from "./face-finder.ts";
import { openAllFonts } from "./fonts.ts";
import { openFrames } from "./frames.ts";
import { generatePhotos, taken } from "./generated-photos.ts";
import { inPhotoSize } from "./photo-size.ts";
import type { PhotoFile, PhotoSpec } from "./generated-photos.ts";
import { dropLateAnswers } from "./late-answers.ts";
import { removeAllPhotos } from "./removing-photos.ts";
import { resizeWindow } from "./window-size.ts";
import { moveView } from "./moving-view.ts";
import { kept } from "./kept.ts";
import { openMore } from "./more-for-photo.ts";
import { showGroupOf } from "./preset-group.ts";
import { openPagesSection, switchTo } from "./spread-pages.ts";

const photos: readonly PhotoSpec[] = [
  { name: "a.jpg", width: 1600, height: 1200, topColor: "#d02020", color: "#2050d0" },
  { name: "b.jpg", width: 600, height: 800, topColor: "#20a040", color: "#d0a020" },
  // Stored on its side: turned upright, the stored top is on the right.
  { name: "turned.jpg", width: 800, height: 600, topColor: "#8020c0", color: "#20b0b0", orientation: 6 },
  { name: "d.jpg", width: 900, height: 900, color: "#e06090" },
];
/** Upright. */
const sizes = photos.map(({ width, height, orientation }) => (orientation === 6 ? { width: height, height: width } : { width, height }));

/** Once the filters are open, Firefox on GitHub's Macs, which draws without a graphics card, answers no click for more than two minutes. The other browsers do these tests. */
const MINUTES_FOR_FILTERS = "Without a graphics card, Firefox takes minutes for the filters (#1334)";
let pageErrors: Error[];
/** Firefox draws without a graphics card on GitHub's Macs, so a collage takes it many seconds. */
let mostWait: number;
/** There, the previews of the presets take longer than all else together, after each change again. A row that isn't in sight doesn't draw them. */
let hasPreviews: boolean;
test.beforeEach(async ({ page, browserName }) => {
  mostWait = browserName === "firefox" ? 120_000 : 20_000;
  hasPreviews = true;
  if (browserName === "firefox") page.setDefaultTimeout(mostWait); // It can stand still for a minute while the filters are drawn.
  if (browserName === "firefox") test.slow();
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(dropLateAnswers);
// Firefox and WebKit tell the page's errors of its workers, too.
test.afterEach(() => expect(pageErrors.filter(({ message }) => !message.includes("on purpose"))).toEqual([]));

for (const [type, scaleName, scale] of [["PNG", "Full quality", 1], ["JPEG", "Quick share", 1080 / 1600], ["JPEG", "Large print", 2]] as const)
  test(`the saved ${type} in ${scaleName} is the collage, drawn from the original photos`, async ({ page }) => {
    await choose(page, await generatePhotos(page, photos));
    await setAdjusted(page, "Corners", "ArrowRight", 30);
    const collage = collageFrom({ ...startingChoices, corners: 30 }, photos.length);
    const saved = await openSaved(page, await exportPicture(page, type, scaleName));
    expect([saved.width, saved.height, saved.dpi]).toEqual([2400 * scale, 1600 * scale, 300]);
    expect(saved.hasColorProfile).toBe(true);

    const cells = cellsOf(collage).map((cell) => cell.map((length) => length * scale) as [number, number, number, number]);
    const expected: [number, number, string][] = [[2, 2, "#ffffff"], [saved.width - 2, saved.height - 2, "#ffffff"]];
    cells.forEach(([x, y, width, height], i) => {
      const { topColor, color, orientation } = photos[i]!;
      expected.push([x + 2 * scale, y + 2 * scale, "#ffffff"]); // Outside the rounded corner.
      const upright = sizes[i]!;
      // Where the colors meet. A third of the height that doesn't fit is cut off at the top, but at most 8% of the photo.
      const lostHeight = Math.max(0, upright.height - (upright.width * height) / width);
      const middle = y + ((upright.height / 2 - Math.min(lostHeight / 3, upright.height * 0.08)) / (upright.height - lostHeight)) * height;
      if (orientation === 6) expected.push([x + width * 0.45, y + height / 2, color], [x + width * 0.55, y + height / 2, topColor!]);
      // A thumbnail would blur them over many of the file's pixels.
      else expected.push([x + width / 2, middle - 5, topColor ?? color], [x + width / 2, middle + 5, color]);
    });
    expect(await saved.wrongColors(expected)).toEqual([]);
    await expect(page.locator("#saving-result")).toHaveText(/Your picture is now in Downloads/);
    await expect(page.locator("#saving")).toBeHidden();
  });

// A pattern has many more edges.
test("a collage saved with a preset is what is on screen", async ({ page }) => {
  test.setTimeout(6 * mostWait); // Five pictures.
  await withoutPreviews(page);
  await choose(page, await generatePhotos(page, photos));
  for (const [name, edges] of [["Daydream", 0.001], ["Picnic", 0.008], ["Snapshots", 0.005], ["Centerpiece", 0.001], ["Backdrop", 0.002]] as const)
    await test.step(name, async () => {
      await showGroupOf(page, name);
      await page.locator("#preset-strip").getByRole("radio", { name }).click();
      await expect(page.locator("#preset-name")).toHaveText(name);
      await expectSavedAsShown(page, edges);
    });
});

test("a collage saved with a frame, a shadow, other colors and a photo with its own is what is on screen", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", MINUTES_FOR_FILTERS);
  test.setTimeout(6 * mostWait);
  await withoutPreviews(page);
  await choose(page, await generatePhotos(page, photos));
  await previewsDrawn(page); // The page can stand still until then (#409).
  await setAdjusted(page, "Shadow", "End", 1);
  await openFrames(page, "Each photo");
  await page.locator("#frame").getByRole("radio", { name: "Paper" }).click();
  await page.locator("aside > details > summary", { hasText: "Filters and effects" }).click();
  await page.locator("#filter-groups").getByRole("radio", { name: "Film" }).click({ timeout: mostWait });
  await page.locator("#photo-looks").getByRole("radio", { name: "Album" }).click({ timeout: mostWait });
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Colors", exact: true }).click({ timeout: mostWait });
  await page.locator("#filter-groups").getByRole("radio", { name: "Black and white" }).click({ timeout: mostWait });
  await page.locator("#photo-looks").getByRole("radio", { name: "Black and white" }).click({ timeout: mostWait });
  await page.locator("[data-photo=done]").click({ timeout: mostWait });
  await expectSavedAsShown(page, 0.002);
});

test("effects are in the saved picture as on the screen", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", MINUTES_FOR_FILTERS);
  test.setTimeout(6 * mostWait);
  await withoutPreviews(page);
  await choose(page, await generatePhotos(page, photos));
  await previewsDrawn(page); // The page can stand still until then (#409).
  await page.locator("aside > details > summary", { hasText: "Filters and effects" }).click();
  for (const name of ["Glow", "Soft lights", "Old paper"]) await test.step(name, async () => {
    await page.locator("#photo-effects").getByRole("radio", { name }).click({ timeout: mostWait });
    await expectSavedAsShown(page, 0.01);
  });
});

test("each new frame is in the saved picture as on the screen", async ({ page }) => {
  test.setTimeout(6 * mostWait);
  await withoutPreviews(page);
  await choose(page, await generatePhotos(page, photos));
  await previewsDrawn(page); // The page can stand still until then (#409).
  await openFrames(page, "Each photo");
  for (const name of ["Double", "Framed", "Film", "Stamp", "Tape", "Magnet", "Torn"]) await test.step(name, async () => {
    await page.locator("#frame").getByRole("radio", { name, exact: true }).click({ timeout: mostWait });
    await expect(page.locator("#photo-style-summary")).toContainText(new RegExp(name, "i"));
    await expectSavedAsShown(page, 0.01);
  });
});

for (const [form, count, frame, words] of [["Heart", 12, "Double"], ["Number or letters", 130, "None"], ["Number or letters", 40, "Border", "শ্রী♥"]] as const)
  test(`${count} photos that form a ${words ?? form.toLowerCase()} are cut in the saved picture as on the screen`, async ({ page }) => {
    test.setTimeout(120_000);
    const some = await generatePhotos(page, Array.from({ length: 12 }, (_, i) => ({ name: "", width: [600, 400, 500][i % 3]!, height: [400, 600, 400][i % 3]!, color: `hsl(${i * 30} 60% 40%)`, topColor: `hsl(${i * 30 + 60} 70% 30%)` })));
    // What is behind a picture's end makes each file another one.
    await choose(page, Array.from({ length: count }, (_, i) => ({ ...some[i % some.length]!, name: `${i}.jpg`, buffer: Buffer.concat([some[i % some.length]!.buffer, Buffer.from(`${i}`)]) })));
    await previewsDrawn(page); // The page can stand still until then (#409).
    const shape = page.getByRole("radio", { name: "Shape", exact: true });
    if (!(await shape.isVisible())) await page.locator("aside > details > summary", { hasText: "Layout" }).click();
    await shape.click({ timeout: 20_000 });
    await page.locator("#shape-form").getByRole("radio", { name: form }).click({ timeout: 20_000 });
    if (words) {
      await page.getByLabel("Your number or letters").fill(words);
      await expect(page.locator("#change-letters")).toContainText(words, { timeout: 20_000 });
    }
    await openFrames(page, "Each photo");
    await page.locator("#frame").getByRole("radio", { name: frame, exact: true }).click({ timeout: 20_000 });
    await expectSavedAsShown(page, 0.01); // The edges between so many photos. In rows they are more.
  });

test("previews show turned photos in paper frames, a large photo in the middle and shadows on a blurred photo as the collage does, with a cropped one", async ({ page }) => {
  test.setTimeout(6 * mostWait); // All previews are drawn first.
  await choose(page, await generatePhotos(page, photos));
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Crop" }).click();
  await page.keyboard.press("ArrowDown");
  for (let i = 0; i < 6; i++) await page.keyboard.press("+");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
  for (const name of ["Snapshots", "Centerpiece", "Backdrop"])
    await test.step(name, async () => {
      await showGroupOf(page, name);
      await page.locator("#preset-strip").getByRole("radio", { name }).click();
      await expect(page.locator("#photo-toolbar")).toBeHidden();
      await drawn(page);
      const screen = (await page.locator("#collage").screenshot()).toString("base64");
      const stage = (await page.locator("#stage").boundingBox())!;
      const { scale, offsetX, offsetY } = fitView({ width: 2400, height: 1600 }, { width: stage.width - 56, height: stage.height - 28 - 88 }, 0);
      const preview = page.locator("#preset-strip").getByRole("radio", { name }).locator("canvas");
      const { share, below } = await preview.evaluate(async (preview: HTMLCanvasElement, { screen, x, y, collageWidth, collageHeight }) => {
        const { width, height } = preview;
        const shown = await createImageBitmap(await (await fetch(`data:image/png;base64,${screen}`)).blob());
        const context = new OffscreenCanvas(width, height).getContext("2d")!;
        context.imageSmoothingQuality = "high";
        context.drawImage(shown, x, y, collageWidth, collageHeight, 0, 0, width, height);
        const [collage, small] = [context.getImageData(0, 0, width, height).data, preview.getContext("2d")!.getImageData(0, 0, width, height).data];
        let different = 0;
        for (let i = 0; i < collage.length; i += 4) if ([0, 1, 2].some((channel) => Math.abs(collage[i + channel]! - small[i + channel]!) > 60)) different++;
        // The strip below the photos, where Backdrop's shadow falls.
        let below = 0;
        const [top, bottom, left, right] = [height * 0.84, height * 0.9, width * 0.2, width * 0.8].map(Math.round) as [number, number, number, number];
        for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) below += (collage[(y * width + x) * 4 + 2]! - small[(y * width + x) * 4 + 2]!) / ((bottom - top) * (right - left));
        return { share: different / (width * height), below };
      }, { screen, x: 28 + offsetX, y: 28 + offsetY, collageWidth: 2400 * scale, collageHeight: 1600 * scale });
      expect(share).toBeLessThan(0.02);
      if (name === "Backdrop") expect(Math.abs(below)).toBeLessThan(10); // Without the shadow it is 14.
    });
});

/** How red the collage is left of its middle. */
async function redOnScreen(page: Page): Promise<number> {
  const png = await page.locator("#collage").screenshot();
  return page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(bitmap.width / 4, bitmap.height / 2, 1, 1).data[0]!;
  }, png.toString("base64"));
}

test("a saved picture shows the faces that the screen shows", async ({ page }) => {
  const [topColor, color] = ["#d02020", "#2050d0"];
  await choose(page, await generatePhotos(page, [{ name: "low face.jpg", width: 1200, height: 3000, topColor, color, face: [0.5, 0.8, 0.14] }]));
  await expect(page.locator("#status")).toContainText("Added");
  await inPhotoSize(page);
  await page.getByRole("radio", { name: "Grid" }).click();
  await expect.poll(() => redOnScreen(page), { timeout: 15_000 }).toBeLessThan(60); // The bottom color has little red.
  const saved = await openSaved(page, await exportPicture(page, "PNG", "Full quality"));
  const margin = 0.056 * saved.width;
  expect(await saved.wrongColors([[margin + 20, margin + 20, color], [margin + 20, saved.height - margin - 20, color]])).toEqual([]);
});

test("a photo in a paper frame shows its face, on the screen and saved", async ({ page }) => {
  test.slow();
  const [topColor, color] = ["#d02020", "#2050d0"];
  await choose(page, await generatePhotos(page, [{ name: "low face.jpg", width: 1200, height: 3000, topColor, color, face: [0.5, 0.8, 0.14] }]));
  await expect(page.locator("#status")).toContainText("Added");
  await inPhotoSize(page);
  await page.getByRole("radio", { name: "Grid" }).click();
  await openFrames(page, "Each photo");
  await page.locator("#frame").getByRole("radio", { name: "Paper" }).click();
  await expect.poll(() => redOnScreen(page), { timeout: 15_000 }).toBeLessThan(60); // The bottom color has little red.

  const choices: CollageChoices = { ...startingChoices, layout: { kind: "grid", columns: "auto" }, photoStyle: withFrame({}, "paper", solid("#ffffff")) };
  const collage = collageFrom(choices, 1);
  const tile = placePhotos([{ id: "a", width: 1200, height: 3000 }], collage);
  const [x, y, width, height] = photoInTile(tile, 0, collage.cornerRadius, collage.photoStyle!.frame, "rectangle");
  const saved = await openSaved(page, await exportPicture(page, "PNG", "Full quality"));
  expect(await saved.wrongColors([[x + 20, y + 20, color], [x + width - 20, y + 20, color], [x + 20, y + height - 20, color], [x + width - 20, y + height - 20, color]])).toEqual([]);
  expect(y + height).toBeLessThan(tile[1]! + tile[3]! - 20); // Below it is paper.
  await expectSavedAsShown(page);
});

test("a saved Freeform collage is what is on screen", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await setAdjusted(page, "Corners", "ArrowRight", 30);
  await page.getByRole("radio", { name: "Freeform" }).click();
  const canvas = page.locator("#collage");
  const ring = page.locator("#picked-ring");
  const drag = async (from: { x: number; y: number }, by: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 6 });
    await page.mouse.up();
  };
  const middle = async (locator: typeof ring) => {
    await expect(locator).toBeVisible(); // From the next frame on.
    const { x, y, width, height } = (await locator.boundingBox())!;
    return { x: x + width / 2, y: y + height / 2 };
  };
  // Picks the first photo, moves it over others, turns it and makes it larger, then brings it to the front.
  await canvas.focus();
  await page.keyboard.press("Enter");
  await expect(ring).toBeVisible();
  await drag(await middle(ring), { x: 120, y: 70 });
  await drag(await middle(page.locator("#picked-ring [data-handle=turn]")), { x: 90, y: 40 });
  await drag(await middle(page.locator("#picked-ring [data-handle=se]")), { x: 30, y: 50 });
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toHaveAttribute("title", "Undo: Resize photo");
  await page.getByRole("button", { name: "Bring to front" }).click();
  await expect(undo).not.toHaveAttribute("title", "Undo: Resize photo");
  await expect(page.getByRole("textbox", { name: "Angle in degrees" })).not.toHaveValue("0°");
  await page.keyboard.press("Escape");
  await expect(ring).toBeHidden();
  // Another part of the turned photo, seen closer.
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Crop" }).click();
  for (let i = 0; i < 6; i++) await page.keyboard.press("+");
  await drag(await middle(page.locator("#crop-frame")), { x: 40, y: -70 });
  await expect(undo).toHaveAttribute("title", "Undo: Crop photo");
  for (let i = 0; i < 2; i++) await page.keyboard.press("Escape");
  await expect(ring).toBeHidden();
  await expectSavedAsShown(page);
});

test("texts are saved as they are on screen", async ({ page, browserName }) => {
  test.slow();
  await choose(page, await generatePhotos(page, ["#d02020", "#20a040", "#2050d0", "#d0a020"].map((color, i) => ({ name: `${i}.jpg`, width: 900, height: 700, color }))));
  await page.locator("#text-section > summary").click();
  for (const [words, backing, font] of [["Mia is 7!", "Box", "Montserrat"], ["Kraków, 14 July, with everyone 🎉", "Shadow", "Caveat"], ["Ваш текст", "Outline", "Oswald"]] as const) {
    await page.locator("#add-text").click();
    await page.keyboard.type(words);
    await openAllFonts(page);
    await page.getByRole("radio", { name: font }).click();
    await page.locator("#text-backing").getByRole("radio", { name: backing }).click();
  }
  // The first one is at the top, and gets a second line there.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Mia is 7!" }).click();
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await page.locator("#text-words").fill("Mia is 7!\n24 December");
  await page.getByRole("slider", { name: "Text angle" }).focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Done", exact: true }).last().click();
  await expect(page.locator("#text-toolbar")).toBeHidden();
  // The edges of many small letters, which each browser draws a little differently. In Chromium, a text that is missing is more than that.
  await expectSavedAsShown(page, browserName === "chromium" ? 0.004 : 0.01);
});

test("a title is saved in its strip, and photos beside it as they are on screen", async ({ page }) => {
  await choose(page, await generatePhotos(page, ["#d02020", "#20a040", "#2050d0", "#d0a020"].map((color, i) => ({ name: `${i}.jpg`, width: 900, height: 700, color }))));
  await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  await page.keyboard.type("Mira & Jonas");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Done", exact: true }).last().click();
  await expect(page.locator("#text-toolbar")).toBeHidden();
  await expectSavedAsShown(page, 0.008);
});

test("a text whose font can't be loaded is saved as it is on screen, and that is said", async ({ page }) => {
  test.slow();
  await choose(page, await generatePhotos(page, [{ name: "a.jpg", width: 900, height: 700, color: "#305080" }]));
  await inPhotoSize(page);
  await page.route(/fonts?.*woff2|montserrat.*woff2/, (route) => route.abort());
  await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await page.keyboard.type("Summer 2026");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator("#text-ring")).toBeHidden();
  await expectSavedAsShown(page, 0.008);
  const result = page.locator("#saving-result-text");
  await expect(result).toContainText("the font of a text couldn’t be loaded");
  await page.unroute(/fonts?.*woff2|montserrat.*woff2/);
  // Following the advice works.
  await page.getByRole("button", { name: "Export" }).click();
  await expect.poll(() => page.evaluate(() => [...document.fonts].some(({ family, status }) => family.includes("montserrat") && status === "loaded"))).toBe(true);
  await page.keyboard.press("Escape");
  await expectSavedAsShown(page, 0.008);
  await expect(result).toHaveText("Your picture is now in Downloads");
});

// Every edge is slanted or round, so more pixels lie on one.
for (const layout of ["Honeycomb", "Circles"])
  test(`${layout} is saved as it is on screen, also with a crop and in Freeform`, async ({ page }) => {
    await choose(page, await generatePhotos(page, photos));
    await page.getByRole("radio", { name: layout }).click();
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Crop" }).click();
    for (let i = 0; i < 6; i++) await page.keyboard.press("+");
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowUp");
    for (let i = 0; i < 2; i++) await page.keyboard.press("Escape");
    await expectSavedAsShown(page, 0.002);
    await page.getByRole("radio", { name: "Freeform" }).click();
    await expectSavedAsShown(page, 0.002);
  });

test("Freeform is saved as it is on screen before anything is moved", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await page.getByRole("radio", { name: "Freeform" }).click();
  await expectSavedAsShown(page);
});

for (const layout of ["Grid", "Freeform", "Scatter"]) {
  test(`saved backgrounds are what is on screen in ${layout}`, async ({ page }) => {
    test.setTimeout(12 * mostWait); // Eight pictures.
    await withoutPreviews(page);
    await choose(page, await generatePhotos(page, photos));
    await page.getByRole("radio", { name: layout, exact: true }).click();
    await expect(page.locator("#layout-summary")).toContainText(layout);
    await page.locator("aside > details > summary", { hasText: "Background" }).click();
    const tab = (name: string) => page.getByRole("radio", { name, exact: true }).click();
    const summary = page.locator("#background-summary");
    const saveAs = async (name: string, edges?: number) => {
      await expect(summary).toHaveText(name);
      await expectSavedAsShown(page, edges);
    };

    await page.getByRole("option", { name: "Ink" }).click();
    await saveAs("Ink");
    for (const [kind, name] of [["Gradient", "Lagoon"], ["Glow", "Ribbon"], ["Pattern", "Picnic"]] as const) {
      await tab(kind);
      await page.locator("#background-choices").getByRole("radio", { name, exact: true }).check();
      await saveAs(name);
    }
    await tab("Photo colors");
    await page.locator("#background-choices input").first().check();
    await expect(summary).not.toHaveText("Picnic");
    await expectSavedAsShown(page);
    await tab("Your photo");
    await page.locator("#background-choices").getByRole("radio", { name: "a.jpg", exact: true }).check();
    await saveAs("Your photo, blurred");
    await tab("Other image");
    const [image] = await generatePhotos(page, [{ name: "wide.jpg", width: 3000, height: 1200, color: "#20a040", topColor: "#f0e020" }]);
    await page.locator("#background-file").setInputFiles(image!);
    await expect(summary).toHaveText("Other image");
    await page.getByRole("radio", { name: "Whole image" }).click();
    await saveAs("Other image");
    await page.locator("#pattern-on-top > summary").click();
    for (const [group, name] of [["Drawn", "Graffiti"], ["Nature", "Leaves"], ["Fabric", "Paisley"]] as const) {
      await page.locator("#pattern-group").getByRole("radio", { name: group }).click();
      await page.locator("#patterns-on-top label", { hasText: new RegExp(`^${name}`) }).click({ timeout: mostWait }); // While all of them are drawn for the first time.
      await expect(page.locator("#pattern-on-top-controls")).toBeVisible();
      await expect.poll(() => colorsAtTop(page), { timeout: 1.5 * mostWait }).toBeGreaterThan(20); // It has been built.
      await saveAs(`Other image, ${name.toLowerCase()}`, name === "Graffiti" ? 0.015 : undefined); // The mist of the spray has drops smaller than a pixel of the screen, which shows their mean.
    }
  });
}

test("a surface is saved as it is on screen", async ({ page }) => {
  test.setTimeout(180_000); // Without a graphics card, a surface takes several seconds each time.
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "Surface", exact: true }).click();
  await page.locator("#background-choices").getByRole("radio", { name: "Dark walnut", exact: true }).check();
  await expect(page.locator("#background-summary")).toHaveText("Dark walnut");
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 60_000 });
  await expectSavedAsShown(page, undefined, 60_000);
});

test("prints are saved as they were put down, in each way, also after a reload", async ({ page }) => {
  test.setTimeout(400_000); // Without a graphics card, a surface takes several seconds each time.
  await choose(page, await generatePhotos(page, photos));
  const isReady = () => expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 90_000 });
  // The narrow gaps between boards aren't as dark on screen as in a picture that is made smaller.
  for (const name of ["Journal page", "Beach sand", "Wooden desk"]) {
    await page.locator("#preset-strip").getByRole("radio", { name, exact: true }).click();
    await isReady();
    await expectSavedAsShown(page, 0.004, 60_000);
  }
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 });
  await page.reload();
  await expect(page.locator("#preset-strip").getByRole("radio", { name: "Wooden desk", exact: true })).toBeChecked({ timeout: 60_000 });
  await isReady();
  await expectSavedAsShown(page, 0.004, 60_000);
});

test("photos that are stuck in a notebook go with its paper, on screen, in the saved picture and after a reload", async ({ page }) => {
  test.setTimeout(400_000); // Without a graphics card, a surface takes several seconds each time.
  await choose(page, await generatePhotos(page, photos));
  const isReady = () => expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 90_000 });
  await page.locator("#preset-strip").getByRole("radio", { name: "Journal page", exact: true }).click();
  await isReady();
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.locator("#background-adjustments > summary").click();
  /** Where the first photo begins, which is red. */
  const redFrom = async () => {
    await drawn(page);
    return page.evaluate(async (picture) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      let left = bitmap.width;
      for (let i = 0; i < data.length; i += 4) if (data[i]! > 190 && data[i + 1]! < 50 && data[i + 2]! < 50) left = Math.min(left, (i / 4) % bitmap.width);
      return left;
    }, (await page.locator("#collage").screenshot()).toString("base64"));
  };
  const before = await redFrom();
  await page.locator("#background-surface-size input").first().focus();
  for (let i = 0; i < 25; i++) await page.keyboard.press("ArrowLeft"); // Smaller paper begins further in the middle.
  await isReady();
  const after = await redFrom();
  expect(after).toBeGreaterThan(before + 20);
  await expectSavedAsShown(page, 0.004, 60_000);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("4 photos", { timeout: 30_000 });
  await isReady();
  await expect.poll(redFrom, { timeout: 30_000 }).toBe(after);

  // In Freeform they lie still, also when nobody has moved one yet.
  if (!(await page.locator("#layout").isVisible())) await page.locator("aside > details > summary", { hasText: "Layout" }).first().click();
  await page.locator("#layout").getByRole("radio", { name: "Freeform", exact: true }).click();
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.locator("#background-adjustments > summary").click();
  await page.locator("#background-surface-size input").first().focus();
  for (let i = 0; i < 50; i++) await page.keyboard.press("ArrowRight");
  await isReady();
  expect(await redFrom()).toBe(after);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("4 photos", { timeout: 30_000 });
  await isReady();
  await expect.poll(redFrom, { timeout: 30_000 }).toBe(after);
});

test("a pattern on top, a frame around the collage and an arrow by date are saved together as they are on screen", async ({ page }) => {
  test.setTimeout(6 * mostWait);
  page.setDefaultTimeout(20_000);
  const some = await generatePhotos(page, Array.from({ length: 12 }, (_, i) => ({ name: `${i}.jpg`, width: [600, 400, 500][i % 3]!, height: [400, 600, 400][i % 3]!, color: `hsl(${i * 30} 60% 40%)` })));
  await withoutPreviews(page);
  await choose(page, some.map((photo, i) => taken(photo, `${i % 2 ? 2019 : 2024}:05:${String(i + 1).padStart(2, "0")} 12:00:00`)));
  const open = (section: string) => page.locator("aside > details > summary", { hasText: section }).first().click();
  if (!(await page.locator("#layout").isVisible())) await open("Layout");
  await page.locator("#layout").getByRole("radio", { name: "Shape", exact: true }).click();
  await page.locator("#shape-form").getByRole("radio", { name: "Arrow" }).click();
  await page.getByRole("checkbox", { name: "By date" }).click();
  await open("Background");
  await page.getByRole("option", { name: "Ink" }).click();
  await page.locator("#pattern-on-top > summary").click();
  await page.locator("#pattern-group").getByRole("radio", { name: "Nature" }).click();
  await page.locator("#patterns-on-top label", { hasText: /^Leaves/ }).click();
  await expect.poll(() => colorsAtTop(page), { timeout: 1.5 * mostWait }).toBeGreaterThan(20);
  await openFrames(page, "Whole collage");
  await page.locator("#collage-frame-kind").getByRole("radio", { name: "Mac window", exact: true }).click();
  await expect(page.locator("#collage-frame")).toBeVisible();
  // The pattern goes with the background, so it is also around the window.
  expect(await colorsAtTop(page)).toBeGreaterThan(20);
  await expectSavedAsShown(page, 0.01); // The edges along the arrow, and the words of the window.
  await expect(page.locator("#background-summary")).toHaveText("Ink, leaves");
});

test("a pattern on a glow is on the screen and in the saved picture", async ({ page }) => {
  test.setTimeout(6 * mostWait);
  page.setDefaultTimeout(20_000);
  await withoutPreviews(page);
  await choose(page, await generatePhotos(page, [{ name: "a.jpg", width: 600, height: 400, color: "#d02020" }, { name: "b.jpg", width: 600, height: 400, color: "#2050d0" }]));
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "Glow", exact: true }).click();
  await page.locator("#background-choices").getByRole("radio", { name: "Ribbon", exact: true }).check();
  await expect(page.locator("#background-summary")).toHaveText("Ribbon");
  await page.waitForTimeout(500);
  const alone = await colorsAtTop(page);
  await page.locator("#pattern-on-top > summary").click();
  await page.locator("#pattern-group").getByRole("radio", { name: "Nature" }).click();
  await page.locator("#patterns-on-top label", { hasText: /^Leaves/ }).click();
  await expect.poll(() => colorsAtTop(page), { timeout: 1.5 * mostWait }).toBeGreaterThan(alone * 1.5);
  await expect(page.locator("#background-summary")).toHaveText("Ribbon, leaves");
  await expectSavedAsShown(page);
});

for (const [kind, hex] of [["photo", "#d02020"], ["image", "#f0c828"], ["half see-through image", "#f7e393"]] as const)
  test(`the ${kind} in the background has its colors in the margin, on the screen and in the saved picture`, async ({ page, browserName }) => {
    if (browserName === "firefox") { // On GitHub's Macs, without a graphics card, everything takes it seconds while the photo is blurred.
      test.slow();
      page.setDefaultTimeout(20_000);
    }
    await choose(page, await generatePhotos(page, [{ name: "red.jpg", width: 1600, height: 1200, color: "#d02020" }]));
    await inPhotoSize(page);
    await page.locator("aside > details > summary", { hasText: "Background" }).click();
    await page.getByRole("radio", { name: kind === "photo" ? "Your photo" : "Other image", exact: true }).click();
    if (kind === "photo") await page.locator("#background-choices input").first().check();
    else {
      const png = await page.evaluate((color) => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 1600, height: 1200 });
        const context = canvas.getContext("2d")!;
        context.fillStyle = color;
        context.fillRect(0, 0, 1600, 1200);
        return canvas.toDataURL("image/png").split(",")[1]!;
      }, kind === "image" ? hex : "#f0c82880"); // Over white.
      await page.locator("#background-file").setInputFiles({ name: "behind", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    }
    await expect(page.locator("#background-summary")).toHaveText(kind === "photo" ? "Your photo, blurred" : "Other image");
    const inMargin = (width: number, height: number) => [[0.5, 0.04], [0.02, 0.5], [0.98, 0.96]].map(([x, y]) => [x! * width, y! * height, hex] as const);
    await expect.poll(async () => {
      const stage = (await page.locator("#stage").boundingBox())!;
      const { scale, offsetX, offsetY } = fitView({ width: 2400, height: 1600 }, { width: stage.width - 56, height: stage.height - 28 - 88 }, 0);
      const screen = await openSaved(page, await page.locator("#collage").screenshot());
      return screen.wrongColors(inMargin(2400 * scale, 1600 * scale).map(([x, y]) => [28 + offsetX + x, 28 + offsetY + y, hex]));
    }, { timeout: 30_000 }).toEqual([]);
    const saved = await openSaved(page, await exportPicture(page, "PNG", "Quick share"));
    expect(await saved.wrongColors(inMargin(saved.width, saved.height), 254)).toEqual([]); // WebKit rounds the blurred photo down.
  });

/** Puts a photo behind the collage, blurred, and removes all photos. Gives what brings the photos back after an undo. */
async function removeAllWithPhotoBehind(page: Page): Promise<() => Promise<void>> {
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "Your photo", exact: true }).click();
  await page.locator("#background-choices input").first().check();
  await expect(page.locator("#background-summary")).toHaveText("Your photo, blurred");
  return removeAllPhotos(page);
}

test("after a photo background went with the last photo, the next collage is saved on white", async ({ page }) => {
  await removeAllWithPhotoBehind(page);
  await choose(page, await generatePhotos(page, photos.slice(1, 3)));
  const saved = await openSaved(page, await exportPicture(page, "PNG", "Quick share"));
  expect(await saved.colorsAt([[2, 2], [saved.width - 2, saved.height - 2]])).toEqual([[255, 255, 255, 255], [255, 255, 255, 255]]);
  await expectSavedAsShown(page);
});

test("undo brings back a photo background that went with the last photo, in the saved picture too", async ({ page }) => {
  const bringBack = await removeAllWithPhotoBehind(page);
  await choose(page, await generatePhotos(page, photos.slice(1, 3)));
  await page.locator("#undo").click();
  await bringBack();
  await expect(page.locator("#background-summary")).toHaveText("Your photo, blurred");
  await expectSavedAsShown(page);
});

for (const layout of ["Grid", "Freeform", "Scatter"]) test(`a clear background is saved without the checkerboard in ${layout}`, async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await page.getByRole("radio", { name: layout, exact: true }).click();
  await expect(page.locator("#layout-summary")).toContainText(layout);
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "None", exact: true }).click();
  await expect(page.locator("#background-summary")).toHaveText("Transparent");
  for (const [type, expected] of [["PNG", [0, 0, 0, 0]], ["JPEG", [255, 255, 255, 255]]] as const) {
    const saved = await openSaved(page, await exportPicture(page, type, "Quick share"));
    expect(await saved.colorsAt([[2, 2], [14, 2], [saved.width - 2, saved.height - 2]])).toEqual([expected, expected, expected]);
  }
});

test("a background image whose file is gone is named", async ({ page }, testInfo) => {
  await leaveNoRoomForOriginals(page);
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "Other image", exact: true }).click();
  const [image] = await generatePhotos(page, [{ name: "gone.jpg", width: 300, height: 200, color: "#20a040" }]);
  const path = testInfo.outputPath("gone.jpg");
  await writeFile(path, image!.buffer);
  await page.locator("#background-file").setInputFiles(path);
  await expect(page.locator("#background-summary")).toHaveText("Other image");
  await rm(path);
  await startExport(page, "PNG", "Quick share");
  await expect(page.locator("#saving-result-text")).toContainText("The file gone.jpg can’t be read now. It may have been moved, deleted or changed.");
});

test("Quick share is at least 1080 pixels, and left out when it would be as large as Full quality", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  const dialog = page.getByRole("dialog");
  const notes = dialog.locator("#export-scale .note").filter({ visible: true });
  const choice = (name: string) => dialog.getByRole("radio", { name });
  const openAt = async (size: string) => {
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await page.getByRole("radio", { name: size }).click();
    await page.getByRole("button", { name: "Export" }).click();
  };
  await openAt("Photo 3:2");
  await expect(notes).toHaveText(["1620 × 1080, about 4 MB", "2400 × 1600, about 8 MB", "4800 × 3200, about 30 MB"]);
  await choice("Quick share").click();

  for (const [size, expected] of [["Post 4:5", [/^1080 × 1350, /, /^2160 × 2700, /]], ["Story 9:16", [/^1080 × 1920, /, /^2160 × 3840, /]]] as const) {
    await openAt(size);
    await expect(notes).toHaveText(expected);
    await expect(choice("Quick share")).toBeHidden();
    await expect(choice("Full quality")).toBeChecked();
  }

  // The person's own choice comes back, until they make another one.
  await openAt("Photo 3:2");
  await expect(choice("Quick share")).toBeChecked();
  await openAt("Post 4:5");
  await choice("Full quality").press("ArrowUp"); // Skips the one that is left out.
  await expect(choice("Large print")).toBeChecked();
  await openAt("Photo 3:2");
  await expect(choice("Large print")).toBeChecked();
});

test("with many photos, full quality is large enough to zoom in, and the usual size is one to post", async ({ page }) => {
  test.slow();
  await choose(page, await generatePhotos(page, Array.from({ length: 130 }, (_, i) => ({ name: `${i}.jpg`, width: i % 3 ? 1200 : 900, height: i % 3 ? 900 : 1200, color: "#3060d0" }))));
  await expect(page.getByRole("button", { name: "Export" })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("#export-scale span:first-child").filter({ visible: true })).toHaveText(["Quick share, for messages", "Smaller, to post", "Full quality, to zoom in on every photo"]);
  await expect(dialog.getByRole("radio", { name: "Full quality" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "JPEG" })).toBeChecked();
  await expect(dialog.locator("#print-note")).toHaveText("Zoomed in, a small photo is about 250 pixels wide.");
  const text = await dialog.locator("[value=full-quality] .note").textContent();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), dialog.getByRole("button", { name: "Save image" }).click()]);
  const bytes = await readFile(await download.path());
  const frame = bytes.findIndex((byte, i) => byte === 0xff && (bytes[i + 1] === 0xc0 || bytes[i + 1] === 0xc2));
  const [height, width] = [bytes.readUInt16BE(frame + 5), bytes.readUInt16BE(frame + 7)];
  expect(text).toMatch(new RegExp(`^${width} × ${height}, about \\d+ MB$`));
  expect(width).toBeGreaterThan(4500);
  await page.getByRole("button", { name: "Export" }).click();
  await dialog.getByRole("radio", { name: "Smaller, to post" }).click();
  await expect(dialog.getByRole("radio", { name: "PNG" })).toBeChecked();
});

test("the picture for messages of a large poster is a JPEG of a few MB, and half the print is a choice of its own", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  for (const name of ["Post 4:5", "70 × 100 cm"]) await page.getByRole("radio", { name }).click(); // A print keeps the direction.
  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export your collage" });
  const choice = (name: string) => dialog.getByRole("radio", { name });
  await expect(dialog.locator("#export-scale span:first-child").filter({ visible: true })).toHaveText(["For printing, 70 × 100 cm", "For a smaller print, 35 × 50 cm", "Quick share, for messages"]);
  await choice("For a smaller print").click();
  await expect(choice("PNG")).toBeChecked();
  await expect(dialog.locator("#print-note")).toContainText("Prints 35 × 50 cm at 300 dpi");
  await choice("Quick share").click();
  await expect(choice("JPEG")).toBeChecked();
  await expect(dialog.getByText("Independent JPEG Group")).toBeVisible();
  // For a print it is as before.
  await choice("For printing").click();
  await expect(choice("PNG")).toBeChecked();
  await choice("Quick share").click();
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Save image" }).click()]);
  expect(download.suggestedFilename()).toMatch(/ small .*\.jpg$/);
  const bytes = await readFile(await download.path());
  expect(bytes.length).toBeLessThan(5e6);
  const saved = await openSaved(page, bytes);
  expect([saved.width, saved.height]).toEqual([1792, 2560]);

  // The type that somebody chose last counts for all sizes, the next time too.
  await page.getByRole("button", { name: "Export" }).click();
  await expect(choice("JPEG")).toBeChecked();
  await choice("PNG").click();
  await choice("For printing").click();
  await expect(choice("PNG")).toBeChecked();
  await choice("JPEG").click();
  await choice("Quick share").click();
  await expect(choice("JPEG")).toBeChecked();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Export" }).click();
  for (const size of ["For printing", "For a smaller print", "Quick share"]) {
    await choice(size).click();
    await expect(choice("JPEG")).toBeChecked();
  }
});

test("a see-through picture for messages stays a PNG", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  const dialog = page.getByRole("dialog", { name: "Export your collage" });
  const openAndShare = async () => {
    await page.getByRole("button", { name: "Export" }).click();
    await dialog.getByRole("radio", { name: "Quick share" }).click();
  };
  await openAndShare();
  await expect(dialog.getByRole("radio", { name: "JPEG" })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "None", exact: true }).click();
  await openAndShare();
  await expect(dialog.getByRole("radio", { name: "PNG" })).toBeChecked();
});

test("Export says that a see-through background turns white in a JPEG, while JPEG is chosen", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  const dialog = page.getByRole("dialog", { name: "Export your collage" });
  const format = (name: string) => dialog.getByRole("radio", { name });
  const note = dialog.getByText("A JPEG can’t be see-through, so the background turns white.");
  await page.getByRole("button", { name: "Export" }).click();
  await format("JPEG").click();
  await expect(format("JPEG")).toBeChecked();
  await expect(note).toBeHidden();
  await page.keyboard.press("Escape");

  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "None", exact: true }).click();
  await page.getByRole("button", { name: "Export" }).click();
  await expect(format("JPEG")).toBeChecked(); // As the last time.
  await expect(note).toBeInViewport({ ratio: 1 });
  await format("PNG").click();
  await expect(note).toBeHidden();
  await dialog.getByRole("radio", { name: "Quick share" }).click();
  await expect(format("PNG")).toBeChecked();
  await format("JPEG").click();
  await expect(note).toBeVisible();
});

test("print sizes keep their size on paper, and JPEG names the work it is based on", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "A3", exact: true }).click(); // It lies, as the collage does.
  await page.getByRole("button", { name: "Export" }).click();
  const dialog = page.getByRole("dialog", { name: "Export your collage" });
  await expect(dialog.locator("#export-scale .note").filter({ visible: true })).toHaveText([/^4961 × 3508, /, /^9922 × 7016, /, /^2481 × 1754, /]); // The one for printing comes first.
  await expect(dialog.getByRole("radio", { name: "For printing, A3 landscape" })).toBeChecked();
  await expect(dialog.getByText("Independent JPEG Group")).toBeHidden();
  await dialog.getByRole("radio", { name: "JPEG" }).click();
  await expect(dialog.getByText("Independent JPEG Group")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Export" })).toBeFocused();
  const saved = await openSaved(page, await exportPicture(page, "JPEG", "Quick share"));
  expect([saved.width, saved.height, saved.dpi]).toEqual([2481, 1754, 150]);
});

test("a poster of 40 by 30 cm is saved with 300 dpi, and a very large one says how many it gets", async ({ page }) => {
  test.slow();
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Your own", exact: true }).click();
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await typeSide(page, "Width", "40");
  await typeSide(page, "Height", "30");
  await expect(page.locator("#size-summary")).toHaveText("40 × 30 cm");
  const dialog = page.getByRole("dialog", { name: "Export your collage" });
  await page.getByRole("button", { name: "Export" }).click();
  await expect(dialog.locator("#print-note")).toHaveText("Prints 40 × 30 cm at 300 dpi. 3 photos are too small to look sharp at this size.");
  await dialog.getByRole("radio", { name: "Quick share" }).click();
  await expect(dialog.locator("#print-note")).toHaveText("Prints 40 × 30 cm at 150 dpi. 3 photos are too small to look sharp at this size.");
  await page.keyboard.press("Escape");
  const saved = await openSaved(page, await exportPicture(page, "JPEG", "For printing, 40 × 30 cm"));
  expect([saved.width, saved.height, saved.dpi]).toEqual([4724, 3543, 300]);

  await typeSide(page, "Width", "300");
  await typeSide(page, "Height", "200");
  await page.getByRole("button", { name: "Export" }).click();
  await expect(dialog.locator("#print-note")).toHaveText("Prints 300 × 200 cm at 103 dpi. 4 photos are too small to look sharp at this size.");
  await expect(dialog.getByRole("radio", { name: "For a larger print" })).toBeHidden(); // It would have no more pixels.
});

test("Export says which photo is too small for its place in print, and shows it", async ({ page }) => {
  await choose(page, await generatePhotos(page, [{ name: "large.jpg", width: 2400, height: 2400, color: "#2050d0" }, { name: "small.jpg", width: 320, height: 320, color: "#d02020" }]));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Your own", exact: true }).click();
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await typeSide(page, "Width", "20");
  await typeSide(page, "Height", "15");
  const [exportButton, dialog] = [page.getByRole("button", { name: "Export" }), page.getByRole("dialog", { name: "Export your collage" })];
  const note = dialog.locator("#print-note");
  await exportButton.click();
  await expect(note).toHaveText("Prints 20 × 15 cm at 300 dpi. 1 photo is too small to look sharp at this size.");
  // On small phones too, both that button and the one that saves are in reach.
  await dialog.getByRole("radio", { name: "JPEG" }).click();
  const { width, height } = page.viewportSize()!;
  for (const [width, height] of [[320, 568], [568, 320]] as const) {
    await page.setViewportSize({ width, height });
    for (const name of ["Cancel", "Save image"]) await expect(dialog.getByRole("button", { name })).toBeInViewport({ ratio: 1 });
    await dialog.getByRole("button", { name: "Cancel" }).focus();
    const goBack = async () => {
      await page.keyboard.press("Shift+Tab");
      const noteBelow = dialog.getByRole("button", { name: "Note below" }); // It is there while the note is out of sight.
      if (await noteBelow.evaluateAll(([button]) => button !== undefined && button === document.activeElement)) await page.keyboard.press("Shift+Tab");
    };
    await goBack();
    await expect(dialog.getByRole("button", { name: "Save as a file…" })).toBeFocused();
    await goBack();
    await expect(dialog.locator("#collage-file > summary")).toBeFocused();
    await goBack();
    const show = dialog.getByRole("button", { name: "Show the photo" });
    await expect(show).toBeFocused();
    const [showBox, saveBox] = [(await show.boundingBox())!, (await dialog.getByRole("button", { name: "Save image" }).boundingBox())!];
    expect(showBox.y + showBox.height).toBeLessThanOrEqual(saveBox.y); // Not below it.
  }
  await page.setViewportSize({ width, height });
  await dialog.getByRole("button", { name: "Show the photo" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator("#status")).toHaveText("Photo 2 of 2: small.jpg");
  await expect(page.locator("#collage")).toBeFocused();
  await page.locator("#photo-toolbar").getByRole("button", { name: "Remove" }).click();
  await exportButton.click();
  await expect(note).toHaveText("Prints 20 × 15 cm at 300 dpi, enough to look sharp up close.");
  await expect(dialog.getByRole("button", { name: /^Show/ })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(exportButton).toBeFocused();
});

test("in a low window, Export says that there is a note below, and Tab keeps what has the focus in sight", async ({ page }) => {
  await choose(page, await generatePhotos(page, [{ name: "large.jpg", width: 2400, height: 2400, color: "#2050d0" }, { name: "small.jpg", width: 320, height: 320, color: "#d02020" }]));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Your own", exact: true }).click();
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await typeSide(page, "Width", "20");
  await typeSide(page, "Height", "15");
  await page.setViewportSize({ width: 568, height: 320 });
  const dialog = page.getByRole("dialog", { name: "Export your collage" });
  const [note, goToNote] = [dialog.locator("#print-note"), dialog.getByRole("button", { name: "Note below" })];
  for (const isFirst of [true, false]) { // It opens at its top again.
    await page.getByRole("button", { name: "Export" }).click();
    await expect(dialog.getByText("Export your collage")).toBeInViewport({ ratio: 1 });
    await openRow(page, "export-file"); // Now the note is below the choices.
    await dialog.evaluate((content) => content.scrollTo(0, 0));
    await expect(goToNote).toBeInViewport({ ratio: 1 });
    if (!isFirst) continue;
    await dialog.evaluate((content) => content.scrollTo(0, 500));
    await page.keyboard.press("Escape");
  }
  await expect(dialog.getByRole("button", { name: "Save image" })).toBeInViewport({ ratio: 1 });
  const { x, y, width, height } = (await goToNote.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2); // A click by its name scrolls first.
  await expect(note).toBeFocused();
  await expect(note).toBeInViewport({ ratio: 1 });
  await expect(goToNote).toBeHidden();
  const { y: noteTop, height: noteHeight } = (await note.boundingBox())!;
  expect(noteTop + noteHeight).toBeLessThanOrEqual((await dialog.getByRole("button", { name: "Save image" }).boundingBox())!.y);

  // With two more warnings, each press leads to the next one that is out of sight.
  await page.keyboard.press("Escape");
  for (const size of [[320, 568], [375, 320], [430, 320], [480, 320], [533, 320], [568, 320]] as const) {
    await resizeWindow(page, { width: size[0], height: size[1] });
    await page.getByRole("button", { name: "Export" }).click();
    await page.evaluate(() => {
      document.querySelector("#faces-note")!.textContent = "3 photos don’t show everybody.";
      document.querySelector("#text-note")!.textContent = "The text “Summer” is hard to read on its background.";
    });
    const inSight = () => dialog.evaluate((content) => {
      const bottom = content.querySelector(".dialog-buttons")!.getBoundingClientRect().top;
      return ["print-note", "faces-note", "text-note"].filter((id) => content.querySelector(`#${id}`)!.getBoundingClientRect().top + 16 <= bottom);
    });
    for (let presses = 0; ; presses++) {
      await nextFrames(page);
      if (await goToNote.isHidden()) break;
      expect(presses, `${size}`).toBeLessThan(3);
      const seen = await inSight();
      const button = (await goToNote.boundingBox())!;
      await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
      await expect.poll(async () => (await inSight()).length, { message: `${size}` }).toBeGreaterThan(seen.length);
      expect(await page.evaluate(() => document.activeElement!.id)).toBe(["print-note", "faces-note", "text-note"][seen.length]);
    }
    expect(await inSight(), `${size}`).toHaveLength(3);
    await page.keyboard.press("Escape");
  }
  await page.getByRole("button", { name: "Export" }).click();
  await openRow(page, "export-file");

  // Another choice can bring a problem that takes no more room.
  await dialog.evaluate((content) => {
    content.scrollTo(0, 0);
    document.querySelector<HTMLElement>("#go-to-note")!.hidden = true;
  });
  await dialog.locator("#export-scale ui-segmented-control-item").nth(1).evaluate((item: HTMLElement) => item.click()); // Without scrolling to it first.
  await expect(goToNote).toBeVisible();

  // Once around with Tab, also over the button that leads to the note.
  await dialog.evaluate((content) => content.scrollTo(0, 0));
  await expect(goToNote).toBeVisible();
  const seen: string[] = [];
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press("Tab");
    const { name, isInSight } = await page.evaluate(() => {
      const focused = document.activeElement!;
      const { left, top, width, height } = focused.getBoundingClientRect();
      return { name: focused.id || focused.textContent!, isInSight: focused.contains(document.elementFromPoint(left + width / 2, top + height / 2)) };
    });
    seen.push(name);
    expect(isInSight, seen.join(", ")).toBe(true);
  }
  expect(seen.filter((name) => name === "save-picture").length, seen.join(", ")).toBeGreaterThan(1);
  await page.keyboard.press("Escape");

  // A print without a problem has nothing to warn of.
  await resizeWindow(page, { width: 1200, height: 800 });
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  for (let i = 0; i < 2 && !(await page.locator("#status").textContent())!.endsWith("small.jpg"); i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Delete");
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await page.setViewportSize({ width: 568, height: 320 });
  await page.getByRole("button", { name: "Export" }).click();
  await expect(goToNote).toBeHidden();
});

test("all photos that are too small for the print are found one after the other", async ({ page }) => {
  const isSmall = [false, true, false, true, true];
  await choose(page, await generatePhotos(page, isSmall.map((small, i) => ({ name: `${i + 1}.jpg`, width: small ? 320 : 2400, height: small ? 240 : 1800, color: `hsl(${i * 70} 60% 50%)` }))));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Your own", exact: true }).click();
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await typeSide(page, "Width", "20");
  await typeSide(page, "Height", "15");
  const [status, note] = [page.locator("#status"), page.locator("#photo-round")];
  const next = note.getByRole("button", { name: "Next small photo" });
  const showFirst = async () => {
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.locator("#print-note")).toHaveText("Prints 20 × 15 cm at 300 dpi. 3 photos are too small to look sharp at this size.");
    await page.getByRole("button", { name: "Show the first" }).click();
  };
  await showFirst();
  await expect(status).toHaveText("Photo 2 of 5: 2.jpg");
  await next.focus();
  for (const [label, shown] of [["2 of 3", "Photo 4 of 5: 4.jpg"], ["3 of 3", "Photo 5 of 5: 5.jpg"], ["1 of 3", "Photo 2 of 5: 2.jpg"]] as const) {
    await expect(next).toHaveText(`Next small photo, ${label}`);
    await page.keyboard.press("Enter");
    await expect(status).toHaveText(shown);
    await expect(next).toBeFocused();
  }

  // One that is solved no longer counts, and undo brings it back.
  await page.locator("#photo-toolbar").getByRole("button", { name: "Remove" }).click();
  await expect(next).toHaveText("Next small photo, 1 of 2");
  await page.keyboard.press("Control+z");
  await expect(next).toHaveText("Next small photo, 2 of 3");
  await next.click();
  await expect(status).toHaveText("Photo 4 of 5: 4.jpg");

  // Nothing covers the collage or another button, with and without a picked photo.
  for (const [width, height] of [[1280, 800], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    const boxOf = async (selector: string) => (await page.locator(selector).boundingBox())!;
    // The photo is in the last row.
    await expect.poll(async () => { const photo = await boxOf("#picked-ring"); return photo.y + photo.height - (await boxOf("#photo-round")).y; }, { message: `${width}` }).toBeLessThanOrEqual(0);
    const [box, toolbar] = [await boxOf("#photo-round"), await boxOf("#photo-toolbar")];
    expect(box.y + box.height).toBeLessThanOrEqual(toolbar.y);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height).toBeLessThan(64); // One row.
  }
  // Held sideways, the note takes the place of the presets, so that the photo stays large enough to look at.
  for (const [width, height] of [[480, 320], [533, 320], [568, 320], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.locator("#presets")).toBeHidden();
    await expect.poll(async () => { const photo = (await page.locator("#picked-ring").boundingBox())!; return photo.y + photo.height - (await note.boundingBox())!.y; }, { message: `${width}` }).toBeLessThanOrEqual(0);
    expect((await note.boundingBox())!.height).toBeLessThan(60);
    if (width < 844) expect((await page.locator("#picked-ring").boundingBox())!.width).toBeGreaterThan(40);
  }
  await note.getByRole("button", { name: "Dismiss" }).click();
  await expect(note).toBeHidden();
  await expect(page.locator("#collage")).toBeFocused();
  await expect(page.locator("#photo-toolbar")).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });
  await showFirst();
  const remove = page.locator("#photo-toolbar").getByRole("button", { name: "Remove" });
  await remove.click();
  await next.click();
  await expect(status).toHaveText("Photo 3 of 4: 4.jpg");
  await remove.click();
  await expect(next).toHaveText("Next small photo, 1 of 1");
  await next.click();
  await expect(status).toHaveText("Photo 3 of 3: 5.jpg");
  await expect(note).toBeHidden(); // There is no other one.
});

test("Export doesn't promise a sharp print when the picture in the background is too small, unless it is blurred", async ({ page }) => {
  await choose(page, await generatePhotos(page, [{ name: "large.jpg", width: 3000, height: 2400, color: "#2050d0" }]));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Your own", exact: true }).click();
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await typeSide(page, "Width", "20");
  await typeSide(page, "Height", "15");
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.locator("#background-tab").getByRole("radio", { name: "Other image" }).click();
  await page.locator("#background-file").setInputFiles((await generatePhotos(page, [{ name: "small.jpg", width: 320, height: 320, color: "#d02020" }]))[0]!);
  await expect(page.locator("#background-summary")).toHaveText("Other image");
  const [exportButton, note] = [page.getByRole("button", { name: "Export" }), page.locator("#print-note")];
  await exportButton.click();
  await expect(note).toHaveText("Prints 20 × 15 cm at 300 dpi. The picture in the background is too small to look sharp at this size. Blurring it hides that.");
  await expect(page.locator("#show-soft-photo")).toBeHidden();
  const [blurButton, undo] = [page.getByRole("button", { name: "Blur the background" }), page.getByRole("button", { name: "Undo" })];
  await blurButton.click();
  await expect(note).toHaveText("Prints 20 × 15 cm at 300 dpi, enough to look sharp up close.");
  await expect(blurButton).toBeHidden();
  await expect(page.getByRole("button", { name: "Save image" })).toBeFocused();
  await page.keyboard.press("Escape");

  // One percent less is not enough.
  await expect(undo).toHaveAttribute("title", "Undo: Background blur");
  const blur = page.locator("#background-blur").getByRole("slider");
  await page.locator("#background-adjustments > summary").click();
  await expect(blur).toHaveValue("5");
  await blur.press("ArrowLeft");
  await exportButton.click();
  await expect(blurButton).toBeVisible();
  await page.keyboard.press("Escape");
  await blur.press("End");
  await exportButton.click();
  await expect(note).toHaveText("Prints 20 × 15 cm at 300 dpi, enough to look sharp up close.");
  await page.keyboard.press("Escape");
  for (let i = 0; i < 3; i++) await undo.click();
  await expect(blur).toHaveValue("0"); // Export's blur was one step.
});

test("the note after saving names the page that was saved, also when another one is open by then", async ({ page }) => {
  const letDraw = await holdSaving(page);
  await choose(page, await generatePhotos(page, photos));
  await openPagesSection(page);
  await switchTo(page, "Several pages");
  const pages = page.locator("#page-strip li button");
  await expect(pages.nth(1)).toBeVisible();
  const count = await pages.count();
  const download = page.waitForEvent("download", { timeout: 20_000 });
  await choosePicture(page, "PNG", "Quick share");
  await page.getByRole("radio", { name: "This page", exact: true }).click();
  await page.locator("#save-picture").click();
  await pages.nth(1).click();
  await expect(page.locator("#photo-count")).toContainText(`Page 2 of ${count}`);
  letDraw();
  expect((await download).suggestedFilename()).toMatch(/^1 .+\.png$/);
  await expect(page.locator("#saving-result-text")).toContainText(`The picture of page 1 of ${count} is now in`);
});

test("the collage can be edited while it is saved, and the file has what was there before", async ({ page }) => {
  const letDraw = await holdSaving(page);
  await choose(page, await generatePhotos(page, photos));
  const download = page.waitForEvent("download", { timeout: 20_000 });
  await startExport(page, "PNG", "Quick share");
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Export" })).toBeDisabled();
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.locator("#color-black").click();
  await expect(page.locator("#background-summary")).toHaveText("Black");
  await expect(page.locator("#saving")).toBeVisible();
  letDraw();
  const saved = await openSaved(page, await readFile(await (await download).path()));
  expect(await saved.wrongColors([[2, 2, "#ffffff"]])).toEqual([]);
});

test("during a save, a photo can still be dragged after the view was moved a little", async ({ page }) => {
  await holdSaving(page);
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "A4", exact: true }).click();
  const canvas = page.locator("#collage");
  await moveView(page, 0, -6);
  await startExport(page, "PNG", "Quick share");
  await expect(page.locator("#saving")).toBeVisible();

  // Picks the first photo and the one after it, to know where they are.
  const ring = page.locator("#picked-ring");
  await canvas.focus();
  const middles: { x: number; y: number }[] = [];
  for (const key of ["Enter", "ArrowRight"]) {
    await page.keyboard.press(key);
    await expect(ring).toBeVisible();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const { x, y, width, height } = (await ring.boundingBox())!;
    middles.push({ x: x + width / 2, y: y + height / 2 });
  }
  const [from, to] = middles as [{ x: number; y: number }, { x: number; y: number }];
  expect(from).not.toEqual(to);
  await page.keyboard.press("Escape");
  await expect(ring).toBeHidden(); // A picked photo is carried in any case.
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Swap photos");
});

test("the message that a picture was saved goes away by itself, but not from under the pointer or during a drag", async ({ page, browserName }) => {
  await withClock(page);
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "A4", exact: true }).click();
  const zoom = page.locator("#zoom-level");
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const fitted = await zoom.textContent();
  await saveInStillClock(page, "Quick share");
  const message = page.locator("#saving-result");
  await expect(message).toHaveText(/Your picture is now in Downloads/);
  await message.hover();
  await page.clock.runFor(7000);
  await expect(message).toBeVisible();
  const smaller = await zoom.textContent();
  expect(smaller).not.toBe(fitted);
  await page.clock.resume();

  const { x, y } = (await page.locator("#stage").boundingBox())!;
  await page.mouse.move(x + 20, y + 20);
  await expect.poll(() => message.evaluate((element) => element.matches(":hover"))).toBe(false); // WebKit doesn't look again while the button is down.
  await page.mouse.down();
  if (browserName !== "webkit") await expect(message).toBeHidden({ timeout: 3000 }); // There it goes only when the button is up again.
  await page.waitForTimeout(200);
  await expect(zoom).toHaveText(smaller!);
  await page.mouse.up();
  await expect(zoom).toHaveText(fitted!);
});

test("the saved message waits for keyboard focus, and a dismissed one doesn't take the next one along", async ({ page }) => {
  await withClock(page);
  test.slow();
  await choose(page, await generatePhotos(page, photos));
  const message = page.locator("#saving-result");
  const dismiss = page.getByRole("button", { name: "Dismiss" });
  await saveInStillClock(page, "Quick share");
  await expect(message).toBeVisible();
  await dismiss.focus();
  await page.keyboard.press("Enter");
  await expect(message).toBeHidden();
  await page.clock.runFor(2500);
  await saveInStillClock(page, "Quick share");
  await expect(message).toBeVisible();
  await page.clock.runFor(4000); // The first message would be gone by now.
  await expect(message).toBeVisible();
  await dismiss.focus();
  await page.clock.runFor(7500);
  await expect(dismiss).toBeFocused();
});

test.describe("on a touch screen", () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

  test("the collage keeps its size until the last finger is up", async ({ page }) => {
    await choose(page, await generatePhotos(page, photos));
    // A tall collage, because a wide one has room to spare above and below it.
    await page.locator("#panel-choice [value=settings]").click();
    await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
    await page.getByRole("radio", { name: "Story 9:16" }).click();
    const zoom = page.locator("#zoom-level");
    // Of several lines, because a short one leaves the collage its size.
    const note = (text: string) => page.locator("#kept-note").evaluate((message: HTMLElement, text) => {
      message.querySelector(":scope > span")!.textContent = text;
      message.hidden = text === "";
    }, text);
    await page.waitForTimeout(300);
    const usual = (await zoom.textContent())!;
    await note("Some of these photos lie on their side, and nobody can say which of them were meant to be like that and which were not. ".repeat(2));
    await expect(zoom).not.toHaveText(usual);
    await page.waitForTimeout(200);
    const smaller = (await zoom.textContent())!;
    const session = await page.context().newCDPSession(page);
    const { x, y } = (await page.locator("#stage").boundingBox())!;
    const fingers = [{ x: x + 40, y: y + 40, id: 0 }, { x: x + 120, y: y + 40, id: 1 }];
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: fingers.slice(0, 1) });
    await note("");
    await page.waitForTimeout(300);
    await expect(zoom).toHaveText(smaller);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(zoom).toHaveText(usual);
  });

  test("once Redo has brought the collage back, a failed save has its usual message", async ({ page }) => {
    await withClock(page);
    test.slow();
    const finish = await holdSaving(page, "unreadable");
    await choose(page, await generatePhotos(page, photos));
    await startExport(page, "PNG", "Quick share");
    const [saving, message] = [page.locator("#saving"), page.locator("#saving-result")];
    const press = (name: string) => page.getByRole("button", { name, exact: true }).first().click();
    await press("Undo");
    await expect(saving).toContainText("Saving the earlier collage.");
    await page.setViewportSize({ width: 320, height: 568 });
    expect(await page.locator("#saving-text").evaluate((text) => text.getBoundingClientRect().bottom <= text.parentElement!.getBoundingClientRect().bottom)).toBe(true); // Not cut off.
    await press("Redo");
    await expect(saving).toContainText("Saving your collage.");
    await press("Undo");
    await expect(saving).toContainText("Saving the earlier collage.");
    finish();
    await expect(message).toContainText("The earlier collage was not saved.");
    // The message that is there already changes too: its advice would now take back another step.
    await press("Redo");
    await expect(message).toContainText(/Nothing was saved\. The files? .* can’t be read now/);
    await page.clock.runFor(13_000); // The earlier collage's message would be gone.
    await expect(message).toBeVisible();
    await press("Undo");
    await expect(message).toBeHidden();
    await press("Redo"); // A message that is gone stays gone.
    await expect(page.getByRole("button", { name: "Export", exact: true })).toBeEnabled();
    await expect(message).toBeHidden();
  });

  test("a failed save's message about an earlier collage goes by itself", async ({ page }) => {
    await withClock(page);
    test.slow();
    const finish = await holdSaving(page, "unreadable");
    await choose(page, await generatePhotos(page, photos));
    await startExport(page, "PNG", "Quick share");
    await page.locator("#undo").click();
    finish();
    await expect(page.locator("#saving-result")).toBeVisible();
    await page.clock.runFor(12_000);
    await expect(page.locator("#saving-result")).toBeHidden();
  });

  // The person still wants it, so a second try goes on like the first one, and only the last one has a message.
  for (const [name, outcome, fails] of [
    ["ends", "The picture of the earlier collage is now in Downloads", undefined],
    ["fails", "The earlier collage was not saved. To try again, bring it back with Undo or Redo.", "unreadable"],
    ["fails twice", "The earlier collage was not saved. To try again, bring it back with Undo or Redo.", "not decoded"],
  ] as const)
    test(`after the photos are gone, a save that ${name} doesn't cover the start screen or stay with the next collage`, async ({ page }) => {
      test.slow();
      const finish = await holdSaving(page, fails);
      await choose(page, await generatePhotos(page, photos));
      await startExport(page, "PNG", "Quick share");
      await expect(page.locator("#saving")).toBeVisible();
      await page.locator("#undo").click();
      const expectFreeButtons = async () => {
        for (const [width, height] of [[568, 320], [320, 480], [390, 664]] as const) {
          await page.setViewportSize({ width, height });
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          // Without scrolling, which a click would do first.
          const covered = await page.locator("#empty button:visible").evaluateAll((buttons) =>
            buttons.filter((button) => {
              const { left, right, top, bottom } = button.getBoundingClientRect();
              return [[left + 9, top + 9], [right - 9, bottom - 9]].some(([x, y]) => !button.contains(document.elementFromPoint(x!, y!)));
            }).map((button) => button.textContent!.trim()));
          expect(covered, `${width} x ${height}`).toEqual([]);
        }
      };
      await expect(page.locator("#saving")).toContainText("Saving the earlier collage.");
      await expectFreeButtons();
      finish();
      const message = page.locator("#saving-result");
      if (fails === "not decoded") {
        await expect(page.locator("#saving")).toContainText("Retrying the earlier collage.");
        expect(await page.locator("#saving-text").evaluate((text) => {
          const [inner, outer] = [text.getBoundingClientRect(), text.closest(".row")!.getBoundingClientRect()];
          return inner.left >= outer.left && inner.right <= outer.right && inner.bottom <= outer.bottom;
        })).toBe(true); // Not cut off.
        await expectFreeButtons();
        await expect(message).toBeHidden();
        finish();
      }
      await expect(message).toContainText(outcome);
      await expectFreeButtons();
      await page.getByRole("button", { name: "Dismiss" }).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("button", { name: "Choose photos" })).toBeFocused(); // Export is hidden here.
      await choose(page, await generatePhotos(page, [{ name: "e.jpg", width: 900, height: 600, color: "#e06090" }]));
      // The next save is about the new collage again.
      await startExport(page, "PNG", "Quick share");
      await expect(page.locator("#saving")).toContainText("Saving your collage.");
      finish();
      await expect(message).toContainText(fails ? "Nothing was saved." : "Your picture is now in Downloads");
    });
});

test("a message that nothing was saved stays until the photos are gone", async ({ page }) => {
  await withClock(page);
  await beforePictureWorker(page, "throw new Error('no worker, on purpose');");
  await choose(page, await generatePhotos(page, photos));
  await startExport(page, "PNG", "Quick share");
  const message = page.locator("#saving-result");
  await expect(message).toContainText("Nothing was saved.");
  await page.clock.runFor(13_000);
  await expect(message).toBeVisible();
  await page.locator("#undo").click();
  await expect(message).toBeHidden();
});

/** The one worker that draws surfaces, also for the previews of presets, isn't the export's: it goes after a minute without work. */
async function expectNoWorkersOfExports(page: Page): Promise<void> {
  const names = () => Promise.all(page.workers().filter((worker) => worker.url().startsWith("blob:")).map((worker) => worker.evaluate(() => self.name).catch(() => "ending")));
  await expect.poll(async () => (await names()).filter((name, i, all) => name !== "surface-worker" || all.indexOf(name) !== i)).toEqual([]); // Firefox takes a moment to end one.
}

test("a canceled export saves nothing and leaves nothing behind, and the next one works", async ({ page }) => {
  const letDraw = await holdSaving(page);
  await choose(page, await generatePhotos(page, photos));
  let downloads = 0;
  page.on("download", () => downloads++);
  await startExport(page, "PNG", "Full quality");
  await expect.poll(() => storedPictures(page)).toBe(1);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("#saving")).toBeHidden();
  await expect(page.getByRole("button", { name: "Export" })).toBeFocused();
  await expect.poll(() => storedPictures(page)).toBe(0);
  await expectNoWorkersOfExports(page);
  expect(downloads).toBe(0);
  for (const _ of ["the canceled one", "the next one"]) letDraw();
  await exportPicture(page, "PNG", "Quick share");
});

test("canceling stops all workers that change the colors of a poster, and the next one is saved", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", MINUTES_FOR_FILTERS);
  test.setTimeout(6 * mostWait);
  // They are never done, and say that they are still there.
  const script = `const alive = new BroadcastChannel("alive"); const name = Math.random(); setInterval(() => alive.postMessage(name), 50);`;
  const asBefore = await beforePictureWorker(page, `{
    const { Worker } = self;
    self.Worker = class extends Worker { constructor() { super(URL.createObjectURL(new Blob([${JSON.stringify(script)}]))); } };
  }`);
  await page.evaluate(() => {
    const alive = Object.assign(window, { alive: new Set<number>() }).alive;
    new BroadcastChannel("alive").onmessage = ({ data }) => alive.add(data);
  });
  const workersAlive = async () => {
    await page.evaluate(() => (window as unknown as { alive: Set<number> }).alive.clear());
    await page.waitForTimeout(1000);
    return page.evaluate(() => (window as unknown as { alive: Set<number> }).alive.size);
  };
  await withoutPreviews(page);
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: "Filters and effects" }).click();
  await page.locator("#filter-groups").getByRole("radio", { name: "Bold" }).click({ timeout: mostWait });
  await page.locator("#photo-looks").getByRole("radio", { name: "Vivid" }).click();
  await startExport(page, "JPEG", "Large print");
  await expect.poll(workersAlive, { timeout: mostWait }).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(workersAlive).toBe(0);
  await asBefore();
  await exportPicture(page, "JPEG", "Large print");
});

for (const [when, script] of [["at its start", `throw new Error("on purpose");`], ["with its first rows", `onmessage = () => { throw new Error("on purpose"); };`]] as const)
  test(`a poster is saved when every worker that changes its colors fails ${when}`, async ({ page, browserName }) => {
    test.skip(browserName === "firefox", MINUTES_FOR_FILTERS);
    test.setTimeout(6 * mostWait);
    await beforePictureWorker(page, `{
      const { Worker } = self;
      self.Worker = class extends Worker { constructor() { super(URL.createObjectURL(new Blob([${JSON.stringify(script)}]))); new BroadcastChannel("started").postMessage(1); } };
    }`);
    await page.evaluate(() => {
      const counted = Object.assign(window, { started: 0 });
      new BroadcastChannel("started").onmessage = () => counted.started++;
    });
    await withoutPreviews(page);
    await choose(page, await generatePhotos(page, photos));
    await page.locator("aside > details > summary", { hasText: "Filters and effects" }).click();
    await page.locator("#filter-groups").getByRole("radio", { name: "Bold" }).click({ timeout: mostWait });
    await page.locator("#photo-looks").getByRole("radio", { name: "Vivid" }).click();
    await exportPicture(page, "JPEG", "Large print");
    expect(await page.evaluate(() => (window as unknown as { started: number }).started)).toBeGreaterThan(1);
  });

/** One color above the middle and one below it, in each photo's place. */
async function expectPhotosIn(page: Page, file: Buffer): Promise<void> {
  const saved = await openSaved(page, file);
  const cells = cellsOf(collageFrom(startingChoices, photos.length));
  const by = saved.width / collageFrom(startingChoices, photos.length).canvas.width;
  const points = cells.flatMap(([x, y, width, height]) => [0.25, 0.75].map((part) => [(x! + width! / 2) * by, (y! + height! * part) * by] as const));
  const seen = await saved.colorsAt(points);
  const wanted = photos.flatMap(({ topColor, color }) => [topColor ?? color, color]).map((hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)));
  for (const [i, color] of wanted.entries()) {
    if (photos[i >> 1]!.orientation) continue; // Its colors are beside each other.
    for (const [channel, value] of color.entries()) expect(Math.abs(seen[i]![channel]! - value), `${i}`).toBeLessThan(12);
  }
}

/** Adds the photos from the disk and waits until Quilto has kept what it can. */
async function addFromDisk(page: Page, folder: string, areKept = true): Promise<string[]> {
  const files = await generatePhotos(page, photos);
  const paths = files.map(({ name }) => join(folder, name));
  await Promise.all(files.map(({ buffer }, i) => writeFile(paths[i]!, buffer)));
  await page.locator("#choose-photos").setInputFiles(paths);
  await expect(page.locator("#keeping")).toHaveText(areKept ? "Kept on this device" : "Not all kept", { timeout: 20_000 });
  return paths;
}

test("photos whose files are gone are saved from the kept copies, also when they go halfway, and can still be looked at", async ({ playwright, browserName, baseURL, page: given }, testInfo) => {
  test.slow();
  // In a private window, Chromium stores no copy of a file, only where it is.
  const context = browserName === "chromium" ? await playwright.chromium.launchPersistentContext(testInfo.outputPath("profile"), { args: ["--enable-unsafe-swiftshader"], acceptDownloads: true }) : undefined;
  try {
    const page = context ? await context.newPage() : given;
    await page.goto(baseURL!);
    const letGo = await holdSaving(page);
    const paths = await addFromDisk(page, testInfo.outputPath());
    const started = page.waitForEvent("worker", (worker) => worker.url().startsWith("blob:"));
    const saving = exportPicture(page, "PNG", "Full quality");
    await (await started).evaluate(() => 0);
    await page.waitForTimeout(500); // It has found by then that all can be read.
    for (const path of paths) await rm(path);
    letGo();
    await expectPhotosIn(page, await saving);

    letGo();
    await expectPhotosIn(page, await exportPicture(page, "PNG", "Full quality"));
    await expect(page.locator("#saving-result-text")).toHaveText("Your picture is now in Downloads");

    await page.getByRole("button", { name: "All photos" }).click();
    await page.locator("#photo-list").focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.locator("#look-title")).toContainText("a.jpg");
    await expect(page.locator("#look-photos [data-photo=large]").first()).toBeAttached();
  } finally {
    await context?.close();
  }
});

test("photos whose files get other photos of the same size are saved as they were added", async ({ playwright, browserName, baseURL, page: given }, testInfo) => {
  test.slow();
  // As above. Chromium and WebKit refuse to read such files, and Firefox gives what is in them now.
  const context = browserName === "chromium" ? await playwright.chromium.launchPersistentContext(testInfo.outputPath("profile"), { args: ["--enable-unsafe-swiftshader"], acceptDownloads: true }) : undefined;
  try {
    const page = context ? await context.newPage() : given;
    await page.goto(baseURL!);
    const paths = await addFromDisk(page, testInfo.outputPath());
    const others = await generatePhotos(page, photos.map((photo) => ({ ...photo, color: "#ffffff", topColor: "#ffffff" })));
    await Promise.all(others.map(({ buffer }, i) => writeFile(paths[i]!, buffer)));
    await expectPhotosIn(page, await exportPicture(page, "PNG", "Full quality"));
  } finally {
    await context?.close();
  }
});

test("when no file can be read before a photo that hasn't arrived, a save says so, and what helps", async ({ page }) => {
  test.slow();
  await page.route(/assets\/(start|faces-on-collage)-.*\.js/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, body: (await answer.text()).replaceAll(/\b3e4\b|\b30000\b/g, "3000") });
  });
  await page.reload();
  await choose(page, await generatePhotos(page, photos));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.evaluate(() => {
    const { slice } = Blob.prototype;
    Blob.prototype.slice = function (start, end, type) {
      return Object.assign(slice.call(this, start, end, type), this instanceof File && { arrayBuffer: () => new Promise(() => {}) });
    };
  });
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "late.jpg", width: 300, height: 200, color: "#20a040" }]));
  await expect(page.locator("#skipped-summary")).toContainText("1 photo hasn’t arrived yet", { timeout: 20_000 });
  await startExport(page, "PNG", "Quick share");
  await expect(page.locator("#saving-result-text")).toHaveText(`Nothing was saved. The files of ${photos.length} photos don’t answer. Quilto may not be able to read them before the photos that haven’t arrived yet are here. If those don’t come, close the browser, open Quilto again, then export. Your collage is kept on this device, unless this is a private window.`, { timeout: 60_000 });
  await expect(page.locator("#unreadable-names li")).toHaveCount(photos.length);
});

for (const isKept of [true, false]) {
  const outcome = isKept ? "saved from the kept copy after a moment" : "named when there is no kept copy";
  const problem = "Nothing was saved. The file b.jpg can’t be read now. It may have been moved, deleted or changed. Put it back or remove the photo, then export again.";

  test(`a photo whose file never answers is ${outcome}`, async ({ page }, testInfo) => {
    test.slow();
    if (!isKept) await leaveNoRoomForOriginals(page);
    await addFromDisk(page, testInfo.outputPath(), isKept);
    await page.evaluate(() => {
      const { slice } = Blob.prototype;
      const asked = Object.assign(window, { timesAsked: 0 });
      let silent: Blob | undefined;
      Blob.prototype.slice = function (start, end, type) {
        const part = slice.call(this, start, end, type);
        if (this instanceof File && this.name === "b.jpg" && end === 1) silent ??= this; // The chosen one is asked first.
        if (this === silent) part.arrayBuffer = () => (asked.timesAsked++, new Promise(() => {}));
        return part;
      };
    });
    if (isKept) {
      await expectPhotosIn(page, await exportPicture(page, "PNG", "Full quality"));
      await expectPhotosIn(page, await exportPicture(page, "JPEG", "Full quality"));
      expect(await page.evaluate(() => (window as unknown as { timesAsked: number }).timesAsked)).toBe(1); // Each question takes a place of the browser for good.
      return;
    }
    await startExport(page, "PNG", "Quick share");
    await expect(page.locator("#saving-result-text")).toHaveText(problem, { timeout: 45_000 });
  });

  test(`a photo whose file falls silent while it is decoded is ${outcome}`, async ({ page }, testInfo) => {
    test.slow();
    if (!isKept) await leaveNoRoomForOriginals(page);
    await beforePictureWorker(page, `{
      const { slice, stream } = Blob.prototype;
      let silent, slow;
      addEventListener("message", ({ data }) => ({ file: silent, kept: slow } = data.picture.photos.find(({ file, kept }) => file.name === "b.jpg" && ${isKept ? "kept" : "!kept"}) ?? {}));
      // There is nothing else to read instead of the kept copy, so it may take longer.
      let readyAt;
      const later = async (read) => (await new Promise((resolve) => setTimeout(resolve, (readyAt ??= Date.now() + 7500) - Date.now())), read());
      const never = () => (console.log("Asked b.jpg"), new Promise(() => {}));
      Blob.prototype.slice = function (start, end) {
        const part = slice.call(this, start, end);
        if (this === silent) part.arrayBuffer = never;
        if (this === slow) part.arrayBuffer = () => later(() => Blob.prototype.arrayBuffer.call(part));
        return part;
      };
      const create = createImageBitmap;
      globalThis.createImageBitmap = (file, ...rest) => (file === silent ? never() : file === slow ? later(() => create(file, ...rest)) : create(file, ...rest));
      Blob.prototype.stream = function () {
        return this === silent ? new ReadableStream({ pull: never }) : stream.call(this);
      };
    }`);
    let timesAsked = 0;
    page.on("console", (message) => (timesAsked += Number(message.text() === "Asked b.jpg")));
    await addFromDisk(page, testInfo.outputPath(), isKept);
    if (isKept) {
      await expectPhotosIn(page, await exportPicture(page, "PNG", "Full quality"));
      const before = timesAsked;
      expect(before).toBeGreaterThan(0);
      await expectPhotosIn(page, await exportPicture(page, "JPEG", "Full quality"));
      expect(timesAsked).toBe(before); // Each question takes a place of the browser for good.
      return;
    }
    await startExport(page, "PNG", "Quick share");
    await expect(page.locator("#saving-result-text")).toHaveText(problem, { timeout: 50_000 });
  });
}

test("photos whose files are gone or changed are named, and nothing is saved", async ({ page }) => {
  await leaveNoRoomForOriginals(page);
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const files = await generatePhotos(page, photos.map((spec, i) => (i === 1 ? { ...spec, name: "<b>b.jpg" } : spec)));
    const paths = files.map(({ name }) => join(folder, name));
    await Promise.all(files.map(({ buffer }, i) => writeFile(paths[i]!, buffer)));
    await page.locator("#choose-photos").setInputFiles(paths);
    await expect(page.locator("#status")).toContainText("Added");
    let downloads = 0;
    page.on("download", () => downloads++);

    await rm(paths[0]!);
    await startExport(page, "PNG", "Quick share");
    await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. The file a.jpg can’t be read now. It may have been moved, deleted or changed. Put it back or remove the photo, then export again.");
    await expect(page.getByText("Show file names")).toBeHidden();
    await writeFile(paths[1]!, files[3]!.buffer);
    await startExport(page, "PNG", "Quick share");
    await expect(page.locator("#saving-result-text")).toContainText("The files of 2 photos");
    await page.getByText("Show file names").click();
    await expect(page.locator("#unreadable-names li")).toHaveText(["a.jpg", "<b>b.jpg"]);
    expect(await storedPictures(page)).toBe(0);
    expect(downloads).toBe(0);
    await page.locator("#dismiss-saving-result").click();
    await expect(page.locator("#saving-result")).toBeHidden();
    await expect(page.getByRole("button", { name: "Export" })).toBeFocused();
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("running out of room says so and leaves nothing behind", async ({ page }) => {
  // This disk is full after 10,000 bytes. Firefox makes this picture smaller than Chromium, with 19,884 bytes. It has to be more than the disk takes.
  await beforePictureWorker(page, `{
    let written = 0;
    const write = FileSystemSyncAccessHandle.prototype.write;
    FileSystemSyncAccessHandle.prototype.write = function (bytes) {
      written += bytes.length;
      if (written > 10_000) throw new DOMException("full", "QuotaExceededError");
      return write.call(this, bytes);
    };
  }`);
  await choose(page, await generatePhotos(page, photos));
  await startExport(page, "PNG", "Full quality");
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. There isn’t enough free space on this device. Free some space or pick a smaller size.");
  expect(await storedPictures(page)).toBe(0);
});

test("a worker that fails says so", async ({ page }) => {
  await beforePictureWorker(page, "throw new Error('no worker, on purpose');");
  await choose(page, await generatePhotos(page, photos));
  await startExport(page, "PNG", "Full quality");
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. Something went wrong. Try again, or pick a smaller size.");
  await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
});

test("graphics that stop during a save are told, and the picture can be made again in the same size", async ({ page }) => {
  const asBefore = await beforePictureWorker(page, `{
    const { getContext } = OffscreenCanvas.prototype;
    OffscreenCanvas.prototype.getContext = function (kind, ...rest) {
      const context = getContext.call(this, kind, ...rest);
      if (kind === "webgl2" && this.width > 1) setTimeout(() => context.getExtension("WEBGL_lose_context")?.loseContext());
      return context;
    };
  }`);
  await choose(page, await generatePhotos(page, photos));
  await page.locator("#preset-strip").getByRole("radio", { name: "Snapshots" }).click(); // With shadows, which need them.
  await startExport(page, "PNG", "Full quality");
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. The graphics of this device stopped. Trying again usually helps.", { timeout: mostWait });
  expect(await storedPictures(page)).toBe(0);
  await asBefore();
  const download = page.waitForEvent("download", { timeout: mostWait });
  await page.getByRole("button", { name: "Make the picture again" }).click();
  await download;
  await expect(page.locator("#saving-result-text")).toHaveText("Your picture is now in Downloads");
});

test("a worker that crashes halfway says so and leaves nothing behind", async ({ page }) => {
  // While it decodes the photos.
  await beforePictureWorker(page, `{
    const open = FileSystemFileHandle.prototype.createSyncAccessHandle;
    FileSystemFileHandle.prototype.createSyncAccessHandle = function () {
      queueMicrotask(() => { throw new Error("crash on purpose"); });
      return open.call(this);
    };
  }`);
  await choose(page, await generatePhotos(page, photos));
  await startExport(page, "PNG", "Full quality");
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. This device couldn’t make the picture. Close other tabs and apps, then try again.");
  await expect.poll(() => storedPictures(page)).toBe(0);
  // For a report: each try, and never a name.
  const details = await copyDetails(page);
  expect(details).toMatch(/^2400 × 1600 png, \d+ photos, usual memory, at \d+%: (Uncaught )?Error: crash on purpose\n2400 × 1600 png, \d+ photos, least memory, .*crash on purpose\n(.*\n)+Mozilla/);
  for (const { name } of photos) expect(details).not.toContain(name);
});

/** What it gives to the clipboard, which only Chromium lets a test read. */
async function copyDetails(page: Page): Promise<string> {
  await page.evaluate(() => Object.defineProperty(navigator.clipboard, "writeText", { value: async (text: string) => void Object.assign(window, { copied: text }) }));
  await page.getByRole("button", { name: "Copy details" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  return page.evaluate(() => (window as unknown as { copied: string }).copied);
}

test("a large picture is encoded beside the drawing, and the file is the same without that", async ({ page }) => {
  test.slow();
  // Only its script can say that it runs. WebKit doesn't tell what a worker of a worker writes to the console, and can use a script again that it has from before.
  await page.addInitScript(() => {
    const counted = Object.assign(window, { encoding: 0 });
    new BroadcastChannel("encoding").onmessage = () => counted.encoding++;
  });
  const running = () => page.evaluate(() => (window as unknown as { encoding: number }).encoding);
  await page.route(/encoding-worker/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "cache-control": "no-store" }, body: `new BroadcastChannel("encoding").postMessage("runs");${await response.text()}` });
  });
  await choose(page, await generatePhotos(page, photos));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 }); // Or only small copies are there after the reload.
  const files = async () => [await exportPicture(page, "PNG", "Large print"), await exportPicture(page, "JPEG", "Large print")];
  await page.reload();
  const beside = await files();
  expect(await running()).toBe(2);
  await page.route(/encoding-worker/, (route) => route.abort());
  await page.reload();
  const inBetween = await files();
  expect(await running()).toBe(0);
  for (const [i, file] of beside.entries()) expect(file.equals(inBetween[i]!)).toBe(true);
});

/** A device that has no memory for a canvas with more pixels than this. */
const withoutRoomFor = (pixels: number) => `{
  const { getContext } = OffscreenCanvas.prototype;
  OffscreenCanvas.prototype.getContext = function (...asked) {
    return this.width * this.height > ${pixels} ? null : getContext.apply(this, asked);
  };
}`;

test("where there is no memory for the usual way, the same picture is made in smaller steps", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  const usual = await exportPicture(page, "PNG", "Full quality");
  await beforePictureWorker(page, withoutRoomFor(2_100_000));
  const inSteps = await exportPicture(page, "PNG", "Full quality");
  await expect(page.locator("#saving-result-text")).toHaveText("Your picture is now in Downloads");
  expect(inSteps.subarray(16, 24)).toEqual(usual.subarray(16, 24)); // Width and height.
});

for (const failing of ["chosen file", "chosen and kept file"] as const)
  test(`a photo that is there but can't be decoded from its ${failing} is ${failing === "chosen file" ? "saved from the kept one, in one try" : "named after every try"}`, async ({ page }, testInfo) => {
    await beforePictureWorker(page, `{
      console.log("Try to save");
      let broken = [];
      addEventListener("message", ({ data }) => {
        const { file, kept } = data.picture.photos.find(({ file, kept }) => file.name === "b.jpg" && kept);
        broken = ${failing === "chosen file" ? "[file]" : "[file, kept]"};
      });
      const create = createImageBitmap;
      globalThis.createImageBitmap = (file, ...rest) => (broken.includes(file) ? Promise.reject(new DOMException("The source image could not be decoded.", "InvalidStateError")) : create(file, ...rest));
    }`);
    let tries = 0;
    page.on("console", (message) => (tries += Number(message.text() === "Try to save")));
    await addFromDisk(page, testInfo.outputPath(), true);
    if (failing === "chosen file") {
      await expectPhotosIn(page, await exportPicture(page, "PNG", "Full quality"));
      expect(tries).toBe(1);
      return;
    }
    await startExport(page, "PNG", "Full quality");
    await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. The photo b.jpg couldn’t be opened. Close other tabs and apps, then export again. If that doesn’t help, remove the photo.");
    expect(tries).toBeGreaterThan(1); // It can have been for want of memory.
  });

test("where a size can't be made, a smaller one is saved and the message says so", async ({ page }) => {
  await beforePictureWorker(page, `Object.defineProperty(OffscreenCanvas.prototype, "getContext", { value: ((getContext) => function (...asked) {
    return this.width > 2000 ? null : getContext.apply(this, asked);
  })(OffscreenCanvas.prototype.getContext) });`);
  await choose(page, await generatePhotos(page, photos));
  const picture = await exportPicture(page, "PNG", "Full quality");
  expect([picture.readUInt32BE(16), picture.readUInt32BE(20)]).toEqual([1620, 1080]);
  await expect(page.locator("#saving-result-text")).toHaveText("Your picture is now in Downloads, but smaller than you chose: 1620 × 1080 pixels. This device couldn’t make the larger one.");
  await expect(page.getByRole("button", { name: "Copy details" })).toBeHidden();
  expect(await storedPictures(page)).toBe(1); // Nothing is left of the tries before.
});

test("a size that is made instead has its own name, and the message still says so after a change", async ({ page }) => {
  await page.addInitScript(() => Object.assign(navigator, { canShare: () => true, share: async () => {} }));
  await page.reload();
  await beforePictureWorker(page, `{
    const { getContext } = OffscreenCanvas.prototype;
    const go = fetch(self.origin + "/go-on");
    globalThis.createImageBitmap = ((create) => async (...asked) => (await go, create(...asked)))(createImageBitmap);
    OffscreenCanvas.prototype.getContext = function (...asked) { return this.width > 2500 ? null : getContext.apply(this, asked); };
  }`);
  let goOn = () => {};
  const untilChanged = new Promise<void>((resolve) => (goOn = resolve));
  await page.route("**/go-on", async (route) => (await untilChanged, route.fulfill({ body: "" })));
  await choose(page, await generatePhotos(page, photos));
  const download = page.waitForEvent("download", { timeout: 40_000 });
  await startExport(page, "PNG", "Large print");
  await page.locator("#preset-strip").getByRole("radio", { name: "Classic" }).click();
  goOn();
  expect((await download).suggestedFilename()).toMatch(/^Quilto photo \d{4}-\d\d-\d\d\.png$/);
  await expect(page.locator("#saving-result-text")).toHaveText("Saved, but smaller than you chose: 2400 × 1600 pixels. This device couldn’t make the larger one. Your collage has changed since.");
});

test("a save that was cut off is told once at the next visit, and the next one takes the least memory", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  const letGo = await holdSaving(page);
  await startExport(page, "PNG", "Full quality");
  expect(await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("saving-")).map(([, value]) => value))).toEqual(['{"kind":"picture","hasDied":true}']);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload(); // The person did this, so it says nothing about memory.
  letGo();
  const message = page.locator("#saving-result-text");
  const said = "Your picture was not saved, because Quilto was closed before it was ready. Export again, and pick a smaller size if that happens once more.";
  await expect(message).toHaveText(said, { timeout: mostWait }); // Once the last collage is back, which takes a busy machine seconds.
  for (const [width, height] of [[1200, 800], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await expectReadable(page);
  }
  const note = page.locator("#kept-note");
  await note.evaluate((message: HTMLElement) => {
    message.querySelector("span")!.textContent = "Your last collage is back. It stays on this device. Of 12 photos only small copies are here. Add the photos again to have them whole.";
    message.hidden = false;
  });
  await expect(note).toBeHidden(); // One at a time where there is little room.
  await page.locator("#dismiss-saving-result").click();
  await expect(note).toBeVisible();
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText(`${photos.length} photos`);
  await expect(message).toBeHidden();

  await page.evaluate(() => localStorage.setItem("saving-of-a-page-that-died", JSON.stringify({ kind: "picture", hasDied: true })));
  await page.reload();
  await expect(message).toHaveText(said, { timeout: mostWait }); // Once the last collage is back, which takes a busy machine seconds.
  await page.unrouteAll();
  await page.route(/picture-worker/, (route) => route.fulfill({ contentType: "text/javascript", body: "postMessage({ progress: 0 }); throw new Error('memory, on purpose');" }));
  await startExport(page, "PNG", "Quick share");
  const details = await copyDetails(page);
  expect(details).toContain("least memory");
  expect(details).not.toContain("usual memory");
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("saving-")))).toEqual([]);
});

test("a save that fails while the page is about to go begins again when the person stays", async ({ page }) => {
  let leave = () => {};
  const isLeaving = new Promise<void>((resolve) => (leave = resolve));
  let tries = 0;
  await page.route("**/begins", async (route) => {
    const isFirst = tries++ < 2; // Each save tries twice.
    await isLeaving;
    await route.fulfill({ body: isFirst ? "fails" : "works" });
  });
  await beforePictureWorker(page, `{ // As WebKit breaks off reading then.
    const begins = fetch(self.origin + "/begins").then((answer) => answer.text());
    const create = createImageBitmap;
    globalThis.createImageBitmap = async (...args) => {
      if (await begins === "fails") throw new DOMException("Broken off", "InvalidStateError");
      return create(...args);
    };
  }`);
  await choose(page, await generatePhotos(page, photos));
  const download = page.waitForEvent("download", { timeout: 20_000 });
  await startExport(page, "PNG", "Quick share");
  await expect(page.locator("#saving")).toBeVisible();
  const asks = () => page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })));
  expect(await asks()).toBe(true);
  leave();
  await download;
  expect(tries).toBe(3);
  await expect(page.locator("#saving-result-text")).toHaveText("Your picture is now in Downloads");
});

test("on a phone, the message about many files that are gone can be read in full", async ({ page }) => {
  const letGo = await holdSaving(page, "unreadable");
  await choose(page, await generatePhotos(page, photos));
  await startExport(page, "PNG", "Full quality");
  letGo();
  await expect(page.locator("#saving-result-text")).toContainText("photos can’t be read now. They may have been moved, deleted or changed. Put them back or remove the photos, then export again.");
  for (const [width, height] of [[390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await expectReadable(page);
  }
});

/** Nothing of the message is cut off, and its buttons are below it. */
async function expectReadable(page: Page): Promise<void> {
  await expect.poll(() => page.locator("#saving-result-text").evaluate((text) => {
    const { top, bottom, left, right } = text.getBoundingClientRect();
    return text.scrollHeight <= text.clientHeight + 1 && top >= 0 && left >= 0 && right <= innerWidth && bottom <= innerHeight;
  })).toBe(true);
  if (page.viewportSize()!.width > 400) return;
  await expect.poll(() => page.locator("#dismiss-saving-result").evaluate((button) =>
    button.getBoundingClientRect().top >= document.querySelector("#saving-result-text")!.getBoundingClientRect().bottom - 1)).toBe(true);
}

test("a saved picture is kept for an hour and removed on a later visit", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await exportPicture(page, "PNG", "Quick share");
  await page.reload();
  await page.waitForTimeout(300);
  expect(await storedPictures(page)).toBe(1);
  await page.addInitScript(() => {
    const { now } = Date;
    Date.now = () => now() + 61 * 60 * 1000;
  });
  await page.reload();
  await expect.poll(() => storedPictures(page)).toBe(0);
});

test("a program with its own way to save gets the picture, and the message says what came of it", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await page.evaluate(() => {
    const answers = ["<b>Trips</b>", undefined, new DOMException("", "QuotaExceededError"), new DOMException("", "NoModificationAllowedError")];
    window.saveFile = async (file, name) => {
      Object.assign(window, { given: [name, (file as Blob).type, (file as Blob).size > 1000] });
      const answer = answers.shift();
      if (answer instanceof DOMException) throw answer;
      return answer;
    };
  });
  let downloads = 0;
  page.on("download", () => downloads++);
  const save = async () => {
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("button", { name: "Save image" }).click();
  };
  const message = page.locator("#saving-result-text");
  await save();
  await expect(message).toHaveText("Your picture is now in <b>Trips</b>");
  expect(await page.evaluate(() => (window as unknown as { given: unknown }).given)).toEqual([expect.stringMatching(/^Quilto photo \d{4}-\d\d-\d\d\.png$/), "image/png", true]);
  await save(); // The dialog for the place is closed.
  await expect(page.locator("#status")).toHaveText("Export canceled");
  await expect(message).toBeHidden();
  await save();
  await expect(message).toContainText("There isn’t enough free space");
  await save();
  await expect(message).toContainText("pick another one");
  expect(downloads).toBe(0);
});

test("canceling while the picture is written stops it, and nothing is heard of it later", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await page.evaluate(() => {
    const calls: { signal: AbortSignal; resolve: (folder: string) => void; reject: (error: unknown) => void }[] = [];
    Object.assign(window, { calls });
    window.saveFile = (_file, _name, signal) => new Promise((resolve, reject) => void calls.push({ signal, resolve, reject }));
  });
  const isAborted = (i: number) => page.evaluate((at) => (window as any).calls[at]?.signal.aborted as boolean | undefined, i);
  const save = async () => {
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("button", { name: "Save image" }).click();
  };
  const message = page.locator("#saving-result-text");
  for (const i of [0, 1]) {
    await save();
    await expect.poll(() => isAborted(i)).toBe(false);
    await page.locator("#cancel-saving").click();
    expect(await isAborted(i)).toBe(true);
  }
  await save();
  await expect.poll(() => isAborted(2)).toBe(false);
  await page.evaluate(() => {
    const { calls } = window as any;
    calls[0].resolve("Trips");
    calls[1].reject(new DOMException("", "NoModificationAllowedError"));
  });
  await page.waitForTimeout(300);
  await expect(message).toBeHidden();
  await expect(page.locator("#saving")).toBeVisible();
  expect(await isAborted(2)).toBe(false);
  await page.evaluate(() => (window as any).calls[2].resolve("Holidays"));
  await expect(message).toHaveText("Your picture is now in Holidays");
});

test("a browser without private storage still saves", async ({ page }) => {
  await beforePictureWorker(page, `navigator.storage.getDirectory = () => Promise.reject(new DOMException("private window", "SecurityError"));`);
  await choose(page, await generatePhotos(page, photos));
  const saved = await openSaved(page, await exportPicture(page, "PNG", "Quick share"));
  expect(saved.width).toBe(1620);
  expect(await storedPictures(page)).toBe(0);
});

test("several exports keep no worker, and their files go after a minute", async ({ page }) => {
  test.slow(); // Five pictures.
  await withClock(page);
  await choose(page, await generatePhotos(page, photos));
  for (const name of ["Gallery", "Classic", "Gallery", "Classic", "Gallery"]) { // Without a change, the same file is used again.
    await page.locator("#preset-strip").getByRole("radio", { name }).click();
    await exportPicture(page, "PNG", "Quick share");
  }
  expect(await storedPictures(page)).toBe(5);
  // All surfaces share one, which stays. It is there as soon as one of their presets is in sight.
  await expectNoWorkersOfExports(page);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 3000); // Its message is still there then, except on a very slow machine.
  await page.locator("#preset-strip").getByRole("radio", { name: "Classic" }).click(); // Until now, the last one could be saved again.
  await page.clock.runFor(61_000);
  await expect.poll(() => storedPictures(page)).toBe(0);
});

test("the message at the end of a long save stays until the person is back", async ({ page }) => {
  await withClock(page);
  const letDraw = await holdSaving(page);
  await choose(page, await generatePhotos(page, photos));
  await startExport(page, "PNG", "Quick share");
  await expect(page.locator("#saving")).toBeVisible();
  await page.clock.runFor(11_000);
  letDraw();
  const message = page.locator("#saving-result");
  await expect(message).toContainText("Your picture is now in Downloads");
  await page.clock.runFor(120_000);
  await expect(message).toBeVisible();
  await page.mouse.move(300, 200);
  await page.clock.runFor(4000);
  await expect(message).toBeVisible();
  await page.clock.runFor(4000);
  await expect(message).toBeHidden();
});

test("without a way to share files, nothing offers it", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "canShare", { value: undefined })); // On a Mac, WebKit has one.
  await page.reload();
  await choose(page, await generatePhotos(page, photos));
  await exportPicture(page, "PNG", "Quick share");
  await expect(page.locator("#saving-result")).toBeVisible();
  await expect(page.locator("#share-saved")).toBeHidden();
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByRole("button", { name: "Save image" })).toBeVisible();
  await expect(page.locator("#share-picture")).toBeHidden();
});

test.describe("on a phone that can share files", () => {
  test.use({ viewport: { width: 360, height: 640 }, hasTouch: true });
  const result = "#saving-result";

  /** Stands in for the phone. Like the real one, it only answers right after a tap. After "never" it answers once `answerLate` runs, and "busy" is what browsers say meanwhile. */
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const phone = Object.assign(window, { shared: [] as { name: string; type: string; base64: string }[], answer: "shared", sheets: 0, answerLate: (_isShared: boolean) => {} });
      navigator.canShare = ({ files = [] } = {}) => files.length > 0 && files.every(({ name, type }) => (type === "image/png" && name.endsWith(".png")) || (type === "image/jpeg" && name.endsWith(".jpg")));
      navigator.share = async ({ files = [] } = {}) => {
        if (!navigator.userActivation.isActive || phone.answer === "too large") throw new DOMException("no", "NotAllowedError");
        if (phone.answer === "busy") throw new DOMException("busy", "InvalidStateError");
        phone.sheets++;
        if (phone.answer === "never") return new Promise<void>((resolve, reject) => (phone.answerLate = (isShared) => (isShared ? resolve() : reject(new DOMException("closed", "AbortError")))));
        if (phone.answer === "closed") throw new DOMException("closed", "AbortError");
        for (const file of files) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          phone.shared.push({ name: file.name, type: file.type, base64: btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")) });
        }
      };
    });
    await page.reload();
    await choose(page, await generatePhotos(page, photos));
  });
  const answerWith = (page: Page, answer: string) => page.evaluate((answer) => Object.assign(window, { answer }), answer);
  const shared = (page: Page) => page.evaluate(() => (window as unknown as { shared: { name: string; type: string; base64: string }[] }).shared);
  const prepare = async (page: Page, type: "PNG" | "JPEG") => {
    await page.getByRole("button", { name: "Export" }).tap();
    await openRow(page, "export-file");
    await page.getByRole("radio", { name: "Quick share" }).tap();
    await page.getByRole("radio", { name: type }).tap();
    for (const name of ["Cancel", "Share", "Save image"]) await expect(page.getByRole("dialog").getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
    await page.getByRole("dialog").getByRole("button", { name: "Share", exact: true }).tap();
  };
  const sheets = (page: Page) => page.evaluate(() => (window as unknown as { sheets: number }).sheets);
  const answerLate = (page: Page, isShared: boolean) => page.evaluate((isShared) => (window as unknown as { answerLate: (isShared: boolean) => void }).answerLate(isShared), isShared);
  /** The phone opens its sheet and never says how it went. */
  const shareWithoutAnswer = async (page: Page) => {
    await answerWith(page, "never");
    await prepare(page, "PNG");
    await expect(page.locator(result)).toContainText("ready to share");
    const before = await sheets(page);
    await page.locator("#share-saved").tap();
    expect(await sheets(page)).toBe(before + 1);
  };
  const saveInstead = async (page: Page) => {
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.locator("#save-instead").tap()]);
    expect((await openSaved(page, await readFile(await download.path()))).width).toBe(1620);
    await expect(page.locator(result)).toContainText("Your picture is now in Downloads");
  };
  const downloadsOf = (page: Page) => {
    const names: string[] = [];
    page.on("download", (download) => names.push(download.suggestedFilename()));
    return names;
  };

  for (const type of ["PNG", "JPEG"] as const)
    test(`a ${type} goes to another app without being saved, also after the person looked twice`, async ({ page }) => {
      if (type === "JPEG") await page.setViewportSize({ width: 320, height: 568 });
      await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 }); // So all is there after the reload.
      await withClock(page);
      await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
      const downloads = downloadsOf(page);
      await prepare(page, type);
      await expect(page.locator(result)).toContainText("Your picture is ready to share");
      await expect(page.locator("#saving")).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      await answerWith(page, "closed");
      await page.locator("#share-saved").tap();
      await page.clock.runFor(13_000); // Longer than a message about a saved picture stays.
      await expect(page.locator(result)).toContainText("Your picture is ready to share");
      await answerWith(page, "shared");
      await page.locator("#share-saved").tap();
      await expect(page.locator(result)).toBeHidden();
      await expect(page.locator("#status")).toHaveText("Shared");
      const [file, ...others] = await shared(page);
      expect(others).toEqual([]);
      expect([file!.name, file!.type]).toEqual([expect.stringMatching(type === "PNG" ? /^Quilto .+\.png$/ : /^Quilto .+\.jpg$/), type === "PNG" ? "image/png" : "image/jpeg"]);
      const opened = await openSaved(page, Buffer.from(file!.base64, "base64"));
      expect([opened.width, opened.hasColorProfile]).toEqual([1620, true]);
      expect(downloads).toEqual([]);
    });

  test("a saved picture can be shared from its message", async ({ page }) => {
    const saved = await exportPicture(page, "PNG", "Quick share");
    await expect(page.locator(result)).toContainText("Your picture is now in Downloads");
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toBeHidden();
    expect((await shared(page)).map(({ base64 }) => base64)).toEqual([saved.toString("base64")]);
  });

  test("a picture that was saved isn't made again to share it, until the collage changes", async ({ page }) => {
    const saved = await exportPicture(page, "PNG", "Quick share");
    await page.locator("#dismiss-saving-result").tap();
    // Others are started meanwhile, for the previews.
    await page.evaluate(() => {
      const started: string[] = [];
      Object.assign(window, { started, Worker: class extends Worker { constructor(url: string | URL, options?: WorkerOptions) { super(url, options); started.push(options?.name ?? ""); } } });
    });
    const made = () => page.evaluate(() => (window as unknown as { started: string[] }).started.filter((name) => name === "picture-worker").length);
    await page.getByRole("button", { name: "Export" }).tap();
    await page.locator("#share-picture").tap();
    await expect.poll(async () => (await shared(page)).map(({ base64 }) => base64)).toEqual([saved.toString("base64")]);
    await expect(page.locator(result)).toBeHidden();
    const again = await exportPicture(page, "PNG", "Quick share");
    expect(again.equals(saved)).toBe(true);
    expect(await made()).toBe(0);
    expect(await storedPictures(page)).toBe(1);
    await exportPicture(page, "JPEG", "Quick share");
    expect(await made()).toBe(1);
    await page.locator("#preset-groups").getByRole("radio", { name: "All", exact: true }).evaluate((all: HTMLElement) => all.click());
    await page.locator("#preset-strip").getByRole("radio", { name: "Classic" }).evaluate((preset: HTMLElement) => preset.click());
    await exportPicture(page, "JPEG", "Quick share");
    expect(await made()).toBe(2);
  });

  test("next to a program's own way to save, sharing works too, and Save asks that program again", async ({ page }) => {
    const downloads = downloadsOf(page);
    await page.evaluate(() => {
      const places = ["Trips", undefined, "Holidays"];
      window.saveFile = async (file, name) => ((file as Blob).size > 1000 && /^Quilto .+\.png$/.test(name) ? places.shift() : "a wrong file");
    });
    await answerWith(page, "too large");
    await startExport(page, "PNG", "Quick share");
    await expect(page.locator(result)).toContainText("Your picture is now in Trips");
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toContainText("Sharing didn’t work, but it is in Trips.");
    await page.locator("#preset-strip").getByRole("radio", { name: "Classic" }).evaluate((preset: HTMLElement) => preset.click()); // Or it is shared at once.
    await prepare(page, "PNG");
    await expect(page.locator(result)).toContainText("ready to share");
    await page.locator("#share-saved").tap();
    await page.locator("#save-instead").tap(); // The dialog for the place is closed.
    await expect(page.locator(result)).toContainText("Sharing didn’t work. Save it");
    await page.locator("#save-instead").tap();
    await expect(page.locator(result)).toContainText("Your picture is now in Holidays");
    expect(downloads).toEqual([]);
  });

  const outdated = "Your collage has changed";
  const again = (page: Page) => page.getByRole("button", { name: "Make the picture again" });
  const removePhoto = async (page: Page) => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Remove" }).tap();
  };
  const typeText = async (page: Page, words: string) => {
    await page.locator("#panel-choice [value=text]").tap();
    await page.locator("#add-text").tap();
    await page.keyboard.type(words);
    await page.locator("#stop-typing").evaluate((button: HTMLElement) => button.click()); // Only shown above a real keyboard.
  };
  const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true }).tap();
  /** What is shared is what saving gives now. */
  const expectSharedAsNow = async (page: Page) => {
    await expect(page.locator(result)).toContainText("ready to share");
    await page.locator("#share-saved").tap();
    await expect(page.locator("#status")).toHaveText("Shared");
    const files = (await shared(page)).map(({ base64 }) => base64);
    expect(files).toHaveLength(1);
    expect(files[0] === (await exportPicture(page, "PNG", "Quick share")).toString("base64")).toBe(true);
  };

  for (const [name, change] of [
    ["a photo is removed", removePhoto],
    ["Undo", undo],
    ["another background", async (page: Page) => {
      await page.locator("#panel-choice [value=settings]").tap();
      await page.locator("aside > details > summary", { hasText: "Background" }).tap();
      await page.locator("#color-black").tap();
    }],
    ["a text is typed", async (page: Page) => typeText(page, "Mia")],
  ] as const)
    test(`after ${name}, the picture from before can't be shared, and one tap makes it again`, async ({ page }) => {
      if (name === "Undo") await resizeWindow(page, { width: 320, height: 568 });
      await removePhoto(page); // For Undo.
      await prepare(page, "PNG");
      await expect(page.locator(result)).toContainText("ready to share");
      await change(page);
      await expect(page.locator(result)).toContainText(outdated);
      await expect(page.getByRole("button", { name: "Share", exact: true })).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      for (const button of [again(page), page.locator("#dismiss-saving-result")]) await expect(button).toBeInViewport({ ratio: 1 });
      expect(await page.locator("#saving-result-text").evaluate((text) => text.scrollHeight - text.clientHeight)).toBe(0);
      expect((await page.locator(result).boundingBox())!.height).toBeLessThan(90);
      await again(page).tap();
      await expectSharedAsNow(page);
    });

  test("faces that are found while a picture is made or ready to share wait until it was shared", async ({ page }) => {
    test.slow();
    const bringFaceFinder = await holdFaceFinder(page);
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.getByRole("button", { name: "New collage" }).click();
    await expect(page.locator("#empty")).toBeVisible();
    await choose(page, await generatePhotos(page, [{ name: "low face.jpg", width: 1200, height: 3000, topColor: "#d02020", color: "#2050d0", face: [0.5, 0.8, 0.14] }]));
    await expect(page.locator("#status")).toContainText("Added");
    await inPhotoSize(page);
    await page.getByRole("radio", { name: "Grid" }).click();
    const letDraw = await holdSaving(page);
    await prepare(page, "PNG");
    await expect(page.locator("#saving")).toBeVisible();
    const hasCome = page.context().waitForEvent("requestfinished", (request) => /quilto_faces.*\.wasm/.test(request.url()));
    bringFaceFinder();
    await hasCome;
    await page.waitForTimeout(3000); // Longer than finding a face and a second of quiet take.
    letDraw();
    await expect(page.locator(result)).toContainText("ready to share");
    await page.waitForTimeout(1500);
    expect(await redOnScreen(page)).toBeGreaterThan(150);
    await page.locator("#share-saved").tap();
    await expect(page.locator("#status")).toHaveText("Shared");
    const [file] = await shared(page);
    const saved = await openSaved(page, Buffer.from(file!.base64, "base64"));
    const inset = 0.056 * saved.width + 20;
    expect(await saved.wrongColors([[inset, inset, "#d02020"], [saved.width - inset, inset, "#d02020"]])).toEqual([]);
    await expect.poll(() => redOnScreen(page), { timeout: 10_000 }).toBeLessThan(60);
  });

  test("the way to a note below is in sight beside all buttons, on every width of a phone", async ({ page }) => {
    await resizeWindow(page, { width: 1000, height: 700 });
    await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).tap();
    await page.getByRole("radio", { name: "Your own", exact: true }).tap();
    await page.getByRole("radio", { name: "Centimeters" }).tap();
    await typeSide(page, "Width", "120");
    await typeSide(page, "Height", "90");
    const dialog = page.getByRole("dialog", { name: "Export your collage" });
    const goToNote = dialog.getByRole("button", { name: "Note below" });
    for (const width of [320, 360, 390, 430, 479, 480]) {
      await resizeWindow(page, { width, height: width < 480 ? 420 : 320 });
      await page.getByRole("button", { name: "Export" }).tap();
      await openRow(page, "export-file"); // Now the note is below the choices.
      await dialog.evaluate((content) => content.scrollTo(0, 0));
      for (const name of ["Note below", "Cancel", "Share", "Save image"]) await expect(dialog.getByRole("button", { name, exact: true }), `${name}, ${width}`).toBeInViewport({ ratio: 1 });
      const place = (await goToNote.boundingBox())!;
      await page.touchscreen.tap(place.x + place.width / 2, place.y + place.height / 2); // A tap by its name scrolls first.
      await expect(dialog.locator("#print-note")).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Escape");
    }
  });

  test("a picture with a text in the device's font can be shared until the right font is there", async ({ page }) => {
    await page.route(/montserrat.*woff2/, (route) => route.abort());
    await typeText(page, "Mia");
    await prepare(page, "PNG");
    await expect(page.locator(result)).toContainText("Ready to share, as you see it here: the font of a text couldn’t be loaded.");
    await expect(page.locator("#share-saved")).toBeInViewport({ ratio: 1 });
    await page.unroute(/montserrat.*woff2/);
    await page.getByRole("button", { name: "Export" }).tap(); // Tries again.
    await expect(page.locator(result)).toContainText(outdated);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).tap();
    await again(page).tap();
    await expectSharedAsNow(page);
  });

  test("one font file that arrives is enough for a picture from before to be outdated", async ({ page }) => {
    await typeText(page, "Mia МОРЕ");
    await kept(page, 1200);
    // The frame of a kept text stays as wide as it is, so only the letters change.
    await page.route(/montserrat.*woff2/, (route) => route.abort());
    await page.reload();
    await expect(page.locator("#collage")).toBeVisible();
    await prepare(page, "PNG");
    await expect(page.locator(result)).toContainText("Ready to share, as you see it here: the font of a text couldn’t be loaded.");
    await page.unroute(/montserrat.*woff2/);
    await page.route(/montserrat-cyrillic/, (route) => route.abort());
    await page.getByRole("button", { name: "Export" }).tap(); // Tries again.
    await expect(page.locator(result)).toContainText(outdated);
  });

  test("a font file without letters of the text leaves the picture ready", async ({ page }) => {
    test.slow(); // It loads the page twice.
    await typeText(page, "МОРЕ");
    await kept(page, 1200);
    let letIn = () => {};
    const isHeld = new Promise<void>((resolve) => (letIn = resolve));
    await page.route(/montserrat-latin-(?!ext)/, async (route) => { // The page can ask for it at any time.
      await isHeld;
      await route.continue();
    });
    await page.reload({ waitUntil: "domcontentloaded" }); // The rest of the page would wait for that file.
    await expect(page.locator("#collage")).toBeVisible();
    await prepare(page, "PNG");
    await expect(page.locator(result)).toContainText("ready to share");
    await page.locator("#panel-choice [value=text]").tap(); // Its buttons show each font.
    const hasLatin = () => page.evaluate(() => [...document.fonts].some(({ family, unicodeRange, status }) => family.includes("quilto-montserrat") && /^U\+0+-0*FF\b/i.test(unicodeRange) && status === "loaded"));
    expect(await hasLatin()).toBe(false);
    letIn();
    await expect.poll(hasLatin).toBe(true);
    await page.waitForTimeout(500);
    await expect(page.locator(result)).toContainText("ready to share");
  });

  test("picking a photo, locking it and moving the view leave the picture ready", async ({ page }) => {
    await prepare(page, "PNG");
    await expect(page.locator(result)).toContainText("ready to share");
    const canvas = page.locator("#collage");
    await canvas.focus();
    await page.keyboard.press("Enter");
    await openMore(page);
    await page.getByRole("button", { name: "Lock place" }).tap();
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveAttribute("title", "Undo: Lock photo");
    await canvas.hover();
    await page.mouse.wheel(0, 40);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -200);
    await page.keyboard.up("Control");
    await expectSharedAsNow(page);
  });

  test("a change while the picture is being made stops it", async ({ page }) => {
    const letDraw = await holdSaving(page);
    await prepare(page, "PNG");
    await expect(page.locator("#saving")).toContainText("Preparing your collage");
    await removePhoto(page);
    await expect(page.locator("#saving")).toBeHidden();
    await expect(page.locator(result)).toContainText(outdated);
    letDraw();
    await expect.poll(() => storedPictures(page)).toBe(0);
    await expect(page.locator(result)).toContainText(outdated);
    for (const _ of ["the next one", "the one that it is compared with"]) letDraw();
    await again(page).tap();
    await expectSharedAsNow(page);
  });

  test("undoing the photos while the picture is being made leaves no message", async ({ page }) => {
    await holdSaving(page);
    await prepare(page, "PNG");
    await expect(page.locator("#saving")).toBeVisible();
    await page.locator("#undo").tap();
    for (const message of ["#saving", result]) await expect(page.locator(message)).toBeHidden();
  });

  test("a saved picture can't be shared after a change, during the save or later, and is saved again", async ({ page }) => {
    const letDraw = await holdSaving(page);
    const [first] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), (async () => {
      await startExport(page, "PNG", "Quick share");
      await expect(page.locator("#saving")).toBeVisible();
      await removePhoto(page);
      await expect(page.locator("#saving")).toBeVisible();
      letDraw();
    })()]);
    await expect(page.locator(result)).toContainText("Saved, but your collage has changed since");
    letDraw(); // For the next one.
    const [second] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), again(page).tap()]);
    await expect(page.locator(result)).toContainText("Your picture is now in Downloads");
    expect(await readFile(await first.path())).not.toEqual(await readFile(await second.path()));
    await expect(page.locator("#share-saved")).toHaveText("Share");
    await undo(page);
    await expect(page.locator(result)).toContainText("Saved, but your collage has changed since");
    await expect(page.getByRole("button", { name: "Share", exact: true })).toBeHidden();
    expect(await shared(page)).toEqual([]);
  });

  test("a finished picture can't be shared once a photo in it was replaced", async ({ page }) => {
    await prepare(page, "PNG");
    await expect(page.locator(result)).toContainText("Your picture is ready to share");
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Replace with another photo" }).tap()]);
    await chooser.setFiles((await generatePhotos(page, [{ name: "new.jpg", width: 300, height: 200, color: "#101010" }]))[0]!);
    await expect(page.locator(result)).toContainText(outdated);
    await expect(page.getByRole("button", { name: "Share", exact: true })).toBeHidden();
    expect(await shared(page)).toEqual([]);
  });

  test("a picture that the phone doesn't take can be saved instead", async ({ page }) => {
    await answerWith(page, "too large");
    await prepare(page, "PNG");
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toContainText("Sharing didn’t work. Save it instead.");
    await saveInstead(page);
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toContainText("Sharing didn’t work, but it is in Downloads.");
    await expect(page.locator("#share-saved")).toBeHidden();
  });

  test("a smaller size is only advised if there is one", async ({ page }) => {
    await answerWith(page, "too large");
    const shareAtFullQuality = async () => {
      await page.getByRole("button", { name: "Export" }).tap();
      await openRow(page, "export-file");
      await page.getByRole("radio", { name: "Full quality" }).tap();
      await page.getByRole("dialog").getByRole("button", { name: "Share", exact: true }).tap();
      await page.locator("#share-saved").tap();
    };
    await shareAtFullQuality();
    await expect(page.locator(result)).toContainText("Sharing didn’t work. Save it, or try a smaller size.");
    await page.locator("#dismiss-saving-result").tap();

    // This one has no more pixels than are sent in messages, so full quality is the smallest.
    await page.getByRole("radio", { name: "Settings" }).tap();
    await page.locator("aside > details").filter({ hasText: "To share" }).locator("> summary").tap();
    await page.getByRole("radio", { name: "Post 4:5" }).tap();
    await shareAtFullQuality();
    await expect(page.locator(result)).toContainText("Sharing didn’t work. Save it instead.");
  });

  test("a picture that the browser refuses once it is finished can be saved from its message", async ({ page }) => {
    await page.evaluate(() => {
      const { canShare } = navigator;
      navigator.canShare = (shown) => canShare.call(navigator, shown) && shown!.files!.every(({ size }) => size <= 1000);
    });
    await prepare(page, "PNG");
    await expect(page.locator(result)).toContainText("Sharing didn’t work. Save it instead.");
    await expect(page.locator("#share-saved")).toBeHidden();
    await saveInstead(page);
    await expect(page.locator("#share-saved")).toBeHidden();
    expect(await sheets(page)).toBe(0);
  });

  const unanswered = "If it wasn’t shared, share it again or save it.";
  const SECOND_LOOK_MS = 2500;

  test("when the phone never says how sharing went, Share asks first, and then it can be shared again or saved", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await shareWithoutAnswer(page);
    await page.locator("#share-saved").tap(); // By accident, in the same moment.
    await expect(page.locator(result)).toContainText("ready to share");
    await page.waitForTimeout(SECOND_LOOK_MS);
    await page.locator("#share-saved").dblclick(); // The second one is on what is there by then.
    await expect(page.locator(result)).toContainText(unanswered);
    expect(await sheets(page)).toBe(1);
    expect(await page.locator("#saving-result-text").evaluate((text) => text.scrollHeight - text.clientHeight)).toBe(0);
    for (const name of ["Share again", "Save", "Dismiss"]) await expect(page.locator(result).getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    await saveInstead(page);

    // Also of a saved one.
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toContainText("It is in Downloads. If it wasn’t shared, share it again.");
    await expect(page.locator("#save-instead")).toBeHidden();
    await page.waitForTimeout(SECOND_LOOK_MS);
    await answerWith(page, "shared");
    await page.locator("#share-saved").tap();
    await expect(page.locator("#status")).toHaveText("Shared");
    expect(await sheets(page)).toBe(2);
    expect(await shared(page)).toHaveLength(1);
  });

  test("a picture made after a sheet that never answered is shared at once, and its message goes", async ({ page }) => {
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 }); // So all is there after the reload.
    await withClock(page);
    await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
    await shareWithoutAnswer(page);
    await removePhoto(page);
    await expect(page.locator(result)).toContainText(outdated);
    await exportPicture(page, "PNG", "Quick share");
    await page.clock.runFor(14_000);
    await expect(page.locator(result)).toBeHidden();
    await answerWith(page, "shared");
    await page.locator("#preset-strip").getByRole("radio", { name: "Classic" }).evaluate((preset: HTMLElement) => preset.click());
    await prepare(page, "PNG");
    await expectSharedAsNow(page);
  });

  test("an answer that comes late counts: shared, or closed and ready again", async ({ page }) => {
    await shareWithoutAnswer(page);
    await page.waitForTimeout(SECOND_LOOK_MS);
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toContainText(unanswered);
    await page.waitForTimeout(SECOND_LOOK_MS);
    await answerWith(page, "busy"); // The first sheet is still open.
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toContainText("Sharing didn’t work. Save it");
    await answerLate(page, false);
    await expect(page.locator(result)).toContainText("Your picture is ready to share");
    await expect(page.locator("#save-instead")).toBeHidden();

    await answerWith(page, "never");
    await page.locator("#share-saved").tap();
    await page.waitForTimeout(SECOND_LOOK_MS);
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toContainText(unanswered);
    await answerLate(page, true);
    await expect(page.locator(result)).toBeHidden();
    await expect(page.locator("#status")).toHaveText("Shared");
    expect(await sheets(page)).toBe(2);
  });

  test("a browser that still waits for its first sheet refuses every other, and the picture can be saved", async ({ page }) => {
    await shareWithoutAnswer(page);
    await removePhoto(page);
    await answerWith(page, "busy");
    await again(page).tap();
    await expect(page.locator(result)).toContainText("ready to share");
    await page.locator("#share-saved").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(result)).toContainText("Sharing didn’t work. Save it");
    await expect(page.locator("#save-instead")).toBeFocused();
    await saveInstead(page);
  });

  /** A place that takes a while: the picture is there once `finishSaving` runs. */
  const saveSlowly = async (page: Page) => {
    await page.evaluate(() => {
      const saved: { finish?: (folder: string | undefined) => void; times: number } = Object.assign(window, { times: 0 });
      window.saveFile = () => (saved.times++, new Promise<string | undefined>((resolve) => (saved.finish = resolve)));
    });
    await page.locator("#save-instead").tap();
  };
  const finishSaving = (page: Page, folder?: string) => page.evaluate((folder) => (window as unknown as { finish(folder?: string): void }).finish(folder), folder);
  const askedAfterShare = async (page: Page) => {
    await shareWithoutAnswer(page);
    await page.waitForTimeout(SECOND_LOOK_MS);
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toContainText(unanswered);
  };

  test("a picture saved while the first sheet is closed is said to be saved, and Save asks once for a place", async ({ page }) => {
    await askedAfterShare(page);
    await saveSlowly(page);
    await page.locator("#save-instead").tap(); // By accident.
    expect(await page.evaluate(() => (window as unknown as { times: number }).times)).toBe(1);
    await answerLate(page, false);
    await expect(page.locator(result)).toContainText("ready to share");
    await finishSaving(page, "Trips");
    await expect(page.locator(result)).toContainText("Your picture is now in Trips");
  });

  test("a picture saved while it is shared is said to be saved, and can be shared again", async ({ page }) => {
    await askedAfterShare(page);
    await saveSlowly(page);
    await answerLate(page, true);
    await expect(page.locator("#status")).toHaveText("Shared");
    await expect(page.locator(result)).toBeHidden();
    await finishSaving(page, "Holidays");
    await expect(page.locator(result)).toContainText("Your picture is now in Holidays");
    await answerWith(page, "shared");
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toBeHidden();
    expect((await openSaved(page, Buffer.from((await shared(page))[0]!.base64, "base64"))).width).toBe(1620);
  });

  test("a picture saved while the collage changes is said to be saved", async ({ page }) => {
    await askedAfterShare(page);
    await saveSlowly(page);
    await removePhoto(page);
    await expect(page.locator(result)).toContainText(outdated);
    await finishSaving(page, "Trips");
    await expect(page.locator(result)).toContainText("Saved, but your collage has changed since");
  });

  test("a message stays while the sheet that was opened after the question can still answer", async ({ page }) => {
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 }); // So all is there after the reload.
    await withClock(page);
    await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
    await exportPicture(page, "PNG", "Quick share");
    await expect(page.locator(result)).toContainText("Your picture is now in Downloads");
    await answerWith(page, "never");
    await page.locator("#share-saved").tap();
    await page.clock.runFor(SECOND_LOOK_MS);
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toContainText("share it again");
    await page.clock.runFor(SECOND_LOOK_MS);
    await page.locator("#share-saved").tap();
    expect(await sheets(page)).toBe(2);
    await page.locator("#collage").focus();
    await page.mouse.move(1, 1); // A message under the pointer stays anyway.
    await page.clock.runFor(100_000);
    await expect(page.locator(result)).toBeVisible();
    expect(await storedPictures(page)).toBe(1);
    await answerLate(page, true);
    await expect(page.locator("#status")).toHaveText("Shared");
    await expect(page.locator(result)).toBeHidden();
  });

  test("the file stays while it can be shared, also from the dialog, and goes a minute after a change", async ({ page }) => {
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 }); // So all is there after the reload.
    await withClock(page);
    await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
    await prepare(page, "PNG");
    await expect(page.locator(result)).toContainText("ready to share");
    await page.clock.runFor(300_000);
    expect(await storedPictures(page)).toBe(1);
    await page.locator("#share-saved").tap();
    await expect(page.locator(result)).toBeHidden();
    expect((await openSaved(page, Buffer.from((await shared(page))[0]!.base64, "base64"))).width).toBe(1620);
    await page.clock.runFor(300_000);
    expect(await storedPictures(page)).toBe(1);
    await page.locator("#preset-strip").getByRole("radio", { name: "Classic" }).evaluate((preset: HTMLElement) => preset.click());
    await page.clock.runFor(59_000);
    expect(await storedPictures(page)).toBe(1);
    await page.clock.runFor(2000);
    await expect.poll(() => storedPictures(page)).toBe(0);
  });
});

test("the print and the picture for messages are saved under different names", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Your own", exact: true }).click();
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await typeSide(page, "Width", "20");
  await typeSide(page, "Height", "15");
  for (const [choice, name] of [["For printing", /^Quilto 20 x 15 cm [\d-]+\.jpg$/], ["Quick share", /^Quilto small [\d-]+\.jpg$/]] as const) {
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), startExport(page, "JPEG", choice)]);
    expect(download.suggestedFilename()).toMatch(name);
  }
});

test("a size in cm offers its print first, and each kind of size remembers what the person picked", async ({ page }) => {
  await choose(page, await generatePhotos(page, photos));
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  const [exportButton, choices, note] = [page.getByRole("button", { name: "Export" }), page.locator("#export-scale ui-segmented-control-item:visible"), page.locator("#print-note")];
  const [names, checked] = [choices.locator("span:first-child"), page.locator("#export-scale [data-checked] span:first-child")];
  const openFor = async (size: string) => {
    if (await page.getByRole("dialog").isVisible()) await page.keyboard.press("Escape");
    await page.getByRole("radio", { name: size }).click();
    await exportButton.click();
  };
  await openFor("Photo 3:2");
  await expect(names).toHaveText(["Quick share, for messages", "Full quality, to post or keep", "Large print"]);
  await expect(checked).toHaveText("Full quality, to post or keep");
  await choices.first().click();

  await openFor("30 × 40 cm");
  await expect(names).toHaveText(["For printing, 40 × 30 cm", "For a larger print, 80 × 60 cm", "Quick share, for messages"]);
  await expect(checked).toHaveText("For printing, 40 × 30 cm");
  await choices.first().press("ArrowDown");
  await expect(checked).toHaveText("For a larger print, 80 × 60 cm");
  await expect(note).toContainText("Prints 80 × 60 cm at 300 dpi");

  await openFor("Photo 3:2");
  await expect(names).toHaveText(["Quick share, for messages", "Full quality, to post or keep", "Large print"]);
  await expect(checked).toHaveText("Quick share, for messages");
  await openFor("A3");
  await expect(checked).toHaveText("For a larger print, 84 × 59.4 cm");
});

for (const [width, height, pages] of [[390, 664, 1], [390, 664, 2], [320, 568, 1], [320, 568, 2], [568, 320, 1]] as const) {
  test(`at ${width} × ${height}, Export with ${pages === 1 ? "one page" : "two pages"} has what most don't change in two rows, and Save in sight`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    await choose(page, await generatePhotos(page, photos));
    if (pages > 1) {
      await openPagesSection(page);
      await switchTo(page, "Several pages");
      await expect(page.locator("#page-strip")).toBeVisible();
    }
    const dialog = page.locator("#export-dialog ui-dialog-content"), save = page.locator("#save-picture");
    const [file, collageFile] = ["#export-file", "#collage-file"].map((id) => dialog.locator(id)) as [Locator, Locator];
    await page.locator("#export").click();
    await expect(file.locator("> summary")).toContainText(/^File: PNG, full quality.*\d+\s×\s\d+/);
    if (pages > 1) {
      await expect(file.locator("> summary")).toContainText(/2 pictures, page 1 has \d+\s×\s\d+$/);
      await page.locator("#export-pages").getByRole("radio", { name: "This page" }).click();
      await expect(file.locator("> summary")).toContainText(/full quality \d+\s×\s\d+, about \d+\sMB$/);
      await page.locator("#export-pages").getByRole("radio", { name: "All 2 pages" }).click();
    }
    await expect(collageFile.locator("> summary")).toContainText("To go on later or on another device");
    for (const inside of ["#export-format", "#export-scale", "#save-collage-file"]) await expect(dialog.locator(inside)).toBeHidden();
    await expect(save).toBeInViewport({ ratio: 1 });
    if (height === 664) expect(await dialog.evaluate(({ scrollHeight, clientHeight }) => scrollHeight - clientHeight)).toBe(0);
    await page.screenshot({ path: test.info().outputPath("folded.png") });

    // The row says what was chosen, and stays open while the dialog is.
    await file.locator("> summary").click();
    await dialog.getByRole("radio", { name: "JPEG" }).click();
    await dialog.getByRole("radio", { name: "Quick share" }).click();
    await expect(file.locator("> summary")).toContainText("JPEG, quick share");
    if (pages > 1) await expect(file.locator("> summary")).toContainText(/2 pictures, each \d+\s×\s\d+, about \d+\sMB$/);
    await expect(save).toBeInViewport({ ratio: 1 });
    const right = (part: string) => dialog.locator(part).evaluate((element) => element.getBoundingClientRect().right);
    for (const part of ["#export-format", "#export-scale", "#export-scale [value=full-quality]"]) expect(await right(part)).toBeCloseTo(await right("#export-file"), 0);
    await page.screenshot({ path: test.info().outputPath("open.png") });
    const kind = page.locator("#export-kind");
    await kind.getByRole("radio", { name: "Video" }).click();
    await expect(file).toBeHidden();
    await kind.getByRole("radio", { name: "Picture" }).click();
    await expect(dialog.locator("#export-scale")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.locator("#export").click();
    await expect(dialog.locator("#export-scale")).toBeHidden();
    await expect(file.locator("> summary")).toContainText("JPEG, quick share"); // Remembered, so nobody has to open it again.

    // With more room, all of it is there.
    await page.setViewportSize({ width: 1200, height: 800 });
    for (const inside of ["#export-format", "#export-scale", "#save-collage-file"]) await expect(dialog.locator(inside)).toBeVisible();
    for (const row of [file, collageFile]) await expect(row.locator("> summary")).toBeHidden();
  });
}

for (const [width, height] of [[320, 568], [568, 320]] as const) {
  test(`at ${width} × ${height}, all that has to be known before Save is in sight, or "Note below" leads to it`, async ({ page }) => {
    test.setTimeout(120_000);
    await choose(page, await generatePhotos(page, [0, 1].map((i) => ({ name: `${i}.jpg`, width: 4000, height: 3000, color: "#2050d0" }))));
    await page.locator("aside > details > summary", { hasText: /^\s*Background/ }).click();
    await page.locator("#background-tab").getByRole("radio", { name: "None" }).click();
    await page.setViewportSize({ width, height });
    const dialog = page.locator("#export-dialog ui-dialog-content"), goToNote = page.locator("#go-to-note"), exportButton = page.locator("#export");
    /** Above the buttons, which stay at the bottom. */
    const expectSeen = async (note: string) => expect.poll(() => dialog.evaluate((content, note) => {
      const { top, bottom, height } = content.querySelector(note)!.getBoundingClientRect();
      return height > 0 && top >= content.getBoundingClientRect().top && bottom <= content.querySelector(".dialog-buttons")!.getBoundingClientRect().top;
    }, note), { message: note }).toBe(true);
    const expectWayTo = async (note: string) => {
      await expect(goToNote).toBeInViewport({ ratio: 1 });
      const { x, y, width, height } = (await goToNote.boundingBox())!;
      await page.mouse.click(x + width / 2, y + height / 2); // A click by its name scrolls first.
      await expectSeen(note);
      await expect(page.locator(note)).toBeFocused();
    };

    await exportButton.click();
    await openRow(page, "export-file");
    await page.locator("#export-format").getByRole("radio", { name: "JPEG" }).click();
    await page.keyboard.press("Escape");
    await exportButton.click();
    await expectSeen("#jpeg-note"); // At once, without the focus.
    await expect(page.locator("#jpeg-note")).not.toBeFocused();
    await dialog.evaluate((content) => content.scrollTo(0, 0)); // It isn't scrolled again.
    await nextFrames(page);
    expect(await dialog.evaluate((content) => content.scrollTop)).toBe(0);

    // The first time after loading the page, the browser says only later that it can make videos.
    await expect(page.locator("#keeping")).toHaveText("Kept on this device");
    await page.addInitScript(() => {
      const isConfigSupported = VideoEncoder.isConfigSupported.bind(VideoEncoder);
      VideoEncoder.isConfigSupported = async (config) => {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        return isConfigSupported(config);
      };
    });
    await page.reload();
    await expect(exportButton).toBeEnabled();
    await exportButton.click();
    await expectSeen("#jpeg-note");
    await nextFrames(page);
    const noteTop = () => page.locator("#jpeg-note").evaluate((note) => note.getBoundingClientRect().top);
    const before = await noteTop();
    const video = page.locator("#export-kind").getByRole("radio", { name: "Video" });
    await expect(video).toBeVisible();
    await expect(video).toBeDisabled();
    await expect(video).toBeEnabled();
    expect(await noteTop()).toBe(before);
    await expectSeen("#jpeg-note");

    // What somebody opens is in sight too, and it's there with Video.
    for (const kind of ["Video", "Picture"]) {
      await page.locator("#export-kind").getByRole("radio", { name: kind }).click();
      const row = page.locator("#collage-file");
      if (await row.evaluate((element: HTMLDetailsElement) => element.open)) await row.locator("> summary").click();
      await openRow(page, "collage-file");
      await expectSeen("#save-collage-file");
    }

    await page.evaluate(() => (StorageManager.prototype.estimate = async () => ({ usage: 0, quota: 1000 })));
    await page.evaluate(() => delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker);
    await page.keyboard.press("Escape");
    await exportButton.click();
    await expectSeen("#jpeg-note");
    await expect(page.locator("#collage-file-note")).toHaveText("This device hasn’t enough room for it now.");
    await expectWayTo("#collage-file-note"); // The next one, as the first is in sight.

    await page.locator("#export-kind").getByRole("radio", { name: "Video" }).click();
    await dialog.evaluate((content) => content.scrollTo(0, 0));
    await expectWayTo("#video-white-note");
    await expect(page.locator("#video-note")).toHaveText(/without sound\. A video can’t be see-through, so the background turns white\.$/);
  });
}

test("a row in Export opens by itself when something in it needs attention", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await choose(page, await generatePhotos(page, photos));
  await page.locator("#export").click();
  await openRow(page, "export-file");
  await page.locator("#export-format").getByRole("radio", { name: "JPEG" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "Settings" }).click();
  await page.locator("aside > details > summary", { hasText: /^\s*Background/ }).click();
  await page.locator("#background-tab").getByRole("radio", { name: "None" }).click();
  await page.locator("#export").click();
  await expect(page.getByText("A JPEG can’t be see-through, so the background turns white.")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#export-format")).toBeVisible();
  await expect(page.locator("#save-collage-file")).toBeHidden(); // Nothing is wrong with that.
});

for (const width of [390, 1280]) {
  test(`at ${width} px, Export names the largest paper that the picture is good for, and leads to the sizes for printing`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height: 844 });
    await choose(page, await generatePhotos(page, photos.map((photo) => ({ ...photo, width: photo.width * 4, height: photo.height * 4 }))));
    await page.locator("#export").click();
    await openRow(page, "export-file");
    const [note, scales] = [page.locator("#print-note"), page.locator("#export-scale")];
    await scales.getByRole("radio", { name: /^Large print/ }).click();
    await expect(note).toHaveText("Prints well up to A4.");
    await scales.getByRole("radio", { name: /^Quick share/ }).click();
    await expect(page.locator("#choose-paper")).toBeHidden();
    await scales.getByRole("radio", { name: /^Full quality/ }).click();
    await page.locator("#choose-paper").click();
    await expect(page.locator("#export-dialog ui-dialog-content")).toBeHidden();
    const print = page.getByRole("group", { name: "To print" }).getByRole("radio").first();
    await expect(print).toBeInViewport({ ratio: 1 });
    await expect(print).toBeFocused();
    await print.click();
    await expect(page.locator("#size-summary")).toHaveText("15 × 10 cm");
    await page.locator("#export").click();
    await expect(scales).toContainText("For printing, 15 × 10 cm");
    await expect(page.locator("#choose-paper")).toBeHidden();
  });
}

test("on a phone everything fits", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await choose(page, await generatePhotos(page, photos));
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await overflow()).toBe(0);
  for (const name of ["Undo", "New collage", "Add photos", "Export"]) {
    const box = (await page.locator("header").getByRole("button", { name }).boundingBox())!;
    expect(box.x >= 0 && box.x + box.width <= 360, `${name} is at ${box.x}, ${box.width} wide`).toBe(true);
  }
  await page.getByRole("button", { name: "Export" }).click();
  await openRow(page, "export-file");
  for (const text of ["PNG", "JPEG", "Large print"]) await expect(page.getByRole("dialog").getByText(text, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save image" })).toBeInViewport({ ratio: 1 });
});

/** What doesn't look at the previews takes about half as long without them in Firefox on GitHub's Macs (#1334). All stays in its place. */
async function withoutPreviews(page: Page): Promise<void> {
  if (page.context().browser()?.browserType().name() !== "firefox") return;
  hasPreviews = false;
  await page.locator("#preset-strip").evaluate((strip) => void (strip.checkVisibility = () => false));
}

async function previewsDrawn(page: Page): Promise<void> {
  if (hasPreviews) await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: Math.max(30_000, mostWait) });
}

/** Until the previews are drawn, the photos are sharp and a background picture has had time to arrive. */
async function drawn(page: Page): Promise<void> {
  await page.mouse.move(2, 2);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => performance.clearMarks("photos-sharp"));
  await page.mouse.down();
  await page.mouse.up(); // After a press, the app looks again whether a photo could be sharper.
  await Promise.all([
    page.waitForTimeout(700),
    previewsDrawn(page),
    page.waitForFunction(() => performance.getEntriesByName("photos-sharp").length > 0 || null, undefined, { timeout: mostWait }),
  ]);
}

/** The page's timers then follow `page.clock`, so a test can let time pass without waiting. */
async function withClock(page: Page): Promise<void> {
  await page.clock.install();
  await page.reload(); // So the page never has the real clock.
}

/** Saves a picture. The page's clock stands still from before that on, so a slow machine can't miss the message about it. */
async function saveInStillClock(page: Page, scale: string): Promise<void> {
  await page.clock.resume();
  await choosePicture(page, "PNG", scale);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 30_000);
  await page.getByRole("button", { name: "Save image" }).click();
  await expect(async () => {
    await page.clock.runFor(100);
    await expect(page.locator("#saving-result")).toBeVisible({ timeout: 100 });
  }).toPass({ timeout: 30_000 });
}

/** How many colors there are in the margin above the photos. */
async function colorsAtTop(page: Page): Promise<number> {
  const stage = (await page.locator("#stage").boundingBox())!;
  const { scale, offsetX, offsetY } = fitView({ width: 2400, height: 1600 }, { width: stage.width - 56, height: stage.height - 28 - 88 }, 0);
  const clip = { x: stage.x + 28 + offsetX + 4, y: stage.y + 28 + offsetY + 4, width: 2400 * scale - 8, height: 12 };
  const shot = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(async (shot) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
    const context = new OffscreenCanvas(picture.width, picture.height).getContext("2d")!;
    context.drawImage(picture, 0, 0);
    return new Set(new Uint32Array(context.getImageData(0, 0, picture.width, picture.height).data.buffer)).size;
  }, shot);
}

/** Saves a picture and compares it with the fitted collage in the window. */
async function expectSavedAsShown(page: Page, edges = 0.001, wait = mostWait): Promise<void> {
  // The collage is smaller while the message about an earlier save is up. It may have gone by itself already.
  await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
  const onScreen = async () => {
    await page.locator("#dismiss-saving-result").evaluate((button: HTMLElement) => button.click());
    await drawn(page);
    return (await page.locator("#collage").screenshot()).toString("base64");
  };
  const screen = await onScreen();

  const saved = (await exportPicture(page, "PNG", "Full quality", wait)).toString("base64");
  const stage = (await page.locator("#stage").boundingBox())!;
  const { scale, offsetX, offsetY } = fitView({ width: 2400, height: 1600 }, { width: stage.width - 56, height: stage.height - 28 - 88 }, 0);
  const place = { x: 28 + offsetX, y: 28 + offsetY, width: 2400 * scale, height: 1600 * scale };
  const compare = (screen: string) => page.evaluate(async ({ screen, saved, place }) => {
    const open = async (base64: string) => createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const [width, height] = [Math.floor(place.width), Math.floor(place.height)];
    const pixelsOf = (picture: ImageBitmap, x: number, y: number, width: number, height: number) => {
      const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true })!;
      context.drawImage(picture, -x, -y);
      return context.getImageData(0, 0, width, height).data;
    };
    /** The average of all pixels that each one stands for, as the screen shows it. Browsers shrink with different care, and Firefox leaves out pixels. */
    const shrink = (picture: ImageBitmap) => {
      const from = pixelsOf(picture, 0, 0, picture.width, picture.height);
      /** For each new pixel, the first old one and how much of it and of the next ones counts. */
      const parts = (count: number, by: number) => Array.from({ length: count }, (_, i) => {
        const [start, end] = [i * by, (i + 1) * by];
        const first = Math.floor(start);
        return { first, weights: Array.from({ length: Math.ceil(end) - first }, (_, k) => (Math.min(end, first + k + 1) - Math.max(start, first + k)) / by) };
      });
      const [columns, rows] = [parts(width, picture.width / place.width), parts(height, picture.height / place.height)];
      const to = new Uint8ClampedArray(width * height * 4);
      rows.forEach((row, y) => columns.forEach((column, x) => {
        const sum = [0, 0, 0];
        row.weights.forEach((ofRow, j) => column.weights.forEach((ofColumn, i) => {
          const at = ((row.first + j) * picture.width + column.first + i) * 4;
          for (let channel = 0; channel < 3; channel++) sum[channel]! += (from[at + channel] ?? 0) * ofRow * ofColumn;
        }));
        to.set([...sum, 255], (y * width + x) * 4);
      }));
      return to;
    };
    const [onScreen, inFile] = [await open(screen), await open(saved)];
    const shown = pixelsOf(onScreen, place.x, place.y, width, height);
    const written = shrink(inFile);
    let different = 0;
    for (let i = 0; i < shown.length; i += 4) if ([0, 1, 2].some((channel) => Math.abs(shown[i + channel]! - written[i + channel]!) > 40)) different++;
    return different / (width * height);
  }, { screen, saved, place });
  let share = await compare(screen);
  // Without a graphics card, the blurred photo behind the collage, or a surface in its full sharpness, can come to the screen later than the picture is saved.
  const isFirefox = page.context().browser()!.browserType().name() === "firefox";
  for (const end = Date.now() + wait; (isFirefox || wait > mostWait) && share >= edges && Date.now() < end; ) share = await compare(await onScreen());
  expect(share).toBeLessThan(edges);
}

async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function choose(page: Page, files: PhotoFile[]): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(files);
  await expect(page.locator("#status")).toContainText(`Added ${files.length} photo`, { timeout: mostWait });
}

async function setAdjusted(page: Page, name: Parameters<typeof adjusting>[1], key: string, times: number): Promise<void> {
  await (await adjusting(page, name)).slider.focus();
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
}

async function typeSide(page: Page, name: "Width" | "Height", text: string): Promise<void> {
  await page.getByRole("textbox", { name, exact: true }).fill(text);
  await page.keyboard.press("Enter");
}

async function choosePicture(page: Page, type: "PNG" | "JPEG", scale: string): Promise<void> {
  await page.getByRole("button", { name: "Export" }).click();
  await openRow(page, "export-file");
  await page.getByRole("radio", { name: scale }).click(); // It can choose another type.
  await page.getByRole("radio", { name: type }).click();
}

async function startExport(page: Page, type: "PNG" | "JPEG", scale: string): Promise<void> {
  await choosePicture(page, type, scale);
  await page.getByRole("button", { name: "Save image" }).click();
}

async function exportPicture(page: Page, type: "PNG" | "JPEG", scale: string, wait = mostWait): Promise<Buffer> {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: wait }), startExport(page, type, scale)]);
  expect(download.suggestedFilename()).toMatch(type === "PNG" ? /.\.png$/ : /.\.jpg$/);
  return readFile(await download.path());
}

/** Only small copies are kept from then on. */
async function leaveNoRoomForOriginals(page: Page): Promise<void> {
  await page.addInitScript(() => (window.roomToKeep = async () => 0));
  await page.reload();
}

const beforePictureWorker = (page: Page, script: string) => beforeWorker(page, "picture-worker", script);

/**
 * Keeps each save from decoding photos until the returned function is called once for it, also when that is before its worker has started.
 * With "unreadable", the photos' files are gone by then. With "not decoded" they are there, but the browser has no memory for them. Then there is a
 * second try, which is held as well.
 */
async function holdSaving(page: Page, fails?: "unreadable" | "not decoded"): Promise<() => void> {
  const holds: { readonly untilGone: Promise<void>; readonly letGo: () => void }[] = [];
  const holdOf = (save: number) => (holds[save] ??= createHold());
  const createHold = () => {
    let letGo = () => {};
    const untilGone = new Promise<void>((resolve) => (letGo = resolve));
    return { untilGone, letGo };
  };
  let [saves, goes] = [0, 0];
  await page.route("**/hold-this-save", async (route) => {
    await holdOf(saves++).untilGone;
    await route.fulfill({ body: "" }).catch(() => {}); // The save can have been canceled.
  });
  await beforePictureWorker(page, `{
    const go = fetch(self.origin + "/hold-this-save");
    const create = createImageBitmap;
    globalThis.createImageBitmap = async (...args) => (await go, ${fails ? "Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError'))" : "create(...args)"});
    ${fails === "unreadable" ? "File.prototype.arrayBuffer = async () => { await go; throw new DOMException('gone', 'NotReadableError'); };" : ""}
  }`);
  return () => holdOf(goes++).letGo();
}

function storedPictures(page: Page): Promise<number> {
  return page.evaluate(async () => {
    let count = 0;
    const folder = await navigator.storage.getDirectory();
    for await (const _ of (folder as unknown as { keys(): AsyncIterable<string> }).keys()) count++;
    return count;
  });
}

/** Each photo's x, y, width and height in canvas pixels. */
function cellsOf(collage: Collage): number[][] {
  const placements = placePhotos(sizes.map((size, i) => ({ id: `${i}`, ...size })), collage);
  return sizes.map((_, i) => [...placements.subarray(i * 4, i * 4 + 4)]);
}

/** Decodes a saved file in the browser. */
async function openSaved(page: Page, file: Buffer) {
  const base64 = file.toString("base64");
  const look = (points: readonly (readonly [number, number, string])[]) => page.evaluate(async ({ base64, points }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:application/octet-stream;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d", { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    return { width: bitmap.width, height: bitmap.height, colors: points.map(([x, y]) => [...context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data]) };
  }, { base64, points });
  const density = file.indexOf("pHYs");
  const { width, height } = await look([]);
  return {
    width, height,
    /** Some print shops look for nothing else to know the colors. */
    hasColorProfile: file.includes(density > 0 ? "iCCP" : "ICC_PROFILE\0"),
    dpi: density > 0 ? Math.round(file.readUInt32BE(density + 4) * 0.0254) : file.readUInt16BE(14),
    colorsAt: async (points: readonly (readonly [number, number])[]) => (await look(points.map(([x, y]) => [x, y, ""]))).colors,
    async wrongColors(expected: readonly (readonly [number, number, string])[], leastOpacity = 255) {
      const { colors } = await look(expected);
      return expected.flatMap(([x, y, hex], i) => {
        const off = Math.max(...[...Buffer.from(hex.slice(1), "hex")].map((channel, at) => Math.abs(channel - colors[i]![at]!)));
        return off > 8 || colors[i]![3]! < leastOpacity ? [{ x, y, hex, seen: colors[i] }] : [];
      });
    },
  };
}
