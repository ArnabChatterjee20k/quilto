import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { holdFaceFinder } from "./face-finder.ts";
import { generatePhotos, taken } from "./generated-photos.ts";
import { nextFrame, ring } from "./picked-frame.ts";
import { colors, pagesOf, spread, start } from "./spread-pages.ts";
import { kept } from "./kept.ts";

const labelsOf = (page: Page) => pagesOf(page).evaluateAll((pages) => pages.map(({ ariaLabel }) => ariaLabel!.replace(/^Page \d+ of \d+, /, "")));
const openPage = (page: Page) => page.locator("#page-strip [aria-current=page] span");

const middleOf = async (target: Locator) => {
  const { x, y, width, height } = (await target.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
};

test("photos are spread over pages by date at once, and Undo has them on one page again", async ({ page }) => {
  await start(page, [3, 2, 4]);
  await expect(page.locator("#page-strip")).toBeHidden();
  await spread(page, 3);
  expect(await labelsOf(page)).toEqual(["3 photos", "2 photos", "4 photos"]);
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 3, 3 of 9 photos");
  await pagesOf(page).nth(2).click();
  await expect(page.locator("#photo-count")).toHaveText("Page 3 of 3, 4 of 9 photos");
  for (let i = 0; i < 3; i++) await expect(pagesOf(page).nth(i).locator("img")).toBeVisible();
  for (let i = 0; i < 2; i++) await page.locator("#undo").click(); // The third page, and the switch.
  await expect(page.locator("#page-strip")).toBeHidden();
  await expect(page.locator("#photo-count")).toHaveText("9 photos");
  for (let i = 0; i < 2; i++) await page.locator("#redo").click();
  expect(await labelsOf(page)).toEqual(["3 photos", "2 photos", "4 photos"]);
});

test("pages change their order with the mouse, a finger and keys", async ({ page, context, browserName }) => {
  await start(page, [1, 2, 3, 4]);
  await spread(page, 4);
  const [first, third] = [await middleOf(pagesOf(page).nth(0)), await middleOf(pagesOf(page).nth(2))];
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x + 20, first.y);
  await page.mouse.move(third.x, third.y, { steps: 5 });
  await page.mouse.up();
  expect(await labelsOf(page)).toEqual(["2 photos", "3 photos", "1 photo", "4 photos"]);
  await expect(openPage(page)).toHaveText("3"); // The same one is still open.
  await pagesOf(page).nth(2).focus();
  await page.keyboard.press("Shift+ArrowLeft");
  expect(await labelsOf(page)).toEqual(["2 photos", "1 photo", "3 photos", "4 photos"]);
  await expect(pagesOf(page).nth(1)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(openPage(page)).toHaveText("3");
  await page.locator("#undo").click();
  await page.locator("#undo").click();
  expect(await labelsOf(page)).toEqual(["1 photo", "2 photos", "3 photos", "4 photos"]);
  if (browserName !== "chromium") return;
  const touches = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: readonly { x: number; y: number }[]) => touches.send("Input.dispatchTouchEvent", { type, touchPoints: [...points] });
  await touch("touchStart", [first]);
  await expect(page.locator("#page-strip [data-carried]")).toHaveCount(1);
  for (const part of [0.3, 0.7, 1]) await touch("touchMove", [{ x: first.x + (third.x - first.x) * part, y: first.y }]);
  await touch("touchEnd", []);
  expect(await labelsOf(page)).toEqual(["2 photos", "3 photos", "1 photo", "4 photos"]);
});

test("Page Up and Page Down go through the pages, and stop at the first and the last", async ({ page }) => {
  await start(page, [3, 2, 4]);
  await spread(page, 3);
  await page.locator("#collage").focus();
  await page.keyboard.press("PageUp");
  await expect(openPage(page)).toHaveText("1");
  await page.keyboard.press("PageDown");
  await expect(openPage(page)).toHaveText("2");
  await expect(page.locator("#status")).toHaveText("Page 2 of 3, 2 photos");
  for (let i = 0; i < 2; i++) await page.keyboard.press("PageDown");
  await expect(openPage(page)).toHaveText("3");
  await expect(page.locator("#collage")).toBeFocused();
  await page.locator("#fewer-pages").focus();
  await page.keyboard.press("PageUp"); // It scrolls the settings.
  await expect(openPage(page)).toHaveText("3");
});

test("a picked photo moves to another page, and Undo brings it back", async ({ page }) => {
  await start(page, [3, 2]);
  await spread(page, 2);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await page.locator("#move-to-page").click();
  await pagesOf(page).nth(1).click();
  expect(await labelsOf(page)).toEqual(["2 photos", "3 photos"]);
  await expect(openPage(page)).toHaveText("1");
  await expect(page.locator("#photo-toolbar")).toBeHidden();
  await page.locator("#undo").click();
  expect(await labelsOf(page)).toEqual(["3 photos", "2 photos"]);
});

