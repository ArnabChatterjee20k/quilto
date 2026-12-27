import { mkdir, rm, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos, taken } from "./generated-photos.ts";
import { placeList } from "../src/photo-list.ts";
import type { PhotoFile } from "./generated-photos.ts";
import { openMore } from "./more-for-photo.ts";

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
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown"); // Out of sight in the list.
  await expect(status(page)).toHaveText(/^Photo ([3-6]\d) of 60/);
  const picked = await status(page).textContent();
  await page.getByRole("button", { name: "Crop", exact: true }).click();
  await expect(page.locator("#crop-toolbar")).toBeVisible();
  await page.locator("#collage").focus();
  await expect(page.getByRole("button", { name: "Back to all photos" })).toBeHidden();
  await page.locator("#show-all-photos").evaluate((button: HTMLElement) => button.click()); // Cropping hides it at some widths.
  await expect(list(page)).toBeFocused();
  expect(await scrolled(page)).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(picked!);
  await expect(page.locator("#crop-toolbar")).toBeHidden();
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

test("ticked photos are removed together, in one step that Undo takes back, also with a locked one", async ({ page }) => {
  await addPhotos(page, 60);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "All photos" }).click();
  const remove = page.locator("#remove-ticked > span");
  await expect(remove).toBeHidden();
  await clickPhoto(page, 0, "tick");
  await expect(status(page)).toHaveText("Ticked: photo-0.jpg, locked. 1 photo ticked");
  await expect(remove).toHaveText("Remove 1 photo");
  await expect(page.locator("#remove-ticked")).toHaveAccessibleDescription("It is locked");
  await clickPhoto(page, 6, "middle", "Shift");
  await expect(status(page)).toHaveText("7 photos ticked, up to photo-6.jpg, 1 of them locked");
  await expect(remove).toHaveText("Remove 7 photos");
  await expect(page.locator("#remove-ticked")).toHaveAccessibleDescription("1 of them locked");
  await clickPhoto(page, 2, "middle"); // Once one is ticked, all of a photo ticks.
  await expect(remove).toHaveText("Remove 6 photos");
  await clickPhoto(page, 7, "middle");
  await expect(remove).toHaveText("Remove 7 photos");

  await remove.click();
  const message = page.locator("#removed");
  await expect(message).toContainText("7 photos removed");
  await expect(status(page)).toHaveText("7 photos removed");
  await expect(page.locator("#photo-count")).toHaveText("53 photos");
  await expect(remove).toBeHidden();
  await expect(list(page)).toBeFocused();
  await message.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#photo-count")).toHaveText("60 photos");
  await expect(message).toBeHidden();
  await expect(list(page)).toBeFocused();
  await expect(page.getByRole("button", { name: "Redo", exact: true })).toHaveAttribute("title", "Redo: Remove 7 photos");
  await page.keyboard.press("Home");
  await expect(status(page)).toHaveText(/^Photo 1 of 60: photo-0\.jpg, .+, locked, ticked$/); // The ticks are back too.
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(/^Photo 2 of 60: photo-1\.jpg/);
});

test("photos are ticked with the keyboard, and stay ticked while one is looked at in the collage", async ({ page }) => {
  await addPhotos(page, 30);
  await page.getByRole("button", { name: "All photos" }).click();
  const remove = page.locator("#remove-ticked > span");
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
  await expect(list(page)).toBeHidden();
  await expect(status(page)).toHaveText("30 photos removed");
  await expect(page.getByRole("button", { name: "Choose photos" })).toBeFocused();
  await expect(page.locator("#removed")).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#photo-count")).toHaveText("30 photos");
});

for (const width of [390, 320])
  test.describe(`on a phone ${width} pixels wide`, () => {
    test.use({ hasTouch: true, viewport: { width, height: 700 } });
    test("a tap on the tick is enough, and the buttons fit", async ({ page }) => {
      await addPhotos(page, 60);
      await page.locator("#collage").focus();
      await page.keyboard.press("Enter");
      await openMore(page);
      await page.getByRole("button", { name: "Lock place" }).click();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "All photos" }).tap();
      const { x, y } = (await list(page).boundingBox())!;
      await page.touchscreen.tap(x + 30, y + 40);
      await expect(status(page)).toHaveText(/^Ticked: photo-0\.jpg/);
      await page.keyboard.press("Control+a");
      const remove = page.getByRole("button", { name: "Remove 60 photos" });
      await expect(remove).toBeInViewport({ ratio: 1 });
      for (const place of [remove, page.getByRole("button", { name: "Tick none" }), page.locator("#ticked-locks")]) {
        const box = (await place.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.height).toBeLessThanOrEqual(48);
      }
      await list(page).evaluate((element) => element.scrollTo(0, 0));
      await page.touchscreen.tap(x + 30, y + 40); // The first stays.
      for (const id of ["remove-ticked", "keep-ticked", "untick-photos", "show-ticked", "tick-all"]) {
        await expect(page.locator(`#${id}`)).toBeInViewport({ ratio: 1 });
      }
      await page.getByRole("button", { name: "Remove 59 photos" }).tap();
      await expect(page.locator("#removed")).toContainText("59 photos removed");
      await expect(page.locator("#undo-removal")).toBeInViewport({ ratio: 1 });
    });
  });

test("Delete removes the photo that was named, also when the dates sort the list in between", async ({ page }) => {
  await holdDates(page);
  const photos = await photosOf(page, 5);
  await page.locator("#choose-photos").setInputFiles(photos.map((photo, i) => taken(photo, `20${40 - i}:01:01 12:00:00`)));
  await expect(status(page)).toHaveText("Added 5 photos");
  await page.getByRole("button", { name: "All photos" }).click();
  await page.getByRole("radio", { name: "By date" }).click();
  await list(page).focus();
  await page.keyboard.press("Home");
  await expect(status(page)).toHaveText("Photo 1 of 5: photo-0.jpg");
  await expect(page.locator("#photo-order-note")).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event("dates-come")));
  await expect(status(page)).toHaveText("Photo 5 of 5: photo-0.jpg, Jan 1, 2040");
  await expect(page.locator("#photo-order-note")).toBeHidden();
  await page.keyboard.press("Delete");
  await expect(status(page)).toHaveText("Photo removed. Photo 4 of 4: photo-1.jpg, Jan 1, 2039"); // The nearest one is named before it can be removed.
  await page.keyboard.press("Delete");
  await expect(status(page)).toHaveText("Photo removed. Photo 3 of 3: photo-2.jpg, Jan 1, 2038");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#photo-count")).toHaveText("5 photos");
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText("Photo 4 of 5: photo-1.jpg, Jan 1, 2039");
});

test("the last photo can go before the dates are there", async ({ page }) => {
  await holdDates(page);
  await addPhotos(page, 5);
  await page.getByRole("button", { name: "All photos" }).click();
  await page.getByRole("radio", { name: "By date" }).click();
  await list(page).focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await expect(status(page)).toHaveText("Photo removed. Photo 4 of 4: photo-3.jpg");
  await page.evaluate(() => dispatchEvent(new Event("dates-come")));
  await expect(status(page)).toHaveText(/^Photo removed\. Photo \d of 4: photo-3\.jpg, File: /);
  await expect(page.locator("#photo-order-note")).toBeHidden();
});

test("when an undo takes the photo away, Delete does nothing before the nearest one is named", async ({ page }) => {
  await addPhotos(page, 3);
  const more = (await photosOf(page, 5)).slice(3);
  await page.locator("#choose-photos").setInputFiles(more);
  await expect(page.locator("#photo-count")).toHaveText("5 photos");
  await expect(status(page)).toHaveText(/^Added 2 photos/);
  await expect(page.locator("#import-progress")).toBeHidden();
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("End");
  await expect(status(page)).toHaveText(/^Photo 5 of 5: photo-4\.jpg/);
  // Both in one task, so that no frame comes between.
  await list(page).evaluate((element) => {
    for (const init of [{ key: "z", ctrlKey: true }, { key: "Delete" }]) element.dispatchEvent(new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true }));
  });
  await expect(status(page)).toHaveText(/^That photo is gone\. Photo 3 of 3: photo-2\.jpg/);
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.getByRole("button", { name: "Redo", exact: true })).toBeEnabled(); // Nothing else was done.
  await page.keyboard.press("Delete");
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
});

test("an arrow key right after an undo goes by the photos that are there again", async ({ page }) => {
  await addPhotos(page, 5);
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await expect(status(page)).toHaveText(/^Photo removed\. Photo 4 of 4: photo-3\.jpg/);
  // Both in one task, so that no frame comes between.
  await list(page).evaluate((element) => {
    for (const init of [{ key: "z", ctrlKey: true }, { key: "ArrowRight" }]) element.dispatchEvent(new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true }));
  });
  await expect(status(page)).toHaveText(/^Photo 5 of 5: photo-4\.jpg/);
});

test("a photo that undo just took away can't be locked, and the next removal works", async ({ page }) => {
  await addPhotos(page, 5);
  await expect(status(page)).toHaveText("Added 5 photos");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "sixth.jpg", width: 300, height: 200, color: "#123456" }]));
  await expect(status(page)).toHaveText("Added 1 photo");
  await page.getByRole("button", { name: "All photos" }).click();
  await clickPhoto(page, 5, "middle");
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  // Before the next frame, which hides the buttons.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("#undo")!.click();
    document.querySelector<HTMLElement>("[data-photo=lock]")!.click();
  });
  await expect(page.locator("#photo-toolbar")).toBeHidden();
  await expect(page.locator("#collage")).toBeFocused();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add 5 photos");
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))); // Until then, Enter goes by the photos before the undo.
  await page.keyboard.press("Enter");
  await expect(status(page)).toHaveText(/^Photo \d of 5/);
  await page.keyboard.press("Delete");
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
});

test("keys on a photo that undo just took away do nothing to it, and nothing is said", async ({ page }) => {
  await addPhotos(page, 5);
  const add = async (name: string) => page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name, width: 300, height: 200, color: "#123456" }]));
  for (const key of ["Delete", "ArrowLeft", "ArrowLeft in Freeform"]) {
    if (key.endsWith("Freeform")) {
      await page.locator("details:has(#layout)").evaluate((section: HTMLDetailsElement) => (section.open = true));
      await page.getByRole("radio", { name: "Freeform" }).click();
    }
    await add(`${key}.jpg`);
    await expect(page.locator("#photo-count")).toHaveText("6 photos");
    await page.getByRole("button", { name: "All photos" }).click();
    await clickPhoto(page, 5, "middle");
    await expect(page.locator("#photo-toolbar")).toBeVisible();
    const said = await page.evaluate(async (key) => {
      const said: string[] = [];
      const seen = new MutationObserver(() => said.push(document.querySelector("#status")!.textContent!));
      seen.observe(document.querySelector("#status")!, { childList: true, characterData: true, subtree: true });
      document.querySelector<HTMLElement>("#undo")!.click(); // Before the next frame, which lets go of the photo.
      document.querySelector("#collage")!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 300));
      seen.disconnect();
      return said;
    }, key.split(" ")[0]!);
    expect(said.filter((text) => /removed|moved to|^photo/i.test(text)), key).toEqual([]);
    await expect(page.locator("#photo-count")).toHaveText("5 photos");
    await expect(page.locator("#photo-toolbar")).toBeHidden();
    await expect(page.locator("#photo-list")).toBeHidden();
    await expect(page.locator("#redo")).toBeEnabled(); // Nothing else changed.
  }
});

