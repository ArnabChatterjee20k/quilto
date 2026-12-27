import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoSpec } from "./generated-photos.ts";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

/** The first is dark above and light below, with a face. The others have a color each, from all over. */
function specs(count: number, from = 0): PhotoSpec[] {
  return Array.from({ length: count }, (_, i) => i + from).map((i) => (i === 0
    ? { name: "formed.jpg", width: 600, height: 400, color: "#f0e0c0", topColor: "#102040", face: [0.5, 0.5, 0.2] }
    : { name: `photo-${i}.jpg`, width: 90, height: 60, color: `hsl(${(i * 137) % 360} ${30 + ((i * 31) % 60)}% ${8 + ((i * 53) % 85)}%)` }));
}

async function open(page: Page, count: number): Promise<void> {
  await add(page, specs(count), count);
  await layoutButton(page).click();
  await isReady(page);
}

/** Until the next frame, Export is still as it was before the change. While the search for faces is held back, a first one waits for that. */
async function isMade(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.locator("#export")).toBeEnabled({ timeout: 20_000 });
}

/** Also says so. */
async function isReady(page: Page): Promise<void> {
  await isMade(page);
  await expect(page.locator("#status")).toHaveText(/^The photomosaic is ready/);
}

/** No face is found until the returned function is called. */
async function holdFaceSearch(page: Page): Promise<() => Promise<void>> {
  let findFaces = () => {};
  const untilFaces = new Promise<void>((resolve) => (findFaces = resolve));
  await page.context().route(/quilto_faces.*wasm/, async (route) => {
    await untilFaces;
    await route.continue().catch(() => {}); // The page that asked can be gone.
  });
  await page.reload();
  return async () => {
    const found = page.waitForResponse(/quilto_faces.*wasm/);
    findFaces();
    await found;
  };
}

async function add(page: Page, photos: readonly PhotoSpec[], total: number): Promise<void> {
  await page.locator("input[type=file][multiple]").first().setInputFiles(await generatePhotos(page, photos));
  await expect(page.locator("#photo-count")).toHaveText(`${total} photos`);
  await expect(page.locator("#status")).toContainText(`Added ${photos.length} photo`);
}

