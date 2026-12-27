import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { captionInk } from "./caption-ink.ts";
import { generatePhotos } from "./generated-photos.ts";
import { carried, drag, edge, focusSize, letGo, nextFrame, ring, swipe } from "./picked-frame.ts";
import { removeAllPhotos } from "./removing-photos.ts";
import { openKeyboard, pressWithFinger } from "./phone-keyboard.ts";
import { kept } from "./kept.ts";

const RED = [238, 90, 99];
let pageErrors: Error[];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
  await addPhotos(page);
});

async function addPhotos(page: Page): Promise<void> {
  // Gray, so that every color comes from a sticker.
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#303030", "#505050", "#707070", "#909090", "#b0b0b0", "#606060"].map((color, i) => ({ name: `${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("#status")).toContainText("Added");
}

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test("a mouse moves, resizes and turns a sticker, each as one step", async ({ page }) => {
  await add(page, "Heart");
  const [start, collage] = [await ring(page), await edge(page)];
  expect(start.x).toBeCloseTo(collage.x + collage.width / 2, 0);
  await expect(page.locator("#text-ring [data-handle=e]")).toBeHidden();

  await drag(page, start, { x: start.x - 150, y: start.y - 60 });
  const moved = await ring(page);
  expect(moved.x).toBeCloseTo(start.x - 150, 0);
  expect(moved.y).toBeCloseTo(start.y - 60, 0);
  await drag(page, moved, { x: start.x + 4, y: moved.y }); // It jumps to the middle from a few pixels away.
  expect((await ring(page)).x).toBeCloseTo(start.x, 0);

  const before = await ring(page);
  const corner = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
  await drag(page, corner, { x: corner.x + before.width / 2, y: corner.y + before.height / 2 });
  const larger = await ring(page);
  expect(larger.width / before.width).toBeCloseTo(1.5, 1);
  expect(larger.height / before.height).toBeCloseTo(1.5, 1);
  expect(larger.x - larger.width / 2).toBeCloseTo(before.x - before.width / 2, 0); // The other corner stays.
  expect(larger.y - larger.height / 2).toBeCloseTo(before.y - before.height / 2, 0);

  await drag(page, { x: larger.x, y: larger.y - larger.height / 2 - 30 }, { x: larger.x + 200, y: larger.y });
  expect((await ring(page)).angle).toBe(90);
  for (const label of ["Turn sticker", "Resize sticker", "Move sticker", "Move sticker", "Add sticker"]) {
    await expect(page.locator("#undo")).toHaveAttribute("title", `Undo: ${label}`);
    await page.locator("#undo").click();
  }
  await expect(page.locator("#sticker-summary")).toHaveText("None");
  await expect(page.locator("#text-ring")).toBeHidden();
});

