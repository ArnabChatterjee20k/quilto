import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import type { FaceBox } from "@quilto/engine";
import { captionInk as ink } from "./caption-ink.ts";
import { generatePhotos } from "./generated-photos.ts";
import { openKeyboard, pressWithFinger } from "./phone-keyboard.ts";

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
  for (const layout of ["Circles", "Honeycomb", "Patchwork", "Grid", "Freeform"]) { // In Scatter another photo can lie on it.
    await page.getByRole("radio", { name: layout, exact: true }).click();
    await expectOnPhoto(page, colors[2]!);
  }
  await page.locator("#undo").click();
  await expectOnPhoto(page, colors[2]!);
});

test("the heading of the texts counts the captions too", async ({ page }) => {
  const heading = page.locator("#text-summary");
  await expect(heading).toHaveText("None");
  await openWithCaption(page, 2, "Grandma");
  await expect(heading).toHaveText("1 caption");
  await pickFirst(page);
  await page.locator("#photo-toolbar").getByRole("button", { name: "Caption", exact: true }).click();
  await page.keyboard.type("Uncle Rob");
  await expect(heading).toHaveText("2 captions");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.locator("#add-title").click();
  await page.keyboard.type("Our summer");
  await expect(heading).toHaveText("1 text, 2 captions");
  await page.locator("#undo").click();
  await expect(heading).toHaveText("2 captions");
});

test("the end of the settings leads to the license of the face finder", async ({ page }) => {
  await expect(page.locator("#credits")).toHaveText("Faces are found on this device only. License of the face finder");
  await expect(page.locator("#credits a")).toHaveAttribute("href", "./licenses/yunet.txt");
});

test("a photomosaic shows none, says so, and leaves them to the other layouts", async ({ page }) => {
  test.slow();
  await openWithCaption(page, 2, "Grandma");
  const { x, y } = (await ink(page))!;
  await page.mouse.click(x, y - 30);
  await expect(page.locator("#caption-words")).toHaveValue("Grandma");
  await page.locator("aside > details").evaluateAll((all) => { for (const details of all as HTMLDetailsElement[]) { details.removeAttribute("name"); details.open = true; } });
  await expect(page.locator("#caption-side")).toBeVisible();
  await page.getByRole("radio", { name: "Photomosaic", exact: true }).click();
  await expect(page.locator("#status")).toHaveText("The photomosaic is ready");
  await expect(page.locator("#captions")).toBeHidden();
  await expect(page.locator("#caption-words")).toHaveValue("Grandma");
  await expect(page.locator("#caption-hidden")).toBeVisible();
  await expect(page.locator("#caption-hidden")).toContainText("A photomosaic shows no captions");
  await expect(page.locator("#caption-side")).toBeHidden();
  await page.getByRole("radio", { name: "Grid", exact: true }).click();
  await expectOnPhoto(page, colors[2]!);
  await expect(page.locator("#caption-hidden")).toBeHidden();
  await expect(page.locator("#caption-side")).toBeVisible();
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
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.getByRole("button", { name: "Save image" }).click()]);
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

for (const place of ["On the photo", "Under the photo"]) for (const size of ["Small", "Medium", "Large"]) for (const words of ["Mia", "Two weeks by the sea with everyone", "WOW ".repeat(20).trim()]) test(`PROBE saved ${place} ${size} ${words.slice(0, 8)}`, async ({ page }) => {
  test.slow();
  await openWithCaption(page, 2, words);
  await page.locator("#text-section > summary").click();
  await page.getByText("Font, size and place of all captions").click();
  await page.getByRole("radio", { name: place, exact: true }).click();
  await page.getByRole("radiogroup", { name: "Size of all captions" }).getByRole("radio", { name: size }).click();
  await page.waitForTimeout(500);
  const shown = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#captions")!;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    const all = [canvas.width, 0, canvas.height, 0];
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 128 && data[i]! < 110) { const [x, y] = [(i / 4) % canvas.width, Math.floor(i / 4 / canvas.width)]; all[0] = Math.min(all[0]!, x); all[1] = Math.max(all[1]!, x + 1); all[2] = Math.min(all[2]!, y); all[3] = Math.max(all[3]!, y + 1); }
    const [on, edge] = [canvas.getBoundingClientRect(), (() => { const { style } = document.querySelector<HTMLElement>("#collage-edge")!; const stage = document.querySelector("#stage")!.getBoundingClientRect(); const [left, top] = style.transform.match(/-?[\d.]+/g)!.map(Number) as [number, number]; return { x: left + stage.x, y: top + stage.y, width: parseFloat(style.width), height: parseFloat(style.height) }; })()];
    const scale = on.width / canvas.width;
    return [(on.x + all[0]! * scale - edge.x) / edge.width, (on.x + all[1]! * scale - edge.x) / edge.width, (on.y + all[2]! * scale - edge.y) / edge.height, (on.y + all[3]! * scale - edge.y) / edge.height];
  });
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  await page.getByRole("radio", { name: "Full quality" }).click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  const base64 = (await readFile(await download.path())).toString("base64");
  const saved = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const all = [bitmap.width, 0, bitmap.height, 0];
    for (let i = 0; i < data.length; i += 4) if (data[i]! < 110 && data[i + 1]! < 60 && data[i + 2]! < 60) { const [x, y] = [(i / 4) % bitmap.width, Math.floor(i / 4 / bitmap.width)]; all[0] = Math.min(all[0]!, x); all[1] = Math.max(all[1]!, x + 1); all[2] = Math.min(all[2]!, y); all[3] = Math.max(all[3]!, y + 1); }
    return [all[0]! / bitmap.width, all[1]! / bitmap.width, all[2]! / bitmap.height, all[3]! / bitmap.height];
  }, base64);
  console.log("SHOWN", place, size, words.slice(0, 8), shown.map((v) => v.toFixed(4)), "saved", saved.map((v) => v.toFixed(4)));
  for (const i of [0, 1, 2, 3]) expect(Math.abs(shown[i]! - saved[i]!)).toBeLessThan(0.006);
});

