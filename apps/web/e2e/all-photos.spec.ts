import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoFile } from "./generated-photos.ts";

const colors = ["#c02020", "#20a040", "#2050d0", "#e0b020", "#8020c0"];
const status = (page: Page) => page.locator("#status");
const list = (page: Page) => page.locator("#photo-list");
const scrolled = (page: Page) => list(page).evaluate(({ scrollTop }) => scrollTop);

test.beforeEach(({ page }) => page.goto("/"));

test("a click on a photo in the list picks it in the collage, and the way back goes to the same place", async ({ page }) => {
  await addPhotos(page, 60);
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName("photos-sharp").length)).toBeGreaterThan(0);
  const before = await collageShown(page);
  await page.getByRole("button", { name: "All photos" }).click();
  await expect(list(page)).toBeFocused();
  await expect(page.locator("#zoom")).toBeHidden();
  await expect.poll(() => colorAt(page, 0)).toBe(colors[0]);
  await expect.poll(() => colorAt(page, 6)).toBe(colors[1]);

  await list(page).evaluate((element) => element.scrollTo(0, 700));
  await expect.poll(() => scrolled(page)).toBe(700);
  const { x, y, width, height } = (await list(page).boundingBox())!;
  await page.mouse.click(x + width * 0.4, y + height / 2);
  await expect(list(page)).toBeHidden();
  await expect(status(page)).toHaveText(/^Photo \d+ of 60: photo-\d+\.jpg/);
  const picked = await status(page).textContent();
  await expect(page.locator("#picked-ring")).toBeVisible();
  await expect(page.getByRole("button", { name: "All photos", exact: true })).toBeHidden();

  await page.getByRole("button", { name: "Back to all photos" }).click();
  expect(await scrolled(page)).toBe(700);
  await page.keyboard.press("Enter"); // The marked one.
  await expect(status(page)).toHaveText(picked!);
  await page.keyboard.press("Escape");
  await page.locator("#collage").blur(); // Its outline.
  await page.mouse.move(0, 0);
  await expect.poll(() => collageShown(page)).toBe(before);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveAttribute("title", "Undo: Add 60 photos");
});

test("from a photo that was picked in the collage, the list opens at that photo", async ({ page }) => {
  await addPhotos(page, 60);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  const picked = await status(page).textContent();
  await expect(page.getByRole("button", { name: "Back to all photos" })).toBeHidden();
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(picked!);
});

test("photos are removed one after the other without leaving the list, and undo brings them back", async ({ page }) => {
  await addPhotos(page, 60);
  await page.getByRole("button", { name: "All photos" }).click();
  await list(page).evaluate((element) => element.scrollTo(0, 400));
  await expect.poll(() => scrolled(page)).toBe(400);
  const { x, y, width, height } = (await list(page).boundingBox())!;
  await page.mouse.click(x + width * 0.4, y + height / 2);
  await page.getByRole("toolbar", { name: "Selected photo" }).getByRole("button", { name: "Remove" }).click();
  await expect(list(page)).toBeFocused();
  await expect(status(page)).toHaveText("Photo removed");
  await expect(page.locator("#photo-count")).toHaveText("59 photos");
  expect(await scrolled(page)).toBe(400);

  await page.keyboard.press("Home");
  await expect(status(page)).toHaveText(/^Photo 1 of 59: photo-0\.jpg/);
  await page.keyboard.press("Delete");
  await expect(page.locator("#photo-count")).toHaveText("58 photos");
  await expect(list(page)).toBeVisible();
  await expect.poll(() => colorAt(page, 0)).toBe(colors[1]);
  await page.keyboard.press("ArrowLeft"); // There is none before it.
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(/^Photo 2 of 58: photo-2\.jpg/);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#photo-count")).toHaveText("60 photos");
  await expect(list(page)).toBeVisible();
  await expect.poll(() => colorAt(page, 0)).toBe(colors[0]);
});

test("ticked photos are removed together, in one step that Undo takes back, and a locked one stays", async ({ page }) => {
  await addPhotos(page, 60);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "All photos" }).click();
  const remove = page.locator("#remove-ticked");
  await expect(remove).toBeHidden();
  await clickPhoto(page, 0, "tick");
  await expect(status(page)).toHaveText("Ticked: photo-0.jpg, locked. 1 photo ticked");
  await expect(remove).toBeDisabled();
  await clickPhoto(page, 6, "middle", "Shift");
  await expect(status(page)).toHaveText("7 photos ticked");
  await expect(remove).toHaveText("Remove 6 photos");
  await expect(page.locator("#locked-stay")).toHaveText("1 locked stays");
  await clickPhoto(page, 2, "middle"); // Once one is ticked, all of a photo ticks.
  await clickPhoto(page, 9, "middle");
  await expect(remove).toHaveText("Remove 6 photos");

  await remove.click();
  const message = page.locator("#removed");
  await expect(message).toContainText("6 photos removed. 1 locked photo stays");
  await expect(status(page)).toHaveText("6 photos removed. 1 locked photo stays");
  await expect(page.locator("#photo-count")).toHaveText("54 photos");
  await expect(remove).toBeHidden();
  await expect(list(page)).toBeFocused();
  await message.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#photo-count")).toHaveText("60 photos");
  await expect(message).toBeHidden();
  await expect(list(page)).toBeFocused();
  await expect(page.getByRole("button", { name: "Redo", exact: true })).toHaveAttribute("title", "Redo: Remove 6 photos");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(/^Photo 2 of 60: photo-1\.jpg/);
});