test("the stickers that fit the preset come first, also after its look was changed", async ({ page }) => {
  const groups = page.locator("#sticker-group ui-segmented-control-item");
  const preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
  await page.locator("#sticker-section > summary").click();
  await expect(groups).toHaveText(["Hearts", "Party", "Holidays", "Travel", "Seasons", "Everyday", "On a table", "Words"]);
  await preset("Travel").click();
  await expect(groups).toHaveText(["Travel", "Hearts", "Party", "Holidays", "Seasons", "Everyday", "On a table", "Words"]);
  await expect(page.locator("#sticker-group").getByRole("radio", { name: "Travel" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Add plane" })).toBeVisible();
  // The person's own choice stays while the preset does.
  await page.locator("#sticker-group").getByText("Words").click();
  await page.locator("#sticker-drawings button").first().click();
  await expect(page.locator("#sticker-summary")).not.toHaveText("None");
  await expect(page.locator("#sticker-group").getByRole("radio", { name: "Words" })).toBeChecked();
  await expect(groups.first()).toHaveText("Travel");
  await preset("Gallery").click();
  await expect(groups.first()).toHaveText("Hearts");
  await expect(page.locator("#sticker-group").getByRole("radio", { name: "Words" })).toBeChecked();
});

test("a sticker is added, picked, moved, resized and removed with the keyboard", async ({ page }) => {
  await page.locator("#sticker-section > summary").press("Enter");
  await page.getByRole("button", { name: "Add star" }).press("Enter");
  await expect(page.locator("#status")).toHaveText("Sticker: Star");
  const start = await ring(page);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowUp");
  const moved = await ring(page);
  expect(moved.x).toBeGreaterThan(start.x + 3);
  expect(moved.y).toBeLessThan(start.y - 3);
  await page.keyboard.press("Shift+ArrowUp");
  expect((await ring(page)).height).toBeGreaterThan(start.height);
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Resize sticker");
  await page.keyboard.press("Enter");
  await expect(page.locator("#sticker-colors :checked")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#text-ring")).toBeHidden();
  await page.locator("#sticker-list").getByRole("button", { name: "Star" }).press("Enter");
  await expect(page.locator("#collage")).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(page.locator("#status")).toHaveText("Sticker removed");
  await expect(page.locator("#sticker-summary")).toHaveText("None");
  await page.locator("#undo").click();
  await expect(page.locator("#sticker-summary")).toHaveText("Star");
});

test("each starts in its own color with a white edge, and what changes about it is one step each", async ({ page }) => {
  await add(page, "Heart");
  await expect(page.locator("#sticker-colors").getByRole("radio", { name: "Red" })).toBeChecked();
  expect(await count(page, RED)).toBeGreaterThan(500);
  const white = await count(page, [255, 255, 255]);
  expect(white).toBeGreaterThan(200);
  await page.getByRole("checkbox", { name: "White edge" }).click();
  await expect.poll(() => count(page, [255, 255, 255])).toBe(0);
  await expect(page.locator("#sticker-colors [aria-label*=photos]").first()).toBeAttached({ timeout: 15_000 });
  await page.locator("#sticker-colors").getByRole("radio", { name: "Teal" }).check();
  await expect.poll(() => count(page, RED)).toBe(0);
  expect(await count(page, [62, 159, 145])).toBeGreaterThan(500);
  await page.getByRole("button", { name: "Mirror" }).click();
  await expect(page.getByRole("button", { name: "Mirror" })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Sticker angle").press("ArrowRight");
  await page.getByLabel("Sticker size").press("ArrowRight");
  for (const label of ["Resize sticker", "Turn sticker", "Mirror sticker", "Sticker color", "White edge", "Add sticker"]) {
    await expect(page.locator("#undo")).toHaveAttribute("title", `Undo: ${label}`);
    await page.locator("#undo").click();
  }
});

test("several keep off each other, and a text on one is picked first", async ({ page }) => {
  const places = [];
  for (const name of ["Heart", "Star", "Two hearts", "Heart"]) {
    await add(page, name);
    places.push(await ring(page));
  }
  for (const [i, one] of places.entries())
    for (const other of places.slice(i + 1))
      expect(Math.abs(one.x - other.x) >= (one.width + other.width) / 2 - 1 || Math.abs(one.y - other.y) >= (one.height + other.height) / 2 - 1).toBe(true);
  await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await page.keyboard.type("Mia");
  await page.keyboard.press("Escape");
  await expect(page.locator("#sticker-list")).toBeHidden(); // Only one section is open.
  await drag(page, await ring(page), places[0]!);
  await page.keyboard.press("Escape");
  await page.mouse.click(places[0]!.x, places[0]!.y);
  await expect(page.locator("#text-toolbar")).toHaveAttribute("aria-label", "Selected text");
  await page.mouse.click(places[1]!.x, places[1]!.y);
  await expect(page.locator("#text-toolbar")).toHaveAttribute("aria-label", "Selected sticker");
  await expect(page.locator("#sticker-controls")).toBeVisible();
});

test("presets, Shuffle and sizes leave a sticker, its pictures show it, and it comes back after a reload", async ({ page }) => {
  test.slow(); // Without a graphics card, the previews of the surfaces take seconds.
  await add(page, "Heart");
  await drag(page, await ring(page), { x: (await edge(page)).x + 90, y: (await edge(page)).y + 90 });
  const share = async () => {
    const [frame, collage] = [await ring(page), await edge(page)];
    return [(frame.x - collage.x) / collage.width, (frame.y - collage.y) / collage.height].map((part) => Math.round(part * 100) / 100);
  };
  const before = await share();
  await expect.poll(() => count(page, RED, "#preset-strip canvas"), { timeout: 15_000 }).toBeGreaterThan(20);
  await page.locator("#preset-strip ui-segmented-control-item").nth(3).click();
  await page.locator("#shuffle").click();
  await pickFirst(page);
  expect(await share()).toEqual(before);
  await page.locator("summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await expect(page.locator("#sticker-summary")).toHaveText("Heart");
  await pickFirst(page);
  const moved = await share();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("#sticker-summary")).toHaveText("Heart", { timeout: 15_000 });
  await pickFirst(page);
  expect(await share()).toEqual(moved);
  expect(await count(page, RED)).toBeGreaterThan(200);
});

test("a preset on a surface brings its small things in one step, and they go with the next one unless somebody changed them", async ({ page }) => {
  test.slow(); // Without a graphics card, a surface takes seconds.
  const summary = page.locator("#sticker-summary");
  const choose = async (name: string) => {
    await page.locator("#preset-strip").getByRole("radio", { name, exact: true }).click();
    await expect(page.locator("#preset-name")).toHaveText(name);
  };
  await page.getByRole("radiogroup", { name: "Kind of presets" }).getByRole("radio", { name: "On a surface" }).click();
  await choose("Dark walnut");
  await expect(page.locator("#background-summary")).toHaveText("Dark walnut");
  await expect(page.locator("#layout-summary")).toHaveText("Scatter");
  await expect(summary).toHaveText("2 stickers");
  await page.locator("#sticker-section > summary").click();
  for (const name of ["Pressed leaves", "Paper tape"]) await expect(page.locator("#sticker-list").getByRole("button", { name })).toBeVisible();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Preset");
  await page.locator("#undo").click();
  await expect(summary).toHaveText("None");
  await expect(page.locator("#undo")).not.toHaveAttribute("title", "Undo: Preset"); // It was one step.

  await choose("Blue denim");
  await expect(summary).toHaveText("Paper clip");
  await choose("Beach sand"); // It has none.
  await expect(summary).toHaveText("None");

  await choose("Blue denim");
  await page.locator("#sticker-list button").first().click();
  const before = await ring(page);
  await drag(page, before, { x: before.x + 60, y: before.y + 70 });
  const moved = await ring(page);
  await choose("Cutting mat");
  await expect(summary).toHaveText("3 stickers");
  await expect(page.locator("#status")).toHaveText("Sticker: Paper clip"); // Still picked.
  expect((await ring(page)).x).toBeCloseTo(moved.x, 0);

  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 });
  await page.reload();
  await expect(page.locator("#background-summary")).toHaveText("Cutting mat", { timeout: 30_000 });
  await expect(summary).toHaveText("3 stickers");
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  await page.getByRole("radiogroup", { name: "Kind of presets" }).getByRole("radio", { name: "All" }).click();
  await choose("Classic");
  await expect(summary).toHaveText("Paper clip"); // The mat's own things went with its layout.
});

test("tape of a preset goes with its photo when the notebook changes, comes back with Undo, and goes away with the photo", async ({ page }) => {
  test.setTimeout(300_000); // Without a graphics card, a surface takes seconds each time.
  const summary = page.locator("#sticker-summary"), keep = () => expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 60_000 });
  await page.locator("#preset-strip").getByRole("radio", { name: "Journal page", exact: true }).click();
  await expect(summary).toHaveText("2 stickers");
  await page.locator("#sticker-section > summary").click();
  const pickTape = () => page.locator("#sticker-list").getByRole("button", { name: "Paper tape" }).click();
  /** What is just below the tape, where its photo is. */
  const photoBelow = async () => {
    const { x, y, height } = await ring(page), at = { x, y: y + height * 1.5 };
    const picture = (await page.screenshot({ clip: { x: at.x, y: at.y, width: 1, height: 1 } })).toString("base64");
    const color = await page.evaluate(async (picture) => {
      const context = new OffscreenCanvas(1, 1).getContext("2d")!;
      context.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob()), 0, 0);
      return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    }, picture);
    return { at, color };
  };
  await pickTape();
  const start = await ring(page), { color } = await photoBelow();
  expect([0x30, 0x50, 0x70, 0x90, 0xb0, 0x60]).toContain(color[0]); // A photo, and neither paper nor its white edge. Each has its own gray.

  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.locator("#background-adjustments > summary").click();
  await page.locator("#background-surface-size input").first().focus();
  for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowLeft");
  await keep();
  const moved = await ring(page);
  expect(Math.hypot(moved.x - start.x, moved.y - start.y)).toBeGreaterThan(15);
  expect((await photoBelow()).color).toEqual(color);
  // On a slow computer, a held key can be more than one step.
  const place = async () => { const { x, y } = await ring(page); return [x, y].map(Math.round); };
  let steps = 0;
  for (; (await page.locator("#undo").getAttribute("title")) !== "Undo: Preset"; steps++) await page.locator("#undo").click();
  await expect.poll(place).toEqual([start.x, start.y].map(Math.round));
  for (let i = 0; i < steps; i++) await page.locator("#redo").click();
  await expect.poll(place).toEqual([moved.x, moved.y].map(Math.round));

  await keep();
  await page.reload();
  await expect(summary).toHaveText("2 stickers", { timeout: 60_000 });
  await page.locator("#sticker-section > summary").click();
  await pickTape();
  const after = await ring(page);
  expect([after.x, after.y].map(Math.round)).toEqual([moved.x, moved.y].map(Math.round));

  // Somebody who makes it blue still wants it on the photo.
  await page.locator("#sticker-colors").getByRole("radio", { name: "Blue", exact: true }).check();
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.locator("#background-adjustments > summary").click();
  await page.locator("#background-surface-size input").first().focus();
  for (let i = 0; i < 15; i++) await page.keyboard.press("ArrowRight");
  await keep();
  expect(Math.hypot((await ring(page)).x - moved.x, (await ring(page)).y - moved.y)).toBeGreaterThan(5);
  expect((await photoBelow()).color).toEqual(color);

  const { at } = await photoBelow();
  await page.keyboard.press("Escape");
  await page.mouse.click(at.x, at.y + 25);
  await page.keyboard.press("Delete");
  await expect(summary).toHaveText("Pencil");
  await page.locator("#undo").click();
  await expect(summary).toHaveText("2 stickers");
});