test("on a phone 320 px wide, a finger reaches every page while one is chosen for a photo", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chromium can be given a finger that scrolls.");
  await start(page, [2, 1, 1, 1, 1, 1, 1, 1], { width: 320, height: 640 });
  await spread(page, 8);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.locator('[data-photo="more"]').click();
  await page.locator("#move-to-page").click();
  await expect(page.locator("#more-for-photo")).toBeHidden();
  const client = await context.newCDPSession(page);
  const list = (await page.locator("#page-strip").boundingBox())!;
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) => client.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y: list.y + list.height / 2 }] });
  const scroll = async (by: number) => {
    const from = list.x + list.width / 2;
    await touch("touchStart", from);
    for (let i = 1; i <= 5; i++) await touch("touchMove", from + (by * i) / 5);
    await touch("touchEnd");
  };
  /** Whether a tap in its middle would reach it. */
  const isReached = (index: number) => pagesOf(page).nth(index).evaluate((button) => {
    const { left, top, width, height } = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  const reached = new Set<number>();
  for (let step = 0; step < 12 && reached.size < 8; step++) {
    for (let i = 0; i < 8; i++) if (await isReached(i)) reached.add(i);
    await scroll(-60);
  }
  expect([...reached].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  const last = await middleOf(pagesOf(page).nth(7));
  await page.mouse.click(last.x, last.y);
  expect(await labelsOf(page)).toEqual(["1 photo", ...Array.from({ length: 6 }, () => "1 photo"), "2 photos"]);
});

test("a new page is empty, doesn't keep the others from being exported, and takes the next photos", async ({ page }) => {
  await page.addInitScript(() => delete window.showDirectoryPicker); // Nobody can answer it here.
  await start(page, [3, 2]);
  await spread(page, 2);
  await page.locator("#add-page").click();
  await expect(openPage(page)).toHaveText("2");
  await expect(page.locator("#empty")).toBeHidden();
  await expect(page.locator("#fill-page").getByRole("button", { name: "Add photos" })).toBeVisible();
  await page.locator("#export").click();
  await expect(page.locator("#export-pages-note")).toContainText("Page 2 has no photos and is left out.");
  await expect(page.locator("#export-scale [value=full-quality]")).toContainText("or larger");
  const save = page.locator("#save-picture");
  await expect(save).toBeEnabled();
  await page.getByRole("radio", { name: "This page", exact: true }).click();
  await expect(page.locator("#export-pages-note")).toHaveText("Page 2 is open and has no photos, so there is nothing to save.");
  await expect(save).toBeDisabled();
  await page.getByRole("radio", { name: "All 3 pages" }).click();
  await page.getByRole("radio", { name: "Video", exact: true }).click();
  await expect(page.locator("#video-note")).toHaveText("Page 2 is open and has no photos, so there is nothing to save.");
  await expect(save).toBeDisabled();
  await page.getByRole("radio", { name: "Picture", exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), save.click()]);
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  await expect(page.locator("#saving-result-text")).toContainText("Your 2 pictures are now in Downloads");
  const [photo] = await generatePhotos(page, [{ name: "new.jpg", width: 300, height: 200, color: "#446688" }]);
  await page.setInputFiles("#choose-photos", [photo!]);
  await expect(page.locator("#fill-page")).toBeHidden();
  expect(await labelsOf(page)).toEqual(["3 photos", "1 photo", "2 photos"]);
});

for (const width of [320, 390]) test(`an empty page takes its part of the photos in one tap at ${width} px, and Undo has it empty again`, async ({ page }) => {
  await start(page, [3, 2, 4], { width, height: 700 });
  await spread(page, 3);
  await pagesOf(page).nth(2).click();
  await page.locator("#add-page").click();
  const fill = page.getByRole("button", { name: "Spread photos over all 4 pages" });
  const [button, stage] = [(await fill.boundingBox())!, (await page.locator("#collage").boundingBox())!];
  expect(button.y + button.height).toBeLessThanOrEqual(stage.y + stage.height);
  await fill.click();
  await expect(openPage(page)).toHaveText("4");
  await expect(page.locator("#fill-page")).toBeHidden();
  const counts = (await labelsOf(page)).map((label) => Number.parseInt(label, 10));
  expect(counts).toHaveLength(4);
  for (const count of counts) expect(count).toBeGreaterThan(0); // And not "no photos yet".
  expect(counts.reduce((sum, count) => sum + count)).toBe(9);
  await page.locator("#undo").click();
  expect(await labelsOf(page)).toEqual(["3 photos", "2 photos", "4 photos", "no photos yet"]);
  await expect(fill).toBeVisible();
});

test("the next visit has all pages, and the list shows how many there are", async ({ page }) => {
  await start(page, [3, 2, 4]);
  await spread(page, 3);
  await pagesOf(page).nth(1).click();
  await expect(page.locator("#keeping")).toContainText("Kept");
  await page.waitForTimeout(1500); // Which page is open is written a moment later.
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 3, 2 of 9 photos");
  expect(await labelsOf(page)).toEqual(["3 photos", "2 photos", "4 photos"]);
  for (let i = 0; i < 3; i++) await expect(pagesOf(page).nth(i).locator("img")).toBeVisible();
  await page.locator("#new-collage").click();
  await expect(page.locator("#kept-collages li .note").first()).toContainText("9 photos, 3 pages");
});

test("a saved picture has the number of its page in its name", async ({ page }) => {
  await start(page, [3, 2]);
  await spread(page, 2);
  await pagesOf(page).nth(1).click();
  await page.locator("#show-all-photos").click();
  await expect(page.locator("#page-strip")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator("#page-strip")).toBeVisible();
  await page.locator("#export").click();
  await page.getByRole("radio", { name: "This page", exact: true }).click();
  await expect(page.locator("#save-picture")).toHaveText("Save page 2");
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
  expect(download.suggestedFilename()).toMatch(/^2 Quilto .+\.png$/);
  await expect(page.locator("#saving-result-text")).toContainText("The picture of page 2 of 2 is now in Downloads");
});

test("only another open page is no change: the collage file still has it all, and Make again takes the page that was saved", async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    delete window.showSaveFilePicker; // Nobody can answer it here.
    navigator.canShare = () => true;
  });
  await start(page, [3, 2]);
  await spread(page, 2);
  const keeping = page.locator("#keeping");
  const isKept = async (text: string) => {
    await page.waitForTimeout(700); // A change is written half a second later.
    await expect(keeping).toHaveText(text, { timeout: 20_000 });
  };
  await isKept("Kept on this device");
  await page.locator("#export").click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save as a file…" }).click()]);
  const path = `${await file.path()}.quilto`;
  await file.saveAs(path);
  await isKept("Kept on this device");
  await pagesOf(page).nth(1).click();
  await isKept("Kept on this device");
  await page.reload();
  await expect(pagesOf(page).nth(1)).toHaveAttribute("aria-current", "page"); // It is remembered.
  await isKept("Kept on this device");
  await page.locator("#export").click();
  await expect(page.locator("#collage-file-is-earlier")).toBeHidden();

  await page.getByRole("radio", { name: "This page", exact: true }).click();
  const [picture] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
  await expect(page.locator("#saving-result-text")).toContainText("The picture of page 2 of 2 is now in Downloads");
  await pagesOf(page).nth(0).click();
  await expect(page.locator("#saving-result-text")).toContainText("The picture of page 2 of 2 is now in Downloads");
  await page.locator("#page-strip li button").nth(0).focus();
  await page.evaluate(() => document.querySelector<HTMLDetailsElement>("#background-section, #text-section")!.open = true);
  await page.locator("#add-title").click();
  await page.keyboard.type("Lake");
  await page.keyboard.press("Escape");
  await expect(page.locator("#saving-result-text")).toHaveText("Saved, but your collage has changed since");
  await isKept("Kept on this device, not in your file");
  const [again] = await Promise.all([page.waitForEvent("download"), page.locator("#remake-picture").click()]);
  await expect(pagesOf(page).nth(1)).toHaveAttribute("aria-current", "page");
  expect(again.suggestedFilename()).toBe(picture.suggestedFilename());
});