test("the list says that a photo is locked", async ({ page }) => {
  await addPhotos(page, 5);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("Home");
  await expect(status(page)).toHaveText(/^Photo 1 of 5: photo-0\.jpg, File: \w+ \d+, \d+$/);
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(/^Photo 2 of 5: photo-1\.jpg, File: .+, locked$/);
});

test("a button in a message below the list leaves the keyboard at the photo that is named", async ({ page }) => {
  await mkdir(test.info().outputPath(), { recursive: true });
  const photos = await Promise.all((await photosOf(page, 5)).map(async ({ name, buffer }) => {
    const path = test.info().outputPath(name); // Only a file on the disk keeps its date, which tells that it is the same.
    await writeFile(path, buffer);
    return path;
  }));
  const add = async (files: string[], count: number) => {
    await page.locator("#choose-photos").setInputFiles(files);
    await expect(page.locator("#photo-count")).toHaveText(`${count} photos`);
    await expect(page.locator("#import-progress")).toBeHidden();
  };
  await add(photos, 5);
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200))); // Imports that follow at once are told of as one.
  await add(photos.slice(0, 2), 7);
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("End");
  await expect(status(page)).toHaveText(/^Photo 7 of 7/);
  await page.getByRole("button", { name: "Take them out" }).press("Enter");
  await expect(status(page)).toHaveText(/Photo 5 of 5: photo-4\.jpg/);
  await expect(list(page)).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(status(page)).toHaveText(/Photo 4 of 4: photo-3\.jpg/);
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

for (const width of [320, 350, 360, 375, 390, 1440])
  test(`${width} pixels wide, the way back, Remove and Done are in sight for a photo from the list, also with Make large`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await addPhotos(page, 12);
    const toolbar = page.getByRole("toolbar", { name: "Selected photo" });
    const remove = toolbar.getByRole("button", { name: "Remove" });
    for (const layout of ["justified", "feature"]) {
      await page.locator(`#layout [value=${layout}]`).evaluate((item: HTMLElement) => item.click()); // On a phone it is behind a tab.
      await page.getByRole("button", { name: "All photos" }).click();
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await expect(toolbar).toBeVisible();
      for (const button of [page.locator("#back-to-all-photos"), remove, toolbar.getByRole("button", { name: "Done" })])
        await expect.poll(() => button.evaluate((element) => {
          const { left, top, width, height } = element.getBoundingClientRect();
          return [2, width / 2, width - 2].every((x) => element.contains(document.elementFromPoint(left + x, top + height / 2)));
        })).toBe(true);
      // Its word or the bin, never both.
      await expect(remove.locator("span")).toBeVisible({ visible: width === 1440 });
      await expect(remove.locator("svg")).toBeVisible({ visible: width < 600 });
      if (width < 600) {
        const swap = toolbar.getByRole("button", { name: "Swap" });
        const [height, letters] = await swap.evaluate((button) => [button.getBoundingClientRect().height, parseFloat(getComputedStyle(button).fontSize)] as const);
        expect(height).toBeGreaterThanOrEqual(43.99);
        expect(letters).toBeGreaterThanOrEqual(13);
        // Each word stands in the middle of its button.
        const rooms = await toolbar.locator("button:visible").evaluateAll((all: HTMLElement[]) => all.filter((button) => button.innerText.trim()).map((button) => {
          const words = document.createRange();
          words.selectNodeContents(button);
          const [outer, inner] = [button.getBoundingClientRect(), words.getBoundingClientRect()];
          return { word: button.innerText.trim(), left: inner.left - outer.left, right: outer.right - inner.right };
        }));
        expect(rooms.length).toBeGreaterThan(3);
        for (const { word, left, right } of rooms) {
          expect(Math.min(left, right), word).toBeGreaterThanOrEqual(0);
          expect(Math.abs(left - right), word).toBeLessThan(1);
        }
        await swap.click();
        for (const state of ["swapping", "at rest"]) {
          expect(await toolbar.evaluate((bar) => bar.scrollWidth - bar.clientWidth), state).toBe(0);
          if (state === "swapping") await page.keyboard.press("Escape");
        }
        await toolbar.getByRole("button", { name: "More", exact: true }).click();
        await expect(toolbar.getByRole("button", { name: "Crop" })).toBeVisible();
        await page.keyboard.press("Escape");
      }
      const heights = await toolbar.locator("button:visible").evaluateAll((all) => all.map((button) => button.getBoundingClientRect().height));
      expect(new Set(heights).size, `${heights}`).toBe(1);
      await toolbar.getByRole("button", { name: "Done" }).click();
    }
  });

test("after Replace, the way back to the list stays", async ({ page }) => {
  const [another] = await generatePhotos(page, [{ name: "better.jpg", width: 300, height: 260, color: "#f8f8f8" }]);
  await addPhotos(page, 12);
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace with another photo" }).click();
  await (await chooser).setFiles(another!);
  await expect(status(page)).toHaveText("Photo replaced");
  await page.getByRole("button", { name: "Back to all photos" }).click();
  await page.keyboard.press("Enter"); // It is the marked one.
  await expect(status(page)).toHaveText("Photo 12 of 12: better.jpg");
});

test("only the ticked photos are kept, in one step that Undo takes back, and all are ticked with a button", async ({ page }) => {
  await addPhotos(page, 60);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "All photos" }).click();
  const keep = page.locator("#keep-ticked");
  await page.getByRole("button", { name: "Tick all" }).click();
  await expect(status(page)).toHaveText("All 60 photos ticked");
  await expect(page.locator("#remove-ticked > span")).toHaveText("Remove 60 photos");
  await expect(keep).toBeHidden(); // All of them stay anyway.
  await page.getByRole("button", { name: "Tick none" }).click();
  await clickPhoto(page, 1, "tick");
  await clickPhoto(page, 5, "middle", "Shift");
  await expect(keep).toHaveText("Keep only these 55 go, 1 locked");
  await keep.click();
  await expect(status(page)).toHaveText("55 photos removed");
  await expect(page.locator("#photo-count")).toHaveText("5 photos");
  await expect(page.locator("#ticked-photos")).toBeHidden();
  await expect(list(page)).toBeFocused();
  await page.locator("#removed").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#photo-count")).toHaveText("60 photos");
});

test("Undo brings the ticks back, and a replaced photo keeps its tick", async ({ page }) => {
  await addPhotos(page, 20);
  await page.getByRole("button", { name: "All photos" }).click();
  const [remove, keep, count] = [page.locator("#remove-ticked > span:visible"), page.locator("#keep-ticked"), page.locator("#photo-count")];
  const undo = page.locator("#undo-removal");
  await clickPhoto(page, 1, "tick");
  await clickPhoto(page, 3, "middle", "Shift");
  await keep.click();
  await expect(count).toHaveText("3 photos");
  await expect(page.locator("#ticked-photos")).toBeHidden();
  await undo.click();
  await expect(count).toHaveText("20 photos");
  await expect(remove).toHaveText("Remove 3 photos");
  await expect(keep).toHaveText("Keep only these 17 go");
  await page.keyboard.press("Control+Shift+z");
  await expect(count).toHaveText("3 photos");
  await expect(page.locator("#ticked-photos")).toBeHidden(); // The next Delete must not take them.
  await page.keyboard.press("Control+z");
  await expect(remove).toHaveText("Remove 3 photos");

  await remove.click();
  await expect(count).toHaveText("17 photos");
  await expect(page.locator("#ticked-photos")).toBeHidden();
  await undo.click();
  await expect(remove).toHaveText("Remove 3 photos");

  // In the large view, one of them.
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#look-title")).toContainText("2 of 20 · photo-1.jpg");
  await page.keyboard.press("Delete");
  await expect(count).toHaveText("19 photos");
  await expect(remove).toHaveText("Remove 2 photos");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#look-tick")).toHaveText("Ticked");
  await page.keyboard.press("Escape");
  await expect(remove).toHaveText("Remove 3 photos");

  // Replaced in the collage, and back.
  await page.keyboard.press("Enter");
  await expect(list(page)).toBeHidden();
  const [better] = await generatePhotos(page, [{ name: "better.jpg", width: 500, height: 400, color: "#2050d0" }]);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace with another photo" }).click();
  await (await chooser).setFiles(better!);
  await expect(status(page)).toHaveText("Photo replaced");
  await page.getByRole("button", { name: "Back to all photos" }).click();
  await expect(remove).toHaveText("Remove 3 photos");
  await expect(keep).toHaveText("Keep only these 17 go");
  await page.keyboard.press("Control+z");
  await expect(status(page)).toHaveText("Undone: Replace photo");
  await expect(remove).toHaveText("Remove 3 photos");
});

test("a photo is looked at large from the list, sharp, and the way back leads to the same place", async ({ page }) => {
  const [large] = await generatePhotos(page, [{ name: "large.jpg", width: 3000, height: 2000, color: "#2050d0" }]);
  await page.locator("#choose-photos").setInputFiles(Array.from({ length: 60 }, (_, i) => ({ ...large!, name: `photo-${i}.jpg` })));
  await expect(page.locator("#photo-count")).toHaveText("60 photos");
  await page.getByRole("button", { name: "All photos" }).click();
  await list(page).evaluate((element) => element.scrollTo(0, 700));
  await expect.poll(() => scrolled(page)).toBe(700);
  const { x, y, width, height } = (await list(page).boundingBox())!;
  await page.mouse.move(x + width * 0.4, y + height / 2);
  await page.getByRole("button", { name: /^Look at photo-\d+\.jpg large$/ }).click();

  const look = page.getByRole("dialog");
  await expect(look).toBeFocused();
  await expect(status(page)).toHaveText(/^Photo \d+ of 60: photo-\d+\.jpg/);
  const first = Number(/\d+/.exec((await status(page).textContent())!)![0]);
  const seen = page.locator("#look-photos [data-photo=large]");
  await expect(seen).toHaveCount(3);
  const area = (await page.locator("#look-photos").boundingBox())!;
  const fits = Math.min(area.width, area.height * 1.5);
  for (const [w, h] of await seen.evaluateAll((all) => all.map((slot) => slot.lastElementChild as HTMLCanvasElement).map(({ width, height }) => [width, height] as const))) {
    expect(Math.abs(w - fits)).toBeLessThanOrEqual(2);
    expect(Math.abs(h - fits / 1.5)).toBeLessThanOrEqual(2);
  }
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(new RegExp(`^Photo ${first + 1} of 60`));
  await expect(page.locator("#look-title")).toContainText(`${first + 1} of 60`);
  await page.keyboard.press("Space");
  await expect(status(page)).toHaveText(/^Ticked: .* 1 photo ticked$/);
  await expect(look.getByRole("button", { name: "Ticked" })).toHaveAttribute("aria-pressed", "true");
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowLeft");
  await expect(status(page)).toHaveText(new RegExp(`^Photo ${first - 11} of 60`));
  await expect(seen).toHaveCount(3);
  expect(await page.locator("#look-photos .slot").count()).toBe(3);
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(look).toBeHidden();
  await expect(list(page)).toBeFocused();
  expect(await scrolled(page)).toBe(700);
  await expect(page.getByRole("button", { name: "Remove 1 photo" })).toBeVisible();
  await expect(page.locator("#look-photos [data-photo]")).toHaveCount(0); // Nothing large stays in memory.
});