test("words on a ribbon are typed there, and move, grow, turn and come back with it", async ({ page }) => {
  const WHITE = [255, 255, 255];
  await add(page, "Ribbon");
  await page.getByRole("checkbox", { name: "White edge" }).click(); // So all white is letters.
  await expect.poll(() => count(page, WHITE)).toBe(0); // The placeholder lets the ribbon through.
  const start = await ring(page);
  await page.mouse.click(start.x, start.y);
  await expect(page.locator("#sticker-words")).toBeFocused();
  await page.keyboard.type("Hip hip  hooray! ");
  await expect.poll(() => count(page, WHITE)).toBeGreaterThan(40);
  const letters = await count(page, WHITE);
  await page.keyboard.press("Enter");
  await expect(page.locator("#sticker-words")).toHaveValue("Hip hip hooray!");
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add words");

  await drag(page, start, { x: start.x - 120, y: start.y - 70 });
  const moved = await ring(page);
  expect((await whereIs(page, WHITE)).x).toBeCloseTo(moved.x, -1);
  expect((await whereIs(page, WHITE)).y).toBeLessThan(moved.y);
  const corner = { x: moved.x + moved.width / 2, y: moved.y + moved.height / 2 };
  await drag(page, corner, { x: corner.x + moved.width / 2, y: corner.y + moved.height / 2 });
  expect(await count(page, WHITE)).toBeGreaterThan(letters * 1.7);

  // Never mirrored: the same letters are in the same place, because the ribbon's room is in its middle.
  const plain = await whereIs(page, WHITE);
  await page.getByRole("button", { name: "Mirror" }).click();
  expect(await whereIs(page, WHITE)).toEqual(plain);
  await page.locator("#sticker-font").getByRole("radio", { name: "Caveat" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
  await expect.poll(async () => (await whereIs(page, WHITE)).width).not.toBe(plain.width);
  await page.locator("#sticker-colors").getByRole("radio", { name: "Yellow" }).check();
  await expect.poll(() => count(page, WHITE)).toBe(0); // They get dark by themselves.
  expect(await count(page, [27, 27, 28])).toBeGreaterThan(40);

  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("#sticker-summary")).toHaveText("Ribbon", { timeout: 15_000 });
  await page.locator("#sticker-section > summary").click();
  await page.getByRole("button", { name: "Ribbon: Hip hip hooray!" }).click();
  await expect(page.locator("#sticker-font").getByRole("radio", { name: "Caveat" })).toBeChecked();
  await page.locator("#sticker-words").fill("");
  await page.locator("#sticker-words").press("Escape");
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Edit words");
  await expect(page.locator("#text-toolbar")).toContainText("Write on it");
  await page.locator("#undo").click();
  await expect(page.locator("#sticker-words")).toHaveValue("Hip hip hooray!");
});

test("typing words and taking them back leaves no step, and a drawing without room has no field", async ({ page }) => {
  await add(page, "Heart");
  const heart = await ring(page);
  await page.mouse.click(heart.x, heart.y);
  await expect(page.locator("#sticker-words")).toBeHidden();
  await expect(page.locator("#text-toolbar")).toContainText("Edit sticker");
  await add(page, "Speech bubble");
  await page.locator("#collage").press("Enter");
  await expect(page.locator("#sticker-words")).toBeFocused();
  await page.keyboard.type("a");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add sticker");
  await page.keyboard.press("Escape");
  await expect(page.locator("#text-ring")).toBeHidden();
});

test("a sticker goes to the front and to the back", async ({ page }) => {
  await add(page, "Heart");
  await expect(page.locator("#sticker-pile [data-to=front]")).toBeHidden();
  const heart = await ring(page);
  await add(page, "Star");
  await drag(page, await ring(page), heart);
  const covered = await count(page, RED);
  await expect(page.locator("#sticker-pile [data-to=front]")).toBeDisabled();
  await page.getByRole("button", { name: "To back" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Sticker to the back");
  await expect.poll(() => count(page, RED)).toBeGreaterThan(covered + 100);
  await page.getByRole("button", { name: "To front" }).click();
  await expect.poll(() => count(page, RED)).toBe(covered);
});

test("stickers that nobody has put somewhere give way to a title in the same step, and one that somebody put stays", async ({ page }) => {
  test.slow();
  const collage = await edge(page);
  const isUpThere = ({ y, height }: { y: number; height: number }) => y - height / 2 < collage.y + collage.height * 0.08;
  await add(page, "Heart");
  for (let i = 1; !isUpThere(await ring(page)); i++) {
    expect(i, "one should have to go up by now").toBeLessThan(20);
    await add(page, "Heart");
  }
  await page.keyboard.press("Escape");
  const stickers = page.locator("#sticker-list button");
  const places = async () => {
    // The list itself is also gone for a moment after a sticker was let go.
    if (!(await page.locator("#sticker-section").evaluate((section: HTMLDetailsElement) => section.open))) await page.locator("#sticker-section > summary").click();
    await expect(stickers.first()).toBeVisible();
    const all = [];
    for (const button of await stickers.all()) {
      await button.click();
      const { x, y, width, height } = await ring(page);
      all.push({ x: Math.round(x), y: Math.round(y), width, height });
      await page.keyboard.press("Escape");
    }
    return all;
  };
  const undo = page.locator("#undo");
  const writeTitle = async (words: string) => {
    await page.locator("#text-section > summary").click();
    await page.locator("#add-title").click();
    await page.keyboard.type(words);
  };
  const before = await places();

  await writeTitle("Mia turns 7");
  await page.keyboard.press("Escape");
  const title = await ring(page);
  await page.keyboard.press("Escape");
  const isUnder = (sticker: { x: number; y: number; width: number; height: number }) => Math.abs(sticker.x - title.x) < (sticker.width + title.width) / 2 - 2 && Math.abs(sticker.y - title.y) < (sticker.height + title.height) / 2 - 2;
  expect(before.some(isUnder)).toBe(true);
  expect((await places()).filter(isUnder)).toEqual([]);
  await undo.click();
  await expect(undo).toHaveAttribute("title", "Undo: Add sticker");
  expect(await places()).toEqual(before);

  // Words that are taken back leave nothing behind.
  await writeTitle("Mia");
  await nextFrame(page);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(undo).toHaveAttribute("title", "Undo: Add sticker");
  expect(await places()).toEqual(before);

  await stickers.nth(before.findIndex(isUnder)).click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  const put = (await places())[before.findIndex(isUnder)];
  await writeTitle("Mia turns 7");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  expect((await places())[before.findIndex(isUnder)]).toEqual(put);
});

test("a line says why a sticker stays behind a text, only while one covers it", async ({ page }) => {
  const note = page.getByText("Texts are always in front of stickers.");
  await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await page.locator("#text-words").fill("Hello");
  const text = await ring(page);
  await page.keyboard.press("Escape");
  await add(page, "Star");
  await expect(page.locator("#sticker-controls")).toBeVisible();
  await expect(note).toBeHidden();
  const free = await ring(page);
  await drag(page, free, text);
  await expect(note).toBeVisible(); // Also with a single sticker, which has no buttons for its place.
  await page.locator("#undo").click();
  await expect(note).toBeHidden();
  // The corner of its frame is empty, and the text is only there.
  const { width, height } = await ring(page);
  await drag(page, free, { x: text.x + text.width / 2 + width / 2 - 8, y: text.y + text.height / 2 + height / 2 - 8 });
  await expect(note).toBeHidden();
});

test("the previews of the presets show texts in front of stickers, as the collage does", async ({ page }) => {
  await add(page, "Heart");
  const heart = await ring(page);
  const redInPreview = () => page.locator("#presets canvas").nth(2).evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! > 200 && data[i + 1]! < 120) count++;
    return count;
  });
  await expect.poll(redInPreview).toBeGreaterThan(20);
  const uncovered = await redInPreview();
  await page.keyboard.press("Escape");
  await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await page.locator("#text-words").fill("Hello");
  await drag(page, await ring(page), heart);
  await expect.poll(redInPreview).toBeLessThan(uncovered * 0.8);
});