test("Make again finds the page that was saved after it was moved, and isn't there once it is gone", async ({ page }) => {
  test.setTimeout(150_000);
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    // The message would go by itself after so long, which a busy computer needs for the steps below.
    const { setTimeout } = window;
    window.setTimeout = ((act: TimerHandler, ms?: number, ...rest: unknown[]) => (ms === 12_000 ? 0 : setTimeout(act, ms, ...rest))) as typeof window.setTimeout;
  });
  await start(page, [2, 3, 4]);
  await spread(page, 3);
  await pagesOf(page).nth(2).click();
  await page.locator("#export").click();
  await page.getByRole("radio", { name: "This page", exact: true }).click();
  await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
  const [news, again] = [page.locator("#saving-result-text"), page.locator("#remake-picture")];
  await expect(news).toContainText("The picture of page 3 of 3 is now in Downloads");
  await pagesOf(page).nth(2).focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press("Shift+ArrowLeft");
  expect(await labelsOf(page)).toEqual(["4 photos", "2 photos", "3 photos"]);
  await expect(news).toHaveText("Saved, but your collage has changed since");
  await pagesOf(page).nth(2).click();
  const [download] = await Promise.all([page.waitForEvent("download"), again.click()]);
  expect(download.suggestedFilename()).toMatch(/^1 /);
  await expect(news).toContainText("The picture of page 1 of 3 is now in Downloads");
  await expect(pagesOf(page).nth(0)).toHaveAttribute("aria-current", "page");
  await page.locator("#remove-page").click();
  await expect(pagesOf(page)).toHaveCount(2);
  await expect(news).toHaveText("Saved, but your collage has changed since");
  await expect(again).toBeHidden(); // The page beside it has its photos now, and is another one.
  await expect(news).toBeVisible();
  await page.locator("#undo").click();
  await expect(pagesOf(page)).toHaveCount(3);
  await expect(again).toBeVisible();
});

test("a video shows the page that was open when it was saved, and says so, also when another one is opened meanwhile", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, [3, 2]);
  await page.locator("#size-section > summary").click();
  await page.getByRole("radio", { name: "Your own" }).click();
  for (const [name, side] of [["Width", "2000"], ["Height", "500"]] as const) { // Few pixels, so that software makes it soon.
    await page.getByRole("textbox", { name }).fill(side);
    await page.keyboard.press("Enter");
  }
  await page.locator("#size-section > summary").click();
  await spread(page, 2);
  await pagesOf(page).nth(1).click();
  await page.locator("#export").click();
  await page.getByRole("radio", { name: "This page", exact: true }).click();
  const [picture] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
  await page.locator("#export").click();
  await page.locator("#export-kind").getByRole("radio", { name: "Video" }).click();
  await expect(page.locator("#save-picture")).toHaveText("Save video of page 2");
  await page.locator("#video-look").getByRole("radio", { name: "Dealt out" }).click();
  await page.locator("#video-length").getByRole("radio", { name: "5 seconds" }).click();
  const saved = page.waitForEvent("download", { timeout: 180_000 });
  await page.locator("#save-picture").click();
  await expect(page.locator("#saving")).toContainText("Making your video");
  await pagesOf(page).nth(0).click();
  await expect(pagesOf(page).nth(0)).toHaveAttribute("aria-current", "page");
  const video = await saved;
  expect(video.suggestedFilename()).toMatch(/^2 Quilto .+\.mp4$/);
  await expect(page.locator("#saving-result-text")).toContainText("The video of page 2 of 2 is now in Downloads");
  const [still, moving] = await Promise.all([picture, video].map(async (download) => (await readFile(await download.path())).toString("base64")));
  const difference = await page.evaluate(async ([still, moving]) => {
    const image = Object.assign(new Image(), { src: `data:image/png;base64,${still}` });
    const video = Object.assign(document.createElement("video"), { src: `data:video/mp4;base64,${moving}`, muted: true });
    await Promise.all([image.decode(), new Promise((resolve) => (video.onloadeddata = resolve))]);
    await new Promise((resolve) => {
      video.requestVideoFrameCallback(() => resolve(undefined));
      video.currentTime = 4.5;
    });
    const [one, other] = [image, video].map((source) => {
      const context = new OffscreenCanvas(80, 20).getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(source, 0, 0, 80, 20);
      return context.getImageData(0, 0, 80, 20).data;
    });
    return one!.reduce((sum, value, i) => sum + Math.abs(value - other![i]!), 0) / one!.length;
  }, [still, moving] as [string, string]);
  expect(difference).toBeLessThan(4);
});