test("the keyboard leads to a photo shown large, where it is removed, and Undo shows it again", async ({ page }) => {
  await addPhotos(page, 3);
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space"); // The second stays ticked.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Look at photo-2.jpg large" })).toBeFocused();
  await page.keyboard.press("Enter");
  const look = page.getByRole("dialog");
  await expect(look).toBeFocused();
  await expect(look.getByRole("button", { name: "Next photo" })).toBeDisabled();
  await page.keyboard.press("Delete");
  await expect(status(page)).toHaveText(/^Photo removed\. Photo 2 of 2: photo-1\.jpg.*ticked$/);
  await expect(page.locator("#look-title")).toContainText("2 of 2 · photo-1.jpg");
  const [message, buttons] = [(await page.locator("#removed").boundingBox())!, (await page.locator("#look-buttons").boundingBox())!];
  expect(message.y + message.height).toBeLessThanOrEqual(buttons.y);
  await page.locator("#undo-removal").click();
  await expect(page.locator("#look-title")).toContainText("3 of 3 · photo-2.jpg");
  await expect(look).toBeFocused();
  await look.getByRole("button", { name: "Photo before" }).click();
  await look.getByRole("button", { name: "Photo before" }).click();
  await expect(page.locator("#look-title")).toContainText("1 of 3");
  for (let i = 3; i > 0; i--) {
    await page.waitForTimeout(500); // As long as people take to see the next one.
    await look.getByRole("button", { name: "Remove" }).click();
  }
  await expect(look).toBeHidden();
  await expect(page.locator("#empty")).toBeVisible();
});

test("a photo whose file is gone is shown as its small copy, and says so", async ({ page }, testInfo) => {
  await page.addInitScript(() => (window.roomToKeep = async () => 0)); // So that the app has no whole copy of its own.
  await page.reload();
  await mkdir(testInfo.outputDir, { recursive: true });
  const [photo] = await photosOf(page, 1);
  const paths = ["one.jpg", "two.jpg"].map((name) => testInfo.outputPath(name));
  for (const path of paths) await writeFile(path, photo!.buffer);
  await page.locator("#choose-photos").setInputFiles(paths);
  await expect(status(page)).toHaveText("Added 2 photos"); // Before that, it would leave the collage.
  await rm(paths[0]!);
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#look-note")).toBeVisible();
  await expect(page.locator("#look-photos [data-photo=small]")).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#look-note")).toBeHidden();
  await expect(page.locator("#look-photos [data-photo=large]")).toHaveCount(1);
});

/** Where the whole photo in sight lies on the page, and how many pixels the page gives each pixel of its large picture. */
function photoInSight(page: Page): Promise<{ x: number; y: number; width: number; sharpness: number; pixels: number; name: string }> {
  return page.evaluate(() => {
    const slot = [...document.querySelectorAll<HTMLElement>("#look-photos .slot")].find((each) => each.style.getPropertyValue("--at") === "0")!;
    const [small, large] = [...slot.children] as [HTMLCanvasElement, HTMLCanvasElement];
    const { x, y, width } = small.getBoundingClientRect();
    return { x, y, width, sharpness: large.getBoundingClientRect().width / large.width * devicePixelRatio, pixels: large.width * large.height, name: document.querySelector("#look-title")!.textContent! };
  });
}

test("the small copy of a large photo is under it also when it comes later", async ({ page }) => {
  await page.evaluate(() => {
    const make = createImageBitmap;
    const waiting: (() => void)[] = [];
    Object.assign(window, {
      giveSmallCopies: () => (waiting.forEach((give) => give()), waiting.length),
      createImageBitmap: async (...of: Parameters<typeof make>) => {
        if (of[0] instanceof ImageData && document.body.dataset.photoLook !== undefined) await new Promise<void>((resolve) => waiting.push(resolve));
        return make(...of);
      },
    });
  });
  await addPhotos(page, 1);
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const slot = page.locator("#look-photos [data-photo]");
  await expect(slot).toHaveAttribute("data-photo", "large");
  const small = page.locator("#look-photos .slot canvas:first-child:not([hidden])");
  await expect(small).toHaveCount(0);
  // On a slow machine the page asks for it only now.
  await expect.poll(() => page.evaluate(() => (window as unknown as { giveSmallCopies(): number }).giveSmallCopies())).toBeGreaterThan(0);
  await expect(small).toHaveCount(1);
  await expect(small).toBeHidden(); // The large one covers all of it.
  await expect(slot).toHaveAttribute("data-photo", "large");
});

test("a photo shown large while it is still being added gets its small copy when it is there", async ({ page }) => {
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    let isHeld = true;
    const waiting: (() => void)[] = [];
    Object.assign(window, { letPhotosIn: () => { isHeld = false; waiting.forEach((send) => send()); } });
    Worker.prototype.postMessage = function (this: Worker, ...message: unknown[]) {
      const send = () => (post as (...message: unknown[]) => void).apply(this, message);
      if (isHeld && document.body.dataset.photoLook === undefined) waiting.push(send);
      else send();
    } as typeof post;
  });
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "blue.jpg", width: 1500, height: 1000, color: "#2050d0" }]));
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const slot = page.locator("#look-photos [data-photo]");
  await expect(slot).toHaveAttribute("data-photo", "large");
  const middle = () => slot.locator("canvas").first().evaluate((small: HTMLCanvasElement) => {
    const context = new OffscreenCanvas(1, 1).getContext("2d")!;
    context.drawImage(small, small.width / 2, small.height / 2, 1, 1, 0, 0, 1, 1);
    const [red, , blue] = context.getImageData(0, 0, 1, 1).data;
    return blue! - red! > 100 ? "blue" : "grey";
  });
  await expect.poll(middle).toBe("grey");
  await page.evaluate(() => (window as unknown as { letPhotosIn(): void }).letPhotosIn());
  await expect.poll(middle).toBe("blue");
  await expect(slot).toHaveAttribute("data-photo", "large");
});

test("a photo shown large is zoomed and moved, sharp, and the next one shows the same place", async ({ page }) => {
  const [large] = await generatePhotos(page, [{ name: "large.jpg", width: 4500, height: 3000, color: "#2050d0" }]);
  await page.locator("#choose-photos").setInputFiles([0, 1, 2].map((i) => ({ ...large!, name: `photo-${i}.jpg` })));
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const title = page.locator("#look-title");
  const now = () => photoInSight(page);
  await expect(page.locator("#look-photos [data-photo=large]")).toHaveCount(2);
  await expect(page.locator("#look-photos canvas:first-child:not([hidden])")).toHaveCount(2); // They can come later.
  const area = (await page.locator("#look-photos").boundingBox())!;
  const whole = await now();
  expect(whole.sharpness).toBeCloseTo(1, 1);
  expect(area.height).toBeGreaterThan(600); // The zoom buttons take nothing from it.

  // The point under the pointer stays there.
  const at = { x: area.x + area.width * 0.6, y: area.y + area.height * 0.4 };
  const under = ({ x, width }: { x: number; width: number }) => (at.x - x) / width;
  await page.mouse.dblclick(at.x, at.y);
  await expect.poll(async () => (await now()).width / whole.width).toBeCloseTo(3, 1);
  expect(under(await now())).toBeCloseTo(under(whole), 2);
  await expect.poll(async () => (await now()).sharpness).toBeCloseTo(1, 1);
  expect((await now()).pixels).toBeLessThan(area.width * area.height * 1.7); // Only what shows, and a little more.

  // The mouse moves it, and that is no swipe.
  const before = await now();
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x - 150, at.y - 40, { steps: 5 });
  await page.mouse.up();
  const moved = await now();
  expect(moved.x - before.x).toBeCloseTo(-150, 0);
  await expect(title).toContainText("1 of 3");
  await page.keyboard.press("ArrowRight");
  await expect(title).toContainText("2 of 3");
  const next = await now();
  expect([next.x, next.y, next.width]).toEqual([moved.x, moved.y, moved.width]);
  await expect.poll(async () => (await now()).sharpness).toBeCloseTo(1, 1);
  await expect(page.locator("#look-photos [data-photo]")).toHaveCount(3);

  // The wheel with Ctrl goes on up to the pixels of the original, and all the way back.
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down("Control");
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
  await expect.poll(async () => (await now()).width).toBeCloseTo(4500, 0);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 100);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await now()).width).toBeCloseTo(whole.width, 0);

  // All of it by keyboard: Shift and the arrow keys move it, and the plain ones go on.
  const out = page.locator("#look-zoom-out");
  await expect(out).toBeDisabled();
  await page.keyboard.press("Shift+ArrowRight"); // All of it shows, so nothing moves.
  await expect(title).toContainText("2 of 3");
  for (let i = 0; i < 3; i++) await page.keyboard.press("+");
  const middle = await now();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  const aside = await now();
  expect(aside.x - middle.x).toBeCloseTo(-area.width * 0.2, -1);
  expect(aside.y - middle.y).toBeCloseTo(-area.height * 0.2, -1);
  await page.keyboard.press("ArrowLeft");
  await expect(title).toContainText("1 of 3");
  expect((await now()).x).toBe(aside.x);
  for (let i = 0; i < 3; i++) await page.keyboard.press("-");

  // The buttons, with the mouse and with the keyboard, which keeps the keys when one is of no more use.
  const closer = page.locator("#look-zoom-in");
  await closer.click();
  expect((await now()).width).toBeCloseTo(whole.width * 1.5, 0);
  await page.locator("#look-zoom-out").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#look-zoom-out")).toBeDisabled();
  await expect(page.getByRole("dialog")).toBeFocused();
  for (let i = 0; i < 6; i++) if (await closer.isEnabled()) await closer.click();
  await expect(closer).toBeDisabled();
  expect((await now()).width).toBeCloseTo(4500, 0);
  for (let i = 0; i < 6; i++) await page.keyboard.press("-");
  await expect.poll(async () => (await now()).width).toBeCloseTo(whole.width, 0);

  // The list starts anew, also for keys that come faster than the page is drawn.
  await page.keyboard.press("+");
  await expect.poll(async () => (await now()).width).toBeCloseTo(whole.width * 1.5, 0);
  await page.evaluate(() => {
    const draw = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) => window.setTimeout(() => draw(callback), 3000);
  });
  await page.keyboard.press("Escape");
  await expect(list(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await now()).width).toBeCloseTo(whole.width, 0);
});

test("each removal from a photo shown large needs its own press, and Undo shows each again", async ({ page }) => {
  await addPhotos(page, 20);
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const look = page.getByRole("dialog");
  const [title, count] = [page.locator("#look-title"), page.locator("#photo-count")];
  await expect(page.locator("#look-photos [data-photo=large]")).toHaveCount(2);
  await page.waitForTimeout(500);
  await look.getByRole("button", { name: "Remove" }).dblclick({ delay: 20 });
  await expect(title).toContainText("1 of 19 · photo-1.jpg");
  await page.waitForTimeout(500);
  await expect(count).toHaveText("19 photos");
  await look.getByRole("button", { name: "Remove" }).click();
  await expect(count).toHaveText("18 photos");

  await page.keyboard.down("Delete");
  for (let i = 0; i < 5; i++) await page.keyboard.down("Delete");
  await page.keyboard.up("Delete");
  await expect(count).toHaveText("17 photos");
  await expect(title).toContainText("1 of 17 · photo-3.jpg");
  await page.keyboard.down("Space");
  for (let i = 0; i < 5; i++) await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(look.getByRole("button", { name: "Ticked" })).toHaveAttribute("aria-pressed", "true");

  for (const name of ["photo-2.jpg", "photo-1.jpg", "photo-0.jpg"]) {
    await page.keyboard.press("Control+z");
    await expect(title).toContainText(`· ${name}`);
  }

  // After Undo and Redo at the top, the keys go on too.
  await page.keyboard.press("Delete");
  await expect(title).toContainText("1 of 19 · photo-1.jpg");
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect(title).toContainText("1 of 20 · photo-0.jpg");
  await page.keyboard.press("ArrowRight");
  await expect(title).toContainText("2 of 20 · photo-1.jpg");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(title).toContainText("1 of 19 · photo-1.jpg");
  await page.keyboard.press("ArrowRight");
  await expect(title).toContainText("2 of 19 · photo-2.jpg");

  // A held Escape goes back one step.
  await page.keyboard.press("Space");
  await page.keyboard.down("Escape");
  for (let i = 0; i < 5; i++) await page.keyboard.down("Escape");
  await page.keyboard.up("Escape");
  await expect(look).toBeHidden();
  await expect(list(page)).toBeFocused();
  await expect(page.locator("#ticked-photos")).toBeVisible();
});