test("a caption is typed as one undo step, and Enter or Next photo goes on in the order of the collage", async ({ page }) => {
  const [field, next, status] = [page.getByLabel("Caption of this photo"), page.getByRole("button", { name: "Next photo" }), page.locator("#status")];
  await page.locator("#text-section > summary").click();
  await expect(page.getByText("Pick a photo to give it a caption.")).toBeVisible();
  await expect(field).toBeHidden();
  await pickFirst(page);
  await expect(page.getByText("Pick a photo to give it a caption.")).toBeHidden();
  expect(await page.locator("aside").evaluate((aside) => aside.scrollWidth - aside.clientWidth)).toBe(0);
  await field.click();
  await page.keyboard.type("Grandma and ");
  await expect(field).toHaveValue("Grandma and ");
  await page.keyboard.type("Mia");
  await expectOnPhoto(page, colors[0]!);
  await page.keyboard.press("Escape");
  await expect(page.locator("#collage")).toBeFocused();
  await expect(field).toHaveValue("Grandma and Mia");
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add caption");
  await field.press("Enter");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(status).toHaveText("Photo 2 of 6: 1.jpg");
  await page.keyboard.type("Tom ");
  await next.click();
  await page.keyboard.press("Shift+Tab");
  await expect(status).toHaveText("Photo 3 of 6: 2.jpg");
  await page.locator("#collage").focus();
  await page.keyboard.press("ArrowLeft");
  await expect(status).toHaveText("Photo 2 of 6: 1.jpg, “Tom”");
  await expect(field).toHaveValue("Tom");
  await page.keyboard.press("Escape");
  await expect(field).toBeHidden();
  await page.locator("#undo").click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add caption");
  await page.locator("#undo").click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add 6 photos");
  await expect(page.locator("#captions")).toBeHidden();
  await page.locator("#redo").click();
  const caption = (await ink(page))!;
  await page.mouse.click(caption.x, caption.y);
  await expect(field).toHaveValue("Grandma and Mia"); // Its photo is picked.
  for (let i = 0; i < 4; i++) await field.press("Enter");
  await expect(status).toHaveText("Photo 5 of 6: 4.jpg");
  await page.keyboard.type("Ann");
  await page.keyboard.press("Enter");
  await expect(status).toHaveText("Photo 6 of 6: 5.jpg");
  await expect(next).toBeHidden(); // There, the button says Done.
  await page.keyboard.type("Zoe");
  await page.keyboard.press("Enter");
  await expect(page.locator("#collage")).toBeFocused();
  await expect(field).toHaveValue("Zoe");
  await page.getByRole("button", { name: "Done", exact: true }).and(page.locator("#next-caption")).click();
  await expect(page.locator("#collage")).toBeFocused();
  await expect(field).toHaveValue("Zoe");
});

test("Replace takes the caption along, says so, and Undo brings both back", async ({ page }) => {
  const field = page.getByLabel("Caption of this photo");
  await page.locator("#text-section > summary").click();
  await pickFirst(page);
  await field.fill("Grandma");
  await field.press("Escape");
  const [another] = await generatePhotos(page, [{ name: "better.jpg", width: 300, height: 260, color: "#f8f8f8" }]);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace with another photo" }).click();
  await (await chooser).setFiles(another!);
  await expect(page.locator("#status")).toHaveText("Photo replaced. Its caption is gone, Undo brings both back.");
  await expect(field).toHaveValue("");
  await expect(page.locator("#captions")).toBeHidden();
  const message = page.locator("#removed");
  await expect(message).toContainText("The caption went with the old photo");
  await message.getByRole("button", { name: "Undo" }).click();
  await expect(message).toBeHidden();
  await page.keyboard.press("Escape");
  await expectOnPhoto(page, colors[0]!);
});