test("one background goes on across all pages, and their files meet in it", async ({ page }) => {
  test.setTimeout(240_000);
  await start(page, [2, 2, 2]);
  await page.locator("#background-tab").evaluate((tabs) => (tabs.closest("details")!.open = true));
  await page.locator("#background-tab").getByRole("radio", { name: "Gradient", exact: true }).click();
  await page.locator("aside label", { has: page.getByRole("radio", { name: "Tangerine", exact: true }) }).first().click();
  const across = page.getByRole("checkbox", { name: "One background across all pages" });
  await expect(across).toBeHidden(); // There is one page.
  await spread(page, 3);
  await page.locator("#background-tab").evaluate((tabs) => (tabs.closest("details")!.open = true));
  await expect(across).not.toBeChecked();
  // Without a graphics card, a surface takes long.
  const save = async (at: number) => {
    await pagesOf(page).nth(at).click();
    await page.locator("#export").click();
    await page.getByRole("radio", { name: "PNG" }).click();
    await page.getByRole("radio", { name: "This page", exact: true }).click();
    const [file] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.locator("#save-picture").click()]);
    return (await readFile(await file.path())).toString("base64");
  };
  /** How far the last column of one is from the first of the other, and the first columns of both. */
  const compare = (files: readonly string[]) => page.evaluate(async (files) => {
    const [one, other] = await Promise.all(files.map(async (file) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob());
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      context.drawImage(image, 0, 0);
      return (x: number) => context.getImageData((x + image.width) % image.width, 0, 1, image.height).data;
    })) as [(x: number) => Uint8ClampedArray, (x: number) => Uint8ClampedArray];
    const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / a.length;
    return { atCut: apart(one(-1), other(0)), atStart: apart(one(0), other(0)) };
  }, files);
  const alone = await compare([await save(0), await save(1)]);
  expect(alone.atStart).toBeLessThan(1);
  expect(alone.atCut).toBeGreaterThan(5);
  await across.click();
  await expect(across).toBeChecked();
  const joined = await compare([await save(0), await save(1)]);
  expect(joined.atCut).toBeLessThan(1);
  expect(joined.atStart).toBeGreaterThan(5);
  await page.locator("#undo").click();
  await expect(across).not.toBeChecked();
  await page.locator("#redo").click();
  // A surface goes on too, and still does when a page goes away.
  await page.locator("#background-tab").getByRole("radio", { name: "Surface", exact: true }).click();
  await page.locator("#background-choices label").first().click();
  const onSurface = await compare([await save(1), await save(2)]);
  expect(onSurface.atCut).toBeLessThan(onSurface.atStart * 0.6);
  await page.locator("#remove-page").click();
  await expect(pagesOf(page)).toHaveCount(2);
  await page.locator("#background-tab").evaluate((tabs) => (tabs.closest("details")!.open = true));
  await expect(across).toBeChecked();
  const afterwards = await compare([await save(0), await save(1)]);
  expect(afterwards.atCut).toBeLessThan(afterwards.atStart * 0.6);
});

test("a preset shows in the small pictures of all pages, and then nothing is drawn any more", async ({ page }) => {
  await start(page, [2, 2, 2, 2]);
  await spread(page, 4);
  const sources = () => pagesOf(page).locator("img").evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src));
  await expect.poll(async () => (await sources()).filter((source) => source !== "").length, { timeout: 30_000 }).toBe(4);
  const before = await sources();
  await page.locator("#preset-strip").getByRole("radio", { name: "Darkroom", exact: true }).click();
  await expect.poll(async () => (await sources()).filter((source, i) => source === before[i]).length, { timeout: 30_000 }).toBe(0);
  await page.waitForTimeout(3000); // Faces can still be found.
  const after = await sources();
  await page.waitForTimeout(3000);
  expect(await sources()).toEqual(after);
});

for (const [width, height] of [[390, 844], [320, 640], [1280, 800]] as const)
  test(`with 48 photos at ${width} px, a line offers pages and covers nothing`, async ({ page }) => {
    await start(page, [12, 12, 12, 12], { width, height });
    const [note, collage] = [page.locator("#pages-note"), page.locator("#collage")];
    await expect(note).toContainText("48 photos are small");
    await expect(page.locator("#status")).toHaveText("Added 48 photos. 48 photos are small on one page. You can spread them over 5 pages");
    const [line, area] = [(await note.boundingBox())!, (await collage.boundingBox())!];
    expect(area.y + area.height).toBeLessThanOrEqual(line.y + 1);
    for (const id of ["pages-note-text", "spread-many", "dismiss-pages-note"]) {
      const { x, width: wide, y, height: high } = (await page.locator(`#${id}`).boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + wide).toBeLessThanOrEqual(width);
      expect(y).toBeGreaterThanOrEqual(line.y);
      expect(y + high).toBeLessThanOrEqual(line.y + line.height);
    }
    await page.locator("#show-all-photos").click();
    await expect(note).toBeHidden(); // It would go once a photo is large, and everything would jump.
    await page.keyboard.press("Escape");
    await expect(note).toBeVisible();
    await page.locator("#dismiss-pages-note").click();
    await expect(note).toBeHidden();
    await expect.poll(async () => (await collage.boundingBox())!.height).toBeGreaterThan(area.height + 40); // In the next frame.
  });

test("the small things of a preset go from a closed page with the surface they lay on, and stay while it does", async ({ page }) => {
  test.slow();
  await start(page, [2, 2]);
  await spread(page, 2);
  const preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
  const things = page.locator("#sticker-summary");
  await preset("Wooden desk").click();
  await expect(things).toHaveText("2 stickers");
  await pagesOf(page).nth(1).click();
  await expect(things).toHaveText("None");
  await preset("Wooden desk").click();
  await pagesOf(page).nth(0).click();
  await expect(things).toHaveText("2 stickers");
  await pagesOf(page).nth(1).click();
  await preset("Gallery").click();
  await expect(things).toHaveText("None");
  await pagesOf(page).nth(0).click();
  await expect(things).toHaveText("None"); // No pencil on plain white.
  await page.locator("#undo").click();
  await expect(things).toHaveText("2 stickers"); // Undo opens the page that the preset was for.
  await pagesOf(page).nth(0).click();
  await expect(things).toHaveText("2 stickers");
  // The same when only the background changes. What was moved is the person's own.
  await page.locator("#sticker-section > summary").click();
  await page.locator("#sticker-list button").first().click();
  await page.locator("#collage").focus();
  await page.keyboard.press("ArrowRight");
  await page.locator("details:has(> summary #background-summary) > summary").click();
  await page.getByRole("radio", { name: "Gradient", exact: true }).click();
  await page.locator("#background-choices label").first().click();
  await expect(things).toHaveText("Pencil");
  await pagesOf(page).nth(1).click();
  await expect(things).toHaveText("None");
});