test("the keys bring a sticker to the front and back, and stay on the button that has nothing left to do", async ({ page }) => {
  await add(page, "Heart");
  await add(page, "Star");
  const [front, back] = [page.locator("#sticker-pile [data-to=front]"), page.locator("#sticker-pile [data-to=back]")];
  await expect(back).toBeVisible(); // With the next frame. A hidden button takes no focus.
  await back.focus();
  await page.keyboard.press("Enter");
  await expect(back).toBeDisabled();
  await expect(back).toBeFocused();
  await page.keyboard.press("Enter"); // No step.
  await page.keyboard.press("Shift+Tab");
  await expect(front).toBeFocused();
  await page.keyboard.press("Space");
  await expect(front).toBeDisabled();
  for (const label of ["Undo: Sticker to the front", "Undo: Sticker to the back", "Undo: Add sticker"]) {
    await expect(page.locator("#undo")).toHaveAttribute("title", label);
    await page.locator("#undo").click();
  }
});

// In a photomosaic, which is made again for each size, each size has a test of its own.
for (const [layout, ...sizes] of [
  ["in rows", "Banner 2:1", "50 × 70 cm", "Story 9:16", "Square"],
  ...(["Banner 2:1", "50 × 70 cm", "Story 9:16", "Square"] as const).map((size) => ["in a photomosaic", size] as const),
] as const) {
  test(`in other sizes a sticker beside the title stays beside it, and the first size gives back the first places, ${layout}, ${sizes.join(", ")}`, async ({ page }) => {
    const size = async (name: string) => {
      await page.locator("#size-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
      await page.getByRole("radio", { name }).click();
      await nextFrame(page);
    };
    if (layout === "in a photomosaic") {
      await page.locator('#layout [value="photomosaic"]').click();
      await expect(page.locator("#status")).toHaveText("The photomosaic is ready");
    }
    await size("Photo 3:2");
    await page.locator("#text-section > summary").click();
    await page.locator("#add-title").click();
    await page.keyboard.type("Mia");
    await page.keyboard.press("Escape");
    const title = await ring(page);
    await page.keyboard.press("Escape");
    await add(page, "Heart");
    await focusSize(page);
    while ((await ring(page)).height > title.height) for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
    await drag(page, await ring(page), { x: (await edge(page)).x + 60, y: title.y });
    await add(page, "Ribbon");
    await drag(page, await ring(page), { x: (await edge(page)).x + 200, y: (await edge(page)).y + (await edge(page)).height - 20 });
    await page.keyboard.press("Escape");
    const placesOf = async () => {
      const collage = await edge(page);
      const places = [];
      for (const [section, buttons] of [["#text-section", "#text-list button"], ["#sticker-section", "#sticker-list button"]] as const) {
        if ((await page.locator(section).getAttribute("open")) === null) await page.locator(`${section} > summary`).click();
        for (const button of await page.locator(buttons).all()) {
          await button.click();
          const { x, y, height } = await ring(page);
          places.push({ x: (x - collage.x) / collage.width, y: y - collage.y, height, bottom: y + height / 2 - collage.y - collage.height });
          await page.keyboard.press("Escape");
        }
      }
      return places as [Place, Place, Place];
    };
    interface Place { x: number; y: number; height: number; bottom: number }
    const first = await placesOf();
    for (const name of sizes) {
      await size(name);
      const [title, heart] = await placesOf();
      expect(Math.abs(heart.y - title.y), name).toBeLessThan((heart.height + title.height) / 2);
    }
    await size("Photo 3:2");
    expect(await placesOf()).toEqual(first);
  });
}

test("a ribbon in the middle of the lower edge stays there in other sizes", async ({ page }) => {
  const size = async (name: string) => {
    await page.locator("#size-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
    await page.getByRole("radio", { name }).click();
    await nextFrame(page);
  };
  await page.getByRole("radio", { name: "Gallery" }).click();
  await size("Photo 3:2");
  await add(page, "Ribbon");
  const collage = await edge(page);
  await drag(page, await ring(page), { x: collage.x + collage.width / 2, y: collage.y + collage.height * 0.92 });
  for (const name of ["Banner 2:1", "Square", "Story 9:16", "Photo 3:2"]) {
    await size(name);
    await pickFirst(page);
    const [ribbon, collage] = [await ring(page), await edge(page)];
    expect(Math.abs((ribbon.x - collage.x) / collage.width - 0.5), name).toBeLessThan(0.05);
    expect((ribbon.y - collage.y) / collage.height, name).toBeGreaterThan(0.75);
  }
});

test("the saved picture has the sticker in the same place", async ({ page }) => {
  await add(page, "Heart");
  await drag(page, await ring(page), { x: (await edge(page)).x + 100, y: (await edge(page)).y + 120 });
  const [frame, collage] = [await ring(page), await edge(page)];
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  const picture = (await readFile(await download.path())).toString("base64");
  const found = await page.evaluate(async ([picture, red]) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let [left, right, top] = [width, 0, height];
    for (let i = 0; i < data.length; i += 4) {
      if (red.some((channel, c) => data[i + c] !== channel)) continue;
      const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)];
      [left, right, top] = [Math.min(left, x), Math.max(right, x), Math.min(top, y)];
    }
    return { left: left / width, right: right / width, top: top / height };
  }, [picture, RED] as const);
  expect(found.left).toBeCloseTo((frame.x - frame.width / 2 - collage.x) / collage.width, 2);
  expect(found.top).toBeCloseTo((frame.y - frame.height / 2 - collage.y) / collage.height, 2);
  expect(found.right).toBeLessThan((frame.x + frame.width / 2 - collage.x) / collage.width);
});

