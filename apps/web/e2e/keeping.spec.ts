import { expect, test } from "@playwright/test";
import type { BrowserContext, Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoFile } from "./generated-photos.ts";

const colors = ["#c02020", "#20a040", "#2050d0", "#e0b020", "#8020c0", "#20b0b0"];

test.beforeEach(({ page }) => page.goto("/"));

test("everything about a collage is back after a reload", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 5));
  await setSlider(page, "Space between photos", 6);
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.keyboard.press("Escape");
  await cropFirstPhoto(page);
  await section(page, "Size");
  await page.getByRole("radio", { name: "Post 4:5" }).click();
  await section(page, "Photo style");
  await setSlider(page, "Rounded corners", 12);
  await section(page, "Background");
  await page.getByRole("radio", { name: "Image", exact: true }).click();
  await page.locator("#background-file").setInputFiles((await generatePhotos(page, [{ name: "behind.jpg", width: 900, height: 600, color: "#305080", topColor: "#f0c080" }]))[0]!);
  await expect(page.locator("#background-summary")).toHaveText("Your image");
  await kept(page);
  const before = await screenshotOf(page);
  const summaries = await page.locator("aside .summary").allTextContents();

  await page.reload();
  await expectPhotos(page, 5);
  expect(await page.locator("aside .summary").allTextContents()).toEqual(summaries);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await expect(page.locator("#kept-note")).toBeHidden(); // Nothing to say about a reload.
  // Sharper copies can come in another size, which only softens edges inside the photos.
  await expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.005);
  // The originals are back too, not only the small copies.
  await exportPicture(page);
  // The image can be chosen again after another background.
  await section(page, "Background");
  await page.getByRole("radio", { name: "Image", exact: true }).click();
  await expect(page.getByRole("radio", { name: "behind.jpg" })).toBeChecked();
});

test("a photo's crop is back after a reload, and a reset one is not", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await cropFirstPhoto(page);
  await kept(page);
  const wholePhoto = async () => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Crop" }).click();
    await expect(page.locator("#crop-whole")).toBeVisible();
    return page.locator("#crop-whole").boundingBox();
  };
  const [before, picture] = [await wholePhoto(), await screenshotOf(page)];
  await page.reload();
  await expectPhotos(page, 3);
  await expect(page.locator("#photo-count")).toBeVisible();
  await page.waitForTimeout(300);
  expect(await wholePhoto()).toEqual(before);
  await expect.poll(async () => differentPart(page, picture, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.005);

  await page.getByRole("button", { name: "Reset" }).click();
  await kept(page);
  await page.reload();
  await expectPhotos(page, 3);
  await page.waitForTimeout(300);
  expect((await wholePhoto())!.width).toBeLessThan(before!.width / 1.5);
  await expect(page.getByRole("button", { name: "Reset" })).toBeDisabled();
});

test("a blurred photo stays behind the collage after it left the grid, and goes with the last photo", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 2));
  await section(page, "Background");
  await page.getByRole("radio", { name: "Photo", exact: true }).click();
  await page.locator("#background-choices label").first().click();
  await expect(page.locator("#background-summary")).toHaveText("Blurred photo");
  await removeFirstPhoto(page);
  await kept(page);
  await page.reload();
  await expectPhotos(page, 1);
  await expect(page.locator("#background-summary")).toHaveText("Blurred photo");
  await expect(page.locator("#kept-note")).toBeHidden();
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
  await exportPicture(page);

  await removeFirstPhoto(page);
  await expect(page.locator("#empty")).toBeVisible();
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(page.locator("#empty")).toBeVisible();
  await expect.poll(() => storedIds(page)).toEqual({ collages: 0, pictures: 0, originals: 0 });
});

test("a background image goes with the last photo", async ({ page }) => {
  await choose(page, await photos(page, 1));
  await section(page, "Background");
  await page.getByRole("radio", { name: "Image", exact: true }).click();
  await page.locator("#background-file").setInputFiles((await photos(page, 1, "behind"))[0]!);
  await expect(page.locator("#background-summary")).toHaveText("Your image");
  await kept(page);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
  await removeFirstPhoto(page);
  await expect(page.locator("#empty")).toBeVisible();
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect.poll(() => storedIds(page)).toEqual({ collages: 0, pictures: 0, originals: 0 });
});

