import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { fitView, placeLayout } from "@quilto/engine";
import type { Photo } from "@quilto/engine";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoFile } from "./generated-photos.ts";
import { resizeWindow } from "./window-size.ts";

const colors = ["#c02020", "#20a040", "#2050d0", "#e0b020", "#8020c0"];
const white = "#f8f8f8";
const shapes = [[300, 200], [200, 300], [300, 300], [320, 180]] as const;

test.beforeEach(({ page }) => page.goto("/"));

test("a photo chosen with Replace takes the place, and all others stay, also after undo and a reload", async ({ page }) => {
  test.slow();
  const before = await addPhotos(page, 20);
  await expectColors(page, before);
  await pick(page, 9);
  const ring = await ringBox(page);
  await replaceWith(page, await photo(page, white, 200, 500));
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await expect(page.locator("#photo-count")).toHaveText("20 photos");
  await expect.poll(() => page.locator("#picked-ring").boundingBox()).toEqual(ring);
  await page.keyboard.press("Escape");
  const after = before.with(9, white);
  await expectColors(page, after);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#status")).toHaveText("Undone: Replace photo");
  await expectColors(page, before);
  await page.getByRole("button", { name: "Redo" }).click();
  await expectColors(page, after);

  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("20 photos");
  await expectColors(page, after);
});

test("a file dropped on a photo replaces it, and that photo lights up before", async ({ page }) => {
  const before = await addPhotos(page, 6);
  const places = await middles(page, 6);
  const files = await onDisk([await photo(page, white, 300, 200), await photo(page, "#101010", 300, 200)]);
  const target = page.locator("#swap-target-ring");
  const hint = page.locator("#drop-hint");

  await dragFiles(page, files.slice(0, 1), places[2]!, ["dragEnter", "dragOver"]);
  await expect(target).toBeVisible();
  await expect(hint).toHaveText(/Drop on a photo to replace it/, { useInnerText: true });
  const box = (await target.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - places[2]!.x) + Math.abs(box.y + box.height / 2 - places[2]!.y)).toBeLessThan(6);
  await dragFiles(page, files.slice(0, 1), places[2]!, ["drop"]);
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await expect(target).toBeHidden();
  await expectColors(page, before.with(2, white));

  // Beside the photos, or more than one, they are added.
  await dragFiles(page, files.slice(1), { x: 1100, y: 300 }, ["dragEnter", "dragOver"]);
  await expect(target).toBeHidden();
  await dragFiles(page, files.slice(1), { x: 1100, y: 300 }, ["drop"]);
  await expect(page.locator("#photo-count")).toHaveText("7 photos");
  const [first] = await middles(page, 1, 7);
  await dragFiles(page, files, first!, ["dragEnter", "dragOver"]);
  await expect(target).toBeHidden();
  await expect(hint).toHaveText("Drop to add photos", { useInnerText: true });
  await dragFiles(page, files, first!, ["drop"]);
  await expect(page.locator("#photo-count")).toHaveText("9 photos");
});

test("a dragged file that can be a collage marks no photo, and the hint is right for it", async ({ page }) => {
  await addPhotos(page, 4);
  const [first] = await middles(page, 4);
  const hint = page.locator("#drop-hint");
  const lake = join(test.info().outputPath("collage"), "Lake.quilto");
  await mkdir(join(lake, ".."), { recursive: true });
  await writeFile(lake, "none");
  await dragFiles(page, [lake], first!, ["dragEnter", "dragOver"]);
  await expect(hint).toHaveText("Drop to add photos or to open a collage. A photo replaces the one you drop it on", { useInnerText: true });
  await expect(page.locator("#swap-target-ring")).toBeHidden();
  await dragFiles(page, [lake], first!, ["drop"]);
  await expect(page.locator("#open-file-title")).toHaveText("Lake can’t be opened");

  // Some systems know the type.
  await page.evaluate(({ x, y }) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["none"], "Lake.quilto", { type: "application/x-quilto" }));
    document.elementFromPoint(x, y)!.dispatchEvent(new DragEvent("dragover", { dataTransfer, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  }, first!);
  await expect(hint).toHaveText("Drop to open this collage", { useInnerText: true });
});