test("the later drawings are read once they are needed, stay in the saved picture, and come back after a reload", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => request.url().includes("later-stickers") && asked.push(request.url()));
  await page.locator("#sticker-section > summary").click();
  await expect(page.locator("#sticker-drawings button")).not.toHaveCount(0);
  await page.locator("#sticker-group").getByText("Holidays").click();
  const candle = page.getByRole("button", { name: "Add candle", exact: true });
  await expect(candle.locator("path")).not.toHaveCount(0);
  await candle.click();
  await expect.poll(() => count(page, RED)).toBeGreaterThan(200);
  const before = asked.length;
  expect(await savePicture(page)).not.toBe("");
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.waitForTimeout(600); // A change is written half a second later.
  await page.reload();
  await expect.poll(() => count(page, RED), { timeout: 20_000 }).toBeGreaterThan(200);
  expect(asked.length).toBeGreaterThan(before);
});

test("while the later drawings can't be read, a line says so, no picture is saved without them, and they come with the connection", async ({ page }) => {
  // The page reads the file soon after photos are added, so it is kept away from the start.
  await page.context().route(/later-stickers/, (route) => route.abort());
  await removeAllPhotos(page);
  await page.reload();
  await addPhotos(page);
  await page.locator("#sticker-section > summary").click();
  await page.locator("#sticker-group").getByText("Everyday").click();
  await expect(page.locator("#stickers-missing")).toBeVisible();
  const smile = page.getByRole("button", { name: "Add smile", exact: true });
  await smile.click();
  await page.getByRole("button", { name: "Export" }).click();
  let isSaved = false;
  page.on("download", () => (isSaved = true));
  await page.getByRole("button", { name: "Save image" }).click();
  await expect(page.locator("#saving-result")).toContainText("A sticker couldn’t be loaded. Check your connection, then export again.", { timeout: 20_000 });
  expect(isSaved).toBe(false);
  await page.context().unroute(/later-stickers/);
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await expect(smile.locator("path")).not.toHaveCount(0);
  await expect(page.locator("#stickers-missing")).toBeHidden();
  await expect.poll(() => count(page, [246, 176, 50])).toBeGreaterThan(200);
});