test("a new visit says where the collage was kept, and new photos get along with the old ones", async ({ page, context }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await page.close();
  const next = await openTab(context);
  await expectPhotos(next, 3);
  await expect(next.locator("#kept-note")).toContainText("Your last collage is back. Only this browser has it, until you start over.");
  await choose(next, await photos(next, 2, "new"));
  await expectPhotos(next, 5);
  await expect(next.locator("#kept-note")).toBeHidden();
  await kept(next);
  await next.reload();
  await expectPhotos(next, 5);
  expect(await storedIds(next)).toMatchObject({ pictures: 5, originals: 5 });
});

test("a change just before leaving is kept, and leaving doesn't ask", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await page.getByRole("radio", { name: "Mosaic" }).click();
  await kept(page);
  let asked = 0;
  page.on("dialog", (dialog) => {
    asked++;
    void dialog.accept();
  });
  await page.reload();
  await expect(page.getByRole("radio", { name: "Mosaic" })).toBeChecked();
  expect(asked).toBe(0);
  await page.getByRole("radio", { name: "Grid" }).click();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Grid" })).toBeChecked();
});

test("leaving asks while the originals are still being copied", async ({ page }) => {
  await choose(page, await photos(page, 3));
  const asked = page.waitForEvent("dialog");
  void page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await kept(page);
});

test("Start over removes the photos, and Undo still brings them back", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await page.reload();
  await expectPhotos(page, 3);
  await page.clock.install();
  await page.getByRole("button", { name: "Start over" }).click();
  await page.clock.runFor(1000);
  await expect.poll(async () => (await storedIds(page)).collages).toBe(0);
  await page.locator("#undo-removal").click();
  await page.clock.runFor(1000);
  await kept(page);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });

  await page.getByRole("button", { name: "Start over" }).click();
  await page.clock.runFor(1000);
  await expect.poll(async () => (await storedIds(page)).collages).toBe(0);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(page.locator("#empty")).toBeVisible();
  await expect.poll(() => storedIds(page)).toEqual({ collages: 0, pictures: 0, originals: 0 });
});

test("photos are deleted a minute after they left the collage, and Undo keeps them again", async ({ page }) => {
  await page.route(/keeping-worker/, async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: (await answer.text()).replace(/6e4|60000|60_000/, "300") });
  });
  await page.reload();
  await choose(page, await photos(page, 3));
  await kept(page);
  await page.reload();
  await expectPhotos(page, 3);
  await page.getByRole("button", { name: "Start over" }).click();
  await expect.poll(() => storedIds(page)).toEqual({ collages: 0, pictures: 0, originals: 0 });
  await page.locator("#undo-removal").click();
  await expect.poll(() => storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  await kept(page);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expectPhotos(page, 3);
  await exportPicture(page);
});

test("two tabs keep a collage each", async ({ page, context }) => {
  test.slow();
  await choose(page, await photos(page, 2));
  await kept(page);
  const second = await openTab(context);
  await expect(second.locator("#empty")).toBeVisible();
  await choose(second, await photos(second, 4, "other"));
  await kept(second);
  await page.reload();
  await expectPhotos(page, 2);
  await second.reload();
  await expectPhotos(second, 4);

  // The next visit gets the latest one and hears of the other.
  await page.close();
  await second.close();
  const later = await openTab(context);
  await expectPhotos(later, 4);
  await expect(later.locator("#kept-note")).toContainText("Another collage is kept here too. A new tab opens it.");
  const another = await openTab(context);
  await expectPhotos(another, 2);
  await another.close();
  await later.getByRole("button", { name: "Delete the other" }).click();
  await expect.poll(() => storedIds(later)).toEqual({ collages: 1, pictures: 4, originals: 4 });
});