test("a photo shown large leaves nothing under it to press, and Size in the header leads to its panel", async ({ page }) => {
  await addPhotos(page, 20);
  await page.getByRole("button", { name: "All photos" }).click();
  await clickPhoto(page, 0, "tick");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const look = page.getByRole("dialog");
  await expect(look).toBeFocused();
  const reached = new Set<string>();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press("Shift+Tab");
    reached.add(await page.evaluate(() => document.activeElement!.closest("header, #photo-look, body")!.tagName + document.activeElement!.closest("header, #photo-look, body")!.id));
  }
  expect([...reached].filter((place) => !["HEADER", "SECTIONphoto-look", "BODY"].includes(place))).toEqual([]);
  expect(await page.locator("#all-photos").evaluate((element) => (element as HTMLElement).inert)).toBe(true);
  await page.locator("#show-size").click();
  await expect(look).toBeHidden();
  await expect(page.locator("#size-section summary")).toBeFocused();
  await expect(page.locator("#size-section summary")).toBeInViewport();
});

test("a photo shown large from the ticked ones leads only to those, and then back to where the list was", async ({ page }) => {
  await addPhotos(page, 120);
  await page.getByRole("button", { name: "All photos" }).click();
  await list(page).evaluate((element) => element.scrollTo(0, 600));
  await expect.poll(() => scrolled(page)).toBe(600);
  const { x, y, width, height } = (await list(page).boundingBox())!;
  const look = page.getByRole("dialog");
  const [count, title] = [page.locator("#photo-count"), page.locator("#look-title")];
  const lookAtTicked = async (many: number) => {
    await page.keyboard.down("Shift");
    await page.mouse.click(x + width * 0.4, y + height / 2);
    if (many > 1) await page.mouse.click(x + width * 0.6, y + height / 2);
    await page.keyboard.up("Shift");
    await page.locator("#show-ticked").click();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(title).toContainText(`${many} of ${many}`); // At the one that was ticked last.
  };
  await lookAtTicked(1);
  await page.keyboard.press("Space"); // None is ticked any more.
  await page.keyboard.press("Escape");
  await expect(look).toBeHidden();
  await expect(list(page)).toHaveAttribute("aria-label", /^All 120 photos/);
  expect(await scrolled(page)).toBe(600);

  await lookAtTicked(2);
  await page.keyboard.press("Delete");
  await expect(title).toContainText("1 of 1");
  await page.keyboard.press("Delete");
  await expect(look).toBeHidden();
  await expect(status(page)).toHaveText("Photo removed. All 118 photos");
  await expect(list(page)).toBeFocused();
  expect(await scrolled(page)).toBe(600);
  await page.keyboard.press("Delete"); // Only says at which photo it is.
  await expect(status(page)).toHaveText(/^Photo \d+ of 118: /);
  await expect(count).toHaveText("118 photos");
});

test("only the ticked photos are listed, and then all again at the same place", async ({ page }) => {
  await addPhotos(page, 120);
  await page.getByRole("button", { name: "All photos" }).click();
  await clickPhoto(page, 1, "tick");
  await clickPhoto(page, 7, "tick");
  await list(page).evaluate((element) => element.scrollTo(0, 900));
  await expect.poll(() => scrolled(page)).toBe(900);
  const only = page.getByRole("button", { name: "Show only the ticked photos" });
  await only.click();
  await expect(status(page)).toHaveText("Only 2 photos, the ticked ones");
  await expect(only).toHaveAttribute("aria-pressed", "true");
  expect(await scrolled(page)).toBe(0);
  await expect.poll(() => colorAt(page, 0)).toBe(colors[1]); // Not darker, although it is ticked.
  await clickPhoto(page, 0, "middle");
  await expect(status(page)).toHaveText(/^Not ticked: photo-1\.jpg/);
  await expect.poll(() => colorAt(page, 0)).toBe(colors[1]); // It stays, so that a slip can be put right.
  await clickPhoto(page, 0, "middle");
  await only.click();
  await expect(status(page)).toHaveText("All 120 photos");
  expect(await scrolled(page)).toBe(900);

  await only.click();
  await page.keyboard.press("Escape");
  await expect(status(page)).toHaveText("All 120 photos");
  expect(await scrolled(page)).toBe(900);
  await only.click();
  await page.getByRole("button", { name: "Remove 2 photos" }).click();
  await expect(page.locator("#photo-count")).toHaveText("118 photos");
  await expect(page.locator("#ticked-photos")).toBeHidden();
  await expect.poll(() => scrolled(page)).toBe(900);
  await expect(list(page)).toHaveAccessibleName(/^All 118 photos/);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 780 } });
  test("two fingers zoom into a photo shown large, one moves it, and two taps lead back to swiping", async ({ page }) => {
    const [large] = await generatePhotos(page, [{ name: "large.jpg", width: 4500, height: 3000, color: "#2050d0" }]);
    await page.locator("#choose-photos").setInputFiles([0, 1, 2].map((i) => ({ ...large!, name: `photo-${i}.jpg` })));
    await expect(page.locator("#photo-count")).toHaveText("3 photos");
    await page.getByRole("button", { name: "All photos" }).tap();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.locator("#look-photos [data-photo=large]")).toHaveCount(2);
    const session = await page.context().newCDPSession(page);
    const fingers = (type: "touchStart" | "touchMove" | "touchEnd", ...points: [number, number][]) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    const title = page.locator("#look-title");
    await expect(page.locator("#look-photos canvas:first-child:not([hidden])")).toHaveCount(2); // They can come later.
    const now = () => photoInSight(page);
    const whole = await now();
    await fingers("touchStart", [150, 400]);
    await fingers("touchStart", [150, 400], [250, 400]);
    for (let i = 1; i <= 5; i++) await fingers("touchMove", [150 - i * 20, 400], [250 + i * 20, 400]);
    await fingers("touchEnd");
    const closer = await now();
    expect(closer.width / whole.width).toBeCloseTo(3, 1);
    expect((200 - closer.x) / closer.width).toBeCloseTo((200 - whole.x) / whole.width, 2);
    await expect.poll(async () => (await now()).sharpness).toBeCloseTo(1, 1);

    await fingers("touchStart", [300, 400]);
    for (let i = 1; i <= 5; i++) await fingers("touchMove", [300 - i * 40, 400]);
    await fingers("touchEnd");
    expect((await now()).x - closer.x).toBeCloseTo(-200, 0);
    await expect(title).toContainText("1 of 3");
    await page.locator("#look-after").tap();
    await expect(title).toContainText("2 of 3");
    expect((await now()).width).toBeCloseTo(closer.width, 0);

    // With their own times, because a busy machine can take longer from one to the next than two taps may.
    const start = Date.now() / 1000;
    for (const at of [0, 0.15]) {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 400 }], timestamp: start + at });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: start + at + 0.05 });
    }
    await expect.poll(async () => (await now()).width).toBeCloseTo(whole.width, 0);
    await fingers("touchStart", [300, 400]);
    for (let i = 1; i <= 5; i++) await fingers("touchMove", [300 - i * 40, 400]);
    await fingers("touchEnd");
    await expect(title).toContainText("3 of 3");
  });

  test("a finger that rests ticks a photo, going on ticks the ones along the way, and at the edge the list scrolls", async ({ page }) => {
    await addPhotos(page, 120);
    await page.getByRole("button", { name: "All photos" }).tap();
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const { x: left, y: top, height } = (await list(page).boundingBox())!;
    const remove = page.locator("#remove-ticked > span");
    const [first, third] = [left + 60, left + 320];
    const row = 132; // 98 high, and the name below.

    // A finger that moves at once scrolls.
    await touch("touchStart", first, top + 300);
    for (let y = 280; y >= 100; y -= 20) await touch("touchMove", first, top + y);
    await page.waitForTimeout(200); // Lifted at once, the list would glide on after that.
    await touch("touchMove", first, top + 101);
    await touch("touchEnd");
    await expect.poll(() => scrolled(page)).toBeGreaterThan(50);
    await expect(remove).toBeHidden();
    await list(page).evaluate((element) => element.scrollTo(0, 0));
    await expect.poll(() => scrolled(page)).toBe(0);
    await page.waitForTimeout(300);

    await touch("touchStart", first, top + 60);
    await expect(remove).toHaveText("Remove 1 photo");
    await touch("touchMove", third, top + 62);
    await expect(remove).toHaveText("Remove 3 photos");
    await touch("touchMove", first, top + 60 + 2 * row);
    await expect(remove).toHaveText("Remove 7 photos");
    await touch("touchMove", third, top + 60 + row); // Going back unticks.
    await expect(remove).toHaveText("Remove 6 photos");
    expect(await scrolled(page)).toBe(0);
    await touch("touchEnd");
    await page.waitForTimeout(300);
    await expect(remove).toHaveText("Remove 6 photos"); // Letting go is no tap.
    await expect(list(page)).toBeVisible();

    // Resting near the lower end goes on without moving, and stops with the finger.
    await touch("touchStart", first, top + 60 + 3 * row);
    await expect(remove).toHaveText("Remove 7 photos");
    await touch("touchMove", first, top + height - 10);
    await expect.poll(() => scrolled(page), { timeout: 20_000 }).toBeGreaterThan(600);
    await touch("touchEnd");
    await page.waitForTimeout(300);
    const [place, text] = [await scrolled(page), await remove.textContent()];
    await page.waitForTimeout(500);
    expect([await scrolled(page), await remove.textContent()]).toEqual([place, text]);
    expect(Number(text!.replace(/\D/g, ""))).toBeGreaterThan(20);
    await page.locator("#keep-ticked").tap();
    await expect(page.locator("#photo-count")).toHaveText(`${text!.replace(/\D/g, "")} photos`);
  });

  test("a finger that rests in the lowest row ticks only that photo, and a turned phone ends it", async ({ page }) => {
    await addPhotos(page, 120);
    await page.getByRole("button", { name: "All photos" }).tap();
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const remove = page.locator("#remove-ticked > span");
    const { x, y, height } = (await list(page).boundingBox())!;
    await list(page).evaluate((element) => element.scrollTo(0, 300));
    for (const at of [y + height - 25, y + 25]) {
      await touch("touchStart", x + 60, at);
      await page.waitForTimeout(1200);
      await touch("touchMove", x + 62, at + 3); // No finger is quite still.
      await page.waitForTimeout(500);
      await touch("touchEnd");
      await expect(remove).toHaveText("Remove 1 photo");
      expect(await scrolled(page)).toBe(300);
      await page.waitForTimeout(400);
      await page.getByRole("button", { name: "Tick none" }).tap();
    }

    await touch("touchStart", x + 60, y + 300);
    await expect(remove).toHaveText("Remove 1 photo");
    await touch("touchMove", x + 60, y + 330);
    await page.setViewportSize({ width: 780, height: 390 });
    await page.waitForTimeout(1000);
    await touch("touchMove", x + 60, y + 325);
    await page.waitForTimeout(500);
    await touch("touchEnd");
    await expect(remove).toHaveText("Remove 1 photo");
  });

  test("a second quick tap doesn't press what appeared under the finger", async ({ page }) => {
    await addPhotos(page, 120);
    await page.getByRole("button", { name: "All photos" }).tap();
    const session = await page.context().newCDPSession(page);
    const twice = async (x: number, y: number) => {
      for (let i = 0; i < 2; i++) {
        await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      }
    };
    const count = page.locator("#photo-count");
    const [remove, keep] = [page.locator("#remove-ticked > span"), page.locator("#keep-ticked")];
    await clickPhoto(page, 0, "tick");
    const place = async (button: typeof remove) => {
      const { x, y, width, height } = (await button.boundingBox())!;
      return { x: x + width / 2, y: y + height / 2 };
    };
    for (const button of [remove, keep]) {
      const at = await place(button);
      await page.getByRole("button", { name: "Tick none" }).tap();
      // Moves a tick to where the button will be.
      await list(page).evaluate((element) => element.scrollTo(0, 300));
      await page.waitForTimeout(300);
      const { x: left, y: top } = (await list(page).boundingBox())!;
      const cell = (await list(page).evaluate(({ clientWidth }) => clientWidth - 44)) / 3;
      const column = button === remove ? 1 : 2; // Their ticks are where the buttons will be.
      const row = Math.round(cell * 0.85) + 34;
      const fromTop = at.y - top + 300;
      const shift = (fromTop - 8 - 20) % row; // So that this row's ticks come to the button.
      await list(page).evaluate((element, by) => element.scrollBy(0, -by), shift);
      await page.waitForTimeout(300);
      const width = Math.round(cell * 0.85) * (300 / 260);
      const tickX = left + 12 + column * (cell + 10) + (cell - width) / 2 + 18;
      await twice(tickX, at.y);
      await expect(page.locator("#ticked-photos")).toBeVisible();
      await expect.poll(() => page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest("button")?.id, [tickX, at.y])).toBe(button === remove ? "remove-ticked" : "keep-ticked");
      await expect(remove).toHaveText("Remove 1 photo");
      await expect(count).toHaveText("120 photos");
      await page.waitForTimeout(500);
    }

    const at = await place(keep);
    await twice(at.x, at.y);
    await expect(count).toHaveText("1 photo");
    await page.waitForTimeout(500);
    await expect(count).toHaveText("1 photo");
    await page.locator("#undo-removal").tap(); // After a moment it works.
    await expect(count).toHaveText("120 photos");
  });

  test("the next press with the keyboard after a hold counts", async ({ page }) => {
    await addPhotos(page, 60);
    await page.getByRole("button", { name: "All photos" }).tap();
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const { x, y } = (await list(page).boundingBox())!;
    await touch("touchStart", x + 60, y + 60);
    await expect(page.locator("#remove-ticked > span")).toHaveText("Remove 1 photo");
    for (let i = 1; i <= 5; i++) await touch("touchMove", x + 60 + i * 50, y + 60);
    await touch("touchEnd");
    await expect(page.locator("#remove-ticked > span")).toHaveText("Remove 3 photos");
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: "Tick none" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#ticked-photos")).toBeHidden();
  });

  test("a small button on each photo shows it large, swipes go on, and nothing is ticked by it", async ({ page }) => {
    await addPhotos(page, 60);
    await page.getByRole("button", { name: "All photos" }).tap();
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const look = page.getByRole("dialog");
    await list(page).evaluate((element) => element.scrollTo(0, 300));
    await expect.poll(() => scrolled(page)).toBe(300);
    const before = 300;
    // The second photo of three in a row: 115 wide and 98 high, with 10 between them, and drawn 300 by 260.
    const { x: left, y: top } = (await list(page).boundingBox())!;
    const cell = (await list(page).evaluate(({ clientWidth }) => clientWidth - 24 - 20)) / 3;
    const height = Math.round(cell * 0.85);
    const photo = { x: left + 12 + cell + 10, y: top + 8 + 3 * (height + 34) - 300 };
    const width = height * (300 / 260);
    const button = { x: photo.x + (cell + width) / 2 - 19, y: photo.y + height - 19 };
    await page.touchscreen.tap(button.x, button.y);
    await expect(look).toBeVisible();
    await expect(page.locator("#look-title")).toContainText("11 of 60");
    const title = page.locator("#look-title");
    const first = Number(/\d+/.exec((await title.textContent())!)![0]);
    await expect(page.locator("#look-photos [data-photo=large]")).toHaveCount(3);
    const swipe = async (from: number, to: number) => {
      await touch("touchStart", from, 400);
      for (let i = 1; i <= 5; i++) await touch("touchMove", from + ((to - from) * i) / 5, 400);
      await touch("touchEnd");
    };
    await swipe(300, 100);
    await expect(title).toContainText(`${first + 1} of 60`);
    await swipe(100, 300);
    await expect(title).toContainText(`${first} of 60`);
    for (const button of await look.getByRole("button").all()) {
      const box = (await button.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    // Neither two fingers nor one that goes down is a swipe.
    const at = await title.textContent();
    const pinch = (type: "touchStart" | "touchMove", apart: number) => session.send("Input.dispatchTouchEvent", { type, touchPoints: [{ x: 200 - apart, y: 400, id: 1 }, { x: 200 + apart, y: 400, id: 2 }] });
    for (const [from, to] of [[20, 170], [170, 20]] as const) {
      await touch("touchStart", 200 - from, 400);
      await pinch("touchStart", from);
      for (let i = 1; i <= 5; i++) await pinch("touchMove", from + (to - from) * i / 5);
      await touch("touchEnd");
    }
    await touch("touchStart", 200, 200);
    for (let i = 1; i <= 5; i++) await touch("touchMove", 200 + i * 7, 200 + i * 60);
    await touch("touchEnd");
    await page.waitForTimeout(300);
    expect(await title.textContent()).toBe(at);
    await look.getByRole("button", { name: "Tick", exact: true }).tap();
    await look.getByRole("button", { name: "Back to all photos" }).tap();
    await expect(look).toBeHidden();
    expect(await scrolled(page)).toBe(before);
    await expect(page.getByRole("button", { name: "Remove 1 photo" })).toBeVisible();
    await page.touchscreen.tap(photo.x + cell / 2, photo.y + height / 2 - 10); // Beside the button, a tap still ticks.
    await expect(page.locator("#ticked-photos")).toBeHidden();
    await page.touchscreen.tap(photo.x + cell / 2, photo.y + height / 2 - 10); // Without ticks it picks.
    await expect(status(page)).toHaveText(/^Photo 11 of 60/);
    await expect(list(page)).toBeHidden();
  });
});