test("opened again while the later drawings can't be read, a sticker's words wait for it, and both come without a word from the browser", async ({ page }) => {
  test.slow(); // It asks again after 8 seconds, and the drawing may need two of these.
  await page.locator("#sticker-section > summary").click();
  await page.locator("#sticker-group").getByText("Words").click();
  await page.getByRole("button", { name: "Add wooden sign", exact: true }).click();
  await page.locator("#sticker-words").fill("Lake");
  await page.locator("#sticker-words").press("Enter");
  const wood = () => count(page, [201, 130, 70]);
  const white = () => count(page, [255, 255, 255]);
  await expect.poll(wood).toBeGreaterThan(200);
  await expect.poll(white).toBeGreaterThan(20);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.waitForTimeout(600); // A change is written half a second later.
  let failed = 0;
  await page.context().route(/later-stickers/, (route) => (failed++, route.abort()));
  await page.reload();
  await expect(page.locator("#sticker-summary")).toHaveText("Wooden sign", { timeout: 20_000 });
  await expect.poll(() => failed).toBeGreaterThan(0);
  await page.waitForTimeout(1000); // Its font is there by then.
  expect([await wood(), await white()]).toEqual([0, 0]);
  await page.context().unroute(/later-stickers/);
  const answers: string[] = []; // Tells whether the page didn't ask, or didn't get it.
  page.on("requestfinished", (request) => request.url().includes("later-stickers") && answers.push("came"));
  page.on("requestfailed", (request) => request.url().includes("later-stickers") && answers.push(`failed: ${request.failure()?.errorText}`));
  await expect.poll(wood, { timeout: 25_000 }).toBeGreaterThan(200).catch((error: Error) => {
    throw new Error(`After ${failed} failed ones: ${answers.join(", ") || "not asked again"}. ${error.message}`);
  });
  await expect.poll(white).toBeGreaterThan(20);
});

test("a sticker covers a caption under its photo or stands beside it, and both come back and are saved", async ({ page }) => {
  await captionUnderPhoto(page);
  await expect.poll(async () => (await captionInk(page))?.height).toBeGreaterThan(3);
  const caption = (await captionInk(page))!;
  await add(page, "Heart");
  await drag(page, await ring(page), caption);
  // The sticker is over it, and the caption doesn't go out of its way.
  expect(await captionInk(page)).toEqual(caption);
  expect(await colorOnScreen(page, caption)).toEqual(RED);
  await page.keyboard.press("Escape");
  await expect(page.locator("#text-ring")).toBeHidden();
  await page.mouse.click(caption.x, caption.y);
  await expect(page.locator("#sticker-controls")).toBeVisible(); // What is on top is picked.

  const start = await ring(page);
  await drag(page, start, { x: caption.x + caption.width / 2 + start.width / 2 + 12, y: caption.y });
  await page.keyboard.press("Escape");
  expect(await captionInk(page)).toEqual(caption);
  const beside = await whereIs(page, RED);
  expect(beside.x - beside.width / 2).toBeGreaterThan(caption.x + caption.width / 2);
  await kept(page);
  await page.reload();
  await expect.poll(() => captionInk(page)).toEqual(caption);
  await expect.poll(async () => (await whereIs(page, RED)).x).toBeCloseTo(beside.x, 0);
  // Presets change the photos and the paper, and leave both.
  await page.locator("#preset-strip").getByRole("radio", { name: "Snapshots", exact: true }).click();
  await expect.poll(async () => (await captionInk(page))?.y).not.toBeCloseTo(caption.y, 0);
  expect((await whereIs(page, RED)).x).toBeCloseTo(beside.x, 0);
  await page.locator("#undo").click();
  await expect.poll(() => captionInk(page)).toEqual(caption);
  await page.mouse.click(beside.x, beside.y);
  await drag(page, await ring(page), caption);
  const collage = await edge(page); // Before a note about the saved picture takes some of its room.
  expect(await colorInPicture(page, await savePicture(page), { x: (caption.x - collage.x) / collage.width, y: (caption.y - collage.y) / collage.height })).toEqual(RED);
});

test("a new sticker keeps off all captions, on the photos and under them", async ({ page }) => {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.locator("#text-section > summary").click();
  await page.locator("#caption-words").click();
  for (let i = 1; i <= 6; i++) {
    await page.keyboard.type(`Photo number ${i}`);
    await page.keyboard.press("Enter");
  }
  await page.getByText("Font, size and place of all captions").click();
  for (const place of ["On the photo", "Under the photo"]) {
    await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
    await page.getByRole("radio", { name: place, exact: true }).click();
    await add(page, "Heart");
    const { x, y, width, height } = await ring(page);
    const covered = await page.locator("#captions").evaluate((canvas: HTMLCanvasElement, sticker) => {
      const { left, top, width } = canvas.getBoundingClientRect();
      const scale = canvas.width / width;
      const pixels = (from: number, to: number, [across, down]: [number, number]) => canvas.getContext("2d")!.getImageData((from - left) * scale, (to - top) * scale, across * scale, down * scale).data.filter((_, i) => i % 4 === 3).filter((alpha) => alpha > 0).length;
      return { bySticker: pixels(sticker.x - sticker.width / 2, sticker.y - sticker.height / 2, [sticker.width, sticker.height]), all: pixels(left, top, [width, canvas.height / scale]) };
    }, { x, y, width, height });
    expect(covered.all, place).toBeGreaterThan(100);
    expect(covered.bySticker, place).toBe(0);
    await page.locator("#undo").click();
  }
});