test("photos whose originals were not copied in time are shown and named", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await change(page, `
    const [key] = await ask(stores("originals").getAllKeys());
    stores("originals").delete(key);
    const keys = await ask(stores("pictures").getAllKeys());
    stores("pictures").delete(keys[1]); stores("originals").delete(keys[1]);`);
  await page.reload();
  await expectPhotos(page, 2);
  const note = page.locator("#kept-note");
  await expect(note).toContainText("1 photo couldn’t be brought back.");
  await expect(note).toContainText("Of 1 photo there is only a small copy");
  await expect(note.locator("li")).toHaveText(["photo-1.jpg", "photo-0.jpg"]);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await startExport(page);
  await expect(page.locator("#saving-result-text")).toContainText("photo-0.jpg");
});

test("a damaged small copy is made again from the original", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await change(page, `
    const keys = await ask(stores("pictures").getAllKeys());
    const first = await ask(stores("pictures").get(keys[0]));
    stores("pictures").put({ ...first, small: new Uint8Array(40) }, keys[0]);
    stores("pictures").put({ ...first, width: -4 }, keys[1]);`);
  await page.reload();
  await expectPhotos(page, 3);
  await expect(page.locator("#kept-note")).toBeHidden();
  await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
  await exportPicture(page);
});

test("a damaged collage opens with what can be read", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await page.getByRole("radio", { name: "Mosaic" }).click();
  await kept(page);
  await change(page, `
    const [key] = await ask(stores("collages").getAllKeys());
    const collage = await ask(stores("collages").get(key));
    stores("collages").put({ ...collage, choices: { ...collage.choices, background: { kind: "mesh", points: 7 }, size: 4, photoIds: "all" } }, key);`);
  await page.reload();
  await expectPhotos(page, 3);
  await expect(page.getByRole("radio", { name: "Mosaic" })).toBeChecked();
  await expect(page.locator("#kept-note")).toContainText("Some settings couldn’t be read");
  await page.reload();
  await expectPhotos(page, 3);
  await expect(page.locator("#kept-note")).toBeHidden();
});

test("a collage from a newer Quilto is left alone", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await change(page, `
    const [key] = await ask(stores("collages").getAllKeys());
    stores("collages").put({ ...(await ask(stores("collages").get(key))), format: 99 }, key);`);
  await page.reload();
  await expect(page.locator("#empty")).toBeVisible();
  await expect(page.locator("#kept-note")).toContainText("a collage from a newer Quilto");
  await choose(page, await photos(page, 1));
  await kept(page);
  expect(await storedIds(page)).toEqual({ collages: 2, pictures: 4, originals: 4 });
});

test("without room the collage works on, and says what won't be there next time", async ({ page }) => {
  await beforeKeepingWorker(page, `StorageManager.prototype.estimate = async () => ({ usage: 9_000_000, quota: 10_000_000 });`);
  await page.reload();
  await choose(page, await photos(page, 3));
  await expect(page.locator("#kept-note")).toContainText("There isn’t enough room to keep 3 photos. Next time, only small copies of them will be here.");
  await expect(page.locator("#keeping")).toHaveText("Not all kept");
  await page.getByRole("radio", { name: "Grid" }).click();
  await exportPicture(page);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expectPhotos(page, 3);
  await expect(page.getByRole("radio", { name: "Grid" })).toBeChecked();
});

for (const [name, script] of [
  ["a full disk", `IDBObjectStore.prototype.put = function () { this.transaction.abort(); throw new DOMException("", "QuotaExceededError"); };`],
  ["a browser without storage", `IDBFactory.prototype.open = () => { throw new DOMException("", "SecurityError"); };`],
  ["a worker that fails to start", `throw new Error("no");`],
] as const)
  test(`${name}: the collage works, and it is said that it won't be kept`, async ({ page }) => {
    await beforeKeepingWorker(page, script);
    await page.reload();
    await choose(page, await photos(page, 2));
    await expect(page.locator("#kept-note")).toContainText("This browser can’t keep the collage, so it won’t be here next time.");
    await expect(page.locator("#keeping")).toHaveText("Not kept");
    await page.getByRole("radio", { name: "Grid" }).click();
    await exportPicture(page);
  });