test("photos are ticked with the keyboard, and stay ticked while one is looked at in the collage", async ({ page }) => {
  await addPhotos(page, 30);
  await page.getByRole("button", { name: "All photos" }).click();
  const remove = page.locator("#remove-ticked");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(status(page)).toHaveText("Ticked: photo-1.jpg. 1 photo ticked");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowRight");
  await expect(status(page)).toHaveText("4 photos ticked, up to photo-4.jpg");
  await page.keyboard.press("Shift+ArrowLeft"); // One less.
  await expect(remove).toHaveText("Remove 3 photos");
  await page.keyboard.press("End");
  await page.keyboard.press("Space");
  await expect(remove).toHaveText("Remove 4 photos");
  await page.keyboard.press("Enter");
  await expect(list(page)).toBeHidden();
  await page.getByRole("button", { name: "Back to all photos" }).click();
  await expect(remove).toHaveText("Remove 4 photos");

  await page.keyboard.press("Escape"); // None, and only then it closes.
  await expect(remove).toBeHidden();
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Control+a");
  await expect(remove).toHaveText("Remove 30 photos");
  await page.getByRole("button", { name: "Tick none" }).click();
  await expect(remove).toBeHidden();
  await expect(list(page)).toBeFocused();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await expect(page.locator("#removed")).toContainText("30 photos removed");
  await expect(list(page)).toBeHidden();
  await page.locator("#undo-removal").click();
  await expect(page.locator("#photo-count")).toHaveText("30 photos");
  await expect(page.locator("#removed")).toBeHidden();
});

for (const width of [390, 320])
  test.describe(`on a phone ${width} pixels wide`, () => {
    test.use({ hasTouch: true, viewport: { width, height: 700 } });
    test("a tap on the tick is enough, and the buttons fit", async ({ page }) => {
      await addPhotos(page, 60);
      await page.locator("#collage").focus();
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: "Lock place" }).click();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "All photos" }).tap();
      const { x, y } = (await list(page).boundingBox())!;
      await page.touchscreen.tap(x + 30, y + 40);
      await expect(status(page)).toHaveText(/^Ticked: photo-0\.jpg/);
      await page.keyboard.press("Control+a");
      const remove = page.getByRole("button", { name: "Remove 59 photos" });
      await expect(remove).toBeInViewport({ ratio: 1 });
      for (const place of [remove, page.getByRole("button", { name: "Tick none" }), page.locator("#locked-stay")]) {
        const box = (await place.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.height).toBeLessThanOrEqual(48);
      }
      await remove.tap();
      await expect(page.locator("#photo-count")).toHaveText("1 photo");
      await expect(page.locator("#removed")).toContainText("59 photos removed. 1 locked photo stays");
      await expect(page.locator("#undo-removal")).toBeInViewport({ ratio: 1 });
    });
  });

test("removing the last photo in the list leads to the start screen", async ({ page }) => {
  await addPhotos(page, 1);
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(/^Photo 1 of 1/);
  await page.keyboard.press("Delete");
  await expect(page.getByRole("button", { name: "Choose photos" })).toBeFocused();
  await expect(list(page)).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#collage")).toBeVisible();
});

test("by date, the oldest photo is first, and a photo that doesn't say when it was taken goes by its file", async ({ page }) => {
  const [a, b, c, d] = await photosOf(page, 4) as [PhotoFile, PhotoFile, PhotoFile, PhotoFile];
  await page.locator("#choose-photos").setInputFiles([taken(a, "2024:07:01 12:00:00"), b, taken(c, "2019:01:05 08:30:00"), taken(d, "2024:06:30 23:59:59")]);
  await expect(status(page)).toHaveText("Added 4 photos");
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("Home");
  await expect(status(page)).toHaveText("Photo 1 of 4: photo-0.jpg, Jul 1, 2024");
  await page.getByRole("radio", { name: "By date" }).click();
  await expect(status(page)).toHaveText("Photos are in the order of their dates");
  await list(page).focus();
  await page.keyboard.press("Home");
  await expect(status(page)).toHaveText("Photo 1 of 4: photo-2.jpg, Jan 5, 2019");
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText("Photo 2 of 4: photo-3.jpg, Jun 30, 2024");
  await page.keyboard.press("End");
  await expect(status(page)).toHaveText(/^Photo 4 of 4: photo-1\.jpg, File: \w+ \d+, \d+$/);
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText("Photo 2 of 4: photo-1.jpg"); // Its place in the collage.
});