test("a held key removes only once, and the next press names a photo first", async ({ page }) => {
  await addPhotos(page, 20);
  await page.getByRole("button", { name: "All photos" }).click();
  const count = page.locator("#photo-count");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  const hold = async (key: string) => {
    for (let i = 0; i < 5; i++) {
      await page.keyboard.down(key); // Again without letting go is a repeat.
      await page.waitForTimeout(50);
    }
    await page.keyboard.up(key);
  };
  await hold("Delete");
  await expect(status(page)).toHaveText(/^3 photos removed\. Photo 1 of 17/);
  await expect(count).toHaveText("17 photos");
  await hold("Backspace");
  await expect(count).toHaveText("16 photos");

  // Space ticks once, however long it is held, and the list doesn't scroll.
  await hold("Space");
  await expect(page.locator("#remove-ticked > span")).toHaveText("Remove 1 photo");
  await page.keyboard.down("Space");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(page.locator("#ticked-photos")).toBeHidden();
  expect(await scrolled(page)).toBe(0);

  // One that was looked at before is not removed without being named.
  await clickPhoto(page, 4, "middle");
  await page.getByRole("button", { name: "Back to all photos" }).click();
  await clickPhoto(page, 3, "tick");
  await page.keyboard.press("Delete");
  await expect(count).toHaveText("15 photos");
  await page.keyboard.press("Delete");
  await expect(status(page)).toHaveText(/^Photo \d+ of 15/);
  await expect(count).toHaveText("15 photos");

  // The button, too, and what gets the focus after it does nothing.
  await clickPhoto(page, 0, "tick");
  await page.getByRole("button", { name: "Remove 1 photo" }).focus();
  await hold("Enter");
  await expect(count).toHaveText("14 photos");
  await expect(list(page)).toBeFocused();

  // In the collage.
  await page.keyboard.press("Escape");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await hold("Delete");
  await expect(count).toHaveText("13 photos");
});

test("Shift and a click begin at the photo that was ticked last, also after the list was closed", async ({ page }) => {
  await addPhotos(page, 20);
  await page.getByRole("button", { name: "All photos" }).click();
  await clickPhoto(page, 4, "middle");
  await page.getByRole("button", { name: "Back to all photos" }).click();
  await clickPhoto(page, 0, "tick");
  await page.locator("#all-photos-done").click();
  await page.getByRole("button", { name: "All photos" }).click();
  await clickPhoto(page, 1, "middle", "Shift");
  await expect(page.getByRole("button", { name: "Remove 2 photos" })).toBeVisible();
  await expect(status(page)).toHaveText("2 photos ticked, up to photo-1.jpg");
});

async function photosOf(page: Page, count: number): Promise<PhotoFile[]> {
  const drawn = await generatePhotos(page, colors.slice(0, count).map((color, i) => ({ name: `photo-${i}.jpg`, width: 300, height: 260, color })));
  return Array.from({ length: count }, (_, i) => ({ ...drawn[i % colors.length]!, name: `photo-${i}.jpg` }));
}

async function addPhotos(page: Page, count: number): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await photosOf(page, count));
  await expect(page.locator("#photo-count")).toHaveText(count === 1 ? "1 photo" : `${count} photos`);
  // The number is there before the photos are, and so is a hidden progress bar.
  await expect(status(page)).toHaveText(/^Added \d+ photo/, { timeout: 15_000 });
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

/** The dates of photos stay away until "dates-come", as on a slow device. */
async function holdDates(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const held: (() => void)[] = [];
    let isHeld = true;
    addEventListener("dates-come", () => {
      isHeld = false;
      for (const go of held.splice(0)) go();
    });
    window.Worker = new Proxy(Worker, {
      construct(target, [url, options]: ConstructorParameters<typeof Worker>) {
        const worker = new target(url, options);
        if (`${url}`.includes("date-worker"))
          Object.defineProperty(worker, "onmessage", {
            set: (listen: (event: MessageEvent) => void) => worker.addEventListener("message", (event) => void (isHeld ? held.push(() => listen(event)) : listen(event))),
          });
        return worker;
      },
    });
  });
  await page.reload();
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