test("of the panels for texts and stickers one is open, and each keeps its own choices", async ({ page }) => {
  await captionUnderPhoto(page);
  const [texts, stickers] = [page.locator("#text-section"), page.locator("#sticker-section")];
  await add(page, "Heart");
  await expect(texts).not.toHaveAttribute("open");
  await expect(stickers).toHaveAttribute("open");
  await page.locator("#sticker-colors").getByRole("radio", { name: "Blue", exact: true }).click();
  await texts.locator("> summary").click();
  await expect(stickers).not.toHaveAttribute("open");
  await expect(page.locator("#caption-look")).toHaveAttribute("open");
  await page.locator("#caption-font").getByRole("radio", { name: "Caveat" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Caption font");
  await page.locator("#undo").click();
  await expect(page.locator("#undo")).toHaveAttribute("title", /sticker/i);
  await expect(page.locator("#caption-font").getByRole("radio", { name: "Caveat" })).not.toBeChecked();
  await expect(page.locator("#caption-place").getByRole("radio", { name: "Under the photo" })).toBeChecked();
});

test("there is room for 100, and all of them go with the last photo", async ({ page }) => {
  await add(page, "Heart");
  const more = page.getByRole("button", { name: "Add star" });
  await more.evaluate((button: HTMLButtonElement) => {
    for (let i = 0; i < 105; i++) button.click();
  });
  await expect(page.locator("#sticker-summary")).toHaveText("100 stickers");
  await expect(more).toBeDisabled();
  await expect(page.locator("#stickers-full")).toBeVisible();
  await page.keyboard.press("Escape");
  await removeAllPhotos(page);
  await page.locator("#undo").click();
  await expect(page.locator("#sticker-summary")).toHaveText("100 stickers");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

  test("two taps add a sticker, a finger moves it, and its panel follows what is picked", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Stickers").tap();
    await page.getByRole("button", { name: "Add heart", exact: true }).tap();
    const start = await ring(page);
    await expect(page.locator("#text-toolbar")).toBeInViewport({ ratio: 1 });
    const above = { x: start.x, y: start.y - 50 };
    await swipe(page, start, above);
    const put = carried(start, above);
    expect((await ring(page)).y).toBeCloseTo(put.y, 0);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move sticker");
    await page.getByRole("button", { name: "Edit sticker" }).tap();
    await expect(page.locator("#sticker-colors").getByRole("radio", { name: "Red" })).toBeInViewport();
    await letGo(page);
    await page.locator("#panel-choice").getByText("Text").tap();
    await expect(page.locator("#add-text")).toBeVisible();
    await page.touchscreen.tap(put.x, put.y);
    await expect(page.locator("#sticker-controls")).toBeVisible();
    await expect(page.locator("#panel-choice [data-checked]")).toHaveText("Stickers");
    await page.locator("#panel-choice").getByText("Settings").tap();
    await expect(page.locator("#sticker-section")).toBeHidden();
    await expect(page.locator("#layout")).toBeVisible();
  });

  test("a pull that starts on a sticker that isn't picked moves it, in sight and zoomed in, and two fingers move the collage", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Stickers").tap();
    await page.getByRole("button", { name: "Add heart", exact: true }).tap();
    const heart = await ring(page);
    await page.getByRole("button", { name: "Add star", exact: true }).tap();
    const star = await ring(page);
    const collage = await edge(page);
    for (const factor of [1, 1.25]) {
      if (factor > 1) await page.locator("[data-zoom=in]").evaluate((button: HTMLElement) => button.click());
      const before = await edge(page);
      expect(before.width).toBeCloseTo(collage.width * factor, 0);
      const inWindow = (at: { x: number; y: number }) => ({ x: before.x + (at.x - collage.x) * factor, y: before.y + (at.y - collage.y) * factor });
      const [from, pickedBefore] = [inWindow(heart), inWindow(star)];
      const to = { x: from.x + 20, y: from.y + 33 };
      await swipe(page, from, to);
      const [after, put] = [await ring(page), carried(from, to)];
      expect(after.x).toBeCloseTo(put.x, 0);
      expect(after.y).toBeCloseTo(put.y, 0);
      expect(await edge(page)).toEqual(before);
      await page.locator("#undo").tap();
      await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add sticker");
      const back = await ring(page);
      expect(back.x).toBeCloseTo(from.x, 0);
      expect(back.y).toBeCloseTo(from.y, 0);
      await page.touchscreen.tap(pickedBefore.x, pickedBefore.y);
    }

    const before = await edge(page);
    const picked = await ring(page);
    const from = { x: before.x + (heart.x - collage.x) * 1.25, y: before.y + (heart.y - collage.y) * 1.25 };
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...points: { x: number; y: number }[]) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((point, id) => ({ ...point, id })) });
    const [first, second] = [{ x: from.x + 12, y: from.y }, { x: from.x + 90, y: from.y + 40 }];
    await touch("touchStart", from);
    await touch("touchMove", first);
    await expect(page.locator("#text-toolbar")).toBeHidden(); // It is being moved.
    await touch("touchStart", first, second);
    await touch("touchMove", { ...first, y: first.y + 30 }, { ...second, y: second.y + 30 });
    await touch("touchEnd");
    const moved = await edge(page);
    expect(moved.y).toBeCloseTo(before.y + 30, 0);
    expect(moved.width).toBeCloseTo(before.width, 0);
    expect((await ring(page)).x).toBeCloseTo(picked.x, 0); // The star is still the picked one.
    expect((await ring(page)).y).toBeCloseTo(picked.y + 30, 0);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add sticker");
  });

  test("a pull inside a large drawn heart is for the photo below, and one on its line moves it", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Stickers").tap();
    await page.getByRole("button", { name: "Add drawn heart", exact: true }).tap();
    await expect.poll(() => count(page, RED)).toBeGreaterThan(50); // Its drawing comes from a file.
    const small = await ring(page);
    const beside = { x: small.x + 20, y: small.y + 9 };
    await swipe(page, small, beside); // All of a small one is for the finger.
    expect((await ring(page)).x).toBeCloseTo(carried(small, beside).x, 0);
    await focusSize(page);
    while ((await ring(page)).width < 190) for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    const heart = await ring(page);
    const before = await edge(page);
    const steps = (await page.locator("#undo").getAttribute("title"))!;
    await swipe(page, heart, { x: heart.x + 30, y: heart.y });
    expect((await edge(page)).x).toBeCloseTo(before.x + 30, 0);
    await expect(page.locator("#undo")).toHaveAttribute("title", steps);
    const now = await ring(page);
    expect(now.x).toBeCloseTo(heart.x + 30, 0); // Along with the collage.

    const line = { x: now.x - now.width / 2 + 8, y: now.y - now.height * 0.15 };
    await swipe(page, line, { x: line.x + 5, y: line.y + 31 });
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move sticker");
    const moved = await ring(page);
    expect(moved.y).toBeGreaterThan(now.y + 5); // It catches at the edge.
    expect((await edge(page)).x).toBeCloseTo(before.x + 30, 0);
    await letGo(page);
    await page.touchscreen.tap(moved.x, moved.y + 20); // A tap in its empty middle, too.
    await expect(page.locator("#photo-toolbar")).toBeVisible();
    await expect(page.locator("#text-toolbar")).toBeHidden();
    await page.locator("#photo-toolbar [data-photo=done]").tap();
    await page.touchscreen.tap(moved.x - moved.width / 2 + 8, moved.y - moved.height * 0.15);
    await expect(page.locator("#text-toolbar")).toHaveAttribute("aria-label", "Selected sticker");
  });

  test("what counts as the sticker is turned and mirrored along with it", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Stickers").tap();
    await page.locator("#sticker-group").getByText("Words").tap();
    await page.getByRole("button", { name: "Add curved arrow", exact: true }).tap();
    await focusSize(page);
    while ((await ring(page)).width < 190) for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    const { x, y, width, height } = await ring(page);
    await letGo(page);
    /** Which corners of its box are for the sticker. At the lower right there is only the tip of the arrow. */
    const corners = async () => {
      const taken = [];
      for (const [across, down] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        await page.touchscreen.tap(x + across * width * 0.43, y + down * height * 0.43);
        await nextFrame(page);
        taken.push(await page.locator("#text-toolbar").isVisible());
        await page.keyboard.press("Escape");
        await expect(page.locator("#text-toolbar")).toBeHidden();
      }
      return taken;
    };
    expect((await corners()).slice(0, 2)).toEqual([true, false]);
    const change = async (change: () => Promise<void>) => {
      await page.locator("#sticker-list button").first().tap();
      await change();
      await letGo(page);
    };
    await change(() => page.getByRole("button", { name: "Mirror" }).tap());
    expect((await corners()).slice(0, 2)).toEqual([false, true]);
    await change(() => page.getByRole("slider", { name: "Sticker angle" }).press("End"));
    expect((await corners()).slice(2)).toEqual([true, false]);
  });

  test("above the keyboard there is only the collage and the field for the words", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Stickers").tap();
    await page.locator("#sticker-group").getByText("Words").tap();
    await page.getByRole("button", { name: "Add speech bubble" }).tap();
    const start = await ring(page);
    await page.touchscreen.tap(start.x, start.y);
    await expect(page.locator("#sticker-words")).toBeFocused();
    await openKeyboard(page, 300);
    await expect(page.locator("#stop-writing")).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#sticker-drawings")).toBeHidden();
    await page.keyboard.type("Best day");
    await pressWithFinger(page, page.locator("#stop-writing"));
    await expect(page.locator("#stop-writing")).toBeHidden();
    await expect(page.locator("#sticker-words")).toHaveValue("Best day");
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add words");
  });

  test("the names of the groups are beside each other on the narrowest phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.locator("#panel-choice").getByText("Stickers").tap();
    const tops = await page.locator("#sticker-group ui-segmented-control-item").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
    await page.locator("#sticker-group").getByText("Words").click();
    await expect(page.locator("#sticker-group ui-segmented-control-item").last()).toBeInViewport({ ratio: 1 });
    expect(await page.locator("aside").evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBe(0);
  });
});