test("a page that is carried to the edge of the strip scrolls it, so one drag goes from the first place to the last", async ({ page }) => {
  await start(page, [2, 1, 1, 1, 1, 1, 1, 1], { width: 390, height: 844 });
  await spread(page, 8);
  const [first, list] = [await middleOf(pagesOf(page).nth(0)), (await page.locator("#page-strip").boundingBox())!];
  const scrolled = () => page.locator("#page-strip").evaluate((element) => element.scrollLeft);
  const most = await page.locator("#page-strip").evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(most).toBeGreaterThan(50);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(list.x + list.width - 8, first.y, { steps: 5 });
  await expect.poll(scrolled).toBeGreaterThan(most - 2);
  await page.mouse.move(list.x + list.width - 6, first.y);
  await page.mouse.up();
  expect((await labelsOf(page)).at(-1)).toBe("2 photos");
});

test("faces that are found later move nothing on a page that isn't open any more", async ({ page }) => {
  test.slow();
  const bringFaceFinder = await holdFaceFinder(page);
  await page.goto("/");
  const drawn = await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color, topColor: colors[(i + 2) % 6]!, face: [0.5, 0.75, 0.3] as const })));
  await page.setInputFiles("#choose-photos", [0, 1].flatMap((day) => drawn.map((photo, i) => taken({ ...photo, name: `${day}-${i}.jpg` }, `2026:07:1${day} 1${i}:00:00`))));
  await expect(page.locator("#export")).toBeEnabled();
  await spread(page, 2);
  await page.locator("#preset-strip").getByRole("radio", { name: "Spotlight", exact: true }).click();
  await pagesOf(page).nth(1).click();
  const firstPage = async () => {
    await kept(page);
    return page.evaluate(() => new Promise<string>((resolve, reject) => {
      const opening = indexedDB.open("quilto");
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const asked = opening.result.transaction("collages").objectStore("collages").getAll();
        asked.onsuccess = async () => {
          opening.result.close();
          const { data } = asked.result[0] as { data: Blob | Uint8Array<ArrayBuffer> }; // The latter in WebKit.
          const { choices, photoNames } = JSON.parse(await new Response(data).text()) as { choices: { pages: { before: unknown[] } }; photoNames: string[] };
          resolve(JSON.stringify([choices.pages.before, photoNames]));
        };
      };
    }));
  };
  const before = await firstPage();
  expect(before).toContain("0-0.jpg");
  bringFaceFinder();
  await page.waitForTimeout(8000);
  expect(await firstPage()).toBe(before);
});

test("what is wrong with added photos is said first, and only then a line offers pages", async ({ page }) => {
  await page.goto("/");
  const drawn = await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: 120, height: 80, color })));
  await page.setInputFiles("#choose-photos", [...Array.from({ length: 48 }, (_, i) => ({ ...drawn[i % 6]!, name: `${i}.jpg` })), { name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no") }]);
  await expect(page.locator("#skipped")).toBeVisible();
  await expect(page.locator("#export")).toBeEnabled();
  await expect(page.locator("#pages-note")).toBeHidden();
  const before = await page.locator("#collage").boundingBox();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.locator("#skipped")).toBeHidden();
  await expect(page.locator("#pages-note")).toBeVisible();
  expect(await page.locator("#collage").boundingBox()).toEqual(before); // Nothing moves for it.
  // Whoever is on its button when it goes away is on the collage then.
  await page.locator("#spread-many").focus();
  await page.setInputFiles("#choose-photos", { name: "also broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no") });
  await expect(page.locator("#skipped")).toBeVisible();
  await expect(page.locator("#collage")).toBeFocused();
});

test("the line that offers pages waits until all photos are there", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const [line, progress] = ["pages-note", "import-progress"].map((id) => document.getElementById(id)!);
    const look = () => {
      if (line!.checkVisibility({ visibilityProperty: true })) document.body.dataset.offered ??= "after";
      if (document.body.dataset.offered && progress!.checkVisibility()) document.body.dataset.offered = "before"; // It shows a moment after the import has begun.
      requestAnimationFrame(look);
    };
    look();
  });
  const drawn = await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: 1200, height: 800, color })));
  await page.setInputFiles("#choose-photos", Array.from({ length: 60 }, (_, i) => ({ ...drawn[i % 6]!, name: `${i}.jpg` })));
  await expect(page.locator("#import-progress")).toBeVisible();
  await expect(page.locator("#pages-note")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("body")).toHaveAttribute("data-offered", "after");
});

test("after loading, the open page is in sight in the strip, and Export says at once what it saves", async ({ page }) => {
  await page.addInitScript(() => {
    const ask = window.VideoEncoder?.isConfigSupported;
    if (ask) VideoEncoder.isConfigSupported = async (config) => {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      return ask.call(VideoEncoder, config);
    };
  });
  await start(page, Array(9).fill(1), { width: 390, height: 844 });
  await spread(page, 9);
  await pagesOf(page).nth(7).click();
  await expect(page.locator("#keeping")).toContainText("Kept");
  await page.waitForTimeout(1500); // Which page is open is written a moment later.
  await page.reload();
  await expect(openPage(page)).toHaveText("8");
  await expect(pagesOf(page).nth(7)).toBeInViewport({ ratio: 1 });
  await page.locator("#export").click();
  await expect(page.locator("#save-picture")).toHaveText("Save all 9 pages", { timeout: 1500 });
});