for (const [width, height] of [[1200, 800], [390, 780]] as const)
  test(`Caption leads from a picked photo to the field, where its place can be chosen, at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const field = page.getByLabel("Caption of this photo");
    await pickFirst(page);
    const button = page.locator("#photo-toolbar").getByRole("button", { name: "Caption", exact: true });
    await button.click();
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport();
    const place = page.getByRole("radiogroup", { name: "Place of the caption" });
    await expect(place).toBeHidden(); // There is nothing to place yet.
    await page.keyboard.type("Mia");
    await page.keyboard.press("Escape");
    const bottom = (await ink(page))!;
    await place.getByRole("radio", { name: "Top" }).click();
    await expect.poll(async () => (await ink(page))!.y).toBeLessThan(bottom.y - 30);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move caption");
    await place.getByRole("radio", { name: "Bottom" }).click();
    await expect.poll(async () => (await ink(page))!.y).toBeCloseTo(bottom.y, 0);
    await page.locator("#undo").click();
    await page.locator("#undo").click();
    await expect(place.getByRole("radio", { name: "Away from faces" })).toBeChecked();
    await expect(field).toHaveValue("Mia");
  });

test("in Freeform a caption goes along with its photo, up when another covers it, and the field says when there is no room", async ({ page }) => {
  await openWithCaption(page, 2, "Mia");
  await page.getByRole("radio", { name: "Freeform", exact: true }).click();
  await expectOnPhoto(page, colors[2]!);
  const before = (await ink(page))!;
  await page.mouse.move(before.x, before.y - 60);
  await page.mouse.down();
  await page.mouse.move(before.x - 30, before.y - 85, { steps: 4 });
  const dragged = (await page.locator("#dragged-caption").boundingBox())!;
  expect(await ink(page)).toBeUndefined();
  await page.mouse.up();
  await expect(page.locator("#dragged-caption")).toBeHidden();
  await page.keyboard.press("Escape"); // Without the ring around the photo.
  await expectOnPhoto(page, colors[2]!);
  const after = (await ink(page))!;
  expect(after.x).toBeCloseTo(dragged.x + dragged.width / 2, -0.5);
  expect(after.y).toBeCloseTo(dragged.y + dragged.height / 2, -0.5);
  expect(after.x).toBeLessThan(before.x - 15);

  const photo = await middleOf(page, colors[2]!);
  await drag(page, await middleOf(page, colors[5]!), { x: photo.x, y: photo.y + photo.height * 0.6 }, async () => {
    expect((await ink(page))!.y).toBeCloseTo(after.y, 0); // Captions of other photos wait until the drag ends.
  });
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await ink(page))!.y).toBeLessThan(after.y - 20);

  await drag(page, await middleOf(page, colors[5]!), photo);
  await page.keyboard.press("Escape");
  await page.locator("#text-section > summary").click();
  await pickFirst(page);
  const next = page.getByRole("button", { name: "Next photo" });
  await expect(page.getByText("This caption is hidden")).toBeHidden();
  await next.click();
  await next.click();
  await expect(page.getByLabel("Caption of this photo")).toHaveValue("Mia");
  await expect(page.getByText("This caption is hidden")).toBeVisible();
});

test("all captions go under their photos at once, in one font, and presets leave what was chosen alone", async ({ page }) => {
  test.slow();
  await openWithCaption(page, 2, "Grandma");
  await page.locator("#text-section > summary").click();
  await page.getByText("Font, size and place of all captions").click();
  const [on, under, handwritten] = [page.getByRole("radio", { name: "On the photo", exact: true }), page.getByRole("radio", { name: "Under the photo" }), page.locator("#caption-font").getByRole("radio", { name: "Caveat" })];
  const preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true }).click();
  await expect(on).toBeChecked();
  await under.click();
  await expectUnder(page, colors[2]!, "#ffffff");
  const { width } = (await ink(page))!;
  await handwritten.click();
  await expect.poll(async () => (await ink(page))!.width).not.toBeCloseTo(width, 0);
  await expectUnder(page, colors[2]!, "#ffffff");
  await page.locator("#undo").click();
  await page.locator("#undo").click();
  await expectOnPhoto(page, colors[2]!);
  // In Snapshots they start on the white paper.
  await preset("Snapshots");
  await expect(under).toBeChecked();
  await expectUnder(page, colors[2]!, "#fbf9f2");
  await on.click();
  await expectAround(page, ({ x, y, width, height }) => [[x - width / 2 - 3, y], [x + width / 2 + 3, y], [x, y - height / 2 - 3]], Array(3).fill(colors[2]!)); // Below it can be the shadow of another photo.
  await preset("Classic");
  await under.click();
  await handwritten.click();
  await preset("Darkroom");
  await expect(under).toBeChecked();
  await expectUnder(page, colors[2]!, "#1b1b1c");
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 });
  await page.reload();
  await expectUnder(page, colors[2]!, "#1b1b1c");
  await page.locator("aside details").evaluateAll((all) => { for (const details of all as HTMLDetailsElement[]) { details.removeAttribute("name"); details.open = true; } });
  await expect(handwritten).toBeChecked();
  // Round photos have no room for it.
  await page.getByRole("radio", { name: "Circles", exact: true }).click();
  await expectOnPhoto(page, colors[2]!);
  await expect(page.locator("#caption-place")).toHaveAttribute("hidden");
  await expect(page.locator("#caption-font")).not.toHaveAttribute("hidden");
});

test("all captions get another size at once, on the photos and under them, and Undo brings the one before back", async ({ page }) => {
  await openWithCaption(page, 2, "Mia");
  await page.locator("#text-section > summary").click();
  await page.getByText("Font, size and place of all captions").click();
  const size = (name: string) => page.getByRole("radiogroup", { name: "Size of all captions" }).getByRole("radio", { name });
  await expect(size("Medium")).toBeChecked();
  const height = async () => (await ink(page))!.height;
  for (const place of ["On the photo", "Under the photo"]) {
    await page.getByRole("radio", { name: place, exact: true }).click();
    await size("Medium").click();
    await expect.poll(height).toBeGreaterThan(0);
    const medium = await height();
    await size("Large").click();
    await expect.poll(height).toBeGreaterThan(medium * 1.2);
    await size("Small").click();
    await expect.poll(height).toBeLessThan(medium * 0.9);
    await page.locator("#undo").click();
    await page.locator("#undo").click();
    await expect(size("Medium")).toBeChecked();
    await expect.poll(height).toBeCloseTo(medium, 0);
  }
});

test("a collage from before captions had a size keeps its captions as they are until somebody changes one", async ({ page }) => {
  await openWithCaption(page, 2, "Grandma", undefined, true);
  await page.locator("#text-section > summary").click();
  await page.getByText("Font, size and place of all captions").click();
  const checked = page.getByRole("radiogroup", { name: "Size of all captions" }).getByRole("radio", { checked: true });
  await expect(page.locator("#caption-size")).toBeVisible();
  await expect(checked).toHaveCount(0);
  await pickFirst(page);
  await page.getByLabel("Caption of this photo").fill("Mia");
  await page.keyboard.press("Tab");
  await expect(checked).toHaveCount(1);
  await expect(checked).toHaveAccessibleName("Medium");
  await page.locator("#undo").click();
  await expect(checked).toHaveCount(0);
});

test("a caption that loses its last words says so in the field and before the picture is saved", async ({ page }) => {
  await openWithCaption(page, 0, "WOW ".repeat(20).trim());
  await page.locator("#text-section > summary").click();
  await pickFirst(page);
  const hint = page.locator("#caption-hidden");
  await expect(hint).toHaveText(/^The last words don’t fit and are left out/);
  await page.locator("#export").click();
  await expect(page.locator("#text-note")).toHaveText("1 caption doesn’t fit and ends in “…”.");
  await page.keyboard.press("Escape");
  await page.getByLabel("Caption of this photo").fill("Two weeks by the sea");
  await expect(hint).toBeHidden();
  await page.locator("#export").click();
  await expect(page.locator("#save-picture")).toBeVisible();
  await expect(page.locator("#text-note")).toBeHidden();
});

test("on a phone a caption is written beside the fonts, because those on the collage are too small to read", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWithCaption(page, 2, "Grandma");
  await page.locator("#panel-choice").getByText("Text").click();
  await page.getByText("Font, size and place of all captions").click();
  const [sample, fonts] = [page.locator("#caption-sample"), page.locator("#caption-font")];
  await expect(sample).toHaveText("Grandma");
  const width = () => sample.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().width;
  });
  await fonts.getByRole("radio", { name: "Caveat" }).click();
  await expect(sample).toHaveCSS("font-family", /^quilto-caveat/);
  await expect(sample).toBeInViewport({ ratio: 1 });
  await expect(fonts.getByRole("radio", { name: "Caveat" })).toBeInViewport({ ratio: 0.99 });
  const fontsBelow = async () => (await fonts.boundingBox())!.y - (await page.getByText("Font, size and place of all captions").boundingBox())!.y; // The panel can be scrolled.
  const place = await fontsBelow();
  const inCaveat = await width();
  await fonts.getByRole("radio", { name: "Pacifico" }).click();
  await expect.poll(width).not.toBeCloseTo(inCaveat, 0);
  expect(await fontsBelow()).toBe(place); // The next font is still under the finger.
  await pickFirst(page);
  await page.locator("#caption-words").fill("Two weeks by the sea with everyone we love, and the dog");
  await expect(sample).toHaveText(/^Two weeks/); // The picked photo's own.
  expect((await sample.boundingBox())!.height).toBe(44);
  expect(await page.locator("aside").evaluate((aside) => aside.scrollWidth - aside.clientWidth)).toBe(0);
});

test.describe("above a phone's keyboard", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("captions are written one after the other, and the keyboard stays open", async ({ page }) => {
    const [field, next] = [page.locator("#caption-words"), page.locator("#next-caption")];
    await pickFirst(page);
    await page.locator("#photo-toolbar").getByRole("button", { name: "Caption", exact: true }).tap();
    await openKeyboard(page, 300);
    for (const [i, name] of ["Mia", "Tom", "Ann", "Ben", "Zoe"].entries()) {
      await page.keyboard.type(name);
      await pressWithFinger(page, next);
      await expect(page.locator("#status")).toContainText(`Photo ${i + 2} of 6`);
      await expect(field).toBeFocused();
      await expect(field).toHaveValue("");
      await expect(page.locator("body")).toHaveAttribute("data-keyboard");
    }
    await page.keyboard.type("Leo");
    await expect(next).toHaveText("Done");
    await pressWithFinger(page, next);
    await expect(page.locator("#collage")).toBeFocused();
    await expect(page.locator("body")).not.toHaveAttribute("data-keyboard");
    await expect(field).toHaveValue("Leo");
  });

  for (const [width, height] of [[320, 568], [390, 844]] as const)
    test(`the photo is beside the field, large enough for its faces, at ${width} x ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const [photo, field, next] = [page.locator("#caption-photo"), page.locator("#caption-words"), page.locator("#next-caption")];
      await pickFirst(page);
      await page.locator("#photo-toolbar").getByRole("button", { name: "Caption", exact: true }).tap();
      await expect(photo).toBeHidden(); // The collage has room enough without a keyboard.
      await openKeyboard(page, 300);
      await expect(page.locator("#photo-toolbar")).toBeHidden(); // It would cover most of the collage.
      const places: unknown[] = [];
      for (const [i, color] of colors.entries()) {
        await expect.poll(() => colorIn(photo)).toBe(color);
        const boxes = await Promise.all([photo, field, next, page.locator("#collage")].map(async (each) => (await each.boundingBox())!));
        for (const box of boxes) expect(box.y + box.height).toBeLessThanOrEqual(height - 300);
        const [shown, , button, collage] = boxes;
        expect(Math.min(shown!.width, shown!.height)).toBeGreaterThanOrEqual(96);
        expect(button!.height).toBeGreaterThanOrEqual(44);
        expect(collage!.height).toBeGreaterThan(120);
        places.push(button);
        if (i < colors.length - 1) await pressWithFinger(page, next);
      }
      expect(new Set(places.map((place) => JSON.stringify(place))).size).toBe(1); // The button stays under the finger.
    });

  test.describe("on a sharp screen", () => {
    test.use({ deviceScaleFactor: 3 });

    test("the photo beside the field is as sharp, cropped and colored as in the collage", async ({ page }) => {
      const photo = page.locator("#caption-photo");
      await page.locator("#choose-photos").setInputFiles({ name: "stripes.png", mimeType: "image/png", buffer: Buffer.from(await stripes(page), "base64") });
      await expect(page.locator("#status")).toContainText("Added 1 photo");
      await page.locator("#collage").focus();
      await page.keyboard.press("Enter");
      for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
      await expect(page.locator("#status")).toHaveText(/^Photo 7 of 7: stripes\.png/);
      await page.locator("#photo-toolbar [data-photo=caption]").tap();
      await openKeyboard(page, 300);
      // Too fine for the small copy, in which they are grey.
      const look = () => photo.evaluate((canvas: HTMLCanvasElement) => {
        const { width, height } = canvas;
        const context = canvas.getContext("2d")!;
        const isRed = (x: number, y: number) => {
          const [red, green] = context.getImageData(x, y, 1, 1).data;
          return red! - green! > 100;
        };
        const middle = context.getImageData(width * 0.3, height / 2, width * 0.4, 1).data.filter((_, i) => i % 4 === 1);
        return { isSharp: Math.max(...middle) - Math.min(...middle) > 150, isRedAbove: isRed(width / 2, 6), isRedBeside: isRed(6, height / 2) };
      });
      await expect.poll(look).toEqual({ isSharp: true, isRedAbove: true, isRedBeside: false }); // Its frame is narrower than the photo.
      await page.locator("#next-caption").tap();
      await page.locator("#photo-toolbar [data-photo=crop]").tap();
      await page.locator("#crop-toolbar").getByRole("slider").focus();
      for (let i = 0; i < 5; i++) await page.keyboard.press("PageUp");
      await page.keyboard.press("Escape");
      await page.locator("#photo-toolbar [data-photo=caption]").tap();
      await expect(photo).toBeVisible();
      await expect.poll(look).toEqual({ isSharp: true, isRedAbove: false, isRedBeside: false });
    });

    test("it stays sharp while the first letter makes room under the photo", async ({ page }) => {
      test.slow();
      const photo = page.locator("#caption-photo");
      await page.locator("#choose-photos").setInputFiles({ name: "stripes.png", mimeType: "image/png", buffer: Buffer.from(await stripes(page), "base64") });
      await expect(page.locator("#status")).toContainText("Added 1 photo");
      await page.locator("#collage").focus();
      await page.keyboard.press("Enter");
      await page.locator("#photo-toolbar [data-photo=caption]").tap();
      await page.keyboard.type("Mia");
      await page.getByText("Font, size and place of all captions").tap();
      await page.getByRole("radio", { name: "Under the photo" }).tap();
      await page.locator("#caption-words").tap();
      await openKeyboard(page, 300);
      for (let i = 2; i <= 6; i++) {
        await page.keyboard.press("Enter");
        await expect(page.locator("#status")).toContainText(`Photo ${i} of 7`);
      }
      await page.waitForTimeout(1500); // Until nothing more comes for that one.
      await photo.evaluate((canvas: HTMLCanvasElement) => {
        const context = canvas.getContext("2d")!;
        const put = context.putImageData.bind(context);
        context.putImageData = (image: ImageData, x: number, y: number) => {
          canvas.title += "|";
          put(image, x, y);
        };
      });
      await page.keyboard.press("Enter");
      await expect(photo).toHaveAttribute("title", "||"); // From the small copy, and then from the original.
      const shape = () => photo.evaluate(({ width, height }: HTMLCanvasElement) => height / width);
      const before = await shape();
      await page.keyboard.type("M");
      await expect.poll(shape).toBeLessThan(before - 0.01);
      await page.waitForTimeout(1000);
      await expect(photo).toHaveAttribute("title", "|||"); // Not from the small copy again.
    });
  });
});