/** Notes when the program for the tints is built, and when the page has drawn that the mosaic is being made. */
async function watchTints(page: Page): Promise<() => Promise<{ readonly builtAt?: number; readonly saidAt?: number }>> {
  await page.addInitScript(() => {
    const times: { builtAt?: number; saidAt?: number } = {};
    Object.assign(window, { times });
    const { shaderSource } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.shaderSource = function (shader, source) {
      if (source.includes("#define TINTED") && !source.includes("#define ADJUSTED")) times.builtAt ??= performance.now();
      shaderSource.call(this, shader, source);
    };
    const look = () => {
      if (document.querySelector("#photomosaic-note")?.checkVisibility()) setTimeout(() => (times.saidAt = performance.now()));
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.reload();
  return () => page.evaluate(() => (window as unknown as { times: { builtAt?: number; saidAt?: number } }).times);
}
/** No photomosaic is made until the returned function is called. */
async function holdMosaics(page: Page): Promise<() => void> {
  let make = () => {};
  const untilMade = new Promise<void>((resolve) => (make = resolve));
  await page.context().route(/photomosaic-worker/, async (route) => {
    await untilMade;
    await route.continue().catch(() => {}); // The page that asked can be gone.
  });
  return () => make();
}

const layoutButton = (page: Page) => page.locator('#layout [value="photomosaic"]');
const formed = (page: Page, name: string) => page.locator("#formed-photos").getByRole("radio", { name });
const undo = (page: Page) => page.getByRole("button", { name: "Undo" });

/** The collage as it is drawn, without what is around it. */
async function collagePicture(page: Page): Promise<Buffer> {
  await page.mouse.move(5, 5);
  await page.waitForTimeout(400);
  return page.locator("#collage").screenshot({ animations: "disabled", style: "#sorting-note { visibility: hidden; }" }); // The line about dark photos lies on it.
}
/** How many tiles changed. They are 10 pixels wide, and small copies of an earlier visit can be off by a little. */
async function changedTiles(page: Page, before: Buffer, after: Buffer): Promise<number> {
  return page.evaluate(async (pictures) => {
    const [one, other] = await Promise.all(pictures.map(async (base64) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    }));
    let changed = 0;
    for (let i = 0; i < one!.length; i += 4) if ([0, 1, 2].some((channel) => Math.abs(one![i + channel]! - other![i + channel]!) > 8)) changed++;
    return changed / 100;
  }, [before.toString("base64"), after.toString("base64")]);
}
/** Average brightness of the upper and lower half of the collage, beside the face. */
async function halves(page: Page): Promise<[upper: number, lower: number]> {
  const picture = (await collagePicture(page)).toString("base64");
  return page.evaluate(async (base64) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const average = (y: number) => {
      const { data } = context.getImageData(image.width * 0.17, image.height * y, image.width * 0.12, image.height * 0.1);
      return data.reduce((sum, value, i) => sum + (i % 4 === 3 ? 0 : value), 0) / (data.length * 0.75);
    };
    return [average(0.25), average(0.65)] as [number, number];
  }, picture);
}

test("which photos look alike moves nothing once it is known, but the same photo chosen again gets them apart, and undo brings back the one before", async ({ page }) => {
  test.slow();
  let compare = () => {};
  const untilCompared = new Promise<void>((resolve) => (compare = resolve));
  await page.context().route(/alike-worker/, async (route) => {
    await untilCompared;
    await route.continue().catch(() => {}); // The page that asked can be gone.
  });
  await holdFaceSearch(page);
  const alike = page.waitForEvent("worker", { predicate: (worker) => worker.url().includes("alike"), timeout: 60_000 }).then((worker) => worker.waitForEvent("close", { timeout: 60_000 }));
  // Series of 6, each from the same scene.
  await add(page, Array.from({ length: 90 }, (_, i) => ({ ...specs(1, Math.floor(i / 6) + 1)[0]!, name: `photo-${i}.jpg`, scene: { place: Math.floor(i / 6) + 1, zoom: 1 + (i % 6) / 100 } })), 90);
  await layoutButton(page).click();
  await isReady(page);
  const chosen = page.locator("#formed-photos input:checked");
  const early = await collagePicture(page);
  await chosen.click();
  await isMade(page);
  expect(await changedTiles(page, early, await collagePicture(page))).toBe(0);

  compare();
  await alike;
  await page.waitForTimeout(500);
  expect(await changedTiles(page, early, await collagePicture(page))).toBe(0);
  await chosen.click();
  await isMade(page);
  const apart = await collagePicture(page);
  expect(await changedTiles(page, early, apart)).toBeGreaterThan(50);
  await undo(page).click();
  await isMade(page);
  expect(await changedTiles(page, early, await collagePicture(page))).toBe(0);
  await page.getByRole("button", { name: "Redo" }).click();
  await isMade(page);
  expect(await changedTiles(page, apart, await collagePicture(page))).toBe(0);
  await chosen.click(); // Nothing more is known, so this is no step.
  await undo(page).click();
  await layoutButton(page).locator("xpath=preceding-sibling::*[1]").click();
  await layoutButton(page).click();
  await isMade(page);
  expect(await changedTiles(page, apart, await collagePicture(page))).toBe(0);
});

test("Export pressed in the same moment as the photomosaic doesn't open, says why, and has its sizes once that is made", async ({ page }) => {
  const make = await holdMosaics(page);
  await add(page, specs(65), 65);
  const [exportButton, dialog] = [page.locator("#export"), page.getByRole("dialog", { name: "Export your collage" })];
  const said = await page.evaluate(() => {
    document.querySelector<HTMLElement>('#layout [value="photomosaic"]')!.click();
    const button = document.querySelector<HTMLElement>("#export")!;
    button.focus();
    button.click();
    return document.querySelector("#status")!.textContent;
  });
  await expect(exportButton).toBeDisabled();
  await expect(dialog).toBeHidden();
  expect(said).toBe("The photomosaic is still being made.");
  await expect(page.locator("#collage")).toBeFocused();
  make();
  await isReady(page);
  await exportButton.click();
  await expect(dialog.locator('#export-scale [value="full-quality"]')).toContainText(/\d+ × \d+/);
});

test("many small photos form one of them, more so with the slider, and undo brings each step back", async ({ page }) => {
  test.slow();
  await holdFaceSearch(page); // A face that is found meanwhile moves the picture a little.
  await open(page, 70);
  await expect(formed(page, "formed.jpg")).toBeChecked(); // Its middle stands out most.
  await expect(page.locator("#photomosaic-note")).toBeHidden();
  await expect(page.locator("#photomosaic-preview")).toBeVisible();
  const [upper, lower] = await halves(page);
  expect(lower - upper).toBeGreaterThan(60);
  const first = await collagePicture(page);

  await page.getByRole("slider", { name: "Strength of the picture" }).press("End");
  const [moreUpper, moreLower] = await halves(page);
  expect(moreLower - moreUpper).toBeGreaterThan(lower - upper + 5);
  await isMade(page); // Nothing is matched again.

  await page.locator("#formed-photos").getByRole("radio").nth(3).check();
  await isReady(page);
  await undo(page).click();
  expect(await halves(page)).toEqual([moreUpper, moreLower]);
  await undo(page).click();
  expect(await changedTiles(page, first, await collagePicture(page))).toBe(0);
  await undo(page).click();
  await expect(page.locator("#photomosaic")).toBeHidden();
});

test("the photo that is picked last comes first in the row, but forms the mosaic only once it is chosen there", async ({ page }) => {
  test.slow();
  await open(page, 70);
  const row = page.locator("#formed-photos").getByRole("radio");
  await expect(page.locator("#more-to-form")).toContainText("All photos");
  for (const place of [6, 9]) {
    const photo = formed(page, `photo-${place}.jpg`);
    await expect(photo).toBeVisible(); // In the row already.
    await page.getByRole("button", { name: /all photos$/i }).click(); // "Back to all photos" once one is picked.
    for (const key of ["Home", ...Array<string>(place).fill("ArrowRight"), "Enter"]) await page.keyboard.press(key);
    await expect(row.first()).toHaveAccessibleName(`photo-${place}.jpg`);
    await expect(row).toHaveCount(11);
    await expect(page.locator("#formed-photos span:visible")).toHaveCount(1);
    await expect(row.first()).toHaveAccessibleDescription("Picked");
    await expect(formed(page, "formed.jpg")).toBeChecked();
  }
  await row.first().check();
  await isReady(page);
  await expect(row.first()).toBeChecked();
});

test("a small photo has no Move, and removing the photo that the others form says which one they form now", async ({ page }) => {
  test.slow();
  await open(page, 70);
  const [note, undoButton] = [page.locator("#removed > span"), page.locator("#undo-removal")];
  const toolbar = page.locator("#photo-toolbar");
  const nameOfFormed = () => page.locator("#formed-photos input:checked").evaluate((input) => input.ariaLabel!);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(toolbar.getByRole("button", { name: "Crop" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Move and resize" })).toBeHidden();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /all photos$/i }).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await expect(note).toHaveText("Photo removed"); // They still form the same one.
  await page.keyboard.press("Home");
  await page.keyboard.press("Delete");
  await expect(page.locator("#photo-count")).toHaveText("68 photos");
  await expect.poll(nameOfFormed).not.toBe("formed.jpg");
  await expect(note).toHaveText(`Photo removed. The others now form ${await nameOfFormed()}`);
  await undoButton.click();
  await expect.poll(nameOfFormed).toBe("formed.jpg");

  // Also in the collage, where a photo is removed without a note otherwise.
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page.locator("#status")).toContainText("formed.jpg");
  await page.keyboard.press("Delete");
  await expect(note).toContainText("Photo removed. The others now form photo-");
  await expect(note).toBeVisible();
  await undoButton.click();
  await expect.poll(nameOfFormed).toBe("formed.jpg");
});

// Its middle shows the dark wall, and only the part around the face is light everywhere.
const upright: PhotoSpec = { name: "upright.jpg", width: 400, height: 600, color: "#f0e0c0", topColor: "#102040", face: [0.5, 0.8, 0.2] };

test("a person low in an upright photo can be recognized without Shuffle, also when the search for faces takes a while", async ({ page }) => {
  test.slow();
  const findFaces = await holdFaceSearch(page);
  await add(page, [upright, ...specs(70, 1)], 71);
  await layoutButton(page).click();
  await formed(page, "upright.jpg").check();
  await page.waitForTimeout(3000);
  await expect(page.locator("#photomosaic-note")).toContainText("Finding the best place");
  await findFaces();
  await isReady(page);
  expect((await halves(page))[0]).toBeGreaterThan(180);
});

test("how much of the photo is cut off counts an own crop, and is said once for each photo", async ({ page }) => {
  test.slow();
  await add(page, [upright, { ...upright, name: "tall.jpg", height: 700 }, ...specs(30, 1)], 32);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter"); // The first photo.
  await page.locator("#photo-toolbar [data-photo=crop]").click();
  await page.locator("#crop-toolbar").getByRole("slider").focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press("PageUp"); // About 1.6 times.
  await page.locator("#crop-done").click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");

  const [offer, status] = [page.locator("#cut-by-shape"), page.locator("#status")];
  await layoutButton(page).click();
  await formed(page, "upright.jpg").check();
  await isMade(page);
  await expect(offer).toHaveText(/^About 80% is cut off/);
  await expect(status).toHaveText(/^(The photomosaic is ready\. )?About 80% is cut off\.$/);
  await status.evaluate((element) => (element.textContent = ""));
  await page.getByRole("slider", { name: "Strength of the picture" }).press("End");
  await isMade(page);
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Strength of the picture");
  await expect(offer).toHaveText(/^About 80% is cut off/);
  await expect(status).toHaveText(/^(The photomosaic is ready)?$/);
  await formed(page, "photo-1.jpg").check(); // As wide as the collage.
  await isMade(page);
  await expect(offer).toBeHidden();
  await expect(status).toHaveText("The photomosaic is ready");
  await formed(page, "tall.jpg").check();
  await isMade(page);
  await expect(status).toHaveText(/^(The photomosaic is ready\. )?About 60% is cut off\.$/);
});

for (const [width, height] of [[1200, 800], [390, 844], [320, 568]] as const)
  test(`an upright photo that is cut to a strip offers to turn the collage, and nothing else does, at ${width} x ${height}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    await add(page, [upright, { name: "square.jpg", width: 500, height: 500, color: "#8090a0" }, ...specs(30, 1)], 32);
    if (width < 480) await page.locator("#panel-choice").getByRole("radio", { name: "Settings" }).click();
    await layoutButton(page).click();
    const offer = page.locator("#cut-by-shape");
    await formed(page, "photo-1.jpg").check(); // As wide as the collage.
    await isMade(page);
    await expect(offer).toBeHidden();
    await formed(page, "square.jpg").check(); // Turning would show no more of it.
    await isMade(page);
    await expect(offer).toBeHidden();

    await formed(page, "upright.jpg").check();
    await isMade(page);
    await expect(offer).toHaveText(/^About \d0% is cut off\. Turn the collage$/);
    await expect(offer).toBeInViewport({ ratio: 1 });
    // Also for a person who only hears it: once, and again with the button.
    await expect(page.locator("#status")).toHaveText(/^(The photomosaic is ready\. )?About 60% is cut off\.$/); // Whether it had to be made again doesn't matter.
    await expect(offer.getByRole("button")).toHaveAccessibleDescription("About 60% is cut off.");
    expect((await offer.boundingBox())!.height, "one line").toBeLessThan(50);
    await expect(page.locator("#size-summary")).toHaveText("Photo 3:2"); // Never by itself.
    await offer.getByRole("button", { name: "Turn the collage" }).press("Enter");
    await isMade(page);
    await expect(offer).toBeHidden();
    await expect(formed(page, "upright.jpg")).toBeFocused();
    await expect(page.locator("#size-summary")).toHaveText("Photo 2:3");
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Turn collage");
    await page.keyboard.press("Control+z");
    await expect(offer).toBeVisible();
    await expect(page.locator("#size-summary")).toHaveText("Photo 3:2");
    await isMade(page);
    await expect(page.locator("#status")).toHaveText("Undone: Turn collage. About 60% is cut off.");
    // What was undone belongs only to the sentence right after it.
    await page.keyboard.press("Control+Shift+z");
    await isMade(page);
    await expect(page.locator("#status")).toHaveText("Redone: Turn collage");
    await page.locator("#turn-size").evaluate((button: HTMLElement) => button.click());
    await isMade(page);
    await expect(offer).toBeVisible();
    await expect(page.locator("#status")).toHaveText("About 60% is cut off.");
  });

for (const [width, height] of [[1440, 900], [390, 844], [844, 390], [320, 568]] as const)
  test(`over the collage it says that the photomosaic is being made, at ${width} x ${height}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    const findFaces = await holdFaceSearch(page);
    await add(page, [upright, ...specs(20, 1)], 21);
    if (await page.locator("#panel-choice").isVisible()) await page.locator("#panel-choice [value=settings]").click();
    const note = page.locator("#mosaic-note");
    await expect(note).toBeHidden();
    await layoutButton(page).click();
    await expect(note).toBeVisible();
    await expect(page.locator("#status")).toHaveText("Making the photomosaic…");
    const isOnTop = () => note.evaluate((note) => {
      const [{ left, right, top, bottom }, stage, zoom] = [note, document.querySelector("#stage")!, document.querySelector("#zoom")!].map((each) => each.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
      return left >= stage.left && right <= stage.right && top >= stage.top && bottom <= zoom.top;
    });
    expect(await isOnTop()).toBe(true);
    // It is in nobody's way.
    await page.locator('#layout [value="grid"]').click();
    await expect(note).toBeHidden();
    await layoutButton(page).click();
    await expect(note).toBeVisible();
    await findFaces();
    await isReady(page);
    await expect(note).toBeHidden();
  });

test("a face that is found too late moves nothing, and the same photo chosen again shows it", async ({ page }) => {
  test.slow();
  const findFaces = await holdFaceSearch(page);
  await add(page, [upright, ...specs(70, 1)], 71);
  await layoutButton(page).click();
  await formed(page, "upright.jpg").check();
  await isReady(page);
  const wall = await collagePicture(page);
  expect((await halves(page))[0]).toBeLessThan(120);
  await findFaces();
  await page.waitForTimeout(3000);
  const later = await collagePicture(page);
  // Only this photo itself shows its face now, where it is one of the small ones.
  expect(await changedTiles(page, wall, later)).toBeLessThan(100);
  await formed(page, "upright.jpg").click();
  await expect.poll(async () => (await halves(page))[0]).toBeGreaterThan(180);
  await undo(page).click();
  expect(await changedTiles(page, later, await collagePicture(page))).toBe(0);
});

test("a photo in the mosaic can be locked but not made large, and it stays there through Shuffle", async ({ page }) => {
  test.slow();
  await open(page, 40);
  await expect(page.locator("#photomosaic-note")).toContainText("better with more photos");
  await page.locator("#keep-layout").click();
  await page.locator("#keep-background").click();
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  const at = { x: x + width / 2 + 30, y: y + height / 2 - 20 };
  await page.mouse.click(at.x, at.y);
  const lock = page.locator('[data-photo="lock"]');
  await expect(page.getByRole("button", { name: "Swap", exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Make large" }).press("Enter");
  await expect(page.locator("#photo-note")).toHaveText("A large photo would take your photomosaic away. For one, choose the layout Large photos.");
  await expect(page.getByRole("radio", { name: "Photomosaic", exact: true })).toBeChecked();
  await lock.click();
  await expect(lock).toHaveAccessibleName("Unlock place");
  await page.locator("[data-photo=done]").click();
  const before = await collagePicture(page);
  await page.locator("#shuffle").click();
  // The new mosaic is there when it has been calculated. On a busy machine that takes a while.
  await expect.poll(async () => changedTiles(page, before, await collagePicture(page)), { timeout: 20_000 }).toBeGreaterThan(500);
  await page.mouse.click(at.x, at.y);
  await expect(lock).toHaveAccessibleName("Unlock place");
});

test("adding a photo leaves the mosaic nearly as it was, and it is the same after a visit, also when a face is found only then", async ({ page }) => {
  test.slow();
  const findFaces = await holdFaceSearch(page);
  await open(page, 65);
  const first = await collagePicture(page);
  await add(page, specs(1, 65), 66);
  await isMade(page);
  // That it is ready can be said right after, and a screen reader may not have read this yet.
  await expect(page.locator("#status")).toHaveText(/^Added 1 photo(\. The photomosaic is ready)?$/);
  const before = await collagePicture(page);
  expect(await changedTiles(page, first, before)).toBeLessThan(3);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("66 photos");
  await isMade(page);
  expect(await changedTiles(page, before, await collagePicture(page))).toBe(0);
  await findFaces();
  const changed = async () => changedTiles(page, before, await collagePicture(page));
  await page.waitForTimeout(3000);
  expect(await changed()).toBeLessThan(100); // Only the photo itself shows its face now, where it is one of the small ones.
  await expect(formed(page, "formed.jpg")).toBeChecked();
});

test("choosing it right after opening is answered before the graphics get ready for it, and nobody who presses is held up", async ({ page }) => {
  test.slow();
  const makeMosaics = await holdMosaics(page);
  const times = await watchTints(page);
  await add(page, specs(20), 20);
  await layoutButton(page).hover();
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(5, 5);
  await page.mouse.down(); // Beside the collage. It is held for longer than the preparation waits after a click.
  await expect(page.locator("#photomosaic-note")).toBeVisible();
  await page.waitForTimeout(2000);
  expect((await times()).saidAt).toBeDefined();
  expect((await times()).builtAt).toBeUndefined();
  await page.mouse.up();
  await expect.poll(async () => (await times()).builtAt).toBeDefined(); // The mosaic doesn't have to wait for it later.
  const { builtAt, saidAt } = await times();
  expect(builtAt).toBeGreaterThan(saidAt!);
  await expect(page.locator("#export")).toBeDisabled(); // It is still being made.
  makeMosaics();
  await expect(page.locator("#status")).toHaveText("The photomosaic is ready");
});

for (const [width, height] of [[1280, 800], [390, 844], [320, 568], [667, 375]] as const)
  test(`a photomosaic that can't be made isn't called ready, says so in sight and can be tried again, at ${width} x ${height}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height });
    const isWorker = /photomosaic-worker/;
    await page.context().route(isWorker, (route) => route.fulfill({ status: 404, body: "" }));
    await add(page, specs(12), 12);
    const panels = page.locator("#panel-choice");
    if (await panels.isVisible()) await panels.locator("[value=settings]").click();
    const [message, status, undo, photo] = [page.locator("#mosaic-failed"), page.locator("#status"), page.locator("#undo"), page.locator("#formed-photos input:checked")];
    const again = message.getByRole("button", { name: "Try again" });
    const failed = "A part of Quilto couldn’t be loaded. Check your connection, then choose the photomosaic’s photo again";
    await expect(message).toBeHidden();
    await layoutButton(page).click();
    await expect(status).toHaveText(failed);
    await expect(message).toBeInViewport({ ratio: 1 });
    await expect(again).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#photomosaic-note")).toBeHidden();
    await page.locator('#layout [value="grid"]').click();
    await expect(message).toBeHidden();
    await page.keyboard.press("Control+z");
    await expect(message).toBeVisible();

    // It fails again. The message is there again, and the focus isn't lost.
    await again.focus();
    await page.keyboard.press("Enter");
    await expect(undo).toHaveAttribute("title", "Undo: Photo that the others form");
    await expect(status).toHaveText(failed);
    await expect(message).toBeVisible();
    expect(await page.evaluate(() => document.activeElement!.id)).toBe("collage");

    // The hint while a photo is cropped is in the same place, and nothing lies over it.
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.locator("[data-photo=crop]").click();
    const hint = page.locator("#crop-note");
    await expect(hint).toBeVisible();
    await expect(message).toBeHidden();
    await expect(hint).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(hint).toBeHidden();
    await expect(message).toBeVisible();
    await page.keyboard.press("Escape");

    await page.context().unroute(isWorker);
    if (width === 1280) {
      // The keys do the same on the photo that is chosen already.
      await photo.focus();
      await page.keyboard.press("Space");
    } else if (width === 390) {
      await photo.focus();
      await page.keyboard.press("Enter");
    } else if (width === 320) await photo.click();
    else await again.click();
    await isReady(page);
    await expect(message).toBeHidden();
    await expect(page.locator("#photomosaic-note")).toContainText("This gets better with more photos.");
  });