test("nothing is written while a slider is held", async ({ page }) => {
  await choose(page, await photos(page, 2));
  await kept(page);
  const changedAt = () => read(page, `(await ask(stores("collages").getAll()))[0].changedAt`);
  const before = await changedAt();
  const thumb = (await page.locator("#gap ui-slider-thumb").boundingBox())!;
  await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 2; i++) {
    await page.mouse.move(thumb.x + i * 20, thumb.y + 5, { steps: 4 });
    await page.waitForTimeout(900); // Longer than a change takes to settle.
  }
  expect(await changedAt()).toBe(before);
  await page.mouse.up();
  await expect.poll(changedAt).toBeGreaterThan(before as number);
});

async function removeFirstPhoto(page: Page): Promise<void> {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
}

/** Enlarges it twice and moves it down and to the right. */
async function cropFirstPhoto(page: Page): Promise<void> {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Crop" }).click();
  for (let i = 0; i < 8; i++) await page.keyboard.press("+");
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowDown");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}

async function openTab(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto("/");
  return page;
}

function photos(page: Page, count: number, name = "photo"): Promise<PhotoFile[]> {
  return generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${name}-${i}.jpg`, width: i % 2 ? 600 : 900, height: 700, color: colors[i % colors.length]!, topColor: "#f4f0e0" })));
}

async function choose(page: Page, files: readonly PhotoFile[]): Promise<void> {
  await page.locator("#choose-photos").setInputFiles([...files]);
  await expect(page.locator("#photo-count")).toBeVisible();
}

async function expectPhotos(page: Page, count: number): Promise<void> {
  await expect(page.locator("#photo-count")).toHaveText(count === 1 ? "1 photo" : `${count} photos`);
}

async function kept(page: Page): Promise<void> {
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 });
}

async function section(page: Page, name: string): Promise<void> {
  await page.locator("aside > details > summary", { hasText: name }).click();
}

async function setSlider(page: Page, name: string, presses: number): Promise<void> {
  await page.getByRole("slider", { name }).focus();
  for (let i = 0; i < presses; i++) await page.keyboard.press("ArrowRight");
}

async function screenshotOf(page: Page): Promise<Buffer> {
  return page.locator("#collage").screenshot();
}

/** Part of the pixels that differ by more than 40 of 255. */
function differentPart(page: Page, ...pictures: readonly [Buffer, Buffer]): Promise<number> {
  return page.evaluate(async (files) => {
    const [one, other] = await Promise.all(files.map(async (file) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    })) as [Uint8ClampedArray, Uint8ClampedArray];
    if (one.length !== other.length) return 1;
    let count = 0;
    for (let i = 0; i < one.length; i += 4) if ([0, 1, 2].some((part) => Math.abs(one[i + part]! - other[i + part]!) > 40)) count++;
    return count / (one.length / 4);
  }, pictures.map((picture) => picture.toString("base64")));
}

async function startExport(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("button", { name: "Save image" }).click();
}

async function exportPicture(page: Page): Promise<void> {
  await Promise.all([page.waitForEvent("download"), startExport(page)]);
}

/** Runs `script` in the database. `stores` gives a store by name, and `ask` waits for a request. */
function change(page: Page, script: string): Promise<unknown> {
  return page.evaluate(`(async () => {
    const ask = (request) => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const database = await ask(indexedDB.open("quilto"));
    const transaction = database.transaction(["collages", "pictures", "originals"], "readwrite");
    const stores = (name) => transaction.objectStore(name);
    const done = new Promise((resolve) => (transaction.oncomplete = resolve));
    const result = await (async () => { ${script} })();
    await done;
    database.close();
    return result;
  })()`);
}

const read = (page: Page, value: string) => change(page, `return ${value}`);

async function storedIds(page: Page): Promise<{ collages: number; pictures: number; originals: number }> {
  return (await change(page, `return { collages: await ask(stores("collages").count()), pictures: await ask(stores("pictures").count()), originals: await ask(stores("originals").count()) }`)) as never;
}

async function beforeKeepingWorker(page: Page, script: string): Promise<void> {
  await page.route(/keeping-worker/, async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: `${script}\n${await answer.text()}` });
  });
}