test("smaller photos show more at once, the one in the middle stays, and the size is remembered", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    const names = new Set<string>();
    Object.assign(window, { names });
    CanvasRenderingContext2D.prototype.fillText = function (text, ...at) {
      if (this.canvas.id === "photo-names") names.add(text);
      draw.call(this, text, ...at);
    };
  });
  await addPhotos(page, 191);
  await page.getByRole("button", { name: "All photos" }).click();
  await list(page).evaluate((element) => element.scrollTo(0, 3000));
  const { x, y, width, height } = (await list(page).boundingBox())!;
  const nameAt = async (atX: number, atY: number) => {
    await page.mouse.move(atX, atY);
    return list(page).evaluate((element: HTMLElement) => element.title);
  };
  const middle = await nameAt(x + width / 2, y + height / 2);
  expect(middle).toMatch(/^photo-/);
  const drawnNames = () => page.evaluate(() => {
    const { names } = window as unknown as { names: Set<string> };
    const count = names.size;
    names.clear();
    return count;
  });
  await expect.poll(drawnNames).toBeGreaterThan(9);

  await page.getByRole("button", { name: "Smaller photos" }).click();
  await expect(list(page)).toBeFocused();
  await expect(status(page)).toHaveText("The photos are smaller");
  const inRow = async () => {
    const names = new Set<string>();
    for (let across = 40; across < width - 40; across += 40) names.add(await nameAt(x + across, y + height / 2));
    names.delete("");
    return names;
  };
  await drawnNames();
  const row = await inRow();
  expect(row.size).toBeGreaterThan(7);
  expect([...row]).toContain(middle);
  expect(await drawnNames()).toBe(0);
  await page.getByRole("button", { name: "Larger photos" }).click();
  expect(await scrolled(page)).toBeCloseTo(3000, -1);
  expect(await nameAt(x + width / 2, y + height / 2)).toBe(middle);

  // The one that the keys are at stays, too, and so does the place of the list when only the ticked ones are shown.
  await page.keyboard.press("End");
  await page.keyboard.press("Space");
  const only = page.getByRole("button", { name: "Show only the ticked photos" });
  await only.click();
  await page.getByRole("button", { name: "Smaller photos" }).click();
  await only.click();
  expect(await scrolled(page)).toBeGreaterThan(1000);
  await page.keyboard.press("ArrowLeft");
  await expect(status(page)).toHaveText(/^Photo 19[01] of 191/);

  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.reload();
  await page.getByRole("button", { name: "All photos" }).click();
  await expect(page.getByRole("button", { name: "Larger photos" })).toBeVisible();
});

/** Each photo is a name in the title of the list, for a mouse. */
async function nameInMiddle(page: Page): Promise<string> {
  const { x, y, width, height } = (await list(page).boundingBox())!;
  for (const [dx, dy] of [[0, 0], [20, 0], [20, 25], [0, 25], [20, -25]] as const) {
    await page.mouse.move(x + width / 2 + dx, y + height / 2 + dy);
    const name = await list(page).evaluate((element: HTMLElement) => element.title);
    if (name) return name;
  }
  throw new Error("No photo is in the middle");
}
const photoNumber = (name: string) => Number(/\d+/.exec(name)![0]);

test("another size goes by what is in sight now, and stays at the start and at the end", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await addPhotos(page, 180);
  await page.getByRole("button", { name: "All photos" }).click();
  const change = () => page.locator("#photo-size").click();
  for (let i = 0; i < 4; i++) {
    await change();
    expect(await scrolled(page)).toBe(0);
  }
  await page.getByRole("radio", { name: "By date" }).click();
  for (let i = 0; i < 2; i++) {
    await expect.poll(() => scrolled(page)).toBe(0);
    await change();
  }
  expect(await scrolled(page)).toBe(0);
  const fromEnd = () => list(page).evaluate(({ scrollHeight, scrollTop, clientHeight }) => scrollHeight - scrollTop - clientHeight);
  await list(page).evaluate((element) => element.scrollTo(0, element.scrollHeight));
  for (let i = 0; i < 2; i++) {
    await change();
    expect(await fromEnd()).toBeLessThan(2);
  }

  // Close to the start, there and back is the same place.
  await list(page).evaluate((element) => element.scrollTo(0, 100));
  await expect.poll(() => scrolled(page)).toBe(100);
  await change();
  await change();
  expect(await scrolled(page)).toBeCloseTo(100, -1);

  // The keys move on without scrolling: then theirs is the one that stays.
  await list(page).evaluate((element) => element.scrollTo(0, 5000));
  await change();
  await page.keyboard.press("ArrowDown");
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowDown");
  const at = await status(page).textContent();
  await change();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await expect(status(page)).toHaveText(at!);
  const { y, height } = (await page.locator("#look-closer").boundingBox())!;
  const all = (await list(page).boundingBox())!;
  expect(y).toBeGreaterThan(all.y);
  expect(y + height).toBeLessThan(all.y + all.height);
});

test("turning the phone or another window keeps the photo in the middle", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await addPhotos(page, 180);
  await page.getByRole("button", { name: "All photos" }).click();
  // What happened, in the message if it fails.
  await list(page).evaluate((element) => {
    const happened: string[] = [];
    const note = (what: string) => happened.push(`${what} ${Math.round(performance.now())} ms: window ${innerWidth} x ${innerHeight}, list ${element.clientWidth} x ${element.clientHeight}, at ${element.scrollTop} of ${element.scrollHeight}`);
    Object.assign(window, { happened, note });
    addEventListener("resize", () => note("resize"), true);
    element.addEventListener("scroll", () => note("scroll"));
    new ResizeObserver(() => note("list")).observe(element);
  });
  const happened = () => page.evaluate(() => {
    const { happened, note } = window as unknown as { happened: string[]; note: (what: string) => void };
    note("now");
    return happened.splice(0).join("\n");
  });
  const placedNow = async (size: string) => {
    const { columns, rowHeight } = placeList(180, await list(page).evaluate((element) => element.clientWidth), 8, 0, 1, size === "small");
    return `${columns} columns, rows of ${rowHeight}`;
  };
  for (const size of ["large", "small"]) {
    // Right after a change of size, the button of a photo still reaches below the smaller list, and half of that height is the end.
    await expect.poll(() => list(page).evaluate((element) => element.scrollHeight - element.firstElementChild!.clientHeight)).toBe(0);
    await list(page).evaluate((element) => element.scrollTo(0, element.scrollHeight / 2));
    await page.waitForTimeout(300);
    const before = photoNumber(await nameInMiddle(page));
    expect(Math.abs(before - 100), `${size}, starts in the middle, at photo ${before}`).toBeLessThan(25);
    let story = `photo ${before}, ${await placedNow(size)}\n${await happened()}`;
    for (const [width, height] of [[844, 390], [390, 844], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(500);
      const after = photoNumber(await nameInMiddle(page));
      story += `\nphoto ${after}, ${await placedNow(size)}\n${await happened()}`;
      expect(Math.abs(after - before), `${size}, ${width} px\n${story}`).toBeLessThan(7); // The same row.
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    if (size === "large") await page.locator("#photo-size").click();
  }

  // Also while the collage is shown.
  const before = photoNumber(await nameInMiddle(page));
  await page.locator("#all-photos-done").click();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole("button", { name: "All photos" }).click();
  await page.waitForTimeout(500);
  expect(Math.abs(photoNumber(await nameInMiddle(page)) - before)).toBeLessThan(7);
});

for (const width of [390, 320]) test.describe(`with ${width} pixels`, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width, height: 780 } });

  test("a tap in the middle of a photo picks it, and one on its tick ticks it, in every shape and size", async ({ page }) => {
    const sizes = [[200, 300], [300, 200], [250, 250], [60, 480], [480, 60]] as const;
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, sizes.map(([width, height], i) => ({ name: `photo-${i}.jpg`, width, height, color: colors[i]! }))));
    await expect(status(page)).toHaveText(/^Added 5 photos/, { timeout: 15_000 });
    const open = page.getByRole("button", { name: "All photos", exact: true });
    for (const isSmall of [false, true]) {
      await open.tap();
      if (isSmall) await page.locator("#photo-size").tap();
      const { x, y } = (await list(page).boundingBox())!;
      const [side, gap, smallest] = isSmall ? [7, 4, 72] : [12, 10, 96];
      const columns = Math.floor((width - side * 2 + gap) / (smallest + gap));
      const cell = (width - side * 2 - gap * (columns - 1)) / columns;
      const high = Math.max(72, Math.round(cell * 0.85));
      const row = high + (isSmall ? 0 : 24) + gap;
      for (const [i, [w, h]] of sizes.entries()) {
        const middle = { x: x + side + (i % columns) * (cell + gap) + cell / 2, y: y + 8 + Math.floor(i / columns) * row + high / 2 };
        const scale = Math.min(cell / w, high / h);
        const tick = { x: middle.x - w * scale / 2 + 18, y: middle.y - h * scale / 2 + 18 };
        await page.waitForTimeout(450);
        await page.touchscreen.tap(tick.x, tick.y);
        await expect(status(page), `${w} x ${h}`).toHaveText(`Ticked: photo-${i}.jpg. 1 photo ticked`);
        await page.locator("#untick-photos").tap();
        await page.waitForTimeout(450);
        await page.touchscreen.tap(middle.x, middle.y);
        await expect(list(page), `${w} x ${h}${isSmall ? ", small" : ""}`).toBeHidden();
        await expect(status(page)).toHaveText(new RegExp(`^Photo ${i + 1} of 5`));
        await page.getByRole("button", { name: "Back to all photos" }).tap();
      }
      await page.locator("#all-photos-done").tap();
    }
  });
});

test.describe("small photos on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });

  test("a finger ticks a small photo at its corner and picks it anywhere else, and all buttons have room", async ({ page }) => {
    const [upright] = await generatePhotos(page, [{ name: "upright.jpg", width: 200, height: 300, color: colors[0]! }]);
    await page.locator("#choose-photos").setInputFiles(Array.from({ length: 60 }, (_, i) => ({ ...upright!, name: `photo-${i}.jpg` })));
    await expect(status(page)).toHaveText(/^Added 60 photos/, { timeout: 15_000 });
    await page.getByRole("button", { name: "All photos" }).tap();
    await page.getByRole("button", { name: "Smaller photos" }).tap();
    const { x, y } = (await list(page).boundingBox())!;
    const step = 76; // Five photos of 72 pixels beside each other, 7 from the edge.
    const tap = (column: number, row: number, dx: number, dy: number) => page.touchscreen.tap(x + 7 + column * step + dx, y + 8 + row * step + dy);
    await page.waitForTimeout(500);
    await tap(4, 1, 12 + 21, 30); // Its upright picture is 48 wide, and begins 12 from the left.
    await expect(status(page)).toHaveText("Ticked: photo-9.jpg. 1 photo ticked");
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 780 });
      for (const button of await page.locator("#untick-photos, #show-ticked, #tick-all, #photo-size, #all-photos-done").all()) await expect(button).toBeInViewport({ ratio: 1 });
      await expect(page.locator("#photo-size")).toHaveJSProperty("offsetWidth", 44);
    }
    await page.getByRole("button", { name: "Tick none" }).tap();
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 780 });
      for (const button of await page.locator("#photo-order, #photo-size, #all-photos-done").all()) await expect(button).toBeInViewport({ ratio: 1 });
    }
    await page.waitForTimeout(500);
    await tap(4, 1, 36, 36);
    await expect(list(page)).toBeHidden();
    await expect(status(page)).toHaveText(/^Photo 10 of 60: photo-9\.jpg/);
  });

  test("two fingers make the photos in the list smaller and larger, not the page", async ({ page }) => {
    await addPhotos(page, 200);
    await page.getByRole("button", { name: "All photos" }).tap();
    await list(page).evaluate((element) => element.scrollTo(0, 3000));
    const { pinch, rest } = await fingersOn(page);
    const button = (name: string) => page.getByRole("button", { name });
    await pinch(400, 150, 40);
    await expect(button("Larger photos")).toBeVisible();
    await pinch(400, 150, 40); // There is nothing smaller.
    await expect(button("Larger photos")).toBeVisible();
    await pinch(400, 40, 150);
    await expect(button("Smaller photos")).toBeVisible();
    await pinch(400, 40, 150);
    await expect(button("Smaller photos")).toBeVisible();
    expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
    await expect(page.locator("#ticked-photos")).toBeHidden();
    await expect(list(page)).toBeVisible();
    expect(Math.abs(await scrolled(page) - 3000)).toBeLessThan(150); // The photo between the fingers stayed.

    // Also when the second finger comes so late that the first one has ticked a photo.
    const ticks = page.locator("#ticked-photos");
    await pinch(400, 150, 40, () => expect(ticks).toBeVisible());
    await expect(button("Larger photos")).toBeVisible();
    await expect(ticks).toBeHidden();
    // What was ticked before stays.
    await rest(250);
    const remove = page.getByRole("button", { name: "Remove 1 photo" });
    await expect(remove).toBeVisible();
    for (const [from, to] of [[40, 150], [150, 40]] as const) {
      await pinch(400, from, to, () => page.waitForTimeout(700));
      await expect(button(to < from ? "Larger photos" : "Smaller photos")).toBeVisible();
      await expect(remove).toBeVisible();
    }
  });
});