test("a change to the look closes the list, so that it can be seen, and Escape closes it too", async ({ page }) => {
  await addPhotos(page, 5);
  const open = page.getByRole("button", { name: "All photos" });
  await open.click();
  await page.keyboard.press("Escape");
  await expect(list(page)).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await page.locator("#layout").getByRole("radio", { name: "Grid" }).click();
  await expect(list(page)).toBeHidden();
  await open.click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(list(page)).toBeHidden();
});

for (const width of [1440, 1200, 1000, 760, 390, 320])
  test(`${width} pixels wide, the buttons of a photo from the list are in one row and don't touch the zoom buttons`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await addPhotos(page, 12);
    await page.getByRole("button", { name: "All photos" }).click();
    if (width < 480) await expect(page.locator("#photo-count")).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    const toolbar = page.getByRole("toolbar", { name: "Selected photo" });
    const box = (await toolbar.boundingBox())!;
    expect(box.height).toBeLessThan(70);
    const zoom = await page.locator("#zoom").boundingBox();
    if (zoom) expect(box.x + box.width).toBeLessThan(zoom.x);
  });

async function photosOf(page: Page, count: number): Promise<PhotoFile[]> {
  const drawn = await generatePhotos(page, colors.slice(0, count).map((color, i) => ({ name: `photo-${i}.jpg`, width: 300, height: 260, color })));
  return Array.from({ length: count }, (_, i) => ({ ...drawn[i % colors.length]!, name: `photo-${i}.jpg` }));
}

async function addPhotos(page: Page, count: number): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await photosOf(page, count));
  await expect(page.locator("#photo-count")).toHaveText(count === 1 ? "1 photo" : `${count} photos`);
  await expect(page.locator("#import-progress")).toBeHidden();
}

/** On its tick, or in its middle. For computers. */
async function clickPhoto(page: Page, index: number, where: "tick" | "middle", ...modifiers: "Shift"[]): Promise<void> {
  const { x, y, width, height, photoWidth, photoHeight } = await placeOf(page, index);
  const [left, top] = [x + (width - photoWidth) / 2, y + (height - photoHeight) / 2];
  const at = where === "tick" ? { x: left + 18, y: top + 18 } : { x: x + width / 2, y: y + height / 2 };
  for (const key of modifiers) await page.keyboard.down(key);
  await page.mouse.click(at.x, at.y);
  for (const key of modifiers) await page.keyboard.up(key);
}

/** The photo with a date that a camera would have written. */
function taken(photo: PhotoFile, date: string): PhotoFile {
  const tag = (id: number, type: number, count: number, value: number) => {
    const bytes = Buffer.alloc(18);
    bytes.writeUInt16LE(1);
    bytes.writeUInt16LE(id, 2);
    bytes.writeUInt16LE(type, 4);
    bytes.writeUInt32LE(count, 6);
    bytes.writeUInt32LE(value, 10);
    return bytes;
  };
  const exif = Buffer.concat([Buffer.from("Exif\0\0II*\0\x08\0\0\0", "latin1"), tag(0x8769, 4, 1, 26), tag(0x9003, 2, 20, 44), Buffer.from(`${date}\0`)]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(exif.length + 2, 2);
  return { ...photo, buffer: Buffer.concat([photo.buffer.subarray(0, 2), head, exif, photo.buffer.subarray(2)]) };
}

/** In the window, while the list isn't scrolled. It has 28 pixels at its sides and 20 between photos of 300 by 260. */
async function placeOf(page: Page, index: number) {
  const { x, y, width } = (await list(page).boundingBox())!;
  const inner = (await list(page).evaluate(({ clientWidth }) => clientWidth)) - 56;
  const columns = Math.floor((inner + 20) / 190);
  const step = (inner + 20) / columns;
  const row = Math.round((step - 20) * 0.85) + 44;
  const place = { x: x + 28 + (index % columns) * step, y: y + 8 + Math.floor(index / columns) * row, width: step - 20, height: row - 44 };
  const scale = Math.min(place.width / 300, place.height / 260);
  expect(place.x + place.width).toBeLessThan(x + width);
  return { ...place, photoWidth: 300 * scale, photoHeight: 260 * scale };
}

/** The nearest of the photos' colors in the middle of a place in the list. */
async function colorAt(page: Page, index: number): Promise<string | undefined> {
  const { x, y, width, height } = await placeOf(page, index);
  const clip = { x: Math.round(x + width / 2), y: Math.round(y + height / 2), width: 2, height: 2 };
  const picture = (await page.screenshot({ clip })).toString("base64");
  const [red, green, blue] = await page.evaluate(async (picture) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
    const context = new OffscreenCanvas(1, 1).getContext("2d")!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data];
  }, picture) as [number, number, number];
  return colors.find((color) => [red, green, blue].every((channel, i) => Math.abs(channel - Number.parseInt(color.slice(1 + i * 2, 3 + i * 2), 16)) < 12));
}

const collageShown = async (page: Page) => (await page.locator("#stage").screenshot()).toString("base64");