test("a folder dropped on a photo is added", async ({ page }) => {
  await addPhotos(page, 4);
  const [file] = await onDisk([await photo(page, white, 300, 200)]);
  const [first] = await middles(page, 4);
  await dragFiles(page, [join(file!, "..")], first!, ["dragEnter", "dragOver", "drop"]);
  await expect(page.locator("#photo-count")).toHaveText("5 photos");
});

test("the file of a photo that was only kept small completes it, wherever it is dropped", async ({ page }) => {
  const files = await onDisk([await photo(page, colors[0]!, 300, 200), await photo(page, colors[1]!, 200, 300)]);
  await page.locator("#choose-photos").setInputFiles(files);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const opening = indexedDB.open("quilto");
    opening.onsuccess = () => {
      const transaction = opening.result.transaction("originals", "readwrite");
      const originals = transaction.objectStore("originals");
      originals.getAllKeys().onsuccess = ({ target }) => originals.delete((target as IDBRequest<IDBValidKey[]>).result[0]!);
      transaction.oncomplete = () => (opening.result.close(), resolve());
      transaction.onabort = () => reject(transaction.error);
    };
  }));
  await page.reload();
  await expect(page.locator("#kept-note")).toContainText("Of 1 photo only a small copy is here");
  const [, second] = await middles(page, 2);
  await dragFiles(page, files.slice(0, 1), second!, ["dragEnter", "dragOver", "drop"]);
  await expect(page.locator("#kept-note")).toContainText("1 photo is complete again.");
  await expectColors(page, colors.slice(0, 2));
});