test.describe("two fingers on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("while the page is enlarged, they make it smaller again, and only then change the size of the photos", async ({ page }) => {
    const { session, pinch } = await fingersOn(page);
    const scale = () => page.evaluate(() => visualViewport!.scale);
    await addPhotos(page, 120);
    await session.send("Emulation.setPageScaleFactor", { pageScaleFactor: 3 });
    await expect.poll(scale).toBe(3);
    await page.locator("#show-all-photos").evaluate((button: HTMLElement) => button.click());
    await expect(list(page)).toBeVisible();
    const size = () => page.locator("#photo-size").getAttribute("title");
    const shown = () => page.evaluate(() => [visualViewport!.pageLeft, visualViewport!.pageTop]);

    /** By as many pixels of the page. */
    const swipe = async (dx: number, dy: number) => {
      await page.waitForTimeout(500);
      const at = (i: number) => [{ x: 195 + (i / 10 - 0.5) * 3 * dx, y: 500 + (i / 10 - 0.5) * 3 * dy }];
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
      for (let i = 1; i <= 10; i++) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i) });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    for (let i = 0; i < 3; i++) for (const dx of [-80, 80]) {
      const before = (await shown())[0]!;
      await swipe(dx, 0);
      await expect.poll(async () => ((await shown())[0]! - before) * -Math.sign(dx), { timeout: 5000 }).toBeGreaterThan(20);
    }
    // Also up and down, once the list is at its end.
    await list(page).evaluate((element) => element.scrollTo(0, element.scrollHeight));
    const before = (await shown())[1]!;
    await swipe(0, -80);
    await expect.poll(async () => (await shown())[1], { timeout: 5000 }).toBeGreaterThan(before + 20);

    await pinch(500, 150, 90);
    await expect.poll(scale).toBeLessThan(2.5);
    expect(await size()).toBe("Smaller photos");
    for (let i = 0; i < 5 && await scale() > 1.01; i++) await pinch(500, 150, 40);
    await expect.poll(scale).toBeCloseTo(1, 1);
    expect(await size()).toBe("Smaller photos"); // Not in the middle of a gesture either.
    await page.waitForTimeout(500);
    await pinch(500, 150, 40);
    expect(await size()).toBe("Larger photos");
    expect(await scale()).toBeCloseTo(1, 1);
  });

  test("each time, the photo between them stays in sight", async ({ page }) => {
    const { pinch } = await fingersOn(page);
    await addPhotos(page, 180);
    await page.getByRole("button", { name: "All photos" }).tap();
    await list(page).evaluate((element) => element.scrollTo(0, 3000));
    await page.waitForTimeout(300);
    for (const height of [180, 740]) {
      await pinch(450, 60, 20);
      await expect(page.getByRole("button", { name: "Larger photos" })).toBeVisible();
      const { x, y, height: listHeight } = (await list(page).boundingBox())!;
      const nameAt = async (atY: number) => {
        await page.mouse.move(195, atY);
        return photoNumber((await list(page).evaluate((element: HTMLElement) => element.title)) || "-1");
      };
      const wanted = await nameAt(height);
      await pinch(height, 20, 60);
      await expect(page.getByRole("button", { name: "Smaller photos" })).toBeVisible();
      const shown: number[] = [];
      for (let atY = y + 5; atY < y + listHeight; atY += 30) for (const atX of [x + 60, x + 195, x + 320]) {
        await page.mouse.move(atX, atY);
        shown.push(photoNumber((await list(page).evaluate((element: HTMLElement) => element.title)) || "-1"));
      }
      expect(shown, `at ${height}`).toContain(wanted);
    }
  });
});

for (const isSmall of [false, true]) test(`the photo in the middle stays with ${isSmall ? "small" : "large"} photos when the width and the height change one after the other`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await addPhotos(page, 180);
  await page.getByRole("button", { name: "All photos" }).click();
  if (isSmall) await page.locator("#photo-size").click();
  const twoFrames = () => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
  for (const steps of [[[844, 844], [844, 390]], [[390, 390], [844, 390]], [[844, 600], [600, 500], [844, 390]]] as const) {
    await page.setViewportSize({ width: 390, height: 844 });
    await twoFrames();
    await list(page).evaluate((element) => element.scrollTo(0, element.scrollHeight / 2));
    await twoFrames();
    const before = photoNumber(await nameInMiddle(page));
    for (const [width, height] of [...steps, [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await twoFrames();
    }
    expect(Math.abs(photoNumber(await nameInMiddle(page)) - before), `there and back by ${steps.join(" and ")}`).toBeLessThan(7);
    for (const [width, height] of steps) {
      await page.setViewportSize({ width, height });
      await twoFrames();
    }
    expect(Math.abs(photoNumber(await nameInMiddle(page)) - before), steps.join(" and ")).toBeLessThan(7);
  }

  // After another size and scrolling, also when the photos are placed again before the turn.
  await page.setViewportSize({ width: 390, height: 844 });
  await twoFrames();
  await list(page).evaluate((element) => element.scrollTo(0, element.scrollHeight / 4));
  await twoFrames();
  for (let i = 0; i < 2; i++) await page.locator("#photo-size").click();
  await twoFrames();
  await list(page).evaluate((element) => element.scrollTo(0, element.scrollHeight / 2));
  await twoFrames();
  const before = photoNumber(await nameInMiddle(page));
  for (const [width, height] of [[391, 844], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await twoFrames();
  }
  expect(Math.abs(photoNumber(await nameInMiddle(page)) - before), "after another size").toBeLessThan(7);

  // Also when the window was so low that nothing was left of the list.
  await page.setViewportSize({ width: 390, height: 844 });
  await twoFrames();
  await list(page).evaluate((element) => element.scrollTo(0, element.scrollHeight / 2));
  await twoFrames();
  const beforeLow = photoNumber(await nameInMiddle(page));
  await page.setViewportSize({ width: 390, height: 100 });
  await twoFrames();
  expect(await list(page).evaluate((element) => element.clientHeight)).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await twoFrames();
  expect(Math.abs(photoNumber(await nameInMiddle(page)) - beforeLow), "after a very low window").toBeLessThan(7);

  // And when only the height is another one, as far as it goes.
  await list(page).evaluate((element) => element.scrollTo(0, element.scrollHeight / 2));
  await twoFrames();
  const middle = () => list(page).evaluate((element) => element.scrollTop + element.clientHeight / 2);
  const beforeHeight = await middle();
  for (const height of [560, 844, 700, 844]) {
    await page.setViewportSize({ width: 390, height });
    await twoFrames();
    expect(Math.abs(await middle() - beforeHeight), `${height} px high`).toBeLessThan(60); // Half a row.
  }

  // At the start, it stays there.
  await list(page).evaluate((element) => element.scrollTo(0, 0));
  for (const [width, height] of [[844, 844], [844, 390], [390, 390], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await twoFrames();
    expect(await scrolled(page), `${width} x ${height}`).toBe(0);
  }
});

/** Two fingers above each other, from one distance to the middle to another. */
async function fingersOn(page: Page) {
  const session = await page.context().newCDPSession(page);
  const fingers = (type: "touchStart" | "touchMove" | "touchEnd", ...points: number[]) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((y, id) => ({ x: 195, y, id })) });
  return {
    session,
    async rest(y: number) {
      await fingers("touchStart", y);
      await page.waitForTimeout(700);
      await fingers("touchEnd");
      await page.waitForTimeout(500);
    },
    async pinch(middle: number, from: number, to: number, beforeSecond?: () => Promise<void>) {
      await fingers("touchStart", middle - from);
      await beforeSecond?.();
      await fingers("touchStart", middle - from, middle + from);
      for (let i = 1; i <= 8; i++) await fingers("touchMove", middle - from - (to - from) * i / 8, middle + from + (to - from) * i / 8);
      await fingers("touchEnd");
      await page.waitForTimeout(500);
    },
  };
}

test.describe("on a phone without a mouse", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
  test("the first few times, a line says that fingers can zoom, until the first touch", async ({ page }) => {
    const [large] = await generatePhotos(page, [{ name: "large.jpg", width: 3000, height: 2000, color: "#2050d0" }]);
    await page.locator("#choose-photos").setInputFiles(large!);
    await expect(status(page)).toHaveText("Added 1 photo");
    await page.getByRole("button", { name: "All photos" }).tap();
    const { x, y, width } = (await list(page).boundingBox())!;
    const cell = (width - 44) / 3;
    const hint = page.locator("#look-hint");
    for (let time = 1; time <= 4; time++) {
      await page.touchscreen.tap(x + 12 + cell - 19, y + 8 + (cell * 0.85 + cell * 2 / 3) / 2 - 19);
      await expect(page.locator("#look-photos [data-photo=large]")).toHaveCount(1);
      await expect(page.locator("#look-zoom")).toBeHidden();
      if (time < 4) await expect(hint).toBeVisible();
      else await expect(hint).toBeHidden();
      await page.touchscreen.tap(200, 300);
      await expect(hint).toBeHidden();
      await page.getByRole("button", { name: "Back to all photos" }).tap();
      await expect(page.getByRole("dialog")).toBeHidden();
    }
  });
});

test.describe("on a phone with three pixels per point", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 }, deviceScaleFactor: 3 });
  test("a photo from a messenger zooms three times as well, and a line says when there is no more detail", async ({ page }, testInfo) => {
    const photos = await generatePhotos(page, [1000, 1600].map((width) => ({ name: `${width}.jpg`, width, height: width * 0.75, color: "#2050d0" })));
    await page.locator("#choose-photos").setInputFiles(photos);
    await expect(status(page)).toHaveText("Added 2 photos");
    await page.getByRole("button", { name: "All photos" }).tap();
    const { x, y, width } = (await list(page).boundingBox())!;
    const cell = (width - 44) / 3;
    await page.touchscreen.tap(x + 12 + cell - 19, y + 8 + (cell * 0.85 + cell * 2 / 3) / 2 - 19);
    const [title, noMore] = [page.locator("#look-title"), page.locator("#look-no-more")];
    if (!(await title.textContent())!.includes("1000")) await page.getByRole("button", { name: "Next photo" }).tap();
    await expect(title).toContainText("1000");
    await expect(page.locator("#look-photos [data-photo=large]")).toHaveCount(2);
    await expect.poll(async () => (await photoInSight(page)).width).toBeGreaterThan(0); // Its small copy can come after the large one.
    const whole = await photoInSight(page);
    expect(whole.width * 3).toBeGreaterThan(1100); // Larger than its own pixels already.
    await expect(noMore).toBeHidden();
    const touch = await page.context().newCDPSession(page);
    const spread = async (from: number, to: number) => {
      const fingers = (span: number) => [{ x: 195 - span, y: 350, id: 1 }, { x: 195 + span, y: 350, id: 2 }];
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(from) });
      for (let i = 1; i <= 5; i++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(from + (to - from) * i / 5) });
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await spread(40, 80);
    await expect.poll(async () => (await photoInSight(page)).width / whole.width).toBeCloseTo(2, 1);
    await expect(noMore).toBeVisible();
    await spread(20, 160);
    await expect.poll(async () => (await photoInSight(page)).width / whole.width).toBeCloseTo(3, 1);
    await page.screenshot({ path: testInfo.outputPath("no-more-detail.png") });

    // Of a larger photo, only once its own pixels are used up.
    const other = await page.locator("#look-before").isEnabled() ? "#look-before" : "#look-after";
    await page.locator(other).tap();
    await expect(title).toContainText("1600");
    await expect(noMore).toBeVisible();
    await spread(160, 20);
    await expect(noMore).toBeHidden();
    await spread(40, 48);
    await expect.poll(async () => (await photoInSight(page)).width / whole.width).toBeCloseTo(1.2, 1);
    await expect(noMore).toBeHidden();
    await page.locator(other === "#look-before" ? "#look-after" : "#look-before").tap();
    await expect(title).toContainText("1000");
    await expect(noMore).toBeVisible();
    await spread(160, 20);
    await expect(noMore).toBeHidden();
  });
});