/** The first photo gets one, and its strip of paper. */
async function captionUnderPhoto(page: Page): Promise<void> {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.locator("#text-section > summary").click();
  await page.locator("#caption-words").fill("Mia");
  await page.keyboard.press("Tab");
  await page.getByText("Font, size and place of all captions").click();
  await page.getByRole("radio", { name: "Under the photo" }).click();
}

/** Its bytes, as text. */
async function savePicture(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  await page.keyboard.press("Escape");
  return (await readFile(await download.path())).toString("base64");
}

const colorOnScreen = async (page: Page, { x, y }: { x: number; y: number }) =>
  colorInPicture(page, (await page.screenshot()).toString("base64"), { x: x / page.viewportSize()!.width, y: y / page.viewportSize()!.height });

/** At this part of the width and height. */
function colorInPicture(page: Page, picture: string, at: { x: number; y: number }): Promise<number[]> {
  return page.evaluate(async ([picture, { x, y }]) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return [...context.getImageData(Math.round(x * bitmap.width), Math.round(y * bitmap.height), 1, 1).data].slice(0, 3);
  }, [picture, at] as const);
}

async function add(page: Page, name: string): Promise<void> {
  const section = page.locator("#sticker-section");
  if ((await section.getAttribute("open")) === null) await section.locator("summary").click();
  const button = page.getByRole("button", { name: `Add ${name.toLowerCase()}`, exact: true });
  if (!(await button.isVisible())) await page.locator("#sticker-group").getByText(name === "Heart" || name === "Star" ? "Hearts" : "Words").click();
  await button.click();
  await expect(page.locator("#text-ring")).toBeVisible();
}

/** From the list in the panel. */
async function pickFirst(page: Page): Promise<void> {
  const section = page.locator("#sticker-section");
  if (await page.locator("#text-ring").isVisible()) return;
  if ((await section.getAttribute("open")) === null) await section.locator("summary").click();
  await page.locator("#sticker-list button").first().click();
  await expect(page.locator("#text-ring")).toBeVisible();
}

/** Pixels with nearly this color on the layer of texts and stickers, or on another canvas. */
async function count(page: Page, color: readonly number[], canvas = "#texts"): Promise<number> {
  await nextFrame(page);
  return page.locator(canvas).first().evaluate((element, color) => {
    const { width, height } = element as HTMLCanvasElement;
    const { data } = (element as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, width, height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255 && color.every((channel, c) => Math.abs(data[i + c]! - channel) < 3)) count++;
    return count;
  }, color);
}

/** The box around all pixels with nearly this color, in CSS pixels of the window. */
async function whereIs(page: Page, color: readonly number[]) {
  await nextFrame(page);
  return page.locator("#texts").evaluate((element: HTMLCanvasElement, color) => {
    const { width, height } = element;
    const { data } = element.getContext("2d")!.getImageData(0, 0, width, height);
    let [left, right, top, bottom] = [width, 0, height, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 255 || !color.every((channel, c) => Math.abs(data[i + c]! - channel) < 3)) continue;
      const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)];
      [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
    }
    const box = element.getBoundingClientRect();
    return { x: box.x + (left + right) / 2, y: box.y + (top + bottom) / 2, width: right - left };
  }, color);
}