test("another size leaves no text on another on any page, and one Undo takes all of it back", async ({ page }) => {
  test.slow();
  await start(page, [1, 1]);
  await spread(page, 2);
  const words = ["Happy birthday Mum", "With love, Mia", "12 June 2027"];
  const setOpen = (id: string) => page.locator(id).evaluate((section) => (section as HTMLDetailsElement).open = true);
  const goTo = async (index: number) => {
    await pagesOf(page).nth(index).click();
    await expect(openPage(page)).toHaveText(String(index + 1));
    await nextFrame(page);
  };
  const resize = async (name: string) => {
    await setOpen("#size-section");
    await page.locator("#size").getByRole("radio", { name }).click();
    await nextFrame(page);
  };
  /** The middle and size of the frame of each text on each page. */
  const texts = async () => {
    const found = [];
    for (const index of [0, 1]) {
      await goTo(index);
      await setOpen("#text-section");
      for (const text of words) {
        await page.locator("#text-list button", { hasText: text }).click();
        found.push({ page: index + 1, text, ...await ring(page) });
        await page.keyboard.press("Escape");
      }
    }
    await goTo(0);
    return found;
  };
  await resize("Post 4:5");
  for (const index of [0, 1]) {
    await goTo(index);
    await setOpen("#text-section");
    for (const [i, text] of words.entries()) {
      await page.locator(i === 0 ? "#add-title" : "#add-text").click();
      await expect(page.locator("#text-words")).toBeFocused();
      await page.keyboard.type(text);
      await nextFrame(page);
    }
    await page.keyboard.press("Escape");
  }
  const first = await texts();
  for (const size of ["Banner 2:1", "Photo 3:2", "Story 9:16"]) {
    await resize(size);
    const now = await texts();
    for (const one of now) for (const other of now) {
      if (one.page !== other.page || one === other) continue;
      expect.soft(Math.abs(one.y - other.y), `${size}, page ${one.page}: ${one.text} and ${other.text}`).toBeGreaterThan((one.height + other.height) / 2 - 1);
    }
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Size");
    await page.locator("#undo").click();
    await nextFrame(page);
    expect(await texts()).toEqual(first);
  }
});

test("a photo goes on on the next page, and both files meet exactly", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const lines = Buffer.from(await page.evaluate(async () => {
    const context = new OffscreenCanvas(1500, 1000).getContext("2d")!;
    context.fillStyle = "#cfe0ea";
    context.fillRect(0, 0, 1500, 1000);
    context.lineWidth = 9;
    for (let x = -1000; x < 1500; x += 40) {
      context.moveTo(x, 0);
      context.lineTo(x + 1000, 1000);
    }
    context.stroke();
    const bytes = new Uint8Array(await (await context.canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 })).arrayBuffer());
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  }), "base64");
  const drawn = [0, 1, 2, 3].map((i) => ({ name: `${i}.jpg`, mimeType: "image/jpeg", buffer: lines }));
  await page.setInputFiles("#choose-photos", drawn.map((photo, i) => taken(photo, `2026:07:1${i >> 1} 1${i}:00:00`)));
  await expect(page.locator("#export")).toBeEnabled();
  await spread(page, 2);
  const canvas = page.locator("#collage"), goOn = page.getByRole("button", { name: "Continue on next page" });
  const press = async (x: number) => {
    const { x: left, y, width, height } = (await canvas.boundingBox())!;
    await page.mouse.click(left + width * x, y + height / 2);
  };
  await expect(goOn).toBeHidden();
  await press(0.5);
  await goOn.click();
  await expect(goOn).toHaveAttribute("aria-pressed", "true");
  const save = async () => {
    await page.locator("#export").click();
    await page.getByRole("radio", { name: "PNG" }).click();
    await page.getByRole("radio", { name: "This page", exact: true }).click();
    const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
    return (await readFile(await file.path())).toString("base64");
  };
  const first = await save();
  await pagesOf(page).nth(1).click();
  await expect(goOn).toBeHidden(); // It is the last page.
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 2, 2 of 4 photos");
  const second = await save();
  const steps = await page.evaluate(async (files) => {
    const [first, second] = await Promise.all(files.map(async (file) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob());
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context;
    })) as [OffscreenCanvasRenderingContext2D, OffscreenCanvasRenderingContext2D];
    const { width, height } = first.canvas;
    const column = (context: OffscreenCanvasRenderingContext2D, x: number) => context.getImageData(x, height * 0.2, 1, height * 0.6).data;
    const step = (one: Uint8ClampedArray, other: Uint8ClampedArray) => one.reduce((sum, value, i) => sum + Math.abs(value - other[i]!), 0) / one.length;
    return { over: step(column(first, width - 1), column(second, 0)), inside: step(column(first, width - 2), column(first, width - 1)), three: step(column(first, width - 3), column(second, 0)) };
  }, [first, second]);
  expect(steps.inside).toBeGreaterThan(0.2); // There is something to see.
  expect(steps.over).toBeLessThan(steps.inside * 1.6);
  expect(steps.over).toBeLessThan(steps.three);
  // A press on the half that comes over opens the page it belongs to, with the photo picked.
  await press(0.25);
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 2, 2 of 4 photos");
  await expect(page.locator("#status")).toHaveText(/^Photo \d of 2: /); // And not those of the page before.
  await expect(goOn).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#picked-ring")).toBeVisible();
  await page.locator("#undo").click();
  await expect(goOn).toHaveAttribute("aria-pressed", "false");
  await page.evaluate(() => {
    const pressed: string[] = Object.assign(window, { pressed: [] as string[] }).pressed;
    document.addEventListener("click", ({ target, clientX, clientY }) => pressed.push(`${(target as Element).tagName} ${(target as Element).id} at ${clientX}, ${clientY}`), { capture: true });
  });
  await page.locator("#preset-strip").getByRole("radio", { name: "Sweetheart", exact: true }).click();
  await press(0.5);
  // On a busy computer the hint was missing now and then (#1261), so a failure tells what was pressed and picked.
  const seen = await page.evaluate(() => JSON.stringify([(window as unknown as { pressed: string[] }).pressed, document.querySelector("#status")!.textContent, document.querySelector<HTMLElement>("#photo-toolbar")!.hidden]));
  await expect(page.locator("#continue-hint"), seen).toHaveText("Photos go on to the next page with rows, columns and grids");
  await expect(goOn).toBeHidden();
});