/** Lines of 4 pixels in black and white, with a red edge all around. */
const stripes = (page: Page) => page.evaluate(() => {
  const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 480 });
  const context = canvas.getContext("2d")!;
  for (let x = 0; x < 640; x += 4) {
    context.fillStyle = x % 8 ? "black" : "white";
    context.fillRect(x, 0, 4, 480);
  }
  context.strokeStyle = "red";
  context.lineWidth = 60;
  context.strokeRect(0, 0, 640, 480);
  return canvas.toDataURL().split(",")[1]!;
});

/** The color of the generated photo in the canvas. */
const colorIn = (canvas: Locator) => canvas.evaluate((canvas: HTMLCanvasElement, colors) => {
  const { width, height } = canvas;
  const pixel = canvas.getContext("2d")!.getImageData(width / 2, height / 2, 1, 1).data;
  const far = (color: string) => [1, 3, 5].reduce((sum, at, i) => sum + Math.abs(parseInt(color.slice(at, at + 2), 16) - pixel[i]!), 0);
  return colors.find((color) => pixel[3] === 255 && far(color) < 40);
}, colors);

test("the photo gives way to the first letter of a caption under it, and takes the room back without one", async ({ page }) => {
  await openWithCaption(page, 2, "Grandma");
  await page.locator("#text-section > summary").click();
  await page.getByText("Font, size and place of all captions").click();
  await page.getByRole("radio", { name: "Under the photo" }).click();
  await pickFirst(page);
  const height = async () => (await middleOf(page, colors[0]!)).height;
  const whole = await height();
  await page.locator("#caption-words").fill("M");
  await expect.poll(height).toBeLessThan(whole * 0.93);
  await expect(page.locator("#caption-side")).toBeHidden(); // It has one place there.
  await page.locator("#caption-words").fill("");
  await expect.poll(height).toBeCloseTo(whole, 0);
  await expect(page.locator("#caption-look")).toBeVisible();
});

