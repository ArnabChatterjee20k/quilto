import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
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

test("photos are spread over pages by date in one step, and Undo has them on one page again", async ({ page }) => {
  await start(page, [3, 2, 4]);
  await expect(page.locator("#page-strip")).toBeHidden();
  await spread(page, 3);
  expect(await labelsOf(page)).toEqual(["3 photos", "2 photos", "4 photos"]);
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 3, 3 of 9 photos");
  await pagesOf(page).nth(2).click();
  await expect(page.locator("#photo-count")).toHaveText("Page 3 of 3, 4 of 9 photos");
  for (let i = 0; i < 3; i++) await expect(pagesOf(page).nth(i).locator("img")).toBeVisible();
  await page.locator("#undo").click();
  await expect(page.locator("#page-strip")).toBeHidden();
  await expect(page.locator("#photo-count")).toHaveText("9 photos");
  await page.locator("#redo").click();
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
  await page.locator("#page-count input").focus();
  await page.keyboard.press("PageUp"); // The slider's own.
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
  await page.setViewportSize({ width: 320, height: 640 });
  await start(page, [2, 1, 1, 1, 1, 1, 1, 1]);
  await spread(page, 8);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.locator("#move-to-page").click();
  const client = await context.newCDPSession(page);
  const list = (await page.locator("#page-strip ol").boundingBox())!;
  const scroll = (by: number) => client.send("Input.synthesizeScrollGesture", { x: list.x + list.width / 2, y: list.y + list.height / 2, xDistance: by, gestureSourceType: "touch", speed: 1000 });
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
  await expect(page.locator("#fill-page button")).toBeVisible();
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
  await page.getByRole("button", { name: "Undo" }).click();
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
  await expect(page.locator("#save-picture")).toHaveText("Save page 2");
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
  const [first, list] = [await middleOf(pagesOf(page).nth(0)), (await page.locator("#page-strip ol").boundingBox())!];
  const scrolled = () => page.locator("#page-strip ol").evaluate((element) => element.scrollLeft);
  const most = await page.locator("#page-strip ol").evaluate((element) => element.scrollWidth - element.clientWidth);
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
  await expect(page.locator("#save-picture")).toHaveText("Save 9 images…", { timeout: 1500 });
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
