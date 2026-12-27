import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { holdFaceFinder } from "./face-finder.ts";
import { generatePhotos, taken } from "./generated-photos.ts";
import { colors, pagesOf, spread, start } from "./spread-pages.ts";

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
  const save = async (at: number) => {
    await pagesOf(page).nth(at).click();
    await page.locator("#export").click();
    await page.getByRole("radio", { name: "PNG" }).click();
    await page.getByRole("radio", { name: "This page", exact: true }).click();
    const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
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
    await page.waitForTimeout(1500); // A change is written half a second later.
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 });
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
  await expect(goOn).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#picked-ring")).toBeVisible();
  await page.locator("#undo").click();
  await expect(goOn).toHaveAttribute("aria-pressed", "false");
  await page.locator("#preset-strip").getByRole("radio", { name: "Sweetheart", exact: true }).click();
  await press(0.5);
  await expect(page.locator("#continue-hint")).toHaveText("Photos go on to the next page with rows, columns and grids");
  await expect(goOn).toBeHidden();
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