test("in Freeform a caption under a photo goes along when that is moved", async ({ page }) => {
  await openWithCaption(page, 2, "Grandma");
  await page.getByRole("radio", { name: "Freeform", exact: true }).click();
  await page.locator("#text-section > summary").click();
  await page.getByText("Font, size and place of all captions").click();
  await page.getByRole("radio", { name: "Under the photo" }).click();
  await expectUnder(page, colors[2]!, "#ffffff");
  const { x, y } = (await ink(page))!;
  await page.mouse.click(x, y - 40);
  await page.mouse.move(x, y - 40);
  await page.mouse.down();
  await page.mouse.move(x - 20, y - 70, { steps: 5 });
  const dragged = (await page.locator("#dragged-caption").boundingBox())!;
  await page.mouse.up();
  await expect(page.locator("#dragged-caption")).toBeHidden();
  await expectUnder(page, colors[2]!, "#ffffff");
  const after = (await ink(page))!;
  expect(after.x).toBeCloseTo(dragged.x + dragged.width / 2, -0.5);
  expect(after.y).toBeCloseTo(dragged.y + dragged.height / 2, -0.5);
  expect(after.y).toBeLessThan(y - 15);
});

test("a caption that has to go up goes past a face that is as wide as its photo", async ({ page }) => {
  const face = { x: 0, y: 0.3, width: 1, height: 0.6 };
  await openWithCaption(page, 2, "Mia", face);
  await page.getByRole("radio", { name: "Freeform", exact: true }).click();
  await expectOnPhoto(page, colors[2]!);
  const photo = await middleOf(page, colors[2]!);
  await drag(page, await middleOf(page, colors[5]!), { x: photo.x, y: photo.y + photo.height * 0.8 });
  await expect.poll(async () => { const at = (await ink(page))!; return (at.y + at.height / 2 - (photo.y - photo.height / 2)) / photo.height; }).toBeLessThan(face.y + 0.02);
});