test("a file that can't be opened replaces nothing", async ({ page }) => {
  const before = await addPhotos(page, 4);
  await pick(page, 1);
  await replaceWith(page, { name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
  await expect(page.locator("#status")).toHaveText("1 photo couldn’t be opened");
  await expect(page.locator("#skipped-summary")).toHaveText("1 photo couldn’t be opened: broken.jpg");
  for (const width of [1280, 390, 320]) { // Above the photo's buttons, which stay.
    await page.setViewportSize({ width, height: 720 });
    await expect(page.locator("#photo-toolbar")).toBeVisible();
    await expect(page.locator("#skipped")).toBeVisible();
    await expect(async () => {
      const message = (await page.locator("#skipped").boundingBox())!;
      const buttons = (await page.locator("#photo-toolbar").boundingBox())!;
      expect(message.y + message.height).toBeLessThanOrEqual(buttons.y);
      expect(message.x).toBeGreaterThanOrEqual(0);
      expect(await page.locator("#skipped-summary").evaluate((text) => text.scrollWidth <= text.clientWidth)).toBe(true); // The name is not cut off.
      expect(message.x + message.width).toBeLessThanOrEqual(width);
    }).toPass({ timeout: 10_000 });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await ringBox(page); // The photos are back in their places.
  await pick(page, 2); // It gives way to the buttons of another photo.
  await expect(page.locator("#skipped")).toBeHidden();
  await pick(page, 1);
  await expect(page.locator("#skipped")).toBeHidden();
  await replaceWith(page, { name: `${"long-name".repeat(26)}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
  await expect(page.locator("#skipped")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 720 });
  await expect.poll(async () => (await page.locator("#skipped").boundingBox())!.height).toBeLessThan(120);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: "Crop" }).click();
  await expect(page.locator("#skipped")).toBeHidden();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  await expectColors(page, before);
  expect(await page.locator("#undo").getAttribute("title")).toBe("Undo: Add 4 photos");
});

test("the new photo is locked and large like the one before, but not cropped like it", async ({ page }) => {
  const before = await addPhotos(page, 6);
  const layout = { kind: "feature", at: "corner" } as const;
  await page.getByRole("radio", { name: "Large photos" }).click();
  await expectColors(page, before, { layout });
  await pick(page, 4, 6, { layout });
  await page.getByRole("button", { name: "Make large" }).click();
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.getByRole("button", { name: "Crop" }).click();
  for (let i = 0; i < 5; i++) await page.keyboard.press("+");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Replace with another photo" }).waitFor();
  // Dark below the middle, which a crop that stayed would cut off.
  await replaceWith(page, (await generatePhotos(page, [{ name: "new.jpg", width: 300, height: 200, color: "#101010", topColor: white }]))[0]!);
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await expect(page.getByRole("button", { name: "Unlock" })).toBeVisible();
  await page.getByRole("button", { name: "Crop" }).click();
  await expect(page.getByRole("button", { name: "Reset" })).toBeDisabled();
  await page.keyboard.press("Escape");
  let ring = await ringBox(page);
  await page.keyboard.press("Escape");
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  for (let i = 0; i < 4; i++) {
    for (const [down, expected] of [[0.2, 0xf8], [0.8, 0x10]] as const)
      await expect.poll(async () => Math.abs((await colorAt(page, { x: ring.x + ring.width / 2, y: ring.y + ring.height * down }))[0] - expected)).toBeLessThan(20);
    await page.getByRole("button", { name: "Shuffle" }).click();
    // It stays the large one, in the same corner. Its size follows the order of the others, up to 1.7 times as high.
    await page.mouse.click(ring.x + ring.width / 2, ring.y + ring.height * 0.2);
    await expect(page.getByRole("button", { name: "Unlock" })).toBeVisible();
    const { x, y } = ring;
    ring = await ringBox(page);
    expect(Math.abs(ring.x - x) + Math.abs(ring.y - y)).toBeLessThan(2);
    await page.keyboard.press("Escape");
  }
});

test("a photo behind the collage is replaced there too, in the same undo step", async ({ page }) => {
  await addPhotos(page, 4);
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "Your photo", exact: true }).click();
  await page.locator("#background-choices").getByRole("radio", { name: "photo-1.jpg" }).click({ force: true });
  const stage = (await page.locator("#stage").boundingBox())!;
  const { canvas } = collageFrom(startingChoices, 4);
  const { scale, offsetX, offsetY } = fitView(canvas, { width: stage.width - 56, height: stage.height - 116 }, 0);
  const inMargin = { x: stage.x + 28 + offsetX + (canvas.width * scale) / 2, y: stage.y + 28 + offsetY + canvas.height * scale * 0.02 };
  const isGreen = async () => { const [red, green] = await colorAt(page, inMargin); return green - red > 60; };
  await expect.poll(isGreen).toBe(true);
  await pick(page, 1);
  await replaceWith(page, await photo(page, "#c02020", 300, 200));
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  const isRed = async () => { const [red, green] = await colorAt(page, inMargin); return red - green > 60; };
  await expect.poll(isRed).toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(isGreen).toBe(true);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(isRed).toBe(true);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  await expect.poll(isRed).toBe(true);
});

test("in Freeform, the new photo is where the other one was put", async ({ page }) => {
  await addPhotos(page, 4);
  await pick(page, 1);
  await page.getByRole("button", { name: "Move and resize" }).click();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowDown");
  const ring = await ringBox(page);
  await replaceWith(page, await photo(page, white, 200, 500));
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await expect.poll(() => page.locator("#picked-ring").boundingBox()).toEqual(ring);
  await expect.poll(async () => Math.min(...(await colorAt(page, { x: ring.x + ring.width / 2, y: ring.y + ring.height / 2 })))).toBeGreaterThan(225);
});

test("a photo that is removed while the new one opens stays away", async ({ page }) => {
  await holdNewPhotos(page);
  const before = await addPhotos(page, 4, true);
  await pick(page, 1);
  await replaceWith(page, await photo(page, white, 300, 200));
  await expect(page.locator("#status")).toHaveText("Replacing the photo");
  await expectColors(page, before); // The old one stays until then.
  await pick(page, 1);
  await page.keyboard.press("Delete");
  await letPhotosCome(page);
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#export")).toBeEnabled();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await page.getByRole("button", { name: "Undo" }).click();
  await expectColors(page, before);
});

test("during an import, the new photo is read before the ones that still wait", async ({ page }) => {
  await holdNewPhotos(page);
  await addPhotos(page, 6, true);
  const more = Array.from({ length: 80 }, (_, i) => ({ name: `more-${i}.jpg`, width: 300, height: 200, color: colors[i % 5]! }));
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, more));
  await expect(page.locator("#photo-count")).toHaveText("86 photos");
  await expect.poll(() => page.evaluate(() => (window as unknown as { sizesRead: number }).sizesRead)).toBe(86); // Only then do all have their places.
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowRight"); // To one that is still on its way itself.
  const ring = await ringBox(page);
  await replaceWith(page, await photo(page, white, 200, 500));
  await expect(page.locator("#status")).toHaveText("Replacing the photo");
  // First come those that were being read already. No more than six are at once.
  for (let come = 0; come < 2; come++) {
    await expect.poll(() => page.evaluate(() => (window as unknown as { held: unknown[] }).held.length)).toBeGreaterThan(0);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500))); // For the others that are read with them.
    await page.evaluate(() => {
      for (const receive of (window as unknown as { held: (() => void)[] }).held.splice(0)) receive();
    });
  }
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await expect(page.locator("#export")).toBeDisabled(); // Most are still on their way.
  await expect.poll(() => page.locator("#picked-ring").boundingBox()).toEqual(ring);
  await letPhotosCome(page);
  await expect(page.locator("#export")).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator("#photo-count")).toHaveText("86 photos");
});

test("a photo is replaced while a text is typed, and typing goes on in a step of its own", async ({ page }) => {
  const before = await addPhotos(page, 6);
  const places = await middles(page, 6);
  const files = await onDisk([await photo(page, white, 300, 200), await photo(page, "#101010", 300, 200)]);
  await page.locator("#add-text").evaluate((button: HTMLElement) => button.click());
  await page.keyboard.type("Mia");
  await dragFiles(page, files.slice(0, 1), places[0]!, ["dragEnter", "dragOver", "drop"]);
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  const words = page.locator("#text-words");
  await expect(words).toBeFocused();
  await page.keyboard.type(" is 7");
  await expect(words).toHaveValue("Mia is 7");

  // An empty text is gone when typing ends, so a photo waits for the next word.
  for (let i = 0; i < 8; i++) await page.keyboard.press("Backspace");
  await dragFiles(page, files.slice(1), places[5]!, ["dragEnter", "dragOver", "drop"]);
  await expect(page.locator("#status")).toHaveText("Replacing the photo");
  await page.waitForTimeout(1500);
  await expect(page.locator("#status")).toHaveText("Replacing the photo");
  await expect(words).toBeFocused();
  await page.keyboard.type("L"); // The photo comes after the first letter, so the rest waits for it here.
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await page.keyboard.type("eo");
  await expect(words).toHaveValue("Leo");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expectColors(page, before.with(0, white).with(5, "#101010"));

  const undo = page.locator("#undo");
  const steps: string[] = [];
  while ((await undo.getAttribute("title")) !== "Undo: Add 6 photos") {
    steps.push((await undo.getAttribute("title"))!);
    await undo.click();
  }
  expect(steps.filter((step, i) => step !== steps[i - 1])).toEqual(["Undo: Edit text", "Undo: Replace photo", "Undo: Edit text", "Undo: Replace photo", "Undo: Add text"]);
  await expectColors(page, before);
});

test("while a photo is cropped, another one that a file is dropped on lights up before it is replaced", async ({ page }) => {
  const before = await addPhotos(page, 6);
  const places = await middles(page, 6);
  const files = await onDisk([await photo(page, white, 300, 200)]);
  await pick(page, 0);
  await page.getByRole("button", { name: "Crop" }).click();
  await expect(page.locator("#crop-frame")).toBeVisible();
  const target = page.locator("#swap-target-ring");
  await expect(target).toBeHidden();
  const colorBefore = await colorAt(page, places[5]!); // Dimmed, because another photo is cropped.
  await dragFiles(page, files, places[5]!, ["dragEnter", "dragOver"]);
  await expect(target).toBeVisible();
  await expect(page.locator("#picked-ring")).toBeHidden();
  await expect.poll(async () => (await colorAt(page, places[5]!)).reduce((sum, channel, i) => sum + Math.abs(channel - colorBefore[i]!), 0)).toBeGreaterThan(60);
  await dragFiles(page, files, places[5]!, ["drop"]);
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await expect(target).toBeHidden();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expectColors(page, before.with(5, white));
});

test("the buttons for a photo are in one row, and Replace is in sight at every width", async ({ page }) => {
  test.slow();
  await addPhotos(page, 6);
  for (const layout of ["Rows", "Large photos", "Freeform"]) {
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.getByRole("radio", { name: layout }).click();
    for (const [width, height] of [[320, 568], [390, 664], [600, 800], [700, 800], [760, 800], [1000, 800], [1024, 768], [1200, 800], [1220, 800], [1366, 768], [1440, 900], [1500, 900], [1920, 1080]] as const) {
      await resizeWindow(page, { width, height });
      await page.locator("#collage").focus();
      if (await page.locator("#photo-toolbar").isHidden()) await page.keyboard.press("Enter");
      await ringBox(page); // The buttons are those of this layout and size.
      const buttons = () => page.locator("#photo-toolbar button:visible").evaluateAll((all) => all.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        const isInSight = [x + 1, x + width - 1].every((edge) => button.contains(document.elementFromPoint(edge, y + height / 2)));
        return { name: button.textContent, y: Math.round(y), height, isInSight };
      }));
      const label = `${layout} at ${width}`;
      await expect.poll(async () => new Set((await buttons()).map(({ y }) => y)).size, label).toBe(1);
      const seen = await buttons();
      expect(seen.find(({ name }) => name === "Replace"), label).toMatchObject({ isInSight: true });
      expect(Math.min(...seen.map((button) => button.height)), label).toBeGreaterThan(43.9);
      if (width > 600) expect(seen.filter(({ isInSight }) => !isInSight), label).toEqual([]);
      // The text of Swap is longer while the person picks the other photo.
      await page.locator("[data-photo=swap]").click();
      await expect.poll(async () => new Set((await buttons()).map(({ y }) => y)).size, `${label}, swapping`).toBe(1);
      await page.locator("[data-photo=swap]").click();
    }
  }
});

async function photo(page: Page, color: string, width: number, height: number): Promise<PhotoFile> {
  return (await generatePhotos(page, [{ name: "new.jpg", width, height, color }]))[0]!;
}

/** Returns their colors, in order. */
async function addPhotos(page: Page, count: number, isHeld = false): Promise<string[]> {
  const photos = Array.from({ length: count }, (_, i) => ({ name: `photo-${i}.jpg`, width: shapes[i % 4]![0], height: shapes[i % 4]![1], color: colors[i % 5]! }));
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos));
  if (isHeld) await letPhotosCome(page);
  await expect(page.locator("#status")).toHaveText(`Added ${count} photos`);
  if (isHeld) await page.evaluate(() => ((window as unknown as { isHeld: boolean }).isHeld = true));
  return photos.map(({ color }) => color);
}

async function replaceWith(page: Page, file: PhotoFile): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace with another photo" }).click();
  await (await chooser).setFiles(file);
}

/** On the page, where photos in these shapes are. */
async function middles(page: Page, count: number, of = count, choices: Partial<CollageChoices> = {}): Promise<{ x: number; y: number }[]> {
  const photos = Array.from({ length: of }, (_, i): Photo => ({ id: `${i}`, width: shapes[i % 4]![0], height: shapes[i % 4]![1] }));
  const collage = collageFrom({ ...startingChoices, ...choices }, of);
  const { placements } = placeLayout(photos, collage);
  const stage = (await page.locator("#stage").boundingBox())!;
  const { scale, offsetX, offsetY } = fitView(collage.canvas, { width: stage.width - 56, height: stage.height - 116 }, 0); // What a fitted collage leaves free.
  return photos.slice(0, count).map((_, i) => ({
    x: stage.x + 28 + offsetX + (placements[i * 4]! + placements[i * 4 + 2]! / 2) * scale, y: stage.y + 28 + offsetY + (placements[i * 4 + 1]! + placements[i * 4 + 3]! / 2) * scale,
  }));
}

async function pick(page: Page, index: number, count?: number, choices?: Partial<CollageChoices>): Promise<void> {
  const total = count ?? Number.parseInt((await page.locator("#photo-count").textContent())!, 10);
  const { x, y } = (await middles(page, total, total, choices))[index]!;
  await page.mouse.click(x, y);
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await ringBox(page); // Its buttons and the ring are up to date.
}

/** Until no preset has to be drawn again. */
async function previewsDrawn(page: Page): Promise<void> {
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
}

/** The ring is drawn a frame after a click or a key, so this waits until it stays where it is. */
async function ringBox(page: Page) {
  const ring = page.locator("#picked-ring");
  await expect(ring).toBeVisible();
  let box = await ring.boundingBox();
  await expect(async () => {
    const before = box;
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    box = await ring.boundingBox();
    expect(box).toEqual(before);
  }).toPass({ timeout: 10_000 });
  return box!;
}

async function colorAt(page: Page, { x, y }: { x: number; y: number }): Promise<[number, number, number]> {
  const screenshot = (await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } })).toString("base64");
  return page.evaluate(async (data) => {
    const context = new OffscreenCanvas(1, 1).getContext("2d")!;
    context.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)] as [number, number, number];
  }, screenshot);
}

/** The photos have the shapes and places of the ones that were added, and these colors. */
async function expectColors(page: Page, expected: readonly string[], choices?: Partial<CollageChoices>): Promise<void> {
  await previewsDrawn(page); // Until then, a screenshot can take seconds on a slow machine.
  await expect(async () => {
    const places = await middles(page, expected.length, expected.length, choices);
    const { width, height } = page.viewportSize()!;
    const screenshot = (await page.screenshot({ clip: { x: 0, y: 0, width, height } })).toString("base64");
    const seen = await page.evaluate(async ([data, points]) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d", { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0);
      return points.map(({ x, y }) => [...context.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)]);
    }, [screenshot, places] as const);
    const wrong = seen.flatMap((color, i) => (color.some((channel, k) => Math.abs(channel - parseInt(expected[i]!.slice(1 + k * 2, 3 + k * 2), 16)) > 24) ? [`${i}: ${color} instead of ${expected[i]}`] : []));
    expect(wrong).toEqual([]);
  }).toPass({ timeout: 10_000 });
}

async function onDisk(files: readonly PhotoFile[]): Promise<string[]> {
  const folder = test.info().outputPath("dragged");
  await mkdir(folder, { recursive: true });
  return Promise.all(files.map(async ({ buffer }, i) => {
    const path = join(folder, `dragged-${i}.jpg`);
    await writeFile(path, buffer);
    return path;
  }));
}

async function dragFiles(page: Page, files: string[], { x, y }: { x: number; y: number }, types: readonly ("dragEnter" | "dragOver" | "drop")[]): Promise<void> {
  const session = await page.context().newCDPSession(page);
  for (const type of types) await session.send("Input.dispatchDragEvent", { type, x, y, data: { items: [], files, dragOperationsMask: 1 } });
}

/** Decoded photos wait until `letPhotosCome`. */
async function holdNewPhotos(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const state = window as unknown as { isHeld: boolean; held: (() => void)[]; sizesRead: number };
    state.isHeld = true;
    state.sizesRead = 0;
    state.held = [];
    const { set, get } = Object.getOwnPropertyDescriptor(Worker.prototype, "onmessage")!;
    Object.defineProperty(Worker.prototype, "onmessage", {
      get,
      set(this: Worker, listener: ((event: MessageEvent) => void) | null) {
        set!.call(this, listener && ((event: MessageEvent) => {
          if (state.isHeld && event.data && "bitmap" in event.data) state.held.push(() => listener.call(this, event));
          else listener.call(this, event);
          if (Array.isArray(event.data) && event.data[0]?.photoId) state.sizesRead += event.data.length;
        }));
      },
    });
  });
  await page.reload();
}

async function letPhotosCome(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as { isHeld: boolean; held: (() => void)[] };
    state.isHeld = false;
    for (const receive of state.held.splice(0)) receive();
  });
}