test("keys and presses right after another page or preset are for what is there then, and never for the page before", async ({ page }) => {
  await start(page, [3, 2]);
  await spread(page, 2);
  // The page itself does it all, so that no frame comes in between.
  const inOneGo = (press: string, keys: readonly string[], at?: { readonly x: number; readonly y: number }) => page.evaluate(({ press, keys, at }) => {
    const canvas = document.querySelector<HTMLElement>("#collage")!;
    canvas.setPointerCapture = () => {}; // Such a pointer doesn't exist.
    document.querySelector<HTMLElement>(press)!.click();
    canvas.focus();
    for (const key of keys) canvas.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    const { left, top, width, height } = canvas.getBoundingClientRect();
    if (at) for (const type of ["pointerdown", "pointerup"]) canvas.dispatchEvent(new PointerEvent(type, { clientX: left + at.x * width, clientY: top + at.y * height, pointerId: 77, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerdown" ? 1 : 0, bubbles: true, cancelable: true }));
  }, { press, keys, at });
  await inOneGo("#page-strip li:nth-child(2) button", ["Delete", "Enter", "Delete"]);
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 2, 1 of 4 photos");
  await inOneGo("#page-strip li:nth-child(1) button", ["Delete"]);
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 2, 3 of 4 photos");

  await inOneGo("#page-strip li:nth-child(2) button", [], { x: 0.5, y: 0.45 });
  await expect(page.locator("#status")).toHaveText("Photo 1 of 1: day-1-1.jpg");
  await nextFrame(page);
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await inOneGo("#page-strip li:nth-child(1) button", [], { x: 0.5, y: 0.45 });
  await expect(page.locator("#status")).toHaveText(/^Photo \d of 3: day-/);
  await nextFrame(page);
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#photo-toolbar")).toBeHidden();
  // In the grid from before, the middle is between photos.
  await inOneGo("#preset-strip [role=radio][aria-label=Sweetheart]", [], { x: 0.5, y: 0.5 });
  await nextFrame(page);
  await expect(page.locator("#photo-toolbar")).toBeVisible();
});

/** Of two photos beside each other. */
async function pickRight(page: Page): Promise<void> {
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  await page.mouse.click(x + width * 0.7, y + height * 0.5);
  await expect(page.locator("#photo-toolbar")).toBeVisible();
}

test("both pages say when the edge cuts a face that was found later, or in another size, and the photo can go back", async ({ page }) => {
  test.slow();
  const bringFaceFinder = await holdFaceFinder(page);
  await page.goto("/");
  const photos = await generatePhotos(page, [0, 1, 2, 3].map((i) => ({ name: `${i}.jpg`, width: 900, height: 600, color: colors[i]!, face: [0.5, 0.45, 0.085] as const })));
  await page.setInputFiles("#choose-photos", photos.map((photo, i) => taken(photo, `2026:07:1${i >> 1} 1${i}:00:00`)));
  await expect(page.locator("#export")).toBeEnabled();
  await page.locator("#show-size").click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await spread(page, 2);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Continue on next page" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#photo-toolbar")).toBeHidden();
  const note = page.locator("#edge-note"), says = page.locator("#edge-note-text");
  await expect(note).toBeHidden();
  bringFaceFinder();
  await expect(says).toHaveText("The edge cuts a face.", { timeout: 60_000 });
  await expect(note).toBeVisible();
  // Each page says it once.
  await note.getByRole("button", { name: "Dismiss" }).click();
  await expect(note).toBeHidden();
  await pagesOf(page).nth(1).click();
  await expect(says).toHaveText("The edge cuts a face in the photo from page 1.");
  await expect(note).toBeVisible();
  await pagesOf(page).nth(0).click();
  await expect(note).toBeHidden();
  // A wide canvas has a better place, so it is told about again when that is gone.
  await page.locator("#show-size").click();
  const choose = async (size: string) => page.getByRole("radio", { name: size }).click();
  await choose("Square");
  await page.waitForTimeout(900);
  await expect(note).toBeHidden();
  await choose("Story 9:16");
  await expect(note).toBeVisible();
  await pagesOf(page).nth(1).click();
  await expect(says).toHaveText("The edge cuts a face in the photo from page 1.");
  await note.getByRole("button", { name: "Keep it on its page" }).click();
  await expect(note).toBeHidden();
  await expect(page.locator("#undo")).toHaveAttribute("title", /Keep photo on its page/);
  await pagesOf(page).nth(0).click();
  await page.waitForTimeout(900);
  await expect(note).toBeHidden();
  for (const [width, height] of [[390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await page.locator("#undo").click();
    await expect(note).toBeVisible();
    await expect(note.getByRole("button", { name: "Keep it on its page" })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: test.info().outputPath(`edge-${width}.png`) });
    await note.getByRole("button", { name: "Keep it on its page" }).click();
    await expect(note).toBeHidden();
  }
});

test("Export and the page strip tell of a face that another size cuts between two pages that aren’t open", async ({ page }) => {
  test.slow();
  await page.goto("/");
  const photos = await generatePhotos(page, Array.from({ length: 6 }, (_, i) => ({ name: `${i}.jpg`, width: 900, height: 600, color: colors[i % colors.length]!, face: [0.5, 0.45, 0.085] as const })));
  await page.setInputFiles("#choose-photos", photos.map((photo, i) => taken(photo, `2026:07:1${i >> 1} 1${i}:00:00`)));
  await expect(page.locator("#export")).toBeEnabled();
  const choose = async (size: string) => {
    await page.locator("#show-size").click();
    await page.getByRole("radio", { name: size }).click();
  };
  await choose("Square");
  await spread(page, 3);
  await pagesOf(page).nth(1).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Continue on next page" })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole("button", { name: "Continue on next page" }).click();
  await page.keyboard.press("Escape");
  await pagesOf(page).nth(0).click();
  await page.waitForTimeout(900);
  expect(await labelsOf(page)).toEqual(["2 photos", "2 photos", "2 photos"]);
  const note = page.locator("#edges-note"), open = page.getByRole("button", { name: "Open page 2" });
  await page.locator("#export").click();
  await expect(note).toBeHidden();
  await page.keyboard.press("Escape");

  await choose("Story 9:16");
  await expect.poll(() => labelsOf(page), { timeout: 60_000 }).toEqual(["2 photos", "2 photos, the edge to page 3 cuts a face", "2 photos, the edge to page 2 cuts a face"]);
  await expect(page.locator("#edge-note")).toBeHidden(); // Page 1 has no part in it.
  for (const [width, height] of [[1280, 800], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await page.locator("#export").click();
    await expect(note).toHaveText("The edge between pages 2 and 3 cuts a face.");
    await expect(open).toBeInViewport({ ratio: 1 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath(`edges-${width}.png`) });
    await page.getByRole("radio", { name: "This page", exact: true }).click();
    await expect(note).toBeHidden();
    await expect(open).toBeHidden();
    await page.getByRole("radio", { name: "All 3 pages" }).click();
    await expect(open).toBeVisible();
    if (width === 320) break;
    await page.keyboard.press("Escape");
  }
  await open.click();
  await expect(openPage(page)).toHaveText("2");
  await expect(page.locator("#collage")).toBeFocused();
  await expect(page.locator("#edge-note")).toBeVisible();
  // Whoever asks for it from Export sees it again, also when the page is open already.
  for (const at of [0, 1]) {
    await page.getByRole("button", { name: "Dismiss" }).locator("visible=true").click();
    await expect(page.locator("#edge-note")).toBeHidden();
    await pagesOf(page).nth(at).click();
    await page.waitForTimeout(900);
    await expect(page.locator("#edge-note")).toBeHidden();
    await page.locator("#export").click();
    await open.click();
    await expect(openPage(page)).toHaveText("2");
    await expect(page.locator("#edge-note")).toBeVisible();
  }
});

test("a photo whose face would be cut says so where the button is, before a tap, also when the face is found later", async ({ page }) => {
  test.slow();
  const bringFaceFinder = await holdFaceFinder(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const photos = await generatePhotos(page, [0, 1, 2, 3].map((i) => ({ name: `${i}.jpg`, width: 600, height: 800, color: colors[i]!, face: [0.5, 0.5, i < 2 ? 0.42 : 0.1] as const })));
  await page.setInputFiles("#choose-photos", photos.map((photo, i) => taken(photo, `2026:07:1${i >> 1} 1${i}:00:00`)));
  await expect(page.locator("#export")).toBeEnabled();
  await spread(page, 2);
  const goOn = page.getByRole("button", { name: "Continue on next page" }), hint = page.locator("#continue-hint");
  await pickRight(page);
  await page.locator('[data-photo="more"]').click();
  await expect(goOn).toBeVisible();
  bringFaceFinder();
  await expect(hint).toHaveText("A face would be cut in this photo", { timeout: 60_000 });
  await expect(goOn).toBeHidden();
  await page.setViewportSize({ width: 320, height: 640 });
  await hint.scrollIntoViewIfNeeded(); // The list is as high as there is room.
  await expect(hint).toBeInViewport({ ratio: 0.95 });
  expect(await hint.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)).toBe(0);
});

test("the caption of a photo over the cut is whole on one of the two pages, also in the files", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const photos = await generatePhotos(page, [0, 1, 2, 3].map((i) => ({ name: `${i}.jpg`, width: 900, height: 600, color: colors[i]! })));
  await page.setInputFiles("#choose-photos", photos.map((photo, i) => taken(photo, `2026:07:1${i >> 1} 1${i}:00:00`)));
  await expect(page.locator("#export")).toBeEnabled();
  await spread(page, 2);
  const save = async (at: number) => {
    await pagesOf(page).nth(at).click();
    await page.locator("#export").click();
    await page.getByRole("radio", { name: "PNG" }).click();
    await page.getByRole("radio", { name: "This page", exact: true }).click();
    const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
    return (await readFile(await file.path())).toString("base64");
  };
  await pickRight(page);
  await page.getByRole("button", { name: "Continue on next page" }).click();
  const without = [await save(0), await save(1)];
  await pagesOf(page).nth(0).click();
  await pickRight(page);
  await page.evaluate(() => document.querySelector<HTMLElement>("#caption-words")!.closest("details")!.setAttribute("open", ""));
  await page.locator("#caption-words").fill("Our long way up to the lake");
  await expect(page.locator("#caption-hidden")).toBeHidden();
  const withWords = [await save(0), await save(1)];
  /** Which columns the words changed, and how many there are. */
  const changed = await page.evaluate(async (files) => {
    const pixels = await Promise.all(files.map(async (file) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob());
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    }));
    return [0, 1].map((at) => {
      const [before, after] = [pixels[at]!, pixels[at + 2]!];
      let [first, last] = [Infinity, -1];
      for (let i = 0; i < before.data.length; i += 4) {
        if (Math.abs(before.data[i]! - after.data[i]!) < 40) continue;
        const x = (i / 4) % before.width;
        [first, last] = [Math.min(first, x), Math.max(last, x)];
      }
      return { first, last, width: before.width };
    });
  }, [...without, ...withWords]);
  expect(changed[0]!.last - changed[0]!.first).toBeGreaterThan(changed[0]!.width * 0.1);
  expect(changed[0]!.last).toBeLessThan(changed[0]!.width - 2);
  expect(changed[1]!.last).toBe(-1);
});

test("the small picture of a page that isn't open has its title in the same lines, though the font comes late", async ({ page }) => {
  await start(page, [2, 2], { width: 390, height: 844 });
  await spread(page, 2);
  await page.locator("#panel-choice [value=text]").click();
  await page.locator("#add-title").click();
  await page.keyboard.type("हमारी शादी की यादें");
  await page.keyboard.press("Escape");
  await pagesOf(page).nth(1).click();
  const picture = () => pagesOf(page).nth(0).locator("img").evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    const context = new OffscreenCanvas(image.naturalWidth, image.naturalHeight).getContext("2d")!;
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(0, 0, image.naturalWidth, image.naturalHeight).data);
  });
  await page.waitForTimeout(2500); // Small pictures and what is kept come after a pause.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  const before = await picture();
  await page.context().route(/\.woff2/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  await page.reload();
  await expect(pagesOf(page).nth(0).locator("img")).toBeVisible({ timeout: 20_000 });
  const after = await picture();
  expect(after).toHaveLength(before.length);
  expect(after.reduce((sum, value, i) => sum + Math.abs(value - before[i]!), 0) / before.length).toBeLessThan(1);
});