test("a caption stays where it is on its photo while a slider is dragged, and finds a better place after that", async ({ page }) => {
  test.slow();
  await page.getByRole("radio", { name: "Grid", exact: true }).click();
  await openWithCaption(page, 2, "Mia", { x: 0.25, y: 0.55, width: 0.5, height: 0.4 });
  const placeOnPhoto = async () => {
    const [caption, photo] = [(await ink(page))!, await middleOf(page, colors[2]!)];
    return { across: (caption.x - photo.x) / photo.height, down: (caption.y - photo.y) / photo.height };
  };
  await expectOnPhoto(page, colors[2]!);
  const before = await placeOnPhoto();
  const slider = page.getByRole("slider", { name: "Columns" });
  const thumb = (await slider.boundingBox())!;
  const [x, y] = [thumb.x + thumb.width / 2, thumb.y + thumb.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 90, y, { steps: 5 });
  await expect(slider).toHaveValue("1");
  const during = await placeOnPhoto();
  expect(Math.hypot(during.across - before.across, during.down - before.down)).toBeLessThan(0.05);
  await page.mouse.up();
  await expect.poll(async () => { const { across, down } = await placeOnPhoto(); return Math.hypot(across - during.across, down - during.down); }).toBeGreaterThan(0.2);
  const after = await placeOnPhoto();
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.reload();
  await expect(page.locator("#captions")).toBeVisible();
  await expect.poll(async () => { const { across, down } = await placeOnPhoto(); return Math.hypot(across - after.across, down - after.down); }).toBeLessThan(0.05);
});

