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
  await expect(page.locator("#status")).toHaveText("The photomosaic is ready");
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
  return page.locator("#collage").screenshot({ animations: "disabled" });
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

  await page.getByRole("slider", { name: "Likeness" }).press("End");
  const [moreUpper, moreLower] = await halves(page);
  expect(moreLower - moreUpper).toBeGreaterThan(lower - upper + 5);
  await expect(page.locator("#export")).toBeEnabled(); // Nothing is matched again.

  await page.locator("#formed-photos").getByRole("radio").nth(3).check();
  await expect(page.locator("#status")).toHaveText("The photomosaic is ready");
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
  await expect(page.locator("#status")).toHaveText("The photomosaic is ready");
  await expect(row.first()).toBeChecked();
});

test("a face that is found later leaves the small photos where they are, also after Undo", async ({ page }) => {
  test.slow();
  const findFaces = await holdFaceSearch(page);
  await open(page, 70);
  const first = await collagePicture(page);
  await findFaces();
  const changed = async () => changedTiles(page, first, await collagePicture(page));
  await expect.poll(changed).toBeGreaterThan(0); // The picture moves a little, and the tints with it.
  expect(await changed()).toBeLessThan(200);
  await expect(page.locator("#export")).toBeEnabled();
  const withFace = await collagePicture(page);
  await page.locator("#formed-photos").getByRole("radio").nth(3).check();
  await expect(page.locator("#status")).toHaveText("The photomosaic is ready");
  await undo(page).click();
  expect(await changedTiles(page, withFace, await collagePicture(page))).toBe(0);
});

for (const isLate of [false, true]) {
  test(`a person low in an upright photo can be recognized without Shuffle${isLate ? ", also when the face is found late" : ""}`, async ({ page }) => {
    test.slow();
    const findFaces = isLate ? await holdFaceSearch(page) : undefined;
    // Its middle shows the dark wall, and only the part around the face is light everywhere.
    const upright: PhotoSpec = { name: "upright.jpg", width: 400, height: 600, color: "#f0e0c0", topColor: "#102040", face: [0.5, 0.8, 0.2] };
    await add(page, [upright, ...specs(70, 1)], 71);
    await layoutButton(page).click();
    await formed(page, "upright.jpg").check();
    await expect(page.locator("#status")).toHaveText("The photomosaic is ready");
    if (findFaces) {
      await expect.poll(async () => (await halves(page))[0]).toBeLessThan(120);
      await findFaces();
    }
    await expect.poll(async () => (await halves(page))[0]).toBeGreaterThan(180); // With other tints alone it gets to 151.
    await expect(page.locator("#export")).toBeEnabled();
    const person = await collagePicture(page);
    await page.locator("#formed-photos").getByRole("radio").nth(3).check();
    await expect(page.locator("#status")).toHaveText("The photomosaic is ready");
    await undo(page).click();
    expect(await changedTiles(page, person, await collagePicture(page))).toBe(0);
  });
}

test("a photo in the mosaic can be locked, and it stays there through Shuffle", async ({ page }) => {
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
  await lock.click();
  await expect(lock).toHaveAccessibleName("Unlock");
  await page.locator("[data-photo=done]").click();
  const before = await collagePicture(page);
  await page.locator("#shuffle").click();
  // The new mosaic is there when it has been calculated. On a busy machine that takes a while.
  await expect.poll(async () => changedTiles(page, before, await collagePicture(page)), { timeout: 20_000 }).toBeGreaterThan(500);
  await page.mouse.click(at.x, at.y);
  await expect(lock).toHaveAccessibleName("Unlock");
});

test("adding a photo leaves the mosaic nearly as it was, and it is the same after a visit, also when a face is found only then", async ({ page }) => {
  test.slow();
  const findFaces = await holdFaceSearch(page);
  await open(page, 65);
  const first = await collagePicture(page);
  await add(page, specs(1, 65), 66);
  await expect(page.locator("#export")).toBeEnabled();
  const before = await collagePicture(page);
  expect(await changedTiles(page, first, before)).toBeLessThan(3);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("66 photos");
  await expect(page.locator("#export")).toBeEnabled();
  expect(await changedTiles(page, before, await collagePicture(page))).toBe(0);
  await findFaces();
  const changed = async () => changedTiles(page, before, await collagePicture(page));
  await expect.poll(changed).toBeGreaterThan(0); // The tints follow the picture, which moves a little.
  expect(await changed()).toBeLessThan(200);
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