for (const [name, viewport, hasTouch] of [["upright on a phone", { width: 390, height: 780 }, true], ["on a phone held sideways", { width: 844, height: 390 }, true], ["on a computer", { width: 1440, height: 900 }, false]] as const)
  test.describe(name, () => {
    test.use({ viewport, hasTouch });

    test("with ticked photos, a large photo shows only its own buttons, and Done keeps the ticks", async ({ page }) => {
      await addPhotos(page, 60);
      await page.getByRole("button", { name: "All photos" }).click();
      await page.keyboard.press("Home");
      await page.keyboard.press("Space");
      await page.keyboard.press("Shift+ArrowRight");
      const ticked = page.getByRole("button", { name: "Remove 2 photos" });
      const done = page.locator("#all-photos-done");
      const buttons = page.locator("#ticked-photos button, #tick-all, #all-photos-done");
      for (const button of await buttons.all()) await expect(button).toBeInViewport({ ratio: 1 });
      const [bar, end] = [(await page.locator("#all-photos-bar").boundingBox())!, (await done.boundingBox())!];
      expect(bar.x + bar.width - end.x - end.width).toBeLessThan(20);

      await page.keyboard.press("Tab"); // To the arrows on the photo that the keys are at.
      await list(page).focus();
      await page.keyboard.press("ArrowRight");
      await page.locator("#look-closer").press("Enter");
      const look = page.getByRole("dialog");
      await expect(look).toBeVisible();
      const onTop = await page.evaluate(() => {
        const under = document.querySelector<HTMLElement>("#all-photos")!;
        under.inert = false; // Else what is drawn over the photo but takes no taps isn't found.
        const found = new Set<string>();
        const { left, right, top, bottom } = document.querySelector("#photo-look")!.getBoundingClientRect();
        for (let x = left + 3; x < right; x += 9) for (let y = top + 3; y < bottom; y += 9) {
          const hit = document.elementFromPoint(x, y)!;
          if (!hit.closest("#photo-look")) found.add(hit.id || hit.tagName);
        }
        under.inert = true;
        return [...found];
      });
      expect(onTop).toEqual([]);
      const tick = page.locator("#look-tick");
      const isTicked = (await tick.getAttribute("aria-pressed")) === "true";
      for (const next of [!isTicked, isTicked]) {
        await tick.click();
        await expect(tick).toHaveAttribute("aria-pressed", `${next}`);
      }
      await expect(page.locator("#photo-count")).toHaveText("60 photos");
      await page.locator("#look-back").click();
      await expect(ticked).toBeVisible();

      await done.click();
      await expect(list(page)).toBeHidden();
      await page.getByRole("button", { name: "All photos" }).click();
      await expect(ticked).toBeVisible();
    });

    test("the second of two quick taps does nothing to what has just come up", async ({ page }) => {
      await addPhotos(page, 60);
      const session = await page.context().newCDPSession(page);
      const twice = async (x: number, y: number) => {
        const start = Date.now() / 1000; // Fingers have their own times, because a busy machine can take longer than two quick taps may.
        for (let i = 0; i < 2; i++) {
          if (hasTouch) {
            await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }], timestamp: start + i * 0.1 });
            await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: start + i * 0.1 + 0.03 });
          } else await page.mouse.click(x, y, { clickCount: i + 1 });
          await page.waitForTimeout(60);
        }
      };
      const undo = page.getByRole("button", { name: "Undo", exact: true });
      const before = await undo.getAttribute("title");
      const open = page.getByRole("button", { name: "All photos" });
      // Each lands on something else below the list, such as a preset.
      for (const part of [0.2, 0.5, 0.8]) {
        await open.click();
        const { x, y, width, height } = (await list(page).boundingBox())!;
        const at = { x: x + width * part, y: y + height - 60 };
        await twice(at.x, at.y);
        await page.waitForTimeout(500);
        if (await list(page).isVisible()) await page.keyboard.press("Escape"); // It was between two photos.
        expect(await undo.getAttribute("title")).toBe(before);
        await page.keyboard.press("Escape");
      }
      // On a busy page, both presses come before the first click.
      await open.click();
      await page.keyboard.press("Home");
      await expect(page.locator("#look-closer")).toBeVisible();
      const landed = await page.evaluate((pointerType) => {
        const { left, top } = document.querySelector("#look-closer")!.getBoundingClientRect(); // On the first photo.
        const [clientX, clientY] = [left - 10, top - 10];
        const on: string[] = [];
        document.addEventListener("click", ({ target }) => on.push((target as Element).closest("[id]")!.id));
        for (const type of ["pointerdown", "pointerup", "pointerdown", "pointerup", "click", "click"]) {
          document.elementFromPoint(clientX, clientY)!.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, detail: 1, isPrimary: true, pointerId: 1, pointerType, clientX, clientY }));
        }
        return on;
      }, hasTouch ? "touch" : "mouse");
      expect(landed).toEqual(["photo-list"]);
      expect(await undo.getAttribute("title")).toBe(before);
      for (let i = 0; i < 2; i++) await page.keyboard.press("Escape");

      // Something else pressed in between makes it two separate presses.
      await open.click();
      await page.keyboard.press("Escape");
      await open.click();
      await expect(list(page)).toBeVisible();
      await page.locator("#all-photos-done").click();
      await open.click();
      await expect(list(page)).toBeVisible();
      await page.keyboard.press("Home");
      await page.keyboard.press("Space");
      const keep = (await page.locator("#keep-ticked").boundingBox())!;
      await page.waitForTimeout(500);
      await twice(keep.x + keep.width / 2, keep.y + keep.height / 2);
      await expect(page.locator("#photo-count")).toHaveText("1 photo");
      await page.waitForTimeout(500);
      await expect(page.locator("#photo-count")).toHaveText("1 photo");
      await expect(page.locator("#photo-order")).toHaveJSProperty("value", "collage");
      expect(await page.evaluate(() => `${getSelection()}`)).toBe("");
    });

    test("right after the list or a large photo opened or closed, a press somewhere else counts", async ({ page }) => {
      await addPhotos(page, 60);
      const session = await page.context().newCDPSession(page);
      const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) => session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
      const press = async (x: number, y: number) => {
        if (!hasTouch) return page.mouse.click(x, y);
        await touch("touchStart", x, y);
        await touch("touchEnd");
      };
      const middleOf = async (id: string) => {
        const { x, y, width, height } = (await page.locator(id).boundingBox())!;
        return [x + width / 2, y + height / 2] as const;
      };
      const open = await middleOf("#show-all-photos");
      await press(...open);
      await expect(list(page)).toBeVisible();
      const [title, back, { x, y, width, height }] = [page.locator("#look-title"), page.locator("#look-back"), (await list(page).boundingBox())!];
      await page.keyboard.press("Home");
      await page.keyboard.press("Tab"); // To the arrows.
      const arrows = await middleOf("#look-closer");
      await page.mouse.move(0, 0);
      await page.locator("#all-photos-done").focus();
      await press(...await middleOf("#all-photos-done"));
      await expect(list(page)).toBeHidden();

      await press(...open);
      await page.waitForTimeout(100);
      if (!hasTouch) { // Hovering shows the arrows at once.
        await page.mouse.move(...arrows);
        await expect(page.locator("#look-closer")).toBeVisible();
      }
      await press(...arrows);
      await expect(title).toContainText("1 of 60");
      await press(...await middleOf("#look-after"));
      await expect(title).toContainText("2 of 60");
      if (!hasTouch) return;

      const from = [x + width / 2, y + height - 40] as const;
      await press(...await middleOf("#look-back"));
      await touch("touchStart", ...from);
      for (let i = 1; i <= 8; i++) await touch("touchMove", from[0], from[1] - i * 20);
      await touch("touchEnd");
      await expect(back).toBeHidden();
      await expect.poll(() => scrolled(page)).toBeGreaterThan(50);
    });
  });

test("when the dates can't be read, the list says so, and tries again after another order", async ({ page }) => {
  const isWorker = /date-worker/;
  await page.context().route(isWorker, (route) => route.fulfill({ status: 404, body: "" }));
  const photos = await photosOf(page, 3);
  await page.locator("#choose-photos").setInputFiles(photos.map((photo, i) => taken(photo, `20${40 - i}:01:01 12:00:00`)));
  await expect(status(page)).toHaveText("Added 3 photos");
  await page.getByRole("button", { name: "All photos" }).click();
  await page.getByRole("radio", { name: "By date" }).click();
  const note = page.locator("#photo-order-note");
  await expect(note).toHaveText("No dates could be read. Switch the order to try again.");
  await expect(status(page)).toHaveText("No dates could be read. Switch the order to try again.");
  for (const [width, height] of [[1200, 800], [900, 700], [360, 640], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await expect(note).toBeInViewport({ ratio: 1 });
    expect(await note.innerText()).toBe("No dates could be read. Switch the order to try again.");
    expect(await note.evaluate((text) => [text.scrollWidth - text.clientWidth, text.scrollHeight - text.clientHeight])).toEqual([0, 0]); // Nothing is cut off.
    // The names are drawn over the list, on whole pixels, so that they stay sharp.
    const placeOf = (id: string) => page.locator(id).evaluate((box) => [box.getBoundingClientRect().top, box.getBoundingClientRect().height]);
    const [names, list] = [await placeOf("#photo-names"), await placeOf("#photo-list")];
    expect(names[0]).toBe(list[0]);
    expect(Math.abs(names[1]! - list[1]!)).toBeLessThan(1);
    await page.waitForTimeout(700);
    await page.screenshot({ path: test.info().outputPath(`dates-${width}.png`) });
  }
  // On a phone, the first tick moves nothing.
  const listTop = () => page.locator("#photo-list").evaluate((list) => list.getBoundingClientRect().top);
  const before = await listTop();
  await page.mouse.click(31, before + 18);
  await expect(page.locator("#ticked-photos")).toBeVisible();
  expect(await listTop()).toBe(before);
  await page.screenshot({ path: test.info().outputPath("dates-ticked.png") });
  await page.locator("#untick-photos").click();
  await page.waitForTimeout(450); // Until then it counts as a second tap.
  await page.context().unroute(isWorker);
  await page.getByRole("radio", { name: "As in the collage" }).click();
  await expect(note).toBeHidden();
  await page.getByRole("radio", { name: "By date" }).click();
  await expect(status(page)).toHaveText("Photos are in the order of their dates");
  await expect(note).toBeHidden();
});