test("the picture in Your collages shows captions as well", async ({ page }) => {
  /** Nothing else in it is dark, apart from a pixel or two that packing it changed. */
  const darkIn = () => page.locator("#kept-collages .collage-picture img").evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    const context = new OffscreenCanvas(image.naturalWidth, image.naturalHeight).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.naturalWidth, image.naturalHeight);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.max(data[i]!, data[i + 1]!, data[i + 2]!) < 140) count++;
    return count;
  });
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 });
  await page.locator("#new-collage").click();
  expect(await darkIn()).toBeLessThan(5);
  await page.locator("#kept-collages .kept-collage").click();
  await openWithCaption(page, 2, "Grandma and Mia");
  await page.locator("#new-collage").click();
  await expect.poll(darkIn).toBeGreaterThan(12);
});

test("a photo dragged under another leaves the caption of that one in sight", async ({ page }) => {
  await openWithCaption(page, 5, "Tom");
  await page.getByRole("radio", { name: "Freeform", exact: true }).click();
  await expectOnPhoto(page, colors[5]!);
  const caption = (await ink(page))!;
  const under = await middleOf(page, colors[2]!);
  /** The box is white, and the photo there isn't. */
  const isInSight = async () => {
    const box = { x: Math.round(caption.x - caption.width / 2) + 2, y: Math.round(caption.y) - 2, width: 3, height: 3 };
    return page.evaluate(async (screen) => {
      const context = new OffscreenCanvas(1, 1).getContext("2d")!;
      context.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${screen}`)).blob()), 0, 0);
      return [...context.getImageData(0, 0, 1, 1).data].every((value) => value > 240);
    }, (await page.screenshot({ clip: box })).toString("base64"));
  };
  expect(await isInSight()).toBe(true);
  await page.mouse.move(under.x, under.y);
  await page.mouse.down();
  await page.mouse.move(caption.x, caption.y - 30, { steps: 5 });
  expect(await isInSight()).toBe(true);
  await page.mouse.up();
  expect(await isInSight()).toBe(true);
});

test("a caption stays on its photo when the size of the collage changes", async ({ page }) => {
  await openWithCaption(page, 2, "Mia");
  const before = (await ink(page))!;
  await page.locator("aside > details > summary", { hasText: "Size" }).click();
  for (const size of ["Square", "A4"]) {
    await page.getByRole("radio", { name: size, exact: true }).click();
    await expect.poll(async () => { const at = (await ink(page))!; return Math.hypot(at.x - before.x, at.y - before.y); }).toBeGreaterThan(5);
    await expectOnPhoto(page, colors[2]!);
  }
});

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, beforeDrop?: () => Promise<void>): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await beforeDrop?.();
  await page.mouse.up();
}

/** Of everything on screen with this color, in CSS pixels. */
async function middleOf(page: Page, color: string): Promise<{ x: number; y: number; height: number }> {
  const screen = (await page.screenshot()).toString("base64");
  return page.evaluate(async ({ screen, color }) => {
    const context = new OffscreenCanvas(innerWidth, innerHeight).getContext("2d")!;
    context.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${screen}`)).blob()), 0, 0, innerWidth, innerHeight);
    const stage = document.querySelector("#collage")!.getBoundingClientRect();
    const { data, width } = context.getImageData(0, 0, innerWidth, innerHeight);
    const wanted = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
    const [across, down]: [number[], number[]] = [[], []];
    for (let i = 0, at = 0; i < data.length; i += 4, at++) {
      const [x, y] = [at % width, Math.floor(at / width)];
      if (x < stage.left || x > stage.right || y < stage.top || y > stage.bottom || !wanted.every((value, k) => Math.abs(data[i + k]! - value) < 6)) continue;
      across.push(x);
      down.push(y);
    }
    const [x, y] = [across, down].map((all) => all.sort((a, b) => a - b)).map((all) => [all[0]!, all.at(-1)!]) as [[number, number], [number, number]];
    return { x: (x[0] + x[1]) / 2, y: (y[0] + y[1]) / 2, height: y[1] - y[0] };
  }, { screen, color });
}

async function pickFirst(page: Page): Promise<void> {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#status")).toHaveText(/^Photo 1 of 6: 0\.jpg/);
}

/** Writes it into the kept collage. */
/** `isOlder` for a collage from before the size of captions could be chosen. */
async function openWithCaption(page: Page, index: number, words: string, face?: FaceBox, isOlder = false): Promise<void> {
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 });
  await page.evaluate(async ({ index, words, face, isOlder }) => {
    const ask = <Value>(request: IDBRequest<Value>) => new Promise<Value>((resolve) => (request.onsuccess = () => resolve(request.result)));
    const database = await ask(indexedDB.open("quilto"));
    const [key] = await ask(database.transaction("collages").objectStore("collages").getAllKeys());
    const collage = await ask(database.transaction("collages").objectStore("collages").get(key!)) as { data: Blob };
    const stored = JSON.parse(await collage.data.text());
    stored.choices.captions = { [stored.choices.photoIds[index]]: { words } };
    if (isOlder) stored.choices.captionLook = {};
    await ask(database.transaction("collages", "readwrite").objectStore("collages").put({ ...collage, data: new Blob([JSON.stringify(stored)]) }, key));
    if (face) {
      const id: IDBValidKey = [key!, stored.choices.photoIds[index]];
      const read = async () => {
        const picture = await (await ask(database.transaction("pictures").objectStore("pictures").get(id)) as Blob).arrayBuffer();
        const textEnd = 4 + new Uint32Array(picture, 0, 1)[0]!;
        return { picture, textEnd, about: JSON.parse(new TextDecoder().decode(new Uint8Array(picture, 4, textEnd - 4))) };
      };
      let kept = await read();
      // Else the page keeps later that it found no face.
      while (!kept.about.faces) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        kept = await read();
      }
      const { picture, textEnd, about } = kept;
      const text = new TextEncoder().encode(JSON.stringify({ ...about, faces: [face] }));
      await ask(database.transaction("pictures", "readwrite").objectStore("pictures").put(new Blob([new Uint32Array([text.length]), text, picture.slice(textEnd)]), id));
    }
    database.close();
  }, { index, words, face, isOlder });
  await page.reload();
  await expect(page.locator("#captions")).toBeVisible();
}

/** The photo on all sides of the caption has this color. */
async function expectOnPhoto(page: Page, color: string): Promise<void> {
  await expectAround(page, ({ x, y, width, height }) => [[x - width / 2 - 3, y], [x + width / 2 + 3, y], [x, y - height / 2 - 3], [x, y + height / 2 + 2]], Array(4).fill(color));
}

/** It stands on paper, and right above that is the photo. */
async function expectUnder(page: Page, color: string, paper: string): Promise<void> {
  await expectAround(page, ({ x, y, width, height }) => [[x - width / 2 - 2, y], [x + width / 2 + 2, y], [x, y + height / 2 + 2], [x, y - height / 2 - 20]], [paper, paper, paper, color]);
}

async function expectAround(page: Page, around: (ink: { x: number; y: number; width: number; height: number }) => number[][], colors: string[]): Promise<void> {
  await expect.poll(async () => {
    const at = await ink(page);
    if (!at) return [];
    const points = around(at);
    const screen = (await page.screenshot()).toString("base64");
    const seen = await page.evaluate(async ({ screen, points }) => {
      const context = new OffscreenCanvas(innerWidth, innerHeight).getContext("2d")!;
      context.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${screen}`)).blob()), 0, 0, innerWidth, innerHeight);
      return points.map(([x, y]) => `#${[...context.getImageData(Math.round(x!), Math.round(y!), 1, 1).data].slice(0, 3).map((value) => value.toString(16).padStart(2, "0")).join("")}`);
    }, { screen, points });
    return seen.map((color, i) => (isAbout(color, colors[i]!) ? colors[i]! : color));
  }, { timeout: 15_000 }).toEqual(colors);
}

/** The shadow of another photo can lie on it. */
function isAbout(color: string, other: string): boolean {
  const [one, two] = [color, other].map((hex) => Buffer.from(hex.slice(1), "hex")) as [Buffer, Buffer];
  return one.every((value, i) => Math.abs(value - two[i]!) <= 12);
}

test("a button keeps its text while it is pressed, or Safari would drop the click", async ({ page }) => {
  await openWithCaption(page, 0, "Mia");
  await page.locator("#text-section > summary").click();
  await pickFirst(page);
  await page.getByLabel("Caption of this photo").focus();
  const next = page.getByRole("button", { name: "Next photo" });
  const { x, y, width, height } = (await next.boundingBox())!;
  const text = await next.evaluateHandle((button) => button.firstChild);
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down(); // The field loses the focus.
  await expect(page.getByLabel("Caption of this photo")).not.toBeFocused();
  expect(await next.evaluate((button, before) => button.firstChild === before, text)).toBe(true);
  await page.mouse.up();
  await expect(page.locator("#status")).toContainText("Photo 2 of");
});
