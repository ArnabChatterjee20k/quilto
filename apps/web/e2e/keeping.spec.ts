import { mkdir, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { placeLayout } from "@quilto/engine";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import { adjusting } from "./adjusting.ts";
import { beforeWorker } from "./before-worker.ts";
import { holdFaceFinder } from "./face-finder.ts";
import { showBothFrames } from "./frames.ts";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoFile } from "./generated-photos.ts";
import { dropLateAnswers } from "./late-answers.ts";
import { removeAllPhotos } from "./removing-photos.ts";

/** For a worker. */
const NEVER_ANSWERS = `addEventListener("message", (event) => event.stopImmediatePropagation());`;

const colors = ["#c02020", "#20a040", "#2050d0", "#e0b020", "#8020c0", "#20b0b0"];

test.beforeEach(({ page }) => page.goto("/"));
test.afterEach(dropLateAnswers);

test("everything about a collage is back after a reload", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 5));
  await expect(page.locator("#status")).toHaveText("Added 5 photos"); // Its end would stop the crop.
  await setSlider(page, "Gap", 6);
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
  await setSlider(page, "Corners", 12);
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
  await expect(page.locator("#status")).toHaveText("Added 3 photos"); // Its end would stop the crop.
  await cropFirstPhoto(page);
  await kept(page);
  const wholePhoto = async () => {
    await page.evaluate(() => performance.clearMarks("photos-sharp"));
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Crop" }).click();
    await expect(page.locator("#crop-whole")).toBeVisible();
    // Until then its edges are softer, and a picture of that would never be the same as a sharp one.
    await page.waitForFunction(() => performance.getEntriesByName("photos-sharp").length > 0 || null, undefined, { timeout: 15_000 });
    return page.locator("#crop-whole").boundingBox();
  };
  const [before, picture] = [await wholePhoto(), await screenshotOf(page)];
  await page.reload();
  await expectPhotos(page, 3);
  expect(await wholePhoto()).toEqual(before);
  await expect.poll(async () => differentPart(page, picture, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.005);

  await page.getByRole("button", { name: "Reset" }).click();
  await kept(page);
  await page.reload();
  await expectPhotos(page, 3);
  expect((await wholePhoto())!.width).toBeLessThan(before!.width / 1.5);
  await expect(page.getByRole("button", { name: "Reset" })).toBeDisabled();
});

for (const unreadable of [0, 2]) {
  test(`a crop ${unreadable ? "ends when other" : "goes on when all"} photos of an earlier visit ${unreadable ? "turn out to be unreadable" : "have come back"}`, async ({ page }) => {
    await choose(page, await photos(page, 5));
    await expect(page.locator("#status")).toHaveText("Added 5 photos");
    await kept(page);
    // Their small copies wait until the crop has begun.
    await beforeKeepingWorker(page, `{
      const send = self.postMessage.bind(self);
      self.postMessage = (news, options) => {
        if (!news.thumbnails) return send(news, options);
        for (const thumbnail of news.thumbnails.slice(0, ${unreadable})) thumbnail.bitmap = null;
        new BroadcastChannel("crop has begun").onmessage = () => send(news);
      };
    }`);
    await page.route(/photo-worker/, async (route) => {
      const answer = await route.fetch({ maxRetries: 3 });
      await route.fulfill({ response: answer, body: `self.createImageBitmap = () => Promise.reject(new Error("no"));\n${await answer.text()}` });
    });
    await page.reload();
    await expectPhotos(page, 5);
    await nextFrame(page);
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await page.getByRole("button", { name: "Crop" }).click();
    await page.keyboard.press("+");
    await nextFrame(page);
    const cropped = page.locator("#crop-whole");
    const before = await cropped.boundingBox();
    expect(before).not.toBeNull();
    expect(await page.evaluate(() => performance.getEntriesByName("import-finished").length)).toBe(0);

    await page.evaluate(() => new BroadcastChannel("crop has begun").postMessage(""));
    await expect.poll(() => page.evaluate(() => performance.getEntriesByName("import-finished").length)).toBe(1);
    await expectPhotos(page, 5 - unreadable);
    await nextFrame(page);
    if (unreadable) await expect(cropped).toBeHidden();
    else expect(await cropped.boundingBox()).toEqual(before);
  });
}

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

test("a background picture that can't be read in one visit stays kept, and is back in the next", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 2));
  await section(page, "Background");
  await page.getByRole("radio", { name: "Image", exact: true }).click();
  await page.locator("#background-file").setInputFiles((await photos(page, 1, "behind"))[0]!);
  const summary = page.locator("#background-summary");
  await expect(summary).toHaveText("Your image");
  await kept(page);
  const failing = (name: string) => beforeKeepingWorker(page, `{
    const { arrayBuffer } = Blob.prototype;
    Blob.prototype.arrayBuffer = async function () {
      const bytes = await arrayBuffer.call(this);
      if (new TextDecoder().decode(bytes.slice(0, 200)).includes(${JSON.stringify(name)})) throw new DOMException("no", "NotReadableError");
      return bytes;
    };
  }`);
  const reload = async (stored: number) => {
    await page.reload();
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 });
    expect(await storedIds(page)).toEqual({ collages: 1, pictures: stored, originals: stored });
  };

  // What is stored of the image itself. The collage isn't shown without it.
  await failing("behind-0");
  await page.reload();
  await expect(page.locator("#kept-note")).toContainText("Your collage couldn’t be opened. It is still kept on this device.");
  await expect(page.locator("#empty")).toBeVisible();
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  await page.unroute(/keeping-worker/);
  await page.locator("button.kept-collage").click();
  await expect(summary).toHaveText("Your image");
  await expect(page.locator("#background-problem")).toBeHidden();

  // Only its original.
  await page.route(/background-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, body: `self.createImageBitmap = async () => { throw new Error("no"); };\n${await answer.text()}` });
  });
  await reload(3);
  await expect(page.locator("#background-problem")).toHaveText("“behind-0.jpg” can’t be read any more, so a small copy is shown.");
  await expect(summary).toHaveText("Your image");
  await setSlider(page, "Padding", 1);
  await kept(page);
  await page.unroute(/background-worker/);
  await reload(3);
  await expect(summary).toHaveText("Your image");
  await expect(page.locator("#background-problem")).toBeHidden();
  await exportPicture(page);

  // A photo that is only behind the collage.
  await section(page, "Background");
  await page.getByRole("radio", { name: "Photo", exact: true }).click();
  await page.locator("#background-choices label").first().click();
  await expect(summary).toHaveText("Blurred photo");
  await removeFirstPhoto(page);
  await kept(page);
  await page.goto("/"); // So the image is not needed any more.
  await reload(2);
  await failing("photo-0");
  await reload(2);
  await expect(summary).toHaveText("Blurred photo");
  await setSlider(page, "Padding", 1);
  await kept(page);
  await exportPicture(page);
  await page.unroute(/keeping-worker/);
  await reload(2);
  await expect(summary).toHaveText("Blurred photo");
  await expect(page.locator("#kept-note")).toBeHidden();
  await exportPicture(page);
});

test("a background image of which only a small copy is kept is said to be incomplete", async ({ page }) => {
  await choose(page, await photos(page, 1));
  await section(page, "Background");
  await page.getByRole("radio", { name: "Image", exact: true }).click();
  await page.locator("#background-file").setInputFiles((await photos(page, 1, "behind"))[0]!);
  await kept(page);
  await change(page, `for (const key of await ask(stores("originals").getAllKeys())) if (key[1].startsWith("image-")) stores("originals").delete(key);`);
  await page.reload();
  await expect(page.locator("#keeping")).toHaveText("Not all kept");
  await expect(page.locator("#keeping-where")).toHaveText("The background image is not kept in full. Choose it again before you export.");
});

test("only a collage that takes a while to open says so", async ({ page }) => {
  await page.addInitScript(() => {
    addEventListener("DOMContentLoaded", () => {
      const opening = document.querySelector<HTMLElement>("#opening")!;
      new MutationObserver(() => opening.hidden || document.body.setAttribute("data-said-opening", "")).observe(opening, { attributes: true });
    });
  });
  await beforeKeepingWorker(page, `{
    const { arrayBuffer } = Blob.prototype;
    // Only whole files. Single bytes are read to see whether a file can be read at all.
    Blob.prototype.arrayBuffer = async function () { if (this.size > 1) await new Promise((resolve) => setTimeout(resolve, 2500)); return arrayBuffer.call(this); };
    const { open } = IDBFactory.prototype;
    IDBFactory.prototype.open = function (...args) { const until = Date.now() + 1000; while (Date.now() < until); return open.apply(this, args); };
  }`);
  const opening = page.locator("#opening");
  await page.reload();
  await expect(page.locator("#empty")).toBeVisible();
  await expect(opening).toBeHidden();
  await expect(page.locator("body")).not.toHaveAttribute("data-said-opening"); // Nothing is there to open.

  await choose(page, await photos(page, 3));
  await kept(page);
  await page.reload({ waitUntil: "commit" });
  await expect(opening).toHaveText("Opening your collage…");
  await expect(opening).toBeVisible();
  await expect(page.locator("#status")).toHaveText("Opening your collage…");
  await expect(page.locator("#empty")).toBeHidden();
  await expectPhotos(page, 3);
  await expect(opening).toBeHidden();
  await expect(page.locator("#status")).toHaveText("All photos are open");
});

for (const width of [390, 1280])
  test(`at ${width} px, photos that take a while to come back are counted, also above the buttons of a picked one, and Export says what it waits for`, async ({ page, context }) => {
    test.slow();
    await choose(page, await photos(page, 4));
    await kept(page);
    const button = page.locator("#export");
    await expect(button).toHaveAttribute("title", "");
    await page.close();

    const next = await context.newPage();
    await next.setViewportSize({ width, height: 844 });
    await beforeKeepingWorker(next, `{
      const isAsked = new Promise((resolve) => (new BroadcastChannel("go-on").onmessage = resolve));
      const { createImageBitmap } = self;
      self.createImageBitmap = async (...args) => { await isAsked; return createImageBitmap(...args); };
    }`);
    await next.goto("/");
    const [bar, note, status, exportButton] = [next.locator("#import-progress"), next.locator("#kept-note"), next.locator("#status"), next.locator("#export")];
    await expect(bar).toContainText("Opening your photos.");
    await expect(bar).toContainText("0 of 4");
    await expect(bar).toHaveAccessibleName("Opening your photos");
    await expect(note).toBeHidden(); // It has time.
    await expect(status).toHaveText("Your last collage is back. It stays on this device. Your photos are still being opened.");
    await expect(exportButton).toBeDisabled();
    await expect(exportButton).toHaveAccessibleDescription("Your photos are still being opened.");

    await next.locator("#collage").focus();
    await next.keyboard.press("Enter");
    const toolbar = next.locator("#photo-toolbar");
    await expect(toolbar).toBeVisible();
    await expect(next.locator("#import-count")).toBeVisible();
    await expect(async () => {
      const [upper, lower] = [(await bar.boundingBox())!, (await toolbar.boundingBox())!];
      expect(upper.y + upper.height).toBeLessThanOrEqual(lower.y);
      expect(upper.width).toBeLessThan(330);
    }).toPass();
    await next.keyboard.press("Escape");

    await next.evaluate(() => new BroadcastChannel("go-on").postMessage(""));
    await expect(bar).toBeHidden();
    await expect(status).toHaveText("All photos are open");
    await expect(exportButton).toBeEnabled();
    await expect(exportButton).toHaveAttribute("title", "");
    await expect(note).toContainText("Your last collage is back.");

    // The same when it is opened from the list, but a new collage has nothing to count.
    await next.locator("#new-collage").click();
    await expect(next.locator("#empty")).toBeVisible();
    await next.waitForTimeout(1200);
    await expect(bar).toBeHidden();
    await expect(exportButton).toHaveAttribute("title", "");
    await next.locator("button.kept-collage").click();
    await expect(bar).toContainText("0 of 4");
    await expect(status).toHaveText("Your collage is open. Its photos are still being opened.");
    if (width === 1280) {
      // Only what is added meanwhile counts as added.
      await next.locator("#choose-photos").setInputFiles((await photos(next, 6)).slice(4));
      await expect(next.locator("#photo-count")).toHaveText("6 photos");
    }
    await next.evaluate(() => new BroadcastChannel("go-on").postMessage(""));
    await expect(status).toHaveText(width === 1280 ? "Added 2 photos" : "All photos are open");
    await expect(bar).toBeHidden();
  });

test("photos that come back at once are not counted", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await page.addInitScript(() => {
    addEventListener("DOMContentLoaded", () => {
      const bar = document.querySelector<HTMLElement>("#import-progress")!;
      new MutationObserver(() => bar.hidden || document.body.setAttribute("data-was-counted", "")).observe(bar, { attributes: true });
      // The page's own second goes by later than the photos come, also on a busy machine.
      const { setTimeout } = window;
      window.setTimeout = ((run: () => void, ms?: number) => setTimeout(run, ms === 1000 ? 5000 : ms)) as typeof window.setTimeout;
    });
  });
  await page.reload();
  await expect(page.locator("#export")).toBeEnabled();
  await page.waitForTimeout(5500);
  await expect(page.locator("body")).not.toHaveAttribute("data-was-counted");
});

test("a new visit says where the collage was kept, and new photos get along with the old ones", async ({ page, context }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await page.close();
  const next = await openTab(context);
  await expectPhotos(next, 3);
  await expect(next.locator("#kept-note")).toContainText("Your last collage is back. It stays on this device.");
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
  await page.getByRole("radio", { name: "Patchwork", exact: true }).click();
  await kept(page);
  let asked = 0;
  page.on("dialog", (dialog) => {
    asked++;
    void dialog.accept();
  });
  await page.reload();
  await expect(page.getByRole("radio", { name: "Patchwork", exact: true })).toBeChecked();
  expect(asked).toBe(0);
  await page.getByRole("radio", { name: "Grid" }).click();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Grid" })).toBeChecked();
});

test("a click is kept although the worker ends before it hears that the page goes", async ({ page }) => {
  // Firefox and WebKit do that on some reloads. And nothing here may depend on how long the click takes.
  await page.addInitScript(() => {
    const { setTimeout: later } = window;
    window.setTimeout = ((run: () => void, delay = 0, ...rest: []) => (delay === 500 && "waitsLong" in window ? 0 : later(run, delay, ...rest))) as typeof setTimeout;
    const { postMessage } = Worker.prototype;
    let isGoing = false;
    addEventListener("pagehide", () => (isGoing = true));
    document.addEventListener("visibilitychange", () => (isGoing = true));
    Worker.prototype.postMessage = function (...input: [unknown]) { if (!isGoing) postMessage.apply(this, input); };
  });
  await page.reload();
  await choose(page, await photos(page, 3));
  await kept(page);
  await page.evaluate(() => Object.assign(window, { waitsLong: true })); // What waits for half a second never comes.
  await page.getByRole("radio", { name: "Patchwork", exact: true }).click();
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(page.getByRole("radio", { name: "Patchwork", exact: true })).toBeChecked();
});

test("in WebKit the choices are bytes, a frame of the page keeps them until the page goes, and Back loads it again", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "vendor", { get: () => "Apple Computer, Inc." }));
  await page.reload();
  await choose(page, await photos(page, 3));
  await page.getByRole("radio", { name: "Patchwork", exact: true }).click();
  await kept(page);
  const areBytes = () => page.evaluate(() => new Promise((resolve) => {
    const opening = indexedDB.open("quilto");
    opening.onsuccess = () => {
      const asked = opening.result.transaction("collages").objectStore("collages").getAll();
      asked.onsuccess = () => {
        opening.result.close();
        resolve(asked.result.map(({ data }: { data: unknown }) => data instanceof Uint8Array));
      };
    };
  }));
  expect(await areBytes()).toEqual([true]);

  await expect(page.locator("iframe")).toHaveCount(1);
  await page.evaluate(() => void dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await expect(page.locator("iframe")).toHaveCount(0);
  await Promise.all([page.waitForEvent("load"), page.evaluate(() => void setTimeout(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))))]);
  await expectPhotos(page, 3);
  await expect(page.getByRole("radio", { name: "Patchwork", exact: true })).toBeChecked();

  await page.locator("#new-collage").click();
  await copyButton(page).click();
  await expect.poll(() => areBytes().catch(() => "The page is loading")).toEqual([true, true]);
});

for (const vendor of ["Apple Computer, Inc.", "Google Inc."])
  test(`what is kept changes on requests of its own page only, ${vendor}`, async ({ page, context, baseURL }) => {
    test.slow();
    await context.addInitScript((vendor) => Object.defineProperty(Navigator.prototype, "vendor", { get: () => vendor }), vendor);
    await context.route(/face-worker/, (route) => route.abort()); // Faces that are found are kept later, at some time or other.
    await page.reload();
    await choose(page, await photos(page, 2));
    await kept(page);
    await Promise.all([page.waitForEvent("load"), page.locator("#new-collage").click()]);
    await choose(page, await photos(page, 3));
    await kept(page);
    await page.close();

    await context.route("http://another.test/", (route) => route.fulfill({ contentType: "text/html", body: "<p>Another page</p>" }));
    await context.route("**/without-the-app", (route) => route.fulfill({ contentType: "text/html", body: "<p>The storage of Quilto, without Quilto</p>" }));
    const other = await context.newPage();
    await other.goto("http://another.test/");
    const [quilto] = await Promise.all([context.waitForEvent("page"), other.evaluate((url) => void Object.assign(window, { quilto: open(url, "quilto") }), baseURL!)]);
    await expectPhotos(quilto, 3);
    await kept(quilto, 2000);
    const beside = await context.newPage();
    await beside.goto("/without-the-app");
    const everything = () => change(beside, `
      const all = {};
      for (const name of ["collages", "pictures", "originals"]) {
        const [keys, values] = [await ask(stores(name).getAllKeys()), await ask(stores(name).getAll())];
        keys.forEach((key, i) => (all[name + " " + key] = values[i]));
      }
      const bytesOf = async (value) => value instanceof Blob ? [...new Uint8Array(await value.arrayBuffer())].join() : ArrayBuffer.isView(value) ? value.join() : value && typeof value === "object" ? Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, one]) => [key, await bytesOf(one)]))) : value;
      const result = {};
      later = async () => { Object.assign(result, await bytesOf(all)); };
      return result;`) as Promise<Record<string, unknown>>;
    // The small picture of the collage comes a little later.
    let before = await everything();
    await expect.poll(async () => {
      const last = before;
      before = await everything();
      return JSON.stringify(last) === JSON.stringify(before);
    }, { intervals: [3000], timeout: 30_000 }).toBe(true);
    expect(Object.keys(before).length).toBeGreaterThanOrEqual(12); // 2 collages, and 5 photos with a small copy each.
    const collages = (await read(beside, `await (async () => { const ids = await ask(stores("collages").getAllKeys()); const all = await ask(stores("collages").getAll()); return ids.map((id, i) => ({ id, changedAt: all[i].changedAt, photoCount: 2, hasPicture: false })); })()`)) as { id: string }[];
    expect(collages).toHaveLength(2);

    const sentTo = await other.evaluate((collages) => {
      const { quilto } = window as unknown as { quilto: Window };
      const photo = new File(["x"], "x.jpg", { type: "image/jpeg" });
      const requests = [
        ...collages.flatMap((other) => [
          { task: "delete other collage", other }, { task: "copy other collage", id: other.id }, { task: "bring back other collage", id: other.id },
          { task: "open", wantedId: other.id, lastOpenId: other.id, asksForRoom: false, isWebKit: true },
        ]),
        { task: "keep choices", choices: { photoIds: [] }, photoNames: [] }, { task: "keep picture", id: "photo-0", picture: { width: 1, height: 1 }, file: photo },
        { task: "keep faces", id: "photo-0", faces: [] }, { task: "keep original", id: "photo-0", file: photo }, { task: "keep collage picture", picture: photo },
        { task: "tell room", bytes: 0 }, { task: "send thumbnails", ids: ["photo-0"] }, { task: "list other collages" }, { task: "tell when settled" },
        { task: "start anew" }, { task: "finish", mayComeBack: false }, { task: "prepare to close" },
        // What the page hears from its worker.
        { collageId: "another" }, { others: [] }, { opened: { collageId: "another", missing: [] } }, { state: { kind: "not kept" } },
      ];
      const windows = Array.from({ length: quilto.length }, (_, i) => quilto[i]!);
      for (const name of ["keeping", "frame", "iframe", "worker"]) try {
        const named = (quilto as unknown as Record<string, Window | undefined>)[name];
        if (named) windows.push(named);
      } catch {} // There is none of that name.
      for (const each of [quilto, ...windows]) for (const request of requests) each.postMessage(request, "*");
      return windows.length;
    }, collages);
    expect(sentTo).toBe(vendor.startsWith("Apple") ? 1 : 0);
    await quilto.waitForTimeout(2000);
    await expect(quilto.locator("#keeping")).toHaveText("Kept on this device");
    await expectPhotos(quilto, 3);
    await quilto.close();
    await beside.waitForTimeout(1000);
    const after = await everything();
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(Object.keys(before).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]))).toEqual([]);
    const later = await openTab(context);
    await expectPhotos(later, 3);
  });

for (const vendor of ["Apple Computer, Inc.", "Google Inc."])
  test(`leaving asks as soon as photos are there, although the storage hasn't answered, ${vendor}`, async ({ page }) => {
    await page.addInitScript((vendor) => {
      Object.defineProperty(Navigator.prototype, "vendor", { get: () => vendor });
      const asks = () => !dispatchEvent(new Event("beforeunload", { cancelable: true }));
      const wasAsked: boolean[] = [];
      Object.assign(window, { wasAsked });
      addEventListener("DOMContentLoaded", () => {
        const count = document.getElementById("photo-count")!;
        const look = () => {
          if (count.textContent !== "3 photos") return void requestAnimationFrame(look);
          const until = performance.now() + 1500; // Then the originals are copied, and after that it doesn't ask.
          const again = () => { wasAsked.push(asks()); if (performance.now() < until && document.getElementById("keeping")!.textContent !== "Kept on this device") requestAnimationFrame(again); };
          again();
        };
        look();
      });
    }, vendor);
    await page.reload();
    await choose(page, await photos(page, 3));
    await kept(page);
    const wasAsked = await page.evaluate(() => (window as unknown as { wasAsked: boolean[] }).wasAsked);
    expect(wasAsked.length).toBeGreaterThan(1);
    expect(wasAsked.slice(0, -1)).not.toContain(false); // The last one can be just after it was kept.
  });

test("leaving asks from the moment photos are chosen until they are kept, also when the storage says late that there were none", async ({ page }) => {
  await page.addInitScript(() => {
    // "There are no photos", from before they were chosen, arrives right after the page has sent them, and what follows it later still.
    const { postMessage } = Worker.prototype;
    const { get, set } = Object.getOwnPropertyDescriptor(Worker.prototype, "onmessage")!;
    let keeper: Worker | undefined;
    let held: (() => void)[] | undefined;
    let isDone = false;
    const letGo = () => {
      isDone = true;
      setTimeout(() => {
        held!.shift()!();
        look(); // At this very moment, because what the page sends next can make it ask again (#1026).
      });
      setTimeout(() => {
        for (const tell of held!) tell();
        held = undefined;
      }, 700);
    };
    Object.defineProperty(Worker.prototype, "onmessage", { get, set(this: Worker, take: (event: MessageEvent) => void) {
      set!.call(this, (event: MessageEvent) => {
        if (this === keeper && event.data.state?.kind === "empty" && !isDone && !held) {
          held = [() => take.call(this, event)];
          Object.assign(window, { isHeld: true });
        } else if (this === keeper && held) held.push(() => take.call(this, event));
        else take.call(this, event);
      });
    } });
    Worker.prototype.postMessage = function (this: Worker, message: { task?: string; choices?: { photoIds: readonly string[] } }, ...rest: never[]) {
      if (message.task === "open") keeper = this;
      if (message.task === "keep choices" && message.choices!.photoIds.length > 0 && held && !isDone) letGo();
      postMessage.call(this, message, ...rest);
    };
    const wasAsked: string[] = [];
    Object.assign(window, { wasAsked });
    const look = () => {
      const keeping = document.getElementById("keeping")!.textContent;
      if (keeping === "Kept on this device") return false;
      const asks = !dispatchEvent(new Event("beforeunload", { cancelable: true }));
      const seen = `${document.getElementById("photo-count")!.textContent!.trim()}, ${keeping || "nothing said"}: ${asks ? "asks" : "doesn't ask"}`;
      if (wasAsked.at(-1) !== seen) wasAsked.push(seen);
      return true;
    };
    addEventListener("change", ({ target }) => {
      if ((target as Element).id !== "choose-photos") return;
      const lookAgain = () => void (look() && setTimeout(lookAgain));
      setTimeout(lookAgain);
    });
  });
  await page.reload();
  await page.waitForFunction(() => "isHeld" in window); // Or the photos can be there first, and then it never says so.
  await choose(page, await photos(page, 3));
  await kept(page);
  const wasAsked = await page.evaluate(() => (window as unknown as { wasAsked: string[] }).wasAsked);
  expect(wasAsked).toContain("3 photos, nothing said: asks");
  expect(wasAsked.filter((seen) => seen.endsWith("doesn't ask"))).toEqual([]);
});

test("leaving asks while the originals are still being copied", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape"); // WebKit asks only somebody who did something.
  const asked = page.waitForEvent("dialog");
  void page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await kept(page);
});

test("a collage goes with its last photo, and Undo still brings it back", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await page.clock.install();
  await page.reload();
  await expectPhotos(page, 3);
  const bringBack = await removeAllPhotos(page);
  await page.clock.runFor(1000);
  await expect.poll(async () => (await storedIds(page)).collages).toBe(0);
  await bringBack();
  await page.clock.runFor(1000);
  await kept(page);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });

  await removeAllPhotos(page);
  await page.clock.runFor(1000);
  await expect.poll(async () => (await storedIds(page)).collages).toBe(0);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(page.locator("#empty")).toBeVisible();
  await expect.poll(() => storedIds(page)).toEqual({ collages: 0, pictures: 0, originals: 0 });
});

test("before a program closes, removed photos and saved pictures are deleted at once", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await exportPicture(page);
  await removeFirstPhoto(page);
  await page.evaluate(() => window.prepareToClose());
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
  expect(await savedPictures(page)).toEqual([]);
  await page.reload();
  await expectPhotos(page, 2);
  await removeAllPhotos(page);
  await page.evaluate(() => window.prepareToClose());
  expect(await storedIds(page)).toEqual({ collages: 0, pictures: 0, originals: 0 });
});

/** Three photos, while the first original is being copied until `goOn`. */
async function chooseWhileCopying(page: Page): Promise<{ goOn: () => Promise<void> }> {
  await beforeKeepingWorker(page, `{
    const { estimate } = StorageManager.prototype;
    const goesOn = new Promise((resolve) => (new BroadcastChannel("go on").onmessage = resolve));
    StorageManager.prototype.estimate = async function () { // Asked before each original.
      new BroadcastChannel("copying").postMessage("");
      await goesOn;
      return estimate.call(this);
    };
  }`);
  await page.reload();
  await page.evaluate(() => new BroadcastChannel("copying").addEventListener("message", () => document.body.setAttribute("data-copying", "")));
  await choose(page, await photos(page, 3));
  await expect(page.locator("body")).toHaveAttribute("data-copying", "");
  return { goOn: () => page.evaluate(() => new BroadcastChannel("go on").postMessage("")) };
}

test("a photo that is being copied when a program closes is deleted too, nothing can be changed anymore, and a long wait is explained", async ({ page }) => {
  const { goOn } = await chooseWhileCopying(page);
  const [picture] = await photos(page, 1);
  await removeAllPhotos(page);
  await page.evaluate(() => void window.prepareToClose().then(() => document.body.setAttribute("data-ready", "")));
  await page.keyboard.press("ControlOrMeta+z");
  await page.evaluate((base64) => {
    for (const type of ["paste", "drop"]) {
      const files = new DataTransfer();
      files.items.add(new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], "late.jpg", { type: "image/jpeg" }));
      const event = type === "paste" ? new ClipboardEvent(type, { clipboardData: files, bubbles: true, cancelable: true }) : new DragEvent(type, { dataTransfer: files, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
    }
  }, picture!.buffer.toString("base64"));
  await expect(page.locator("#kept-note")).toContainText("Removing the photos from this device. Then Quilto closes.");
  await expect(page.locator("#empty")).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-ready", "");
  await goOn();
  await expect(page.locator("body")).toHaveAttribute("data-ready", "");
  expect(await storedIds(page)).toEqual({ collages: 0, pictures: 0, originals: 0 });
});

test("a collage that stays is not said to be removed when a program closes", async ({ page }) => {
  const { goOn } = await chooseWhileCopying(page);
  await page.evaluate(() => void window.prepareToClose().then(() => document.body.setAttribute("data-ready", "")));
  await expect(page.locator("#kept-note")).toContainText("Saving the last changes. Then Quilto closes.");
  await goOn();
  await expect(page.locator("body")).toHaveAttribute("data-ready", "");
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 1 });
});

test("a screen reader hears why closing takes long, also when a dialog was open", async ({ page }) => {
  const { goOn } = await chooseWhileCopying(page);
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.evaluate(() => void window.prepareToClose().then(() => document.body.setAttribute("data-ready", "")));
  await expect(page.locator("#status")).toHaveText("Saving the last changes. Then Quilto closes.");
  await expect(page.getByRole("dialog")).toBeHidden(); // The message would be behind it.
  // What a screen reader leaves out.
  const silent = (id: string) => page.evaluate((id) => document.getElementById(id)!.closest("[inert], [aria-hidden=true], [hidden]") !== null, id);
  expect(await silent("status")).toBe(false);
  for (const id of ["export", "stage", "photo-count"]) expect(await silent(id)).toBe(true);
  await goOn();
  await expect(page.locator("body")).toHaveAttribute("data-ready", "");
});

for (const kind of ["replacement", "background picture"] as const)
  test(`a ${kind} that is picked while a program closes changes nothing`, async ({ page }) => {
    await choose(page, await photos(page, 3));
    await kept(page);
    if (kind === "replacement") {
      await page.locator("#collage").focus();
      await page.keyboard.press("Enter");
    } else {
      await page.locator("aside > details > summary", { hasText: "Background" }).click();
      await page.locator("#background-tab [value=image]").click();
    }
    const opened = page.waitForEvent("filechooser");
    if (kind === "replacement") await page.getByRole("button", { name: "Replace" }).click();
    else await page.locator("#choose-background").click();
    const [picture] = await photos(page, 1);
    const undo = page.locator("#undo");
    const before = await undo.getAttribute("title");
    const stored = await storedIds(page);
    await page.evaluate(() => window.prepareToClose());
    await (await opened).setFiles([picture!]);
    await page.waitForTimeout(1500); // Nothing should come, so there is nothing to wait for.
    expect(await undo.getAttribute("title")).toBe(before);
    expect(await storedIds(page)).toEqual(stored);
  });

test("a page without storage doesn't hold up a program that closes", async ({ page }) => {
  await beforeKeepingWorker(page, `IDBFactory.prototype.open = () => { throw new Error("no"); };`);
  await page.reload();
  await choose(page, await photos(page, 1));
  await expect(page.locator("#keeping")).toHaveText("Not kept");
  await page.evaluate(() => window.prepareToClose());
});

test("photos are deleted a minute after they left the collage, and Undo keeps them again", async ({ page }) => {
  await withShortMinute(page);
  await page.reload();
  await choose(page, await photos(page, 3));
  await kept(page);
  const bringBack = await removeAllPhotos(page);
  await expect.poll(() => storedIds(page)).toEqual({ collages: 0, pictures: 0, originals: 0 });
  await bringBack();
  await expect.poll(() => storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  await kept(page);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expectPhotos(page, 3);
  await exportPicture(page);
});

test("photos of an earlier visit keep their originals when Undo brings them back late, and are gone after the next start", async ({ page }) => {
  test.slow();
  await withShortMinute(page);
  // Before the page's own listener, or it would still hear it.
  await page.addInitScript(() => addEventListener("pagehide", (event) => "goesUnnoticed" in window && event.stopImmediatePropagation()));
  await page.reload();
  await choose(page, await photos(page, 3));
  await kept(page);
  await page.reload();
  await expectPhotos(page, 3);
  const bringBack = await removeAllPhotos(page);
  await page.waitForTimeout(1500); // More than the short minute.
  await bringBack();
  await expect.poll(() => storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  await kept(page);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expectPhotos(page, 3);
  await exportPicture(page);

  // Without a sign that the page goes, only the next start can delete them.
  const reloadUnnoticed = async () => {
    await page.evaluate(() => Object.assign(window, { goesUnnoticed: true }));
    await page.reload();
  };
  await removeFirstPhoto(page);
  await kept(page);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  await reloadUnnoticed();
  await expectPhotos(page, 2);
  await expect.poll(() => storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
  await removeAllPhotos(page);
  await expect.poll(() => storedIds(page)).toEqual({ collages: 0, pictures: 2, originals: 2 });
  await reloadUnnoticed();
  await expect(page.locator("#empty")).toBeVisible();
  await expect.poll(() => storedIds(page)).toEqual({ collages: 0, pictures: 0, originals: 0 });
});

test("a photo removed before the page went into the browser's memory has its original when Back and Undo bring it back", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "There the page loads again after Back, and Undo is gone");
  await choose(page, await photos(page, 3));
  await kept(page);
  const hide = (persisted: boolean) => page.evaluate((persisted) => void dispatchEvent(new PageTransitionEvent("pagehide", { persisted })), persisted);
  await removeFirstPhoto(page);
  await hide(true); // With the change still to be written, and once more without.
  await kept(page);
  await hide(true);
  await page.waitForTimeout(1000);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  await page.locator("#undo").click();
  await kept(page);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });

  await removeFirstPhoto(page);
  await kept(page);
  await hide(false); // It is gone for good.
  await expect.poll(() => storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
});

/** As when a link leads away: the browser says that the page can come back. Then it never does. */
async function leaveForGood(page: Page): Promise<void> {
  await page.evaluate(() => void Object.defineProperty(PageTransitionEvent.prototype, "persisted", { get: () => true }));
  await page.close();
}

/** As after "New", so no kept collage opens by itself. */
async function openNew(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.addInitScript(() => sessionStorage.getItem("collage") ?? sessionStorage.setItem("collage", "a new one"));
  await page.goto("/");
  await expect(page.locator("#kept-collages li")).toHaveCount(1);
  return page;
}

for (const vendor of ["Google Inc.", "Apple Computer, Inc."])
  test(`a removed photo is gone from the device at the next start, whichever collage that opens, ${vendor}`, async ({ page, context }) => {
    await context.addInitScript((vendor) => Object.defineProperty(Navigator.prototype, "vendor", { get: () => vendor }), vendor);
    await page.reload();
    await choose(page, await photos(page, 3));
    await kept(page, 2000); // The originals too.
    await removeFirstPhoto(page);
    await kept(page);
    await leaveForGood(page);
    const next = await openNew(context);
    await expect.poll(() => storedIds(next)).toEqual({ collages: 1, pictures: 2, originals: 2 });
    expect(await notedIds(next)).toBe(0);
    await next.locator("#kept-collages li button").first().click();
    await expectPhotos(next, 2);
    await expect(next.locator("#kept-note")).not.toContainText("couldn’t");
  });

test("an image that is no longer behind the collage is gone from the device at the next start, too", async ({ page, context }) => {
  await choose(page, await photos(page, 2));
  await section(page, "Background");
  await page.getByRole("radio", { name: "Image", exact: true }).click();
  await page.locator("#background-file").setInputFiles((await photos(page, 1, "behind"))[0]!);
  await expect(page.locator("#background-summary")).toHaveText("Your image");
  await kept(page, 2000);
  await page.getByRole("radio", { name: "Photo", exact: true }).click();
  await page.locator("#background-choices label").first().click();
  await expect(page.locator("#background-summary")).toHaveText("Blurred photo");
  await kept(page);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  await leaveForGood(page);
  const next = await openNew(context);
  await expect.poll(() => storedIds(next)).toEqual({ collages: 1, pictures: 2, originals: 2 });
});

test("a removed photo stays for Undo while its tab is open, although another one starts", async ({ page, context }) => {
  await choose(page, await photos(page, 3));
  await kept(page, 2000);
  await page.reload(); // From now on, the only files are the stored ones.
  await expectPhotos(page, 3);
  await removeFirstPhoto(page);
  await kept(page);
  expect(await notedIds(page)).toBe(1);
  const other = await openNew(context);
  await other.waitForTimeout(1500);
  expect(await storedIds(other)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  await page.bringToFront();
  await page.locator("#undo").click();
  await expectPhotos(page, 3);
  await kept(page);
  expect(await notedIds(page)).toBe(0); // All are needed again.
  await page.reload();
  await expectPhotos(page, 3);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
});

for (const [what, damage] of [
  ["can't be read", `stores("collages").put({ ...(await ask(stores("collages").get(key))), data: new Blob(["{"]) }, key);`],
  ["has a broken list of photos", ""],
  ["is from a newer Quilto", `stores("collages").put({ ...(await ask(stores("collages").get(key))), format: 99 }, key);`],
] as const)
  test(`no file of another collage is deleted when that one ${what}`, async ({ page, context }) => {
    await choose(page, await photos(page, 3));
    await kept(page, 2000);
    await removeFirstPhoto(page);
    await kept(page);
    await leaveForGood(page);
    const between = await context.newPage();
    await between.goto("/licenses/yunet.txt");
    if (what === "has a broken list of photos") await changeCollage(between, `choices.photoIds = "none";`);
    else await change(between, `const [key] = await ask(stores("collages").getAllKeys()); ${damage}`);
    const next = await context.newPage();
    await next.addInitScript(() => sessionStorage.setItem("collage", "a new one"));
    await next.goto("/");
    await expect(next.locator("#empty")).toBeVisible();
    await next.waitForTimeout(1500);
    expect(await storedIds(next)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  });

test("two collages are both there after going back and forth and after a reload", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 2, "first"));
  await page.locator("#new-collage").click(); // Nothing has to be waited for.
  await expect(page.locator("#empty")).toBeVisible({ timeout: 15_000 }); // It waits until the photos are kept.
  await expect(page.locator("#kept-collages-hint")).toContainText("“New” always leads back to this list.");
  const listed = page.locator("#kept-collages li:not(.coming)");
  await expect(listed).toContainText([/2 photos, today \d\d:\d\d/]);
  await expect(listed.locator(".collage-picture img")).toHaveCount(1);
  await page.reload();
  await expect(listed).toHaveCount(1); // Nothing opens by itself, and the line is said only once.
  await expect(page.locator("#empty")).toBeVisible();
  await expect(page.locator("#kept-collages-hint")).toBeHidden();

  await choose(page, await photos(page, 3, "second"));
  await page.getByRole("radio", { name: "Patchwork", exact: true }).click();
  await page.locator("#new-collage").click();
  await expect(listed).toContainText(["3 photos", "2 photos"]); // The last changed first.
  await listed.nth(1).locator(".kept-collage").click();
  await expectPhotos(page, 2);
  await expect(page.getByRole("radio", { name: "Patchwork", exact: true })).not.toBeChecked();
  await expect(page.locator("#kept-note")).toBeHidden();
  await expect(page.locator("#undo")).toBeDisabled();
  await exportPicture(page); // With the originals.
  await page.reload();
  await expectPhotos(page, 2);
  await page.locator("#new-collage").click();
  await expect(listed).toContainText(["3 photos", "2 photos"]); // Only looking at one changes nothing.
  await listed.first().locator(".kept-collage").click();
  await expectPhotos(page, 3);
  await expect(page.getByRole("radio", { name: "Patchwork", exact: true })).toBeChecked();
  expect(await storedIds(page)).toEqual({ collages: 2, pictures: 5, originals: 5 });
});

test("Choose photos stays where it is when the list of kept collages comes", async ({ page }) => {
  test.slow();
  for (const count of [2, 3]) {
    await choose(page, await photos(page, count));
    await kept(page);
    await page.locator("#new-collage").click();
    await expect(page.locator("#empty")).toBeVisible();
  }
  await page.addInitScript(() => {
    const places = new Set<number>();
    Object.assign(window, { places });
    const look = () => {
      const button = document.querySelector<HTMLElement>("#empty [data-choose=photos]");
      if (button?.checkVisibility({ visibilityProperty: true })) places.add(Math.round(button.getBoundingClientRect().top));
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const listComesLate = `{ const { postMessage } = self; self.postMessage = (news, ...more) => news.others ? setTimeout(() => postMessage.call(self, news, ...more), 1500) : postMessage.call(self, news, ...more); }`;
  await beforeKeepingWorker(page, listComesLate);
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 780 }]) {
    await page.setViewportSize(size);
    await page.reload();
    await expect(page.locator("#empty")).toBeVisible();
    await expect(page.locator("#kept-collages").getByRole("button", { name: /^Delete/ })).toHaveCount(2);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => [...(window as unknown as { places: Set<number> }).places])).toHaveLength(1);
  }
});

test("the next visit opens the collage that was open last, or none after New, and only a change moves one in the list", async ({ page, context }) => {
  test.slow();
  for (const count of [3, 2]) {
    await choose(page, await photos(page, count));
    await kept(page);
    await page.locator("#new-collage").click();
    await expect(page.locator("#empty")).toBeVisible();
  }
  const listed = page.locator("#kept-collages li:not(.coming)");
  await listed.nth(1).locator(".kept-collage").click();
  await expectPhotos(page, 3);
  await page.close();

  const next = await openTab(context);
  await expectPhotos(next, 3);
  await next.locator("#new-collage").click();
  await expect(next.locator("#kept-collages li")).toContainText(["2 photos", "3 photos"]);
  await next.close();

  const last = await openTab(context);
  await expect(last.locator("#kept-collages li")).toContainText(["2 photos", "3 photos"]);
  await expect(last.locator("#collage")).toBeHidden();
});

test("the list shows a small picture of the whole collage, never with a photo that was removed", async ({ page }) => {
  test.slow();
  const all = await photos(page, 2);
  await choose(page, all);
  await section(page, "Size");
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await kept(page);
  expect(await storedCollagePictures(page)).toBe(0); // Nothing is drawn for it while somebody edits.

  await hide(page);
  await expect.poll(() => storedCollagePictures(page)).toBe(1);
  await removeFirstPhoto(page);
  await expect.poll(() => storedCollagePictures(page)).toBe(0);
  await page.locator("#undo").click();
  await expectPhotos(page, 2);
  await kept(page);

  // Removed while the picture is being drawn.
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    delete (document as { visibilityState?: unknown }).visibilityState;
    document.querySelector("#collage")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
  });
  await expectPhotos(page, 1);
  await kept(page, 1500);
  expect(await storedCollagePictures(page)).toBe(0);
  await page.locator("#undo").click();
  await expectPhotos(page, 2);
  await kept(page);

  await page.locator("#new-collage").click();
  const picture = page.locator("#kept-collages .collage-picture img");
  await expect(picture).toHaveCount(1);
  expect(await colorsOf(picture)).toEqual([true, true]);
  const { width, height } = (await picture.boundingBox())!;
  expect([Math.round(width), Math.round(height)]).toEqual([36, 64]);
  await page.locator("#kept-collages .kept-collage").click();
  await expectPhotos(page, 2);
  await removeFirstPhoto(page);
  await page.locator("#new-collage").click();
  await expect(picture).toHaveCount(1);
  expect(await colorsOf(picture)).toEqual([false, true]);

  await page.locator("#kept-collages li").getByRole("button", { name: /^Delete/ }).click();
  await expect.poll(() => storedCollagePictures(page), { timeout: 30_000 }).toBe(0);

  /** Which of the two photos are in it. */
  function colorsOf(image: Locator): Promise<boolean[]> {
    return image.evaluate(async (element: HTMLImageElement, wanted) => {
      await element.decode();
      const canvas = new OffscreenCanvas(element.naturalWidth, element.naturalHeight);
      const context = canvas.getContext("2d")!;
      context.drawImage(element, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      return wanted.map((color) => {
        const parts = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
        let count = 0;
        for (let i = 0; i < data.length; i += 4) if (parts.every((part, channel) => Math.abs(part - data[i + channel]!) < 16)) count++;
        return count > 100;
      });
    }, colors.slice(0, 2));
  }
});

test("a collage is called by its largest text, whichever is in front, or by its title", async ({ page }) => {
  await choose(page, await photos(page, 1));
  await section(page, "Text");
  await page.locator("#add-text").click();
  await page.keyboard.type("Our year\n2026");
  await page.locator("#new-collage").click();
  await expect(page.locator("#kept-collages strong")).toHaveText("Our year 2026");
  await page.locator(".kept-collage").click();
  await expectPhotos(page, 1);
  await section(page, "Text");
  await page.locator("#add-text").click();
  await page.keyboard.type("Anna");
  await page.locator("#text-size").getByRole("slider").focus();
  await page.keyboard.press("Home");
  await page.locator("#text-pile [data-to=back]").click();
  await page.locator("#new-collage").click();
  await expect(page.locator("#kept-collages strong")).toHaveText("Our year 2026");
  await page.locator(".kept-collage").click();
  await expectPhotos(page, 1);
  await section(page, "Text");
  await page.locator("#add-title").click();
  await page.keyboard.type("Lisbon");
  await page.locator("#new-collage").click();
  await expect(page.locator("#kept-collages strong")).toHaveText("Lisbon");
});

test("a deleted collage can be brought back for 10 seconds", async ({ page, context }) => {
  test.slow();
  await choose(page, await photos(page, 2));
  await kept(page);
  await page.locator("#new-collage").click();
  const listed = page.locator("#kept-collages li:not(.coming)");
  await listed.getByRole("button", { name: /^Delete/ }).press("Enter");
  await expect(listed).toContainText("Deleted");
  await expect(listed.getByRole("button", { name: /^Undo/ })).toBeFocused();
  await expect(listed.locator("button.kept-collage")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(listed).toContainText("2 photos");
  await page.waitForTimeout(11_000);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });

  await listed.getByRole("button", { name: /^Delete/ }).press("Enter");
  await expect(listed).toContainText("Deleted");
  expect(await storedIds(page)).toMatchObject({ collages: 1, originals: 2 });
  const beside = await openTab(context); // It must leave the deletion as it is.
  await expect(beside.locator("#empty")).toBeVisible();
  await beside.close();
  await expect(page.locator("#kept-collages")).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Choose photos" })).toBeFocused();
  expect(await storedIds(page)).toEqual({ collages: 0, pictures: 0, originals: 0 });
});

test("a copy opens at once with everything, and neither it nor the first one changes with the other", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 3));
  await section(page, "Text");
  await page.locator("#add-title").click();
  await page.keyboard.type("Lisbon");
  await page.keyboard.press("Escape");
  await kept(page);
  await page.reload();
  await expectPhotos(page, 3);
  await kept(page);
  const before = await screenshotOf(page);
  await page.locator("#new-collage").click();
  await copyButton(page).press("Enter");
  await expectPhotos(page, 3);
  const note = page.locator("#kept-note");
  await expect(note).toContainText("This is the copy. The first one stays in “Your collages”.");
  await kept(page);
  await page.reload(); // By now the person knows.
  await expectPhotos(page, 3);
  await expect(note).toBeHidden();
  await kept(page);
  await expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.001);
  expect(await storedIds(page)).toEqual({ collages: 2, pictures: 6, originals: 6 });

  await section(page, "Size");
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await removeFirstPhoto(page);
  await page.locator("#new-collage").click();
  const listed = page.locator("#kept-collages li:not(.coming)");
  await expect(listed.locator("strong")).toHaveText(["Lisbon (copy)", "Lisbon"]);
  await expect(listed).toContainText(["2 photos", "3 photos"]);
  await expect(listed.locator(".collage-picture")).toHaveCount(2);
  const [story, first] = await listed.locator(".collage-picture img").evaluateAll((images) => images.map((image) => image.clientWidth / image.clientHeight));
  expect(story).toBeLessThan(0.7);
  expect(first).toBeGreaterThan(0.7);

  // Without the first one, the copy still has its own files.
  await listed.nth(1).getByRole("button", { name: /^Delete/ }).click();
  await expect(listed).toHaveCount(1, { timeout: 15_000 });
  await listed.locator(".kept-collage").click();
  await expectPhotos(page, 2);
  await expect.poll(() => storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
  await expect(page.locator("#kept-note")).toBeHidden();
  await kept(page);

  // A text beside the title leaves the name alone. With another title, nobody needs to be told that it was a copy.
  await page.locator("#text-section").evaluate((part: HTMLDetailsElement) => (part.open = true));
  await page.locator("#add-text").click();
  await page.keyboard.type("Story");
  await page.keyboard.press("Escape");
  await page.locator("#new-collage").click();
  await expect(listed.locator("strong")).toHaveText("Lisbon (copy)");
  await listed.locator(".kept-collage").click();
  await expectPhotos(page, 2);
  await kept(page);
  await changeCollage(page, `choices.texts.find(({ titleAt }) => titleAt).words = "Porto";`);
  await page.reload();
  await expectPhotos(page, 2);
  await page.locator("#new-collage").click();
  await expect(listed.locator("strong")).toHaveText("Porto");
});

test("a title from an older collage follows the background once that is changed, unless its color was chosen", async ({ page }) => {
  await choose(page, await generatePhotos(page, ["#c55", "#55c"].map((color, i) => ({ name: `${i}.png`, width: 300, height: 200, color }))));
  await expectPhotos(page, 2);
  const preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
  await preset("Wedding").click();
  await page.locator("#offered-title").click();
  await kept(page);
  await changeCollage(page, `for (const name of ["followsBackground", "withShadow"]) delete choices.texts[0][name];`);

  const text = page.locator("#text-section");
  const [white, ink, shadow, nothing] = ["White", "Ink", "Shadow", "Nothing"].map((name) => text.getByRole("radio", { name, exact: true })) as [Locator, Locator, Locator, Locator];
  const expectLook = async (...look: Locator[]) => {
    await text.evaluate((section: HTMLDetailsElement) => (section.open = true));
    const title = text.locator("#text-list").getByRole("button").first();
    if (await title.isVisible()) await title.click();
    for (const one of look) await expect(one).toBeChecked();
  };
  const reopen = async () => {
    await page.reload();
    await expectPhotos(page, 2);
  };
  await reopen();
  await expectLook(ink, nothing);
  await preset("Holidays").click();
  await expectLook(white, shadow);
  await page.keyboard.press("Control+z");
  await expect(preset("Wedding")).toBeChecked();
  await expectLook(ink, nothing);

  // One of Quilto's own colors stays as well when the person chose it, also in another visit.
  await white.click();
  await kept(page);
  await reopen();
  for (const name of ["Holidays", "Wedding"]) {
    await preset(name).click();
    await expectLook(white, nothing);
  }
});

for (const [what, script] of [
  ["isn't enough room for all of it", "StorageManager.prototype.estimate = async () => ({ usage: 0, quota: globalThis.room ?? 1e12 });\nnew BroadcastChannel('disk').onmessage = () => (globalThis.room = 10_000);"],
  ["is room for a part of it only", `{
    const { put } = IDBObjectStore.prototype;
    let left = Infinity;
    new BroadcastChannel("disk").onmessage = () => (left = 2);
    IDBObjectStore.prototype.put = function (...input) {
      if (this.name !== "originals" || left-- > 0) return put.apply(this, input);
      this.transaction.abort();
    };
  }`],
] as const)
  test(`when there ${what}, nothing is copied and the page says so`, async ({ page }) => {
    await beforeKeepingWorker(page, script);
    await page.reload();
    await choose(page, await photos(page, 3));
    await kept(page, 2000);
    await page.locator("#new-collage").click();
    await expect(copyButton(page)).toBeVisible();
    await fillDisk(page);
    await copyButton(page).press("Enter");
    await expect(page.locator("#kept-note")).toContainText("There isn’t enough room on this device for a copy of “");
    await expect(page.locator("#status")).toContainText("Nothing was copied.");
    await expect(copyButton(page)).toBeFocused();
    await expect(copyButton(page)).not.toHaveAttribute("aria-disabled");
    await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(1);
    expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
    await page.locator(".kept-collage").click();
    await expectPhotos(page, 3);
  });

/** Every original takes two seconds in the worker once the disk is slow. */
const SLOW_DISK = `{
  const { arrayBuffer } = Blob.prototype;
  let isSlow = false;
  new BroadcastChannel("disk").onmessage = () => (isSlow = true);
  Blob.prototype.arrayBuffer = async function () {
    if (isSlow && this.size === 1) await new Promise((resolve) => setTimeout(resolve, 2000));
    return arrayBuffer.call(this);
  };
}`;

/** In WebKit it can't be read any more when the page that copied it also deletes the first one. After a copy, Quilto loads the page again. */
test.describe("a copy whose first one was deleted for good", () => {
  async function openCopy(page: Page): Promise<void> {
    test.slow();
    await choose(page, await photos(page, 2));
    await kept(page);
    await page.locator("#new-collage").click();
    await copyButton(page).click();
    await expect(page.locator("#kept-note")).toContainText("This is the copy.", { timeout: 15_000 });
    await page.locator("#new-collage").click();
    const rows = page.locator("#kept-collages li");
    await expect(rows).toHaveCount(2);
    await rows.last().getByRole("button", { name: /^Delete/ }).click();
    await expect.poll(() => storedIds(page), { timeout: 25_000 }).toEqual({ collages: 1, pictures: 2, originals: 2 });
    await page.waitForTimeout(5000);
    await page.reload();
    await rows.first().getByRole("button").first().click();
    await expectPhotos(page, 2);
  }
  async function saveCollageFile(page: Page): Promise<void> {
    await page.locator("#export").click();
    await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.locator("#save-collage-file").click()]);
  }

  test("is whole in the same visit to the browser: its picture and its file can be saved", async ({ page }) => {
    await page.addInitScript(() => delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker);
    await openCopy(page);
    await exportPicture(page);
    await expect(page.locator("#saving-result-text")).toContainText("Your picture is now in Downloads");
    await saveCollageFile(page);
    await expect(page.locator("#saving-result-text")).toContainText("Your collage file is now in Downloads. Later changes");
  });
});

test("while a copy is made, another tab leaves it alone, and new photos keep the page", async ({ page, context }) => {
  test.slow();
  await beforeKeepingWorker(page, SLOW_DISK);
  await page.reload();
  await choose(page, await photos(page, 3));
  await kept(page, 2000);
  await page.locator("#new-collage").click();
  await expect(copyButton(page)).toBeVisible();
  await fillDisk(page);
  await copyButton(page).press("Enter");
  const listed = page.locator("#kept-collages li:not(.coming)");
  await expect(listed).toContainText("Copying…");
  await expect(copyButton(page)).toBeFocused();
  await expect(copyButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(listed.getByRole("button", { name: /^Delete/ })).toHaveCount(0);
  await expect.poll(async () => (await storedIds(page)).originals).toBe(4);
  const beside = await openTab(context);
  await expect(beside.locator("#kept-collages li")).toContainText(["Open in another tab"]);
  await beside.close();
  await choose(page, await photos(page, 1, "other"));
  await expect(page.locator("#status")).toContainText("The copy of", { timeout: 20_000 });
  await expectPhotos(page, 1);
  await kept(page, 3000);
  expect(await storedIds(page)).toEqual({ collages: 3, pictures: 7, originals: 7 });
  await page.locator("#new-collage").click();
  await expect(listed).toHaveCount(3);
  expect((await listed.locator(".note").allTextContents()).map((line) => line.split(",")[0]).sort()).toEqual(["1 photo", "3 photos", "3 photos"]);
});

test("on a phone, the buttons below a collage stay where they are while it is copied", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await beforeKeepingWorker(page, SLOW_DISK);
  await page.reload();
  await choose(page, await photos(page, 2));
  await kept(page, 2000);
  await page.locator("#new-collage").click();
  await expect(page.locator("#kept-collages li img")).toBeVisible();
  const before = await copyButton(page).boundingBox();
  await fillDisk(page);
  await copyButton(page).click();
  await expect(page.locator("#kept-collages li")).toContainText("Copying…");
  expect(await copyButton(page).boundingBox()).toEqual(before);
});

test("another collage that is opened while a copy is made waits for it, and a program that closes doesn't", async ({ page, context }) => {
  test.slow();
  await beforeKeepingWorker(page, SLOW_DISK);
  await page.reload();
  for (const count of [2, 3]) {
    await choose(page, await photos(page, count));
    await kept(page, 2000);
    await page.locator("#new-collage").click();
    await expect(page.locator("#empty")).toBeVisible();
  }
  const listed = page.locator("#kept-collages li:not(.coming)");
  await expect(listed).toContainText(["3 photos", "2 photos"]);
  await fillDisk(page);
  await copyButton(page).first().click();
  await expect(listed.first()).toContainText("Copying…");
  await listed.nth(1).locator(".kept-collage").click();
  await expect(page.locator("#leave-dialog")).toContainText("Keeping your photos…");
  await expectPhotos(page, 2);
  expect(await storedIds(page)).toEqual({ collages: 3, pictures: 8, originals: 8 });

  await page.locator("#new-collage").click();
  await expect(listed).toHaveCount(3);
  await fillDisk(page);
  await copyButton(page).last().click();
  await expect(listed.last()).toContainText("Copying…");
  await expect.poll(async () => (await storedIds(page)).pictures).toBeGreaterThan(8);
  await page.evaluate(() => window.prepareToClose!());
  expect(await storedIds(page)).toEqual({ collages: 3, pictures: 8, originals: 8 });
  await page.close();
  const later = await openTab(context);
  await expect(later.locator("#photo-count, #kept-collages li").first()).toBeAttached();
  expect(await storedIds(later)).toEqual({ collages: 3, pictures: 8, originals: 8 });
});

test("a kept collage that is broken stays in the list, where it can be opened and deleted, and the others with it", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 2));
  await kept(page);
  await change(page, `
    const data = new Blob(["{}"]);
    const broken = { empty: {}, text: "x", late: { format: 1, changedAt: 1e300, data }, wrong: { format: 1, changedAt: "today", data: 7 } };
    for (const [id, collage] of Object.entries(broken)) stores("collages").put(collage, id);
    stores("pictures").put("no picture", ["collage picture", "wrong"]);`);
  await page.locator("#new-collage").click();
  const listed = page.locator("#kept-collages li:not(.coming)");
  await expect(listed).toHaveCount(5);
  await expect(listed.filter({ hasText: "Date unknown" })).toHaveCount(4);
  await expect(listed.first()).toContainText("2 photos");
  await page.locator("#kept-collages li[data-id=late] .kept-collage").click();
  await expect(page.locator("#kept-collages li[data-id=late]")).toHaveCount(0);
  await expect(page.locator("#empty")).toBeVisible();
  await expect(listed).toHaveCount(4);
  for (const id of ["empty", "text", "wrong"]) {
    const item = page.locator(`#kept-collages li[data-id=${id}]`);
    await item.getByRole("button", { name: /^Delete/ }).click();
    await expect(item).toContainText("Deleted");
  }
  await expect(listed).toHaveCount(1, { timeout: 15_000 });
  await listed.locator(".kept-collage").click();
  await expectPhotos(page, 2);
});

test("before a program closes, a collage that was just deleted goes at once, and the others stay", async ({ page }) => {
  for (const count of [2, 1]) {
    await choose(page, await photos(page, count));
    await kept(page);
    await page.locator("#new-collage").click();
    await expect(page.locator("#empty")).toBeVisible();
  }
  await page.getByRole("button", { name: /^Delete.* 2 photos/ }).click();
  await expect(page.locator("#kept-collages")).toContainText("Deleted");
  await page.evaluate(() => window.prepareToClose());
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 1, originals: 1 });
});

test("a collage that was deleted before Quilto was closed is gone at the next start, but not while Undo is there", async ({ page, context }) => {
  test.slow();
  await choose(page, await photos(page, 2));
  await kept(page);
  await page.locator("#new-collage").click();
  await page.getByRole("button", { name: /^Delete/ }).click();
  await expect(page.locator("#kept-collages")).toContainText("Deleted");
  const beside = await openTab(context);
  await expect(beside.locator("#empty")).toBeVisible();
  expect(await storedIds(beside)).toMatchObject({ collages: 1, originals: 2 });
  await beside.close();
  await page.getByRole("button", { name: /^Undo/ }).click();
  await page.getByRole("button", { name: /^Delete/ }).click();
  await expect(page.locator("#kept-collages")).toContainText("Deleted");
  await page.close();
  const next = await openTab(context);
  await expect(next.locator("#empty")).toBeVisible();
  await expect.poll(() => storedIds(next), { timeout: 5000 }).toEqual({ collages: 0, pictures: 0, originals: 0 });
  await expect(next.locator("#kept-collages")).toBeHidden();
});

test("two tabs keep a collage each, and neither opens or deletes the other's", async ({ page, context }) => {
  test.setTimeout(120_000); // It opens nine pages.
  await choose(page, await photos(page, 2));
  await kept(page);
  const second = await openTab(context);
  await expect(second.locator("#kept-collages li")).toContainText(["Open in another tab"]);
  await expect(second.locator("#kept-collages button")).toHaveCount(0);
  await choose(second, await photos(second, 4, "other"));
  await kept(second);
  await page.reload();
  await expectPhotos(page, 2);
  await second.reload();
  await expectPhotos(second, 4);

  // The list notices that a tab closes.
  await page.locator("#new-collage").click();
  const listed = page.locator("#kept-collages li:not(.coming)");
  // The page starts anew first. For one that another tab has, it also waits 3 seconds, in case that tab is just closing.
  const starting = { timeout: 15_000 };
  await expect(listed).toContainText(["Open in another tab", "2 photos"], starting);
  await leave(second);
  await expect(listed).toContainText(["4 photos", "2 photos"]);

  // Two tabs that open the same one: the second gets an empty page and the list.
  const third = await openTab(context);
  await expectPhotos(third, 4);
  await listed.first().locator(".kept-collage").click();
  await expect(listed).toContainText(["Open in another tab", "2 photos"], starting);
  await expect(page.locator("#collage")).toBeHidden();
  await expectPhotos(third, 4);

  // One more tab opens nothing by itself, also when the latest one is free.
  await third.close();
  await listed.nth(1).locator(".kept-collage").click();
  await expectPhotos(page, 2);
  const fourth = await openTab(context);
  await expect(fourth.locator("#kept-collages li")).toContainText(["4 photos", "Open in another tab"], starting);
  await expect(fourth.locator("#collage")).toBeHidden();

  // The next visit gets the one that was open last, although the other one was changed later. A tab that is still closing would count as open.
  await page.close();
  await expect.poll(() => fourth.evaluate(async () => (await navigator.locks.query()).held!.filter(({ name }) => name!.startsWith("quilto-collage-")).length)).toBe(1); // Its own.
  await fourth.close();
  const later = await openTab(context);
  await expectPhotos(later, 2);
  await expect(later.locator("#kept-note")).toContainText("Your last collage is back. It stays on this device. “New” leads to the others.");
});

for (const [how, touch] of [
  ["came to the front", (page: Page) => page.evaluate(() => dispatchEvent(new Event("focus")))],
  ["was changed", (page: Page) => page.getByRole("radio", { name: "Patchwork", exact: true }).click()],
] as const)
  test(`the next visit opens the tab that ${how} last, also when that one gets no sign that it is closed`, async ({ page, context }) => {
    test.slow();
    await choose(page, await photos(page, 2));
    await kept(page);
    const second = await openTab(context);
    // As a busy browser does. Registered before the page's own.
    await second.addInitScript(() => addEventListener("pagehide", (event) => event.stopImmediatePropagation()));
    await second.reload();
    await choose(second, await photos(second, 4, "other"));
    await kept(second);
    await page.locator("#new-collage").click();
    await expect(page.locator("#empty")).toBeVisible();
    await touch(second);
    await second.waitForTimeout(1000);
    await kept(second);
    await second.close();
    await expect(page.locator("#kept-collages li")).toContainText(["4 photos", "2 photos"]);
    await expectPhotos(await openTab(context), 4);
  });

test("when the browser quits, the next visit opens the tab that was in front", async ({ page, context }) => {
  test.slow();
  await choose(page, await photos(page, 2));
  await kept(page);
  const inFront = await openTab(context);
  await choose(inFront, await photos(inFront, 4, "other"));
  await kept(inFront);
  // The tabs in the background may go after the one in front.
  await leave(inFront);
  await page.evaluate(() => Object.defineProperty(document, "visibilityState", { value: "hidden" }));
  await leave(page);
  await expectPhotos(await openTab(context), 4);
});

test("only a collage that is as it was listed is deleted", async ({ page, context }) => {
  test.slow();
  await choose(page, await photos(page, 2));
  await kept(page);
  await page.locator("#new-collage").click();
  const listed = page.locator("#kept-collages li:not(.coming)");
  await expect(listed).toHaveCount(1);
  await change(page, `stores("collages").put({ format: 99 }, "newer");`);
  const other = await openTab(context);
  await other.locator("#kept-collages .kept-collage").click();
  await expectPhotos(other, 2);
  await listed.getByRole("button", { name: /^Delete/ }).click();
  await expect(listed).toContainText(["Open in another tab"]);
  await choose(other, await photos(other, 1, "more"));
  await kept(other);
  await other.close();
  await expect(listed).toContainText(["3 photos"]);
  // Changed without the list knowing.
  await change(page, `
    const [key] = (await ask(stores("collages").getAllKeys())).filter((key) => key !== "newer");
    const collage = await ask(stores("collages").get(key));
    stores("collages").put({ ...collage, changedAt: collage.changedAt + 1 }, key);`);
  await listed.getByRole("button", { name: /^Delete/ }).click();
  await expect(listed.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await read(page, `(await ask(stores("pictures").getAllKeys())).filter(([owner]) => owner === "deleted").length`)).toBe(0);
  expect(await storedIds(page)).toEqual({ collages: 2, pictures: 3, originals: 3 });
});

test("New waits until photos that are still being added are kept, and can be canceled", async ({ page }) => {
  test.slow();
  await beforeKeepingWorker(page, `{
    const { slice } = Blob.prototype;
    let letGo;
    let held = new Promise((resolve) => (letGo = resolve));
    new BroadcastChannel("copying").onmessage = ({ data }) => data === "go on" ? letGo() : (held = new Promise((resolve) => (letGo = resolve)));
    Blob.prototype.slice = function (...args) {
      const part = slice.apply(this, args);
      if (args[1] === 1) part.arrayBuffer = () => held;
      return part;
    };
  }`);
  await page.reload();
  const tell = (what: string) => page.evaluate((what) => new BroadcastChannel("copying").postMessage(what), what);
  await choose(page, await photos(page, 5));
  await page.locator("#new-collage").click();
  const dialog = page.getByRole("dialog", { name: "Keeping your photos…" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await tell("go on");
  await kept(page);
  await expectPhotos(page, 5);

  await tell("wait");
  await choose(page, await photos(page, 3, "more"));
  await page.locator("#new-collage").click();
  await expect(dialog).toBeVisible();
  await tell("go on");
  await expect(page.locator("#kept-collages li")).toContainText(["8 photos"]);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 8, originals: 8 });
});

test("New waits for a folder that is still being read", async ({ page }) => {
  const [file] = await photos(page, 1);
  await page.evaluate(([base64]) => {
    const bytes = Uint8Array.from(atob(base64!), (letter) => letter.charCodeAt(0));
    const slow = { name: "slow.jpg", isFile: true, file: (resolve: (file: File) => void) => Object.assign(window, { finishReading: () => resolve(new File([bytes], "slow.jpg", { type: "image/jpeg" })) }) };
    const drop = new DragEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], items: [{ kind: "file", webkitGetAsEntry: () => slow, getAsFile: () => null }] } });
    (window as unknown as { dropSlowly(): void }).dropSlowly = () => document.body.dispatchEvent(drop);
  }, [file!.buffer.toString("base64")]);
  await choose(page, await photos(page, 1, "first"));
  await kept(page); // Or New would wait for that one.
  await page.evaluate(() => (window as unknown as { dropSlowly(): void }).dropSlowly());
  await page.locator("#new-collage").click();
  await expect(page.getByRole("dialog", { name: "Keeping your photos…" })).toBeVisible();
  await page.evaluate(() => (window as unknown as { finishReading(): void }).finishReading());
  await expect(page.locator("#kept-collages li")).toContainText(["2 photos"]);
});

test("New waits for a photo that came after everything before it was kept", async ({ page }) => {
  test.slow();
  await beforeKeepingWorker(page, `{
    // The first answer that everything is kept arrives late.
    const { postMessage } = globalThis;
    let isFirst = true;
    globalThis.postMessage = (news, ...rest) => {
      if (!news.settled || !isFirst) return postMessage.call(globalThis, news, ...rest);
      isFirst = false;
      new BroadcastChannel("answer").onmessage = () => postMessage.call(globalThis, news, ...rest);
      new BroadcastChannel("held").postMessage("");
    };
    const { slice } = Blob.prototype;
    const goesOn = new Promise((resolve) => (new BroadcastChannel("go on").onmessage = resolve));
    Blob.prototype.slice = function (...args) {
      const part = slice.apply(this, args);
      if (args[1] === 1 && this.name === "late.jpg") part.arrayBuffer = () => goesOn;
      return part;
    };
  }`);
  await page.reload();
  await page.evaluate(() => void (new BroadcastChannel("held").onmessage = () => document.body.setAttribute("data-held", "")));
  await choose(page, await photos(page, 2));
  await kept(page);
  await page.unroute(/keeping-worker/); // Not for the page after New. Only now, because Firefox loads the worker late.
  const [late] = await photos(page, 1);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace with another photo" }).click();
  await page.evaluate(() => document.querySelector<HTMLElement>("#new-collage")!.click()); // Before the photo is chosen.
  await expect(page.locator("body")).toHaveAttribute("data-held", "");
  await (await chooser).setFiles({ ...late!, name: "late.jpg" });
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await page.waitForTimeout(1000); // Its import is over by then.
  await page.evaluate(() => new BroadcastChannel("answer").postMessage(""));
  await page.waitForTimeout(1500);
  await expect(page.getByRole("dialog", { name: "Keeping your photos…" })).toBeVisible();
  await page.evaluate(() => new BroadcastChannel("go on").postMessage(""));
  await page.locator(".kept-collage").click({ timeout: 15_000 }); // The page loads first, which takes a while on a busy computer.
  await expectPhotos(page, 2);
  await expect(page.locator("#kept-note")).not.toContainText("small copy");
  expect(await storedIds(page)).toMatchObject({ collages: 1, originals: 2 });
});

test("New pressed once more while it waits goes on when everything is kept", async ({ page }) => {
  const { goOn } = await chooseWhileCopying(page);
  // An empty folder that takes a while to read. The second press comes before the first one looks again.
  await page.evaluate(async () => {
    let finishReading = () => {};
    const slow = { name: "slow", isDirectory: true, createReader: () => ({ readEntries: (resolve: (entries: []) => void) => (finishReading = () => resolve([])) }) };
    const drop = new DragEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], items: [{ kind: "file", webkitGetAsEntry: () => slow, getAsFile: () => null }] } });
    document.body.dispatchEvent(drop);
    const pressNew = () => document.querySelector<HTMLElement>("#new-collage")!.click();
    pressNew();
    finishReading();
    await new Promise((resolve) => setTimeout(resolve, 30));
    pressNew();
  });
  await expect(page.getByRole("dialog", { name: "Keeping your photos…" })).toBeVisible();
  await goOn();
  await expect(page.locator("#kept-collages li")).toContainText(["3 photos"]);
});

test("New asks when photos couldn't be kept, or a picture is still being saved", async ({ page }) => {
  test.slow();
  await beforeKeepingWorker(page, `StorageManager.prototype.estimate = async () => ({ usage: 1e9, quota: 1e9 });`);
  await page.reload();
  await choose(page, await photos(page, 2));
  await expect(page.locator("#keeping")).toHaveText("Not all kept");
  await page.locator("#new-collage").click();
  const dialog = page.getByRole("dialog", { name: "Leave this collage?" });
  await expect(dialog).toContainText("Of 2 photos, only a small copy could be kept.");
  await expect(dialog.getByRole("button", { name: "Stay" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expectPhotos(page, 2);
  await beforeWorker(page, "picture-worker", NEVER_ANSWERS);
  await startExport(page);
  await expect(page.locator("#saving")).toBeVisible();
  await page.locator("#new-collage").click();
  await expect(dialog).toContainText("Your collage is still being saved as a file, and leaving stops that. Of 2 photos, only a small copy could be kept.");
  await dialog.getByRole("button", { name: "Leave anyway" }).click(); // The browser doesn't ask again, which would fail here.
  await page.locator("button.kept-collage").click();
  await expect(page.locator("#kept-note")).toContainText("Of 2 photos only small copies are here");

  await page.unroute(/keeping-worker/);
  await page.locator("#new-collage").click(); // Nothing more is lost now.
  await expect(page.locator("#empty")).toBeVisible();
  await choose(page, await photos(page, 1));
  await kept(page);
  await startExport(page);
  await expect(page.locator("#saving")).toBeVisible();
  await page.locator("#new-collage").click();
  await expect(dialog).toContainText("Your collage is still being saved as a file, and leaving stops that.");
});

test("New asks where nothing can be kept", async ({ page }) => {
  await beforeKeepingWorker(page, `IDBFactory.prototype.open = () => { throw new Error("no"); };`);
  await page.reload();
  await choose(page, await photos(page, 1));
  await expect(page.locator("#keeping")).toHaveText("Not kept");
  await page.locator("#new-collage").click();
  await expect(page.getByRole("dialog", { name: "Leave this collage?" })).toContainText("It can’t be kept on this device, so it would be gone.");
  await page.getByRole("button", { name: "Leave anyway" }).click();
  await expect(page.locator("#empty")).toBeVisible();
  await expect(page.locator("#kept-collages")).toBeHidden();
});

test("someone with one collage sees no list and no word about others", async ({ page, context }) => {
  await expect(page.locator("#kept-collages")).toBeHidden();
  await choose(page, await photos(page, 1));
  await kept(page);
  await page.close();
  const next = await openTab(context);
  await expect(next.locator("#kept-note-text")).toHaveText("Your last collage is back. It stays on this device.");
});

test("on a phone the list fits, with long names and many collages", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await choose(page, await photos(page, 4));
  await page.locator("#panel-choice").getByText("Text").click();
  await page.locator("#add-text").click();
  await page.keyboard.type("Everything we did together in the long summer of that year");
  await kept(page);
  await change(page, `
    const [key] = await ask(stores("collages").getAllKeys());
    const collage = await ask(stores("collages").get(key));
    for (let i = 0; i < 12; i++) stores("collages").put({ ...collage, changedAt: i * 1e10 }, "copy-" + i);`);
  await page.locator("#new-collage").click();
  await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(13);
  expect(await page.evaluate(() => [document.documentElement, document.querySelector("#empty")!].map(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth))).toEqual([0, 0]);
  await page.getByRole("button", { name: /^Delete/ }).last().scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: /^Delete/ }).last()).toBeInViewport({ ratio: 1 });
  await expect(copyButton(page).last()).toBeInViewport({ ratio: 1 });
  expect((await page.locator("#kept-collages strong").first().boundingBox())!.width).toBeGreaterThan(80);
});

test("a tab that opens doesn't take the lock of a collage that it leaves to others", async ({ page, context }) => {
  await choose(page, await photos(page, 1));
  await kept(page);
  const second = await openTab(context);
  await choose(second, await photos(second, 2, "other"));
  await kept(second);
  await leave(page);
  await leave(second);
  const next = await context.newPage();
  const asked: string[] = [];
  next.on("console", (message) => message.text().startsWith("lock quilto-collage-") && asked.push(message.text()));
  await beforeKeepingWorker(next, `{
    const { request } = LockManager.prototype;
    LockManager.prototype.request = function (...args) { console.log("lock " + args[0]); return request.apply(this, args); };
  }`);
  await next.goto("/");
  await expectPhotos(next, 2);
  await kept(next);
  await expect(next.locator("#kept-note")).toContainText("“New” leads to the others.");
  expect(asked).toHaveLength(1);
});

for (const [width, height] of [[390, 844], [320, 568]] as const)
  test(`at ${width} x ${height}, the message about the last collage leaves all buttons free and goes by itself`, async ({ page, context }) => {
    test.slow();
    await choose(page, await photos(page, 3));
    await kept(page);
    await page.close();
    const next = await context.newPage();
    await next.setViewportSize({ width, height });
    await next.goto("/");
    const note = next.locator("#kept-note");
    await expect(note).toContainText("Your last collage is back.");
    await expect(next.locator("#new-collage")).toBeVisible();
    const below = (await note.boundingBox())!;
    for (const id of ["#show-size", "#show-all-photos", "[data-zoom=out]", "[data-zoom=in]", "[data-zoom=fit]"]) {
      const button = next.locator(id);
      await expect(button).toBeVisible();
      expect((await button.boundingBox())!.y).toBeGreaterThanOrEqual(below.y + below.height);
      await button.click({ trial: true });
    }
    // Not under the pointer or while the keyboard is in it.
    await note.getByRole("button", { name: "Dismiss" }).focus();
    await next.waitForTimeout(10_000);
    await expect(note).toBeVisible();
    await next.locator("#collage").focus();
    await note.hover();
    await next.waitForTimeout(10_000);
    await expect(note).toBeVisible();
    await next.mouse.move(1, 1);
    await expect(note).toBeHidden({ timeout: 11_000 });
  });

test("the message about the last collage goes with the first change", async ({ page, context }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await page.close();
  const next = await openTab(context);
  await expect(next.locator("#kept-note")).toContainText("Your last collage is back.");
  await setSlider(next, "Padding", 1);
  await expect(next.locator("#kept-note")).toBeHidden({ timeout: 1000 });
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
  await expect(note).toContainText("Of 1 photo only a small copy is here");
  await expect(note.locator("li")).toHaveText(["photo-1.jpg", "photo-0.jpg"]);
  await setSlider(page, "Padding", 2);
  await page.waitForTimeout(9500);
  await expect(note).toBeVisible(); // Unlike one that says that all is well.
  // Also when the message is gone, and after another change.
  await note.getByRole("button", { name: "Dismiss" }).click();
  await setSlider(page, "Padding", 1);
  await page.waitForTimeout(700);
  await expect(page.locator("#keeping")).toHaveText("Not all kept");
  await expect(page.locator("#keeping-where")).toHaveText("Only a small copy of 1 photo is kept. Add the same files again to complete it.");
  await expect(note).toBeHidden();
  await startExport(page);
  await expect(page.locator("#saving-result-text")).toContainText("photo-0.jpg");
});

test("adding the files again completes photos of which only a small copy was kept", async ({ page }) => {
  const files = await photos(page, 4);
  await writeFiles(files, test.info().outputPath("again"));
  const paths = files.map(({ name }) => join(test.info().outputPath("again"), name));
  await page.locator("#choose-photos").setInputFiles(paths);
  await kept(page);
  await change(page, `for (const key of (await ask(stores("originals").getAllKeys())).slice(0, 2)) stores("originals").delete(key);`);
  await page.reload();
  await expectPhotos(page, 4);
  await expect(page.locator("#kept-note")).toContainText("Of 2 photos only small copies are here. Add the photos again to have them whole.");
  await startExport(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. Only a small copy of 2 photos was kept. Add the same files again, then export.");
  await expect(page.locator("#unreadable-names li")).toHaveText(["photo-0.jpg", "photo-1.jpg"]);
  await page.locator("#dismiss-saving-result").click();

  // One of the two, then everything and one more.
  await page.locator("#choose-photos").setInputFiles(paths[1]!);
  await expect(page.locator("#kept-note")).toContainText("1 photo is complete again. Of 1 photo there is still only a small copy.");
  await expect(page.locator("#keeping")).toHaveText("Not all kept");
  await writeFiles(await photos(page, 1, "more"), test.info().outputPath("again"));
  await page.locator("#choose-photos").setInputFiles([...paths, join(test.info().outputPath("again"), "more-0.jpg")]);
  await expectPhotos(page, 5);
  await expect(page.locator("#kept-note")).toContainText("1 photo is complete again.");
  await exportPicture(page);
  await kept(page);
  await page.reload();
  await expectPhotos(page, 5);
  await expect(page.locator("#kept-note")).toBeHidden();
  await exportPicture(page);
  // With nothing missing, the same file is a second photo, as always.
  await page.locator("#choose-photos").setInputFiles(paths[0]!);
  await expectPhotos(page, 6);
});

test("nothing of the photos is left on the disk after Delete, also when Quilto is closed at once", async ({ playwright, baseURL, browserName }) => {
  test.skip(browserName !== "chromium", "It searches the files of Chromium's profile");
  test.setTimeout(120_000);
  const profile = test.info().outputPath("profile");
  const open = async () => {
    const context = await playwright.chromium.launchPersistentContext(profile, { args: ["--enable-unsafe-swiftshader"] });
    const page = context.pages()[0]!;
    await page.goto(baseURL!);
    return { context, page };
  };
  let { context, page } = await open();
  const files = await generatePhotos(page, [0, 1, 2].map((i) => ({ name: `holiday-in-oslo-${i}.jpg`, width: 600, height: 400, color: colors[i]!, noisy: true })));
  await choose(page, files);
  await kept(page);
  await exportPicture(page);
  const traces = (await page.evaluate(async () => {
    const ask = <Value>(request: IDBRequest<Value>) => new Promise<Value>((resolve) => (request.onsuccess = () => resolve(request.result)));
    const database = await ask(indexedDB.open("quilto"));
    const [small] = await ask(database.transaction("pictures").objectStore("pictures").getAll()) as [Blob];
    return [[...new Uint8Array(await small.slice(200, 300).arrayBuffer())], [...new Uint8Array(await small.slice(-120, -20).arrayBuffer())]];
  })).map((bytes) => Buffer.from(bytes));
  traces.push(Buffer.from(files[0]!.buffer.subarray(2000, 2100)), Buffer.from("holiday-in-oslo"), Buffer.from("holiday-in-oslo", "utf16le"));
  await context.close();
  expect((await filesWith(profile, traces)).length).toBeGreaterThan(2); // So the search works.

  ({ context, page } = await open());
  await expectPhotos(page, 3);
  await page.getByRole("button", { name: "New collage" }).click();
  await page.getByRole("button", { name: /^Delete/ }).click();
  await expect(page.locator("#kept-collages")).toContainText("Deleted");
  await context.close();
  ({ context, page } = await open());
  await expect(page.locator("#empty")).toBeVisible();
  await expect.poll(() => storedIds(page), { timeout: 15_000 }).toEqual({ collages: 0, pictures: 0, originals: 0 });
  await context.close();
  expect(await filesWith(join(profile, "Default"), traces)).toEqual([]);
});

test("a database that never answers doesn't hold up the page", async ({ page }) => {
  await beforeKeepingWorker(page, `IDBFactory.prototype.open = () => ({});`);
  await page.reload();
  await expect(page.locator("#kept-note")).toContainText("The storage on this device doesn’t answer yet.", { timeout: 9000 });
  await expect(page.locator("#kept-note")).not.toContainText("last collage"); // Nobody made one here.
  await expect(page.locator("#empty")).toBeVisible();
  await choose(page, await photos(page, 2));
  await expect(page.locator("#keeping")).toHaveText("Not kept yet");
  await expect(page.locator("#kept-note")).toContainText("Until then they are only in this window, so save the picture before you close it.");
  await exportPicture(page);
});

for (const [when, empty] of [
  ["all photos were removed", async (page: Page) => {
    await page.locator("#undo").click();
    await expect.poll(async () => (await storedIds(page)).collages, { timeout: 15_000 }).toBe(0);
  }],
  ["New", async (page: Page) => {
    await page.locator("#new-collage").click();
    await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(1);
  }],
] as const)
  test(`after ${when}, a slow storage doesn't speak of a last collage`, async ({ page }) => {
    await choose(page, await photos(page, 1));
    await kept(page);
    await empty(page);
    await beforeKeepingWorker(page, `IDBFactory.prototype.open = () => ({});`);
    await page.reload();
    await expect(page.locator("#kept-note")).toContainText("The storage on this device doesn’t answer yet.", { timeout: 15_000 });
    await expect(page.locator("#kept-note")).not.toContainText("last collage");
  });

test.describe("storage that takes longer to answer than the page waits", () => {
  /** Opens the page beside a kept collage of 3 photos, and returns what lets the storage answer. */
  async function openSlowly(page: Page): Promise<() => Promise<void>> {
    test.slow();
    await choose(page, await photos(page, 3));
    await kept(page, 2000);
    await beforeKeepingWorker(page, `{
      const { open } = IDBFactory.prototype;
      const goes = new Promise((resolve) => (new BroadcastChannel("storage answers").onmessage = resolve));
      new BroadcastChannel("storage breaks").onmessage = () => { throw new Error("no"); };
      IDBFactory.prototype.open = function (...args) {
        const request = {};
        goes.then(() => {
          const real = open.apply(this, args);
          for (const type of ["onupgradeneeded", "onsuccess", "onerror"]) real[type] = () => { request.result = real.result; request.error = real.error; request[type](); };
        });
        return request;
      };
    }`);
    await page.reload();
    await expect(page.locator("#kept-note")).toContainText("The storage on this device doesn’t answer, so your last collage can’t be shown yet.", { timeout: 15_000 });
    await expect(page.locator("#empty")).toBeVisible();
    return () => page.evaluate(() => new BroadcastChannel("storage answers").postMessage(""));
  }
  const openButton = (page: Page) => page.getByRole("button", { name: "Open it" });

  test("the collage opens by itself while nobody did anything, and is kept again", async ({ page }) => {
    const answer = await openSlowly(page);
    await answer();
    await expectPhotos(page, 3);
    await expect(page.locator("#kept-note")).toBeHidden();
    await expect(page.locator("#keeping")).toHaveText("Kept on this device");
    await removeFirstPhoto(page);
    await kept(page);
    await page.unroute(/keeping-worker/);
    await page.reload();
    await expectPhotos(page, 2);
  });

  test("after a press nothing opens by itself, and what is made then is kept beside it", async ({ page }) => {
    const answer = await openSlowly(page);
    await page.locator("#kept-note-text").click();
    await answer();
    await expect(page.locator("#kept-note")).toContainText("Your last collage can be opened now.");
    await expect(page.locator("#kept-collages li")).toContainText(["3 photos"]);
    await expect(page.locator("#empty")).toBeVisible();
    await choose(page, await photos(page, 2, "other"));
    await kept(page, 2000);
    await page.unroute(/keeping-worker/);
    await openButton(page).click();
    await expectPhotos(page, 3);
    expect((await storedIds(page)).collages).toBe(2);
  });

  test("photos added meanwhile are kept beside the last collage, which can be opened", async ({ page }) => {
    const answer = await openSlowly(page);
    await choose(page, await photos(page, 2, "other"));
    await expect(page.locator("#kept-note")).toContainText("Photos you add are kept once it answers.");
    await expect(page.locator("#keeping")).toHaveText("Not kept yet");
    await answer();
    await expect(page.locator("#kept-note")).toContainText("Your last collage can be opened now.");
    await expect(page.locator("#kept-note")).toContainText("Your photos are kept. Your last collage can be opened now.");
    await kept(page, 2000);
    await expectPhotos(page, 2);
    expect(await storedIds(page)).toEqual({ collages: 2, pictures: 5, originals: 5 });
    await page.unroute(/keeping-worker/);
    await openButton(page).click();
    await expectPhotos(page, 3);
    await page.locator("#new-collage").click();
    await page.locator("#kept-collages li").filter({ hasText: "2 photos" }).getByRole("button").first().click();
    await expectPhotos(page, 2);
  });

  test("photos that are still being opened as the storage answers don't get the pictures of the last collage", async ({ page }) => {
    const answer = await openSlowly(page);
    await page.route(/photo-worker/, async (route) => {
      const worker = await route.fetch({ maxRetries: 3 });
      await route.fulfill({ response: worker, headers: { ...worker.headers(), "cache-control": "no-store" }, body: `{
        const { createImageBitmap } = self;
        const goes = new Promise((resolve) => (new BroadcastChannel("photos open").onmessage = resolve));
        self.createImageBitmap = (...args) => goes.then(() => createImageBitmap(...args));
      }
      ${await worker.text()}` });
    });
    // Many, so they are shown small, as thumbnails. Each has another color than the photo of the last collage with the same id.
    await choose(page, (await photos(page, 25, "other")).slice(1));
    await answer();
    await expect(page.locator("#kept-collages li")).toContainText(["3 photos"]);
    await page.waitForTimeout(1000); // The pictures would be here by now.
    await page.evaluate(() => new BroadcastChannel("photos open").postMessage(""));
    await kept(page, 2000);
    await expectPhotos(page, 24);
    await page.locator("#dismiss-kept-note").click(); // It moves the collage.
    await nextFrame(page);
    const shown = await screenshotOf(page);
    await page.unrouteAll();
    await page.reload();
    await expectPhotos(page, 24);
    await nextFrame(page);
    expect(await differentPart(page, shown, await screenshotOf(page))).toBeLessThan(0.005);
  });

  for (const vendor of ["Google Inc.", "Apple Computer, Inc."]) test(`after a minute it is said that the last collage can't be opened now, and a late answer still counts, in a browser of ${vendor}`, async ({ page }) => {
    await page.addInitScript((vendor) => {
      Object.defineProperty(navigator, "vendor", { get: () => vendor });
      const { setTimeout } = window;
      window.setTimeout = ((run: TimerHandler, ms?: number, ...args: unknown[]) => setTimeout(run, ms === 55_000 ? 1500 : ms, ...args)) as typeof window.setTimeout;
    }, vendor);
    const answer = await openSlowly(page);
    await expect(page.locator("#kept-note")).toContainText("Your last collage can’t be opened right now, but nothing of it was overwritten.");
    // Measured in WebKit only, whose storage can hang until the browser is quit.
    await expect(page.locator("#kept-note")).toContainText(vendor.startsWith("Apple") ? /before you close it\. Quit your browser completely and open it again\. That usually helps\./ : /before you close it\.(?! ?Quit)/);
    await answer();
    await expectPhotos(page, 3);
    await expect(page.locator("#kept-note")).toBeHidden();
    await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  });

  test("a worker that breaks down meanwhile promises nothing more, and the last collage is there next time", async ({ page }) => {
    await openSlowly(page);
    await page.evaluate(() => new BroadcastChannel("storage breaks").postMessage(""));
    const note = page.locator("#kept-note");
    await expect(note).toContainText("The storage on this device doesn’t answer, so your last collage can’t be shown. Nothing of it was overwritten.");
    await expect(note).toContainText("What you make now is only in this window, so save the picture before you close it. Then open Quilto again to try once more.");
    await choose(page, await photos(page, 2, "other"));
    await expect(page.locator("#keeping")).toHaveText("Not kept");
    await expect(note).not.toContainText(/waiting|kept once/);
    await page.unroute(/keeping-worker/);
    page.on("dialog", (dialog) => void dialog.accept());
    await page.reload();
    await expectPhotos(page, 3);
    expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  });

  test("a slider that is held while the storage answers changes nothing in the last collage", async ({ page }) => {
    const answer = await openSlowly(page);
    await choose(page, await photos(page, 2, "other"));
    const thumb = (await (await adjusting(page, "Gap")).slider.locator("xpath=ancestor-or-self::ui-slider-thumb").boundingBox())!;
    await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
    await page.mouse.down();
    await page.mouse.move(thumb.x + 60, thumb.y + thumb.height / 2, { steps: 4 });
    await answer();
    await openButton(page).waitFor();
    await page.mouse.up();
    await kept(page, 2000);
    expect(await storedIds(page)).toEqual({ collages: 2, pictures: 5, originals: 5 });
    await page.unroute(/keeping-worker/);
    await openButton(page).click();
    await expectPhotos(page, 3);
  });

  test("an open question before leaving becomes true again when the storage answers", async ({ page }) => {
    const answer = await openSlowly(page);
    await choose(page, await photos(page, 2, "other"));
    await page.locator("#new-collage").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("so it would be gone.");
    await answer();
    await expect(dialog).toContainText("It is kept on this device now.");
    await expect(dialog).not.toContainText("gone");
    await expect(dialog.getByRole("button")).toHaveText(["Leave", "Stay"]);
    expect(await storedIds(page)).toEqual({ collages: 2, pictures: 5, originals: 5 });
    await page.getByRole("button", { name: "Stay" }).click();
    await expectPhotos(page, 2);
    await page.unroute(/keeping-worker/);
    await page.locator("#new-collage").click(); // Nothing is asked any more.
    await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(2);
  });

  test("leaving photos before the storage answers asks first", async ({ page }) => {
    await openSlowly(page);
    await choose(page, await photos(page, 2, "other"));
    await page.locator("#new-collage").click();
    await expect(page.getByRole("dialog")).toContainText("The storage on this device doesn’t answer, so it would be gone.");
    await page.unroute(/keeping-worker/);
    await page.getByRole("button", { name: "Leave anyway" }).click();
    await expect(page.locator("#kept-collages li")).toContainText(["3 photos"]);
    expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  });

  test("photos added meanwhile are never written over the last collage, also when the page is busy as the storage answers", async ({ page }) => {
    await openSlowly(page);
    await choose(page, await photos(page, 2, "other"));
    await page.evaluate(() => {
      new BroadcastChannel("storage answers").postMessage("");
      const until = Date.now() + 3000; // So the worker goes on alone for a while.
      while (Date.now() < until);
    });
    await openButton(page).waitFor();
    await kept(page, 2000);
    await page.unroute(/keeping-worker/);
    await openButton(page).click();
    await expectPhotos(page, 3);
    expect(await storedIds(page)).toEqual({ collages: 2, pictures: 5, originals: 5 });
  });
});

test.describe("storage that doesn't answer at all", () => {
  /** What the worker's database does until it is told otherwise. Any other database answers. */
  const HANGS = `{
    const { open } = IDBFactory.prototype;
    const goes = new Promise((resolve) => (new BroadcastChannel("storage answers").onmessage = resolve));
    IDBFactory.prototype.open = function (...args) {
      if (args[0] !== "quilto") return open.apply(this, args);
      const request = {};
      goes.then(() => {
        const real = open.apply(this, args);
        for (const type of ["onupgradeneeded", "onsuccess", "onerror"]) real[type] = () => { request.result = real.result; request.error = real.error; request[type](); };
      });
      return request;
    };
  }`;
  const answer = (page: Page) => page.evaluate(() => new BroadcastChannel("storage answers").postMessage(""));
  /** How many collages, small copies and originals are in each of the two storages. */
  const inBoth = (page: Page) => page.evaluate(async () => {
    const ask = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const names = (await indexedDB.databases()).map(({ name }) => name!);
    return Promise.all(["quilto", "quilto-second"].map(async (name) => {
      if (!names.includes(name)) return "none";
      const database = await ask(indexedDB.open(name));
      const counts = await Promise.all(["collages", "pictures", "originals"].map((store) => ask(database.transaction(store).objectStore(store).getAllKeys())));
      database.close();
      return counts.map((keys) => keys.filter((key) => !Array.isArray(key) || /^(photo|image)-/.test(String(key[1]))).length).join();
    }));
  });
  /** With a long wait of 1.5 s, beside a kept collage of 3 photos. */
  async function openHanging(page: Page): Promise<void> {
    test.slow();
    await page.addInitScript(() => {
      const { setTimeout } = window;
      window.setTimeout = ((run: TimerHandler, ms?: number, ...args: unknown[]) => setTimeout(run, ms === 55_000 ? 1500 : ms, ...args)) as typeof window.setTimeout;
    });
    await choose(page, await photos(page, 3));
    await kept(page, 2000);
    await beforeKeepingWorker(page, HANGS);
    await page.reload();
    await expect(page.locator("#kept-note")).toContainText("Quilto goes on waiting", { timeout: 15_000 });
  }
  const note = (page: Page) => page.locator("#kept-note");
  const SECOND = "The storage on this device still doesn’t answer. Your earlier collages can’t be opened right now, but nothing of them was overwritten. What you make now goes into a second one until it does.";

  test("new work is kept in a second one, and is among the others once the first one answers", async ({ page }) => {
    await openHanging(page);
    await choose(page, await photos(page, 2, "other"));
    await expect(page.locator("#keeping")).toHaveText("Not kept yet");
    await expect(note(page)).toContainText(SECOND, { timeout: 15_000 });
    await kept(page, 2000);
    expect(await inBoth(page)).toEqual(["1,3,3", "1,2,2"]);

    // It still doesn't answer, also not after a reload. Then the new work comes back from there.
    await page.reload();
    await expectPhotos(page, 2);
    await expect(note(page)).toContainText(SECOND);
    await page.getByRole("radio", { name: "Grid" }).click();
    await kept(page, 2000);

    await page.unroute(/keeping-worker/);
    await page.reload();
    await expectPhotos(page, 3); // The one from before comes first.
    await expect(note(page)).toContainText("The storage on this device answers again. The collage you made meanwhile is in “Your collages” now.", { timeout: 15_000 });
    await expect.poll(() => inBoth(page)).toEqual(["2,5,5", "0,0,0"]);
    await page.locator("#new-collage").click();
    await page.locator("#kept-collages li").filter({ hasText: "2 photos" }).getByRole("button").first().click();
    await expectPhotos(page, 2);
    await expect(page.getByRole("radio", { name: "Grid" })).toBeChecked();
    await exportPicture(page);
    await page.reload();
    await expectPhotos(page, 2);
    await expect(note(page)).not.toContainText("answers again"); // Nothing is there any more.
  });

  test("after Back, the page goes on in the second one", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "vendor", { get: () => "Apple Computer, Inc." }));
    await page.reload();
    await openHanging(page);
    await choose(page, await photos(page, 2, "other"));
    await expect(note(page)).toContainText("goes into a second one", { timeout: 15_000 });
    await kept(page, 2000);
    await page.locator("#choose-photos").setInputFiles(await photos(page, 3, "more"));
    await expectPhotos(page, 5);
    await page.evaluate(() => {
      Object.assign(window, { isSamePage: true });
      dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      setTimeout(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    });
    await kept(page, 2000);
    expect(await page.evaluate(() => "isSamePage" in window)).toBe(true);
    expect(await inBoth(page)).toEqual(["1,3,3", "1,5,5"]);
    await page.unroute(/keeping-worker/);
    await page.reload();
    await expectPhotos(page, 3);
    await expect.poll(() => inBoth(page), { timeout: 15_000 }).toEqual(["2,8,8", "0,0,0"]);
  });

  for (const [then, isInPart] of [["is taken in once it can be", true], ["goes when the person deletes what could be read", false]] as const) test(`a photo in the second one that can't be read${isInPart ? " to its end" : ""} doesn't keep its collage out of reach, and ${then}`, async ({ page }) => {
    await openHanging(page);
    const others = await photos(page, 4, "other");
    others[1] = { ...others[1]!, buffer: Buffer.concat([others[1]!.buffer, Buffer.alloc(100_003)]) }; // To know it again.
    await choose(page, others);
    await expect(note(page)).toContainText(SECOND, { timeout: 15_000 });
    await kept(page, 2000);
    const openWith = async (isUnreadable: boolean) => {
      await page.unroute(/keeping-worker/);
      if (isUnreadable) await beforeKeepingWorker(page, `{
        const { arrayBuffer, slice } = Blob.prototype;
        const parts = new WeakSet();
        const isGone = (file) => parts.has(file) || file.size === ${others[1]!.buffer.length};
        Blob.prototype.slice = function (...range) {
          const part = slice.apply(this, range);
          if (${!isInPart} && isGone(this)) parts.add(part);
          return part;
        };
        Blob.prototype.arrayBuffer = function () {
          return isGone(this) ? Promise.reject(new DOMException("", "NotReadableError")) : arrayBuffer.call(this);
        };
      }`);
      await page.reload();
    };
    await openWith(true);
    await expect(note(page)).toContainText("The collage you made meanwhile is in “Your collages” now.", { timeout: 15_000 });
    expect(await inBoth(page)).toEqual(["2,7,6", "1,4,4"]); // Nothing goes that wasn't copied.
    await openWith(true);
    await expectPhotos(page, 3);
    await page.waitForTimeout(3000);
    expect(await inBoth(page)).toEqual(["2,7,6", "1,4,4"]); // Not once more.
    await page.locator("#new-collage").click();
    const copy = page.locator("#kept-collages li").filter({ hasText: "4 photos" });
    if (then.startsWith("goes")) {
      await copy.getByRole("button", { name: /^Delete/ }).click();
      await expect.poll(() => inBoth(page), { timeout: 25_000 }).toEqual(["1,3,3", "1,4,4"]);
      await openWith(true);
      await expect.poll(() => inBoth(page), { timeout: 15_000 }).toEqual(["1,3,3", "0,0,0"]);
      return;
    }
    await copy.getByRole("button").first().click();
    await expectPhotos(page, 4);
    await expect(note(page)).toContainText("Of 1 photo only a small copy is here. Add the photo again to have it whole.");
    await expect(note(page)).toContainText(others[1]!.name);

    await openWith(false);
    await expect.poll(() => inBoth(page), { timeout: 15_000 }).toEqual(["3,11,10", "0,0,0"]);
  });

  test("new work is also kept when the first one opens but can't be read, as in WebKit", async ({ page }) => {
    test.slow();
    await page.addInitScript(() => {
      const { setTimeout } = window;
      const short: Record<number, number> = { 20_000: 3000, 55_000: 1500 };
      window.setTimeout = ((run: TimerHandler, ms = 0, ...args: unknown[]) => setTimeout(run, short[ms] ?? ms, ...args)) as typeof window.setTimeout;
    });
    await choose(page, await photos(page, 3));
    await kept(page, 2000);
    await beforeKeepingWorker(page, `{
      const { transaction } = IDBDatabase.prototype;
      const never = new Proxy({}, { get: () => () => never, set: () => true });
      IDBDatabase.prototype.transaction = function (...args) {
        return this.name === "quilto" ? never : transaction.apply(this, args);
      };
    }`);
    await page.reload();
    await expect(note(page)).toContainText("Quilto goes on waiting", { timeout: 15_000 });
    await choose(page, await photos(page, 2, "other"));
    await expect(note(page)).toContainText(SECOND, { timeout: 15_000 });
    await kept(page, 2000);
    expect(await inBoth(page)).toEqual(["1,3,3", "1,2,2"]);
    await page.unroute(/keeping-worker/);
    await page.reload();
    await expectPhotos(page, 3);
    await expect(note(page)).toContainText("The collage you made meanwhile is in “Your collages” now.", { timeout: 15_000 });
    expect(await inBoth(page)).toEqual(["2,5,5", "0,0,0"]);
  });

  test("a collage that couldn't be removed from the second one isn't copied twice, and what was done with it there later isn't lost", async ({ page }) => {
    /** Removing in the second storage fails, as when the tab is closed right before that. */
    const STAYS = `{
      const { transaction } = IDBDatabase.prototype;
      IDBDatabase.prototype.transaction = function (names, mode, ...rest) {
        if (this.name === "quilto-second" && mode === "readwrite") throw new Error("It ends here");
        return transaction.call(this, names, mode, ...rest);
      };
    }`;
    const openWith = async (script: string | undefined) => {
      await page.unroute(/keeping-worker/);
      if (script) await beforeKeepingWorker(page, script);
      await page.reload();
    };
    await openHanging(page);
    await choose(page, await photos(page, 2, "other"));
    await expect(note(page)).toContainText(SECOND, { timeout: 15_000 });
    await kept(page, 2000);
    await openWith(STAYS);
    await expect.poll(() => inBoth(page), { timeout: 15_000 }).toEqual(["2,5,5", "1,2,2"]);
    await openWith(HANGS);
    await expectPhotos(page, 2);
    await expect(note(page)).toContainText(SECOND, { timeout: 15_000 });
    await choose(page, await photos(page, 1, "later"));
    await expectPhotos(page, 3);
    await kept(page, 2000);
    await openWith(STAYS);
    await expect.poll(() => inBoth(page), { timeout: 15_000 }).toEqual(["3,8,8", "1,3,3"]);
    await expect(note(page)).toContainText("The collage you made meanwhile is in “Your collages” now.");
    await openWith(undefined);
    await expect.poll(() => inBoth(page), { timeout: 15_000 }).toEqual(["3,8,8", "0,0,0"]);
  });

  test("a collage that was changed in both is there twice, also when the page opens with it", async ({ page }) => {
    const list = page.locator("#kept-collages li");
    await openHanging(page);
    await choose(page, await photos(page, 2, "other"));
    await expect(note(page)).toContainText(SECOND, { timeout: 15_000 });
    await kept(page, 2000);
    await page.unroute(/keeping-worker/);
    await beforeKeepingWorker(page, `{
      const { delete: remove } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.delete = function (...args) {
        if (this.transaction.db.name === "quilto-second") throw new Error("It ends here");
        return remove.apply(this, args);
      };
    }`);
    await page.reload();
    await expect(note(page)).toContainText("is in “Your collages” now", { timeout: 15_000 });
    await page.locator("#new-collage").click();
    await list.filter({ hasText: "2 photos" }).getByRole("button").first().click();
    await expectPhotos(page, 2);
    await choose(page, await photos(page, 3, "first"));
    await expectPhotos(page, 5);
    await kept(page, 2000);
    await page.unroute(/keeping-worker/);
    await beforeKeepingWorker(page, HANGS);
    await page.reload();
    await expect(note(page)).toContainText(SECOND, { timeout: 30_000 });
    await expectPhotos(page, 2);
    await choose(page, await photos(page, 4, "later"));
    await expectPhotos(page, 6);
    await kept(page, 2000);
    await page.unroute(/keeping-worker/);
    await page.reload();
    await expectPhotos(page, 5);
    await expect(note(page)).toContainText("The collage you made meanwhile is in “Your collages” now.", { timeout: 15_000 });
    await expect.poll(() => inBoth(page)).toEqual(["3,14,14", "0,0,0"]);
    await page.locator("#new-collage").click();
    await expect(list).toHaveCount(3);
    await expect(list.filter({ hasText: "6 photos" })).toHaveCount(1);
  });

  test("a collage that can't be copied stays in the second one, that is said, and nothing of it is left in the first", async ({ page }) => {
    await openHanging(page);
    await choose(page, await photos(page, 2, "other"));
    await expect(note(page)).toContainText(SECOND, { timeout: 15_000 });
    await kept(page, 2000);
    await page.unroute(/keeping-worker/);
    await beforeKeepingWorker(page, `{
      StorageManager.prototype.estimate = undefined;
      const { put } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === "originals" && this.transaction.db.name === "quilto") throw new DOMException("", "QuotaExceededError");
        return put.apply(this, args);
      };
    }`);
    await page.reload();
    await expectPhotos(page, 3);
    await expect(note(page)).toContainText("A collage from that time couldn’t be put there. It stays kept, and the next visit tries again.", { timeout: 15_000 });
    expect(await inBoth(page)).toEqual(["1,3,3", "1,2,2"]);
  });

  test("one that is only slow is never replaced, even if it takes longer than the page waits", async ({ page }) => {
    await openHanging(page);
    await expect(note(page)).toContainText("still doesn’t answer", { timeout: 15_000 });
    await expect.poll(async () => (await inBoth(page))[1]).toBe("0,0,0"); // The second one is there already.
    await answer(page);
    await expectPhotos(page, 3);
    await expect(note(page)).toBeHidden();
    await page.waitForTimeout(3000);
    await removeFirstPhoto(page);
    await kept(page, 2000);
    expect(await inBoth(page)).toEqual([expect.stringMatching(/^1,[23],[23]$/), "0,0,0"]);
  });

  test("when the first one answers after all, the page says so and goes on with the second one", async ({ page }) => {
    await openHanging(page);
    await choose(page, await photos(page, 2, "other"));
    await expect(note(page)).toContainText(SECOND, { timeout: 15_000 });
    await kept(page, 2000);
    await answer(page);
    await expect(note(page)).toContainText("The storage on this device answers again. Load the page again to open your earlier collages.");
    await expectPhotos(page, 2);
    await removeFirstPhoto(page);
    await kept(page, 2000);
    await page.unroute(/keeping-worker/);
    await page.reload();
    await expectPhotos(page, 3);
    await page.locator("#new-collage").click();
    await expect(page.locator("#kept-collages li")).toContainText(["1 photo"]);
  });

  test("without room for both, what is in the second one stays there, and that is said", async ({ page }) => {
    await openHanging(page);
    await choose(page, await photos(page, 2, "other"));
    await expect(note(page)).toContainText(SECOND, { timeout: 15_000 });
    await kept(page, 2000);
    const before = await inBoth(page);
    await page.unroute(/keeping-worker/);
    await beforeKeepingWorker(page, `StorageManager.prototype.estimate = async () => ({ usage: 1e9, quota: 1e9 });`);
    await page.reload();
    await expectPhotos(page, 3);
    await expect(note(page)).toContainText("There isn’t enough room to put a collage from that time there. It stays kept. Free some space, then load the page again.", { timeout: 15_000 });
    expect(await inBoth(page)).toEqual(before);
    await page.unroute(/keeping-worker/);
    await page.reload();
    await expect(note(page)).toContainText("The collage you made meanwhile is in “Your collages” now.", { timeout: 15_000 });
    expect((await inBoth(page))[1]).toBe("0,0,0");
  });
});

test("photos added on a first visit are kept once the storage answers", async ({ page }) => {
  test.slow();
  await beforeKeepingWorker(page, lateDatabase(15_000));
  await page.reload();
  await expect(page.locator("#kept-note")).toContainText("doesn’t answer yet", { timeout: 15_000 });
  await choose(page, await photos(page, 2));
  await expect(page.locator("#keeping")).toHaveText("Not kept yet");
  // A phone's header has no room to say it.
  await expect(page.locator("#kept-note")).toContainText("Your photos are kept now.", { timeout: 20_000 });
  await kept(page);
  await expect(page.locator("#kept-note")).toBeHidden({ timeout: 10_000 });
  await page.unroute(/keeping-worker/);
  await page.reload();
  await expectPhotos(page, 2);
  await expect(page.locator("#kept-note")).not.toContainText("kept now"); // Nothing was in doubt this time.
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
});

test("the first collage is kept once storage answers that had taken too long", async ({ page }) => {
  test.slow();
  await beforeKeepingWorker(page, `{
    const { open } = IDBFactory.prototype;
    IDBFactory.prototype.open = function (...args) { const until = Date.now() + 8000; while (Date.now() < until); return open.apply(this, args); };
  }`);
  await page.reload();
  await expect(page.locator("#kept-note")).toContainText("doesn’t answer yet", { timeout: 15_000 });
  await expect(page.locator("#kept-note")).toBeHidden();
  await choose(page, await photos(page, 2));
  await kept(page, 2000);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
});

test("photos added while the storage didn't answer stay in this window when it fails after all, and that is said", async ({ page }) => {
  test.slow();
  await beforeKeepingWorker(page, lateDatabase(15_000, true));
  await page.reload();
  await expect(page.locator("#kept-note")).toContainText("doesn’t answer yet", { timeout: 15_000 });
  await choose(page, await photos(page, 2));
  await expect(page.locator("#keeping")).toHaveText("Not kept yet");
  await expect(page.locator("#keeping")).toHaveText("Not kept", { timeout: 30_000 });
  await expect(page.locator("#kept-note")).toContainText("This window doesn’t keep your collage. Save the picture before you close it.");
  await expectPhotos(page, 2);
});

for (const [where, breakIt] of [
  ["the worker", (page: Page) => beforeKeepingWorker(page, `Blob.prototype.text = () => Promise.reject(new Error("no")); TextDecoder.prototype.decode = () => { throw new Error("no"); };`)],
  ["the page", (page: Page) => page.addInitScript(() => {
    const { set } = Map.prototype;
    Map.prototype.set = function (key, value) {
      if (key === "photo-1") throw new Error("no");
      return set.call(this, key, value);
    };
  })],
] as const)
  test(`when ${where} can't open the last collage, a new one works and is kept`, async ({ page, context }) => {
    await choose(page, await photos(page, 2));
    await kept(page);
    await page.close();
    const next = await context.newPage();
    await breakIt(next);
    await next.goto("/");
    await expect(next.locator("#empty")).toBeVisible();
    await expect(next.locator("#kept-note")).toContainText("Your collage couldn’t be opened. It is still kept on this device.");
    expect(await storedIds(next)).toEqual({ collages: 1, pictures: 2, originals: 2 });
    await choose(next, await photos(next, 1, "new"));
    await kept(next);
    await next.close();
    const later = await openTab(context);
    await expectPhotos(later, 1);
    await expect(later.locator("#kept-note")).toContainText("“New” leads to the others.");
  });

test("a photo whose file never answers holds up nothing else, and is kept once it answers", async ({ page }) => {
  await page.route(/keeping-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    const script = `{
      const { slice } = Blob.prototype;
      let isFirst = true;
      Blob.prototype.slice = function (start, end) {
        const part = slice.call(this, start, end);
        if (isFirst && start === 0 && end === 1) { // Its first byte is read before the photo is kept.
          isFirst = false;
          const isBack = new Promise((resolve) => (new BroadcastChannel("the drive is back").onmessage = resolve));
          part.arrayBuffer = () => isBack.then(() => Blob.prototype.arrayBuffer.call(part));
        }
        return part;
      };
    }`;
    await route.fulfill({ response: answer, body: `${script}\n${(await answer.text()).replaceAll(/3e4|30000|30_000/g, "1000")}` });
  });
  await page.reload();
  await choose(page, await photos(page, 3));
  await expect(page.locator("#kept-note")).toContainText("1 photo hasn’t arrived yet, for example from a cloud. Quilto goes on waiting. If you leave now, only small copies will be here.");
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 2 });
  await page.evaluate(() => new BroadcastChannel("the drive is back").postMessage(""));
  await expect(page.locator("#kept-note")).toBeHidden();
  await kept(page);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
});

test("while the files of several photos don't answer, the others and new changes are kept, and a collage file names those that it doesn't have in full", async ({ page }) => {
  test.setTimeout(60_000); // The files get 15 seconds to answer.
  await page.route(/keeping-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    const script = `{
      const { slice } = Blob.prototype;
      const silent = new Set();
      Blob.prototype.slice = function (start, end) {
        const part = slice.call(this, start, end);
        if (start !== 0 || end !== 1) return part;
        if (silent.size < 3) silent.add(this);
        if (silent.has(this)) part.arrayBuffer = () => new Promise(() => {});
        return part;
      };
    }`;
    await route.fulfill({ response: answer, body: `${script}\n${(await answer.text()).replaceAll(/3e4|30000|30_000/g, "15000")}` });
  });
  await page.addInitScript(() => Reflect.deleteProperty(window, "showSaveFilePicker"));
  await page.reload();
  await choose(page, await photos(page, 5));
  await expect.poll(() => storedIds(page), { timeout: 10_000 }).toEqual({ collages: 1, pictures: 5, originals: 2 });
  await setSlider(page, "Gap", 3);
  const gap = Number(await (await adjusting(page, "Gap")).slider.inputValue());
  await expect.poll(() => read(page, `JSON.parse(await (await ask(stores("collages").getAll()))[0].data.text()).choices.gap`)).toBe(gap);
  await expect(page.locator("#keeping")).toHaveText("Keeping a copy…"); // They still have time.
  const note = page.locator("#kept-note");
  await expect(note).toContainText("3 photos haven’t arrived yet, for example from a cloud.", { timeout: 20_000 });

  await page.getByRole("button", { name: "Export" }).click();
  const download = page.waitForEvent("download", { timeout: 15_000 }); // The person waited for them already.
  await page.getByRole("button", { name: "Save as a file…" }).click();
  await download;
  await expect(page.locator("#saving-result-text")).toHaveText("Your collage file is now in Downloads. Of 3 photos it has only a small copy, because not all files have arrived yet.");
  await page.locator("#saving-result summary").click();
  await expect(page.locator("#saving-result li")).toHaveCount(3);
});

test("photos that can be read are kept in full behind more silent files than can be asked, and none are called unreadable", async ({ page }) => {
  test.setTimeout(180_000);
  await page.route(/keeping-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    const script = `{
      const { slice } = Blob.prototype;
      Blob.prototype.slice = function (start, end) {
        const part = slice.call(this, start, end);
        if (end === 1 && this.name?.startsWith("cloud")) part.arrayBuffer = () => new Promise(() => {});
        return part;
      };
    }`;
    await route.fulfill({ response: answer, body: `${script}\n${(await answer.text()).replaceAll(/3e4|30000|30_000/g, "5000")}` });
  });
  await page.addInitScript(() => Reflect.deleteProperty(window, "showSaveFilePicker"));
  await page.reload();
  await choose(page, await photos(page, 110, "cloud"));
  const note = page.locator("#kept-note");
  await expect(note).toContainText("110 photos haven’t arrived yet, for example from a cloud.", { timeout: 90_000 });
  await choose(page, await photos(page, 5, "disk"));
  await expect.poll(() => storedIds(page), { timeout: 30_000 }).toEqual({ collages: 1, pictures: 115, originals: 5 });
  await page.getByRole("button", { name: "Export" }).click();
  const download = page.waitForEvent("download", { timeout: 40_000 });
  await page.getByRole("button", { name: "Save as a file…" }).click();
  await download;
  await expect(page.locator("#saving-result-text")).toHaveText("Your collage file is now in Downloads. Of 110 photos it has only a small copy, because not all files have arrived yet.");
  await page.locator("#saving-result summary").click();
  await expect(page.locator("#saving-result li", { hasText: "disk" })).toHaveCount(0);
});

test("photos added behind more silent files than can be asked all come, also when they are added later", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const { slice } = Blob.prototype;
    Blob.prototype.slice = function (start, end, type) {
      const part = slice.call(this, start, end, type);
      if (this instanceof File && this.name.startsWith("cloud")) part.arrayBuffer = () => new Promise(() => {});
      return part;
    };
  });
  await page.route(/assets\/index-.*\.js/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, body: (await answer.text()).replaceAll(/\b3e4\b|\b30000\b/g, "3000") });
  });
  await page.reload();
  await choose(page, [...await photos(page, 105, "cloud"), ...await photos(page, 10, "disk")]);
  await expect(page.locator("#skipped-summary")).toContainText("105 photos haven’t arrived yet", { timeout: 60_000 });
  await expectPhotos(page, 10);
  await choose(page, await photos(page, 8, "later"));
  await expect(page.locator("#status")).toContainText("Added 8 photos. 105 photos haven’t arrived yet", { timeout: 60_000 });
  await expectPhotos(page, 18);
});

test("photos that were silent only for a while are not lost while the tab is in the background", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    const { slice } = Blob.prototype;
    const { requestAnimationFrame } = window;
    const page = Object.assign(window, { isDriveBack: false, isHidden: false });
    window.requestAnimationFrame = (draw) => requestAnimationFrame(function later(at) {
      if (page.isHidden) requestAnimationFrame(later);
      else draw(at);
    });
    Blob.prototype.slice = function (start, end, type) {
      const part = slice.call(this, start, end, type);
      if (!(this instanceof File) || !/^photo-[01]/.test(this.name) || page.isDriveBack) return part;
      return Object.assign(part, { arrayBuffer: async () => {
        while (!page.isDriveBack) await new Promise((resolve) => setTimeout(resolve, 50));
        return slice.call(this, start, end).arrayBuffer();
      } });
    };
  });
  await page.route(/assets\/index-.*\.js/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, body: (await answer.text()).replaceAll(/\b3e4\b|\b30000\b/g, "8000") });
  });
  await page.reload();
  await choose(page, await photos(page, 5));
  await page.waitForFunction(() => /^3 of\s5$/.test(document.querySelector("#import-count")!.textContent!) && Object.assign(window, { isHidden: true }), null, { polling: 50 });
  await page.waitForTimeout(10_000); // Both are silent by now, and nothing was drawn since.
  await page.evaluate(() => Object.assign(window, { isDriveBack: true }));
  await page.waitForTimeout(1000);
  await page.evaluate(() => Object.assign(window, { isHidden: false }));
  await expectPhotos(page, 5);
  await expect(page.locator("#status")).toHaveText("Added 5 photos");
  await expect(page.locator("#skipped")).toBeHidden();
});

test("photos whose files are silent from the start hold up nothing, are named, and come once the files answer", async ({ page }) => {
  await page.addInitScript(() => {
    const { slice } = Blob.prototype;
    const isSilent = (file: Blob) => file instanceof File && /^photo-[0-3]/.test(file.name) && !("isDriveBack" in window);
    Blob.prototype.slice = function (start, end, type) {
      const part = slice.call(this, start, end, type);
      if (!isSilent(this)) return part;
      return Object.assign(part, { arrayBuffer: async () => {
        while (isSilent(this)) await new Promise((resolve) => setTimeout(resolve, 50));
        return slice.call(this, start, end).arrayBuffer();
      } });
    };
  });
  await page.route(/assets\/index-.*\.js/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, body: (await answer.text()).replaceAll(/\b3e4\b|\b30000\b/g, "8000") });
  });
  await page.reload();
  await choose(page, await photos(page, 6));
  await expect(page.locator("#import-count")).toHaveText("2 of 6"); // More silent ones than there are workers.
  await expect(page.locator("#skipped-summary")).toHaveText("4 photos haven’t arrived yet, for example from a cloud. Quilto adds them when they do.", { timeout: 20_000 });
  await expect(page.locator("#skipped li")).toHaveText(["photo-0.jpg", "photo-1.jpg", "photo-2.jpg", "photo-3.jpg"]);
  await expect(page.locator("#skipped-list p")).toHaveCount(0); // All of one kind.
  await expectPhotos(page, 2);
  await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });

  await choose(page, await photos(page, 2, "later"));
  await expect(page.locator("#status")).toContainText("Added 2 photos. 4 photos haven’t arrived yet");
  await expectPhotos(page, 4);
  await expect(page.locator("#skipped li")).toHaveCount(4);
  await choose(page, [{ name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no photo") }]);
  await page.locator("#skipped-list summary").click();
  await expect(page.locator("#skipped-list p")).toHaveText(["Couldn’t be opened", "Not arrived yet"]);
  await expect(page.locator("#skipped-list ul").first()).toHaveText("broken.jpg");
  await expect(page.locator("#skipped-list ul").last().locator("li")).toHaveCount(4);
  await expect(page.locator("#skipped-summary")).toHaveText("1 photo couldn’t be opened. 4 photos haven’t arrived yet.");
  await page.locator("#dismiss-skipped").click();
  await choose(page, await photos(page, 1, "last"));
  await expectPhotos(page, 5);
  await expect(page.locator("#status")).toHaveText("Added 1 photo");
  await expect(page.locator("#skipped")).toBeHidden();

  await page.getByRole("button", { name: "New collage" }).click();
  await expect(page.locator("#leave-text")).toHaveText("4 photos haven’t arrived yet, so they would be missing.");
  await page.getByRole("button", { name: "Stay" }).click();
  await page.evaluate(() => Object.assign(window, { isDriveBack: true }));
  await expectPhotos(page, 9);
  await expect(page.locator("#skipped")).toBeHidden();
  await kept(page);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 9, originals: 9 });
});

test("while no photo has arrived nothing can be saved, and in Freeform late ones leave the others where they are", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    const { slice } = Blob.prototype;
    const arrived = Object.assign(window, { arrived: [] as string[] }).arrived;
    Blob.prototype.slice = function (start, end, type) {
      const part = slice.call(this, start, end, type);
      const isSilent = () => this instanceof File && this.name.startsWith("cloud") && !arrived.includes(this.name);
      return !isSilent() ? part : Object.assign(part, { arrayBuffer: async () => {
        while (isSilent()) await new Promise((resolve) => setTimeout(resolve, 50));
        return slice.call(this, start, end).arrayBuffer();
      } });
    };
  });
  await page.route(/assets\/index-.*\.js/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, body: (await answer.text()).replaceAll(/\b3e4\b|\b30000\b/g, "3000") });
  });
  const arrive = (name: string) => page.evaluate((name) => (window as unknown as { arrived: string[] }).arrived.push(name), name);
  await page.reload();
  await choose(page, await photos(page, 3, "cloud"));
  const [summary, whatHelps] = [page.locator("#skipped-summary"), "If they don’t come, close the browser, open Quilto again, and add photos that are on this device."];
  await expect(summary).toHaveText(`3 photos haven’t arrived yet, for example from a cloud. Quilto adds them when they do. ${whatHelps}`);
  const save = page.locator("#export");
  await expect(save).toBeHidden();
  await expect(page.locator("#empty")).toBeVisible();
  expect(await page.locator("#skipped-summary").evaluate((text) => text.scrollWidth <= text.clientWidth && text.scrollHeight <= text.clientHeight + 1)).toBe(true); // Read as a whole.
  await page.screenshot({ path: test.info().outputPath("none.png") });
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.locator("#skipped")).toBeInViewport({ ratio: 1 });
  expect(await summary.evaluate((text) => text.scrollHeight <= text.clientHeight + 1)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("none-320.png") });
  await page.setViewportSize({ width, height });
  await arrive("cloud-0.jpg");
  await expectPhotos(page, 1);
  await expect(save).toBeEnabled();
  await expect(summary).toHaveText("2 photos haven’t arrived yet, for example from a cloud. Quilto adds them when they do.");

  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#collage").focus();
  for (const key of ["Enter", "Shift+ArrowLeft", "ArrowLeft", "ArrowUp", "Escape"]) await page.keyboard.press(key);
  const tiles = async () => {
    await page.waitForTimeout(1500); // `kept` waits until nothing would be lost, which isn't so yet.
    await expect(page.locator("#keeping")).toHaveText("Kept on this device");
    return page.evaluate(async () => {
      const ask = <Answer>(request: IDBRequest<Answer>) => new Promise<Answer>((resolve) => (request.onsuccess = () => resolve(request.result)));
      const database = await ask(indexedDB.open("quilto"));
      const [collage] = await ask(database.transaction("collages").objectStore("collages").getAll()) as { data: Blob }[];
      database.close();
      return (JSON.parse(await collage!.data.text()) as { choices: { arrangement: { tiles: unknown[] } } }).choices.arrangement.tiles;
    });
  };
  const byHand = await tiles();
  expect(byHand).toHaveLength(1);
  await arrive("cloud-1.jpg");
  await expectPhotos(page, 2);
  const withOne = await tiles();
  expect(withOne.slice(0, 1)).toEqual(byHand);
  await arrive("cloud-2.jpg");
  await expectPhotos(page, 3);
  const all = await tiles();
  expect(all).toHaveLength(3);
  expect(all.slice(0, 2)).toEqual(withOne);
});

test("a list with ids of another kind opens with the photos that are there", async ({ page }) => {
  await choose(page, await photos(page, 2));
  await kept(page);
  await changeCollage(page, `choices.photoIds = ["photo-0", "image-5"]; choices.background = { kind: "image", imageId: "photo-0", fit: "cover", blur: 0, color: [0, 0, 0, 1], grain: 0 };`);
  await page.reload();
  await expectPhotos(page, 2);
  await expect(page.locator("#kept-note")).toContainText("Some settings couldn’t be read");
});

test("a collage without any stored photo is named as lost", async ({ page }) => {
  await choose(page, await photos(page, 2));
  await kept(page);
  await change(page, `stores("pictures").clear(); stores("originals").clear();`);
  await page.reload();
  await expect(page.locator("#empty")).toBeVisible();
  await expect(page.locator("#kept-note")).toContainText("2 photos couldn’t be brought back.");
  await expect(page.locator("#kept-note li")).toHaveText(["photo-0.jpg", "photo-1.jpg"]);
  await page.reload();
  await expect(page.locator("#kept-note")).toBeHidden();
});

test("it is said when the browser clears the storage", async ({ page, context }) => {
  await choose(page, await photos(page, 2));
  await kept(page);
  const session = await context.newCDPSession(page);
  await session.send("Storage.clearDataForOrigin", { origin: new URL(page.url()).origin, storageTypes: "indexeddb" });
  await expect(page.locator("#keeping")).toHaveText("Not kept");
  await expect(page.locator("#kept-note")).toContainText("This window doesn’t keep your collage.");
});

test("originals that didn't fit are kept once removed ones are gone", async ({ page }) => {
  test.slow();
  await withShortMinute(page, `StorageManager.prototype.estimate = async () => {
    const database = await new Promise((resolve) => { const request = indexedDB.open("quilto"); request.onsuccess = () => resolve(request.result); });
    const count = await new Promise((resolve) => { const request = database.transaction("originals").objectStore("originals").count(); request.onsuccess = () => resolve(request.result); });
    database.close();
    return { usage: count < 3 ? 0 : 1e9, quota: 1e9 };
  };`);
  await page.reload();
  await choose(page, await photos(page, 4));
  await expect(page.locator("#keeping")).toHaveText("Not all kept");
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 4, originals: 3 });
  await removeFirstPhoto(page);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 });
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
});

test("the start deletes pictures that no collage needs", async ({ page }) => {
  await choose(page, await photos(page, 2));
  await kept(page);
  await change(page, `
    const [collageId, id] = (await ask(stores("pictures").getAllKeys()))[0];
    const [picture, original] = [await ask(stores("pictures").get([collageId, id])), await ask(stores("originals").get([collageId, id]))];
    for (const key of [[collageId, "photo-90"], ["no-collage", "photo-0"]]) { stores("pictures").put(picture, key); stores("originals").put(original, key); }`);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 4, originals: 4 });
  await page.reload();
  await expectPhotos(page, 2);
  await expect.poll(() => storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
});

test("closing the page deletes what left the collage", async ({ page, context, browserName }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  const other = await openTab(context);
  await removeFirstPhoto(page);
  await kept(page);
  expect(await storedIds(other)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  await page.close();
  // WebKit, and Firefox now and then, end the worker too soon. Then it goes when the collage is opened again.
  if (browserName !== "chromium") {
    await other.reload();
    await other.locator(".kept-collage").click();
    await expectPhotos(other, 2);
  }
  await expect.poll(() => storedIds(other)).toEqual({ collages: 1, pictures: 2, originals: 2 });
});

test("a photo that is removed while it is being stored is deleted too", async ({ page }) => {
  await withShortMinute(page, `{
    const { slice } = Blob.prototype;
    let isFirst = true;
    Blob.prototype.slice = function (...args) {
      const part = slice.apply(this, args);
      if (!isFirst || args[1] !== 1) return part;
      isFirst = false;
      new BroadcastChannel("copying").postMessage("");
      return { arrayBuffer: () => new Promise((resolve) => setTimeout(resolve, 2500)) };
    };
  }`);
  await page.reload();
  await page.evaluate(() => new BroadcastChannel("copying").addEventListener("message", () => document.body.setAttribute("data-copying", "")));
  await choose(page, await photos(page, 2));
  await expect(page.locator("body")).toHaveAttribute("data-copying", "");
  await removeFirstPhoto(page);
  await kept(page);
  await expect.poll(() => storedIds(page), { timeout: 10_000 }).toEqual({ collages: 1, pictures: 1, originals: 1 });
});

test.describe.serial("sliders", () => {
  const allSliders = "aside ui-slider:not(#page-count)"; // That one only plans what "Spread" would do.
  const seen = new Set<string>();
  for (const [layout, background, pick] of [["Grid", "Pattern", "Dots"], ["Columns", "Gradient", "Butter"], ["Large photos", "Surface", ""], ["Photomosaic", "Color", ""], ["Rows", "Photo", ""], ["Freeform", "Color", ""]] as const) {
    test(`every slider keeps what it is set to, at both ends and with many photos, in ${layout}`, async ({ page }) => {
      test.setTimeout(background === "Surface" ? 480_000 : 240_000); // Each step of a surface is drawn anew, by software here.
      await choose(page, await photos(page, 40));
      const sliders = page.locator(allSliders);
      const values = async () => (await sliders.evaluateAll((all) => all.filter((slider) => slider.checkVisibility()).map((slider) => `${slider.id} ${(slider as HTMLElement & { value: unknown }).value}`)))
        .map((value) => value.replace("-angle -180", "-angle 180")); // The same angle.
      await page.getByRole("radio", { name: layout, exact: true }).click();
      const names = page.locator("aside > details > summary, .adjust > summary");
      const openAll = async () => {
        await names.evaluateAll((all) => { for (const summary of all) { const details = summary.parentElement as HTMLDetailsElement; details.removeAttribute("name"); details.open = true; } });
        await nextFrame(page); // Only then a section shows what is in it.
        await showBothFrames(page);
      };
      await openAll();
      await page.getByRole("radio", { name: background, exact: true }).click();
      if (pick) {
        const choice = page.locator("#background-choices").getByRole("radio", { name: pick }).first();
        await choice.click(); // By force it isn't scrolled into view in every browser, and the row below it gets the click.
        await expect(choice).toBeChecked();
      }
      else if (background !== "Color") await page.locator("#background-choices label").first().click();
      if (layout !== "Photomosaic") { // Its photos are too small for one.
        await page.locator("#frame").getByRole("radio", { name: "Border" }).click(); // Only a border has a color.
        await expect(page.locator("#show-frame-color")).toBeVisible();
      }
      // Only a pattern on top has a strength, a size and a turn.
      await page.locator("#patterns-on-top label", { hasText: layout === "Columns" ? "Hearts" : "None" }).click();
      await expect(page.locator("#pattern-on-top-controls")).toBeVisible({ visible: layout === "Columns" });
      await page.locator("#collage-frame-kind").getByRole("radio", { name: layout === "Columns" ? "Mac window" : "None", exact: true }).click();
      const shadow = layout === "Columns" ? "Blinds" : "None";
      if (shadow !== "None") await page.locator("#light-group").getByRole("radio", { name: "Windows" }).click();
      await page.locator("#light-kind").getByRole("radio", { name: shadow, exact: true }).click();
      await expect(page.locator("#light-summary")).toHaveText(shadow, { timeout: 20_000 }); // It is drawn first.
      // Only an effect has a strength. One layout is enough, because it takes long to draw here.
      await page.locator("#photo-effects").getByRole("radio", { name: layout === "Grid" ? "Two colors" : "None" }).click();
      await expect(page.locator("#effect-strength")).toBeVisible({ visible: layout === "Grid" });
      if (layout === "Grid") await page.getByRole("checkbox", { name: "Match photos" }).click(); // At 0 it is off again.
      await page.locator("#collage").focus();
      await page.keyboard.press("Escape"); // Lets go of the text or sticker.
      if (layout === "Freeform") await page.keyboard.press("Enter");
      else if (layout === "Rows") {
        await page.locator("#add-text").click();
        await page.keyboard.type("Summer");
        await page.keyboard.press("Escape");
      } else if (layout === "Columns") await page.getByRole("button", { name: "Add heart", exact: true }).click();
      // The ends of this slider are only looked for while it is in sight, and again after each change.
      const largeSizeSettled = async () => {
        if (layout !== "Large photos") return;
        const slider = page.locator("#large-size");
        await slider.scrollIntoViewIfNeeded();
        const read = () => slider.evaluate(({ min, max, value }: HTMLElement & Record<"min" | "max" | "value", number>) => `${min} ${max} ${value}`);
        await expect.poll(async () => {
          const before = await read();
          await page.waitForTimeout(700);
          return (await read()) === before;
        }, { timeout: 20_000 }).toBe(true);
      };
      await largeSizeSettled();
      for (const end of ["End", "Home"]) {
        const all = await sliders.all();
        // Backwards for the lowest values: without saturation, the Warmth below it can't be changed any more.
        for (const slider of end === "Home" ? all.reverse() : all) {
          if (!(await slider.isVisible())) continue;
          const thumb = slider.getByRole("slider");
          if (!(await thumb.isEnabled())) continue;
          await thumb.focus();
          await page.keyboard.press(end);
        }
        await nextFrame(page); // Only then -180° is shown as 180°.
        await largeSizeSettled();
        const before = await values();
        for (const value of before) seen.add(value.split(" ")[0]!);
        await kept(page, 1000);
        await page.reload();
        await expectPhotos(page, 40);
        await expect(page.locator("#kept-note")).toBeHidden(); // Nothing had to be repaired.
        await openAll();
        if (layout === "Freeform") {
          await page.locator("#collage").focus();
          await page.keyboard.press("Enter");
          await expect(page.locator("#tile-width")).toBeVisible();
        } else if (layout === "Rows") {
          await page.locator("#text-list button").click();
          await expect(page.locator("#text-size")).toBeVisible();
        } else if (layout === "Columns") {
          await page.locator("#sticker-list button").click();
          await expect(page.locator("#sticker-size")).toBeVisible();
        }
        await largeSizeSettled();
        expect(await values(), `${layout}, ${background}, ${end}`).toEqual(before);
      }
    });
  }

  test("no slider was left out", async ({ page }) => {
    await choose(page, await photos(page, 1));
    expect([...seen].sort()).toEqual((await page.locator(allSliders).evaluateAll((all) => all.map(({ id }) => id))).sort());
  });
});

test("every layout is back after a reload", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 5));
  const names = (await page.locator("#layout").getByRole("radio").evaluateAll((all) => all.map((radio) => (radio.closest("ui-segmented-control-item") ?? radio).textContent!.trim())));
  expect(names.length).toBeGreaterThan(6);
  for (const name of names) {
    await page.locator("#layout").getByRole("radio", { name, exact: true }).click();
    await kept(page);
    const before = await page.locator("#layout-summary").textContent();
    await page.reload();
    await expectPhotos(page, 5);
    await expect(page.locator("#layout").getByRole("radio", { name, exact: true })).toBeChecked();
    await expect(page.locator("#layout-summary")).toHaveText(before!);
    await expect(page.locator("#kept-note")).toBeHidden(); // Nothing had to be repaired.
  }
});

test("a text is back after a reload, is kept while it is still being typed, and a damaged one costs only itself", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 2));
  const add = async (words: string) => {
    if (!(await page.locator("#add-text").isVisible())) await section(page, "Text");
    await page.locator("#add-text").click();
    await page.keyboard.type(words);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Escape");
  };
  const picture = () => page.locator("#texts").evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
  /** The same twice in a row, with our font, and not `earlier`: a frame can come late on a busy machine. */
  const drawn = async (earlier = "") => {
    await expect.poll(() => page.evaluate(() => document.fonts.check("700 96px quilto-montserrat", "Mia is 7!"))).toBe(true);
    let last = earlier;
    await expect.poll(async () => {
      const previous = last;
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      last = await picture();
      return last !== earlier && last === previous;
    }).toBe(true);
    return last;
  };
  await add("Mia is 7!");
  const withOne = await drawn();
  await add("שלום 🎉");
  const before = await drawn(withOne);
  await kept(page);
  await page.reload();
  await expectPhotos(page, 2);
  await expect(page.locator("#text-summary")).toHaveText("2 texts");
  await expect(page.locator("#kept-note")).toBeHidden();
  await expect.poll(picture).toBe(before);

  // Nobody left the field.
  await section(page, "Text");
  await page.locator("#add-text").click();
  await page.keyboard.type("Still typing");
  await kept(page);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("text-words");
  const words = () => read(page, `(async () => JSON.parse(await (await ask(stores("collages").getAll()))[0].data.text()).choices.texts.map(({ words }) => words))()`);
  expect(await words()).toEqual(["Mia is 7!", "שלום 🎉", "Still typing"]);

  await changeCollage(page, `choices.texts[1].size = "large";`);
  await page.reload();
  await expectPhotos(page, 2);
  await expect(page.locator("#kept-note")).toContainText("Some settings couldn’t be read");
  await section(page, "Text");
  await expect(page.locator("#text-list button")).toHaveText(["Mia is 7!", "Still typing"]);
});

test("the photos of a kept collage come back without a wait between frames, also where drawing is slow", { tag: "@alone" }, async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 6));
  await kept(page);
  await page.addInitScript(() => {
    const busy = (ms: number) => {
      for (const started = performance.now(); performance.now() - started < ms; );
    };
    const { texSubImage3D } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.texSubImage3D = function (...args: unknown[]) {
      busy(15); // So that one frame has time for one photo.
      return (texSubImage3D as (...args: unknown[]) => void).apply(this, args);
    };
    const measured = window as unknown as { breaks: number[] };
    measured.breaks = [];
    let endedAt: number | undefined;
    const request = requestAnimationFrame;
    window.requestAnimationFrame = (draw) => request((time) => {
      const isDuringArrivals = performance.getEntriesByName("first-thumbnail").length > 0 && performance.getEntriesByName("import-finished").length === 0;
      if (isDuringArrivals && endedAt !== undefined) measured.breaks.push(performance.now() - endedAt);
      draw(time);
      busy(400);
      endedAt = performance.now();
    });
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName("import-finished").length), { timeout: 15_000 }).toBe(1);
  const breaks = await page.evaluate(() => (window as unknown as { breaks: number[] }).breaks);
  expect(breaks.length).toBeGreaterThan(2);
  expect(breaks.sort((a, b) => a - b)[Math.floor(breaks.length / 2)]).toBeLessThan(250); // Usually, as other frames can come between. It would be 400 ms or more.
});

test("hexagons moved by hand are still hexagons after a reload, also in the previews", async ({ page }) => {
  test.slow();
  await choose(page, await generatePhotos(page, [0, 1, 2].map((i) => ({ name: `photo-${i}.jpg`, width: 200, height: 200, color: colors[i]! }))));
  await expect(page.locator("#status")).toHaveText("Added 3 photos");
  await page.getByRole("radio", { name: "Honeycomb" }).click();
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Escape");
  // Now only the places made by hand say what the photos are cut to.
  await page.getByRole("radio", { name: "Rows" }).click();
  await page.getByRole("radio", { name: "Freeform" }).click();
  await expect(page.getByRole("checkbox", { name: "Keep layout" })).toBeChecked(); // So previews show the photos where they are.

  const { placements } = placeLayout([0, 1, 2].map((i) => ({ id: `${i}`, width: 200, height: 200 })), collageFrom({ ...startingChoices, layout: { kind: "honeycomb" } }, 3));
  const [x, y, width, height] = placements.subarray(4, 8) as unknown as [number, number, number, number]; // The second photo, which didn't move.
  /** Whether the photo reaches into the middle and into the corner of its tile. */
  const seenIn = async (canvas: string) => {
    await nextFrame(page);
    await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
    const picture = await page.locator(canvas).screenshot();
    return page.evaluate(async ([file, points, color]) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      return points.map(([x, y]) => {
        const seen = context.getImageData(bitmap.width * x!, bitmap.height * y!, 1, 1).data;
        return [1, 3, 5].every((at, i) => Math.abs(parseInt(color.slice(at, at + 2), 16) - seen[i]!) < 30);
      });
    }, [picture.toString("base64"), [[0.5, 0.5], [0.08, 0.06]].map(([partX, partY]) => [(x + width * partX!) / 2400, (y + height * partY!) / 1600]), colors[1]!] as const);
  };
  const preview = "#preset-strip ui-segmented-control-item:first-of-type canvas";
  expect(await seenIn(preview)).toEqual([true, false]);
  await kept(page);
  const before = await screenshotOf(page);

  await page.reload();
  await kept(page, 0); // Opening can take a while.
  await expectPhotos(page, 3);
  await expect(page.getByRole("radio", { name: "Freeform" })).toBeChecked();
  await expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.005);
  expect(await seenIn(preview)).toEqual([true, false]);
});

test("faces are kept with each photo, and only looked for when that is still to be done", async ({ page }) => {
  test.slow();
  let searches = 0;
  await page.context().route(/quilto_faces.*\.wasm/, async (route) => {
    searches++;
    await route.continue();
  });
  const low = { width: 1200, height: 3000, topColor: "#d02020", color: "#2050d0" };
  await choose(page, await generatePhotos(page, [{ ...low, name: "face.jpg", face: [0.5, 0.8, 0.14] }, { ...low, name: "plain.jpg" }]));
  await expectPhotos(page, 2);
  /** They hold up everything on the screen where drawing is slow. */
  const previewsDrawn = () => expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  const kept = async () => (await read(page, `await Promise.all((await ask(stores("pictures").getAll())).map((picture) => picture.text()))`) as string[]).map((text) => /"faces":\[(\{)?/.exec(text)?.[0]);
  const both = ['"faces":[{', '"faces":['];
  await expect.poll(kept, { timeout: 15_000 }).toEqual(both);
  await nextFrame(page);
  const before = await screenshotOf(page);
  expect(searches).toBe(1);

  await page.reload();
  await expectPhotos(page, 2);
  await previewsDrawn();
  await expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.005);
  await page.waitForTimeout(1500); // Longer than finding two faces takes.
  expect(searches).toBe(1);

  // As an older Quilto stored them: without the field.
  const pictures = await read(page, `await Promise.all((await ask(stores("pictures").getAll())).map(async (picture) => [...new Uint8Array(await picture.arrayBuffer())]))`) as number[][];
  const changed = pictures.map((bytes) => {
    bytes[Buffer.from(bytes).indexOf('"faces"') + 1] = "x".charCodeAt(0);
    return bytes;
  });
  await change(page, `const keys = await ask(stores("pictures").getAllKeys()); ${JSON.stringify(changed)}.forEach((bytes, i) => stores("pictures").put(new Blob([new Uint8Array(bytes)]), keys[i]))`);
  expect(await kept()).toEqual([undefined, undefined]);
  await page.reload();
  await expectPhotos(page, 2);
  await previewsDrawn();
  await expect.poll(kept, { timeout: 15_000 }).toEqual(both);
  expect(searches).toBe(2);
  await nextFrame(page);
  await expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.005);
});

test("an older crop with only a zoom stays when faces are found", async ({ page }) => {
  test.slow();
  const bringFaceFinder = await holdFaceFinder(page);
  const low = { width: 1200, height: 3000, topColor: "#d02020", color: "#2050d0", face: [0.5, 0.8, 0.14] } as const;
  await choose(page, await generatePhotos(page, [{ ...low, name: "cropped.jpg" }, { ...low, name: "other.jpg" }]));
  await page.getByRole("radio", { name: "Grid" }).click();
  await kept(page);
  await changeCollage(page, `choices.crops = { "photo-0": { zoom: 2 } };`);
  await page.reload();
  await expectPhotos(page, 2);
  const whole = async () => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Crop" }).click();
    await expect(page.locator("#crop-whole")).toBeVisible();
    await nextFrame(page);
    const box = await page.locator("#crop-whole").boundingBox();
    for (let i = 0; i < 2; i++) await page.keyboard.press("Escape");
    await nextFrame(page);
    return box;
  };
  const before = await whole();
  const shown = await screenshotOf(page);
  bringFaceFinder();
  await expect.poll(async () => differentPart(page, shown, await screenshotOf(page)), { timeout: 15_000 }).toBeGreaterThan(0.02); // The other photo moves.
  expect(await whole()).toEqual(before);
});

test("faces that can't be written, as on a full disk, don't make the collage unkept", async ({ page }) => {
  await beforeKeepingWorker(page, `{
    const { put } = IDBObjectStore.prototype;
    const written = new Set();
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "pictures" && written.has(String(key))) {
        console.warn("refused");
        return this.transaction.abort(); // The browser finds out after the call too.
      }
      written.add(this.name === "pictures" ? String(key) : "");
      return put.call(this, value, key);
    };
  }`);
  await page.reload();
  const bringFaceFinder = await holdFaceFinder(page);
  await choose(page, await photos(page, 2));
  await kept(page, 2000); // The originals too.
  const refused = page.waitForEvent("console", (message) => message.text() === "refused");
  bringFaceFinder();
  await refused;
  await page.waitForTimeout(500);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await expect(page.locator("#kept-note")).toBeHidden();
});

for (const how of ["the storage was cleared", "all photos were removed", "a photo was removed"])
  test(`faces that are found after ${how} bring nothing back into the storage`, async ({ page }) => {
    test.slow();
    page.on("dialog", (dialog) => void dialog.accept());
    const bringFaceFinder = await holdFaceFinder(page);
    await choose(page, await photos(page, 2));
    await kept(page);
    if (how === "the storage was cleared") await change(page, `stores("collages").clear(); stores("pictures").clear(); stores("originals").clear();`);
    else if (how === "all photos were removed") await removeAllPhotos(page);
    else await removeFirstPhoto(page);
    const left = how === "a photo was removed" ? 1 : 0;
    const hasCome = page.context().waitForEvent("requestfinished", (request) => /quilto_faces.*\.wasm/.test(request.url()));
    bringFaceFinder();
    await hasCome;
    await page.waitForTimeout(3000); // Longer than finding two faces and writing them takes.
    if (how === "the storage was cleared") expect((await storedIds(page)).pictures).toBe(0);
    await page.reload(); // Leaving writes what is still waiting.
    await expectPhotos(page, left);
    await page.waitForTimeout(1500);
    expect(await storedIds(page)).toEqual({ collages: left, pictures: left, originals: left });
  });

test("previews don't wait until all photos of a kept collage are open", async ({ page }) => {
  await choose(page, await photos(page, 20));
  await kept(page);
  // The last photos never arrive.
  await beforeKeepingWorker(page, `{
    const post = self.postMessage.bind(self);
    let sent = 0;
    self.postMessage = (message, ...rest) => {
      if (message.thumbnails) message.thumbnails = message.thumbnails.filter(() => ++sent <= 14);
      post(message, ...rest);
    };
  }`);
  await page.reload();
  await expectPhotos(page, 20);
  const strip = page.locator("#preset-strip");
  for (const share of [0, 1]) { // Those out of sight come when they are scrolled to.
    await strip.evaluate((strip, share) => (strip.scrollLeft = strip.scrollWidth * share), share);
    await expect.poll(() => strip.evaluate((strip) => {
      const { left, right } = strip.getBoundingClientRect();
      const inSight = [...strip.querySelectorAll("canvas")].filter((canvas) => canvas.getBoundingClientRect().right > left && canvas.getBoundingClientRect().left < right);
      return inSight.filter((canvas) => canvas.getContext("2d")!.getImageData(1, 1, 1, 1).data[3] === 0).length;
    }), { timeout: 20_000 }).toBe(0);
  }
  await expect(page.locator("#export")).toBeDisabled(); // Some are still on their way.
});

test("the chosen preset is still marked after a reload, until the look changes", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 3));
  await expect(page.locator("#status")).toHaveText("Added 3 photos");
  const centerpiece = page.locator("#preset-strip").getByRole("radio", { name: "Centerpiece" });
  await centerpiece.click();
  await expect(page.locator("#layout-summary")).toContainText("Large photos");
  await nextFrame(page);
  // One photo made large as well: both are kept, and neither ends the other.
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Make large" }).click();
  await page.keyboard.press("Escape");
  const keepBoxes = ["Keep layout", "Keep background"].map((name) => page.getByRole("checkbox", { name }));
  for (const box of keepBoxes) await box.click();
  await kept(page);
  const before = await page.locator("#background-summary").textContent();
  await page.reload();
  await kept(page, 0); // Opening can take a while.
  await expectPhotos(page, 3);
  for (const box of keepBoxes) await expect(box).toBeChecked();
  await expect(centerpiece).toBeChecked();
  await expect(centerpiece).toBeInViewport({ ratio: 1 }); // Though it is far along the row.
  await expect(page.locator("#preset-name")).toHaveText("Centerpiece");
  const keptChoices = await read(page, `JSON.parse(await (await ask(stores("collages").getAll()))[0].data.text()).choices`);
  expect(keptChoices).toMatchObject({ presetId: "centerpiece", largePhotoIds: [expect.stringMatching(/^photo-/)], keepLayout: true, keepBackground: true });
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(page.locator("#status")).toHaveText("Shuffled");
  await expect(page.locator("#background-summary")).toHaveText(before!);
  await page.keyboard.press("Control+z");
  await expect(centerpiece).toBeChecked();

  await setSlider(page, "Padding", 2);
  await expect(page.locator("#preset-name")).toHaveText("Your own mix");
  await kept(page);
  await page.reload();
  await kept(page, 0); // Opening can take a while.
  await expectPhotos(page, 3);
  await expect(page.locator("#preset-name")).toHaveText("Your own mix");
  await expect(centerpiece).not.toBeChecked();
});

test("swapped photos are back where they were, also after all photos were removed and other ones swapped", async ({ page }) => {
  test.slow();
  const swapFirstTwo = async () => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Swap" }).press("Enter");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(page.locator("#status")).toHaveText("Swapped");
    await page.keyboard.press("Escape");
    await expect(page.locator("#photo-toolbar")).toBeHidden();
    await page.locator("#collage").blur(); // Without its outline.
  };
  // Photos of other shapes, so it shows whose place each one has.
  const shapes = (name: string) => generatePhotos(page, colors.slice(0, 5).map((color, i) => ({ name: `${name}-${i}.jpg`, width: [900, 300, 600, 450, 800][i]!, height: 600, color })));
  await choose(page, await shapes("first"));
  await expect(page.locator("#status")).toHaveText("Added 5 photos"); // Later it would replace "Swapped".
  await swapFirstTwo();
  await removeAllPhotos(page);
  await choose(page, await shapes("second"));
  await expect(page.locator("#status")).toHaveText("Added 5 photos"); // Later it would replace "Swapped".
  await kept(page);
  const unswapped = await screenshotOf(page);
  await swapFirstTwo();
  await kept(page);
  const before = await screenshotOf(page);
  expect(await differentPart(page, unswapped, before)).toBeGreaterThan(0.05);
  await page.reload();
  await expectPhotos(page, 5);
  await expect(page.locator("#kept-note")).toBeHidden(); // Nothing had to be repaired.
  await expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.005);
});

test("a photo that was swapped with one that is large now stays where it is after a reload", async ({ page }) => {
  test.slow();
  await choose(page, await generatePhotos(page, colors.slice(0, 5).map((color, i) => ({ name: `${i}.jpg`, width: [900, 300, 1500, 450, 800][i]!, height: 600, color }))));
  await expect(page.locator("#status")).toHaveText("Added 5 photos"); // Later it would replace "Swapped".
  await page.locator("#layout").getByRole("radio", { name: "Large photos" }).click();
  await nextFrame(page); // The arrow keys go by the layout that is on screen.
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Swap" }).press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("#status")).toHaveText("Swapped");
  await page.getByRole("button", { name: "Make large" }).click();
  await expect(page.locator("#photo-note")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#photo-toolbar")).toBeHidden();
  await expect(page.locator("#photo-note")).toBeHidden({ timeout: 15_000 }); // Not in the pictures that are compared.
  await page.locator("#collage").blur(); // Without its outline.
  await kept(page);
  const { placesTaken } = (await read(page, `JSON.parse(await (await ask(stores("collages").getAll()))[0].data.text()).choices`)) as { placesTaken: object };
  expect(Object.keys(placesTaken)).toHaveLength(1);
  await nextFrame(page);
  const before = await screenshotOf(page);
  await page.reload();
  await kept(page, 0); // Opening can take a while.
  await expectPhotos(page, 5);
  await expect(page.locator("#kept-note")).toBeHidden(); // Nothing had to be repaired.
  await expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: 20_000 }).toBeLessThan(0.005);
});

/** The first picture of a page that is still opening took 10 seconds on a busy machine without a graphics card. */
const OPENING_MS = 40_000;

test("a collage from older layout rules looks the same in every visit, until its layout changes", async ({ page }) => {
  test.slow();
  await choose(page, await generatePhotos(page, colors.slice(0, 5).map((color, i) => ({ name: `${i}.jpg`, width: [900, 300, 600, 450, 800][i]!, height: 600, color }))));
  await expect(page.locator("#status")).toHaveText("Added 5 photos");
  await kept(page);
  const today = await screenshotOf(page);
  await mirrorKeptPlaces(page);
  const open = async () => {
    await page.reload();
    await kept(page, 0); // Opening can take a while.
    await expectPhotos(page, 5);
    await expect(page.locator("#kept-note")).toBeHidden(); // Nothing had to be repaired.
  };
  const expectSame = (before: Buffer) => expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: OPENING_MS }).toBeLessThan(0.005);
  await open();
  const mirrored = await page.evaluate(async (file) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext("2d")!;
    context.scale(-1, 1);
    context.drawImage(bitmap, -bitmap.width, 0);
    const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  }, today.toString("base64"));
  // One color in each photo, so only the edges between pixels can differ.
  await expect.poll(async () => differentPart(page, Buffer.from(mirrored, "base64"), await screenshotOf(page)), { timeout: OPENING_MS }).toBeLessThan(0.05);
  const old = await screenshotOf(page);
  expect(await differentPart(page, today, old)).toBeGreaterThan(0.2);

  await setSlider(page, "Corners", 1);
  await kept(page);
  const rounded = await screenshotOf(page);
  expect(await differentPart(page, old, rounded)).toBeLessThan(0.05);
  await open();
  await expectSame(rounded);

  await setSlider(page, "Padding", 1);
  await kept(page);
  expect(await differentPart(page, today, await screenshotOf(page))).toBeLessThan(0.1);
  await page.keyboard.press("Control+z");
  await expectSame(rounded);
  await kept(page);
  await open();
  await expectSame(rounded);
});

test("a collage with a title from older layout rules looks the same in every visit, until the title goes", async ({ page }) => {
  test.slow();
  await choose(page, await generatePhotos(page, colors.slice(0, 5).map((color, i) => ({ name: `${i}.jpg`, width: [900, 300, 600, 450, 800][i]!, height: 600, color }))));
  await expect(page.locator("#status")).toHaveText("Added 5 photos");
  await kept(page);
  const untitled = await screenshotOf(page);
  await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  await page.keyboard.type("Mira & Jonas");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await kept(page);
  const today = await screenshotOf(page);
  await mirrorKeptPlaces(page);
  const open = async () => {
    await page.reload();
    await kept(page, 0);
    await expectPhotos(page, 5);
    await expect(page.locator("#kept-note")).toBeHidden();
  };
  const difference = async (from: Buffer) => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); // The line around the collage would count as a difference.
    return differentPart(page, from, await screenshotOf(page));
  };
  await open();
  await expect.poll(() => difference(today), { timeout: OPENING_MS }).toBeGreaterThan(0.2);
  let mirrored = await screenshotOf(page);
  await expect.poll(async () => { // Until everything is drawn.
    const last = mirrored;
    mirrored = await screenshotOf(page);
    return mirrored.equals(last);
  }, { timeout: OPENING_MS, intervals: [500] }).toBe(true);
  await open();
  await expect.poll(() => difference(mirrored), { timeout: OPENING_MS }).toBeLessThan(0.005);

  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Delete");
  await expect.poll(() => difference(untitled), { timeout: OPENING_MS }).toBeLessThan(0.005);
  await page.locator("#undo").click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");
  await expect.poll(() => difference(mirrored), { timeout: OPENING_MS }).toBeLessThan(0.005);
});

// What the photos left free for it before letters could make it higher.
for (const [size, presses, shown, height] of [["Photo 3:2", 12, "13", 489.1], ["Square", 22, "18", 597.9]] as const)
  test(`a kept title that was whole moves no photo, also with emoji and an outline, on ${size}`, async ({ page }) => {
    test.slow();
    await choose(page, await generatePhotos(page, [...colors, ...colors].slice(0, 7).map((color, i) => ({ name: `${i}.jpg`, width: [900, 300, 600, 450, 800, 700, 500][i]!, height: 600, color }))));
    await expect(page.locator("#status")).toHaveText("Added 7 photos");
    // The heights above are for this padding and gap.
    await page.locator("#layout").getByRole("radio", { name: "Columns", exact: true }).click();
    await page.locator("aside > details").evaluateAll((all) => { for (const details of all as HTMLDetailsElement[]) { details.removeAttribute("name"); details.open = true; } });
    for (const [name, value] of [["Padding", 22], ["Gap", 5]] as const) {
      const slider = page.getByRole("slider", { name, exact: true });
      await slider.press("Home");
      for (let i = 0; i < value; i++) await slider.press("ArrowRight");
      await expect(slider).toHaveValue(`${value}`);
    }
    await page.locator(`ui-segmented-control-item[value="${size}"]`).click();
    await page.locator("#add-title").click();
    await page.keyboard.insertText("Party 🎉");
    await page.getByRole("radio", { name: "Caveat" }).click();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
    await page.getByRole("radio", { name: "Outline", exact: true }).click();
    await page.getByRole("slider", { name: "Text size" }).focus();
    for (let i = 0; i < presses; i++) await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("slider", { name: "Text size" })).toHaveValue(shown);
    await page.locator("#collage").focus();
    await page.keyboard.press("Escape");
    await kept(page);
    const today = await screenshotOf(page);
    await mirrorKeptPlaces(page, height);
    await page.reload();
    await kept(page, 0);
    await expectPhotos(page, 7);
    await expect.poll(async () => differentPart(page, today, await screenshotOf(page)), { timeout: OPENING_MS }).toBeGreaterThan(0.15);
  });

/** As if older rules had put every photo on the other side, and left `titleHeight` free. It shows after a reload. */
function mirrorKeptPlaces(page: Page, titleHeight?: number): Promise<unknown> {
  return change(page, `
    const [collage] = await ask(stores("collages").getAll()), [key] = await ask(stores("collages").getAllKeys());
    const reading = collage.data.text();
    later = async () => {
      const data = JSON.parse(await reading), { placements, canvas } = data.places;
      for (let i = 0; i < placements.length; i += 4) placements[i] = canvas.width - placements[i] - placements[i + 2];
      if (${titleHeight ?? 0}) data.places.titleRoom.height = ${titleHeight ?? 0};
      const writing = database.transaction("collages", "readwrite").objectStore("collages").put({ ...collage, data: new Blob([JSON.stringify(data)]) }, key);
      await ask(writing);
    };
  `);
}

test("photos that can't be decoded in one visit stay kept, and are back in the next", async ({ page }) => {
  test.slow();
  const files = await photos(page, 4);
  const folder = test.info().outputPath("photos");
  await writeFiles(files, folder);
  const paths = files.map(({ name }) => join(folder, name)); // So they have the same date each time.
  await page.locator("#choose-photos").setInputFiles(paths);
  await expectPhotos(page, 4);
  await kept(page);
  const everything = { collages: 1, pictures: 4, originals: 4 };
  const failing = (script: string) => page.route(/(keeping|photo)-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, body: `{ const { createImageBitmap: decode } = self; self.createImageBitmap = async (...args) => { ${script} return decode(...args); }; }\n${await answer.text()}` });
  });

  // One of them, for a while. The small copies fail too.
  await failing(`if (args[0] instanceof Blob && (!args[0].name || (args[0].name === "photo-1.jpg" && !(await caches.has("fine"))))) throw new Error("no");`);
  await page.reload();
  await expectPhotos(page, 3);
  await expect(page.locator("#kept-note")).toContainText("1 photo can’t be shown now. It stays kept, and the next visit tries again.");
  await expect(page.locator("#kept-note li")).toHaveText(["photo-1.jpg"]);
  await setSlider(page, "Padding", 2);
  await kept(page);
  await expect(page.locator("#skipped")).toBeHidden();
  expect(await storedIds(page)).toEqual(everything);
  await exportPicture(page);
  await page.evaluate(() => caches.open("fine"));
  await page.locator("#choose-photos").setInputFiles(paths[1]!); // Adding it again is another try, not another photo.
  await expectPhotos(page, 4);
  await kept(page);
  expect(await storedIds(page)).toEqual(everything);
  await setSlider(page, "Padding", 1);
  await kept(page);
  const summaries = await page.locator("aside .summary").allTextContents();

  // All of them.
  await page.unroute(/(keeping|photo)-worker/);
  await failing(`throw new Error("no");`);
  await page.reload();
  await expect(page.locator("#kept-note")).toContainText("Your collage couldn’t be opened. It is still kept on this device.");
  await expect(page.locator("#empty")).toBeVisible();
  expect(await storedIds(page)).toEqual(everything);

  await page.unroute(/(keeping|photo)-worker/);
  await page.reload();
  await page.locator("button.kept-collage").click();
  await expectPhotos(page, 4);
  await expect(page.locator("aside .summary")).toHaveText(summaries);
});

test("small copies that can't be read in one visit stay kept, and can still be completed", async ({ page }) => {
  const files = await photos(page, 4);
  const folder = test.info().outputPath("photos");
  await writeFiles(files, folder);
  const paths = files.map(({ name }) => join(folder, name));
  await page.locator("#choose-photos").setInputFiles(paths);
  await expectPhotos(page, 4);
  await kept(page);
  await change(page, `for (const key of (await ask(stores("originals").getAllKeys())).slice(0, 2)) stores("originals").delete(key);`);
  await beforeKeepingWorker(page, OLD_FILES_UNREADABLE);
  await page.reload();
  await expectPhotos(page, 2);
  await expect(page.locator("#kept-note")).toContainText("2 photos can’t be shown now.");
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 4, originals: 2 });
  await page.unroute(/keeping-worker/);
  await page.reload();
  await expectPhotos(page, 4);
  await expect(page.locator("#kept-note")).toContainText("Of 2 photos only small copies are here");
  await page.locator("#choose-photos").setInputFiles(paths);
  await expectPhotos(page, 4);
  await expect(page.locator("#kept-note")).toContainText("2 photos are complete again.");
});

for (const areGone of [false, true]) test(`files that are added while their photos can't be shown bring them back in their places${areGone ? ", also when the browser asks the disk for the size of the old ones" : ""}`, async ({ page }) => {
  const files = await photos(page, 4);
  const folder = test.info().outputPath("photos");
  await writeFiles(files, folder);
  const paths = files.map(({ name }) => join(folder, name));
  await page.locator("#choose-photos").setInputFiles(paths);
  await expectPhotos(page, 4);
  await kept(page);
  const before = await screenshotOf(page);
  if (!areGone) await change(page, `for (const key of (await ask(stores("originals").getAllKeys())).slice(0, 2)) stores("originals").delete(key);`);
  await beforeKeepingWorker(page, areGone ? OLD_FILES_GONE : OLD_FILES_UNREADABLE);
  await page.reload();
  await expectPhotos(page, 2);
  await expect(page.locator("#kept-note")).toContainText("2 photos can’t be shown now.");
  await page.locator("#choose-photos").setInputFiles(paths);
  await expectPhotos(page, 4);
  await expect(page.locator("#kept-note")).toContainText("2 photos are complete again.");
  await kept(page);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 4, originals: 4 });
  await page.locator("#kept-note").getByRole("button", { name: "Dismiss" }).click(); // It lies over the collage, and makes the buttons beside it smaller.
  await expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.005);
  await page.unroute(/keeping-worker/);
  await page.reload();
  await expectPhotos(page, 4);
  await expect(page.locator("#kept-note")).toBeHidden();
  await expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.005);
});

test("of two photos that only their bytes tell apart, the one without its original doesn't get that of the other", async ({ page }) => {
  const made = await photos(page, 2);
  const size = Math.max(...made.map(({ buffer }) => buffer.length));
  const buffers = made.map(({ buffer }) => Buffer.concat([buffer, Buffer.alloc(size - buffer.length)]));
  const paths = await Promise.all(buffers.map(async (buffer, i) => {
    const folder = test.info().outputPath(String(i));
    await writeFiles([{ ...made[0]!, buffer }], folder);
    const path = join(folder, made[0]!.name);
    await utimes(path, 1_700_000_000, 1_700_000_000);
    return path;
  }));
  /** Of the kept originals, in the order of the photos: which file each one is. */
  const kinds = async () => {
    const bytes = await read(page, `await Promise.all((await ask(stores("originals").getAll())).map(async (file) => { const all = new Uint8Array(await file.arrayBuffer()); let sum = 0; for (const byte of all) sum = (sum * 31 + byte) % 1000003; return sum; }))`) as unknown as number[];
    const sumOf = (buffer: Buffer) => buffer.reduce((sum, byte) => (sum * 31 + byte) % 1000003, 0);
    return bytes.map((sum) => buffers.map(sumOf).indexOf(sum));
  };
  const input = page.locator("#choose-photos");
  await input.setInputFiles(paths[0]!);
  await expectPhotos(page, 1);
  await input.setInputFiles(paths[1]!);
  await expectPhotos(page, 2);
  await kept(page);
  expect(await kinds()).toEqual([0, 1]);
  await change(page, `stores("originals").delete((await ask(stores("originals").getAllKeys()))[0]);`);
  await page.reload();
  await expect(page.locator("#kept-note")).toContainText("Of 1 photo only a small copy is here");
  await input.setInputFiles(paths[1]!); // The one that is whole.
  await expectPhotos(page, 3);
  await expect(page.locator("#added-twice")).toContainText("was already in the collage");
  await page.locator("#take-out").click();
  await expectPhotos(page, 2);
  await input.setInputFiles(paths[0]!);
  await expect(page.locator("#kept-note")).toContainText("1 photo is complete again.");
  await expectPhotos(page, 2);
  await expect.poll(async () => (await kinds()).slice(0, 2)).toEqual([0, 1]);
});

test("when only some photos that can't be shown are complete again, the others aren't said to have small copies", async ({ page }) => {
  const files = await photos(page, 4);
  const folder = test.info().outputPath("photos");
  await writeFiles(files, folder);
  const paths = files.map(({ name }) => join(folder, name));
  await page.locator("#choose-photos").setInputFiles(paths);
  await kept(page);
  await change(page, `for (const key of (await ask(stores("originals").getAllKeys())).slice(0, 2)) stores("originals").delete(key);`);
  await beforeKeepingWorker(page, OLD_FILES_UNREADABLE);
  await page.reload();
  await expect(page.locator("#kept-note")).toContainText("2 photos can’t be shown now.");
  await page.locator("#choose-photos").setInputFiles(paths.slice(0, 1));
  await expect(page.locator("#kept-note")).toContainText("1 photo is complete again. 1 photo still can’t be shown now. It stays kept, and the next visit tries again.");
  await expect(page.locator("#kept-note")).not.toContainText("small copy");
});

test("photos stay the same ones for the page when their small copies are made again in a visit that can't read them", async ({ page }) => {
  const files = await photos(page, 4);
  const folder = test.info().outputPath("photos");
  await writeFiles(files, folder);
  const paths = files.map(({ name }) => join(folder, name));
  await page.locator("#choose-photos").setInputFiles(paths);
  await expectPhotos(page, 4);
  await kept(page);
  await change(page, `for (const key of (await ask(stores("originals").getAllKeys())).slice(0, 2)) stores("originals").delete(key);`);
  // The new small copies are written once their faces were looked for.
  const written = new Set<string>();
  page.on("console", (message) => {
    if (message.text().startsWith("wrote picture")) written.add(message.text());
  });
  await beforeKeepingWorker(page, `${OLD_FILES_UNREADABLE}
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (value, key) {
      if (this.name === "pictures") console.info("wrote picture " + key[1]);
      return put.call(this, value, key);
    };`);
  await page.reload();
  await expectPhotos(page, 2);
  await expect.poll(() => written.size, { timeout: 20_000 }).toBe(2);
  await page.unroute(/keeping-worker/);
  await page.reload();
  await expectPhotos(page, 4);
  await page.locator("#choose-photos").setInputFiles(paths);
  await expect(page.locator("#kept-note")).toContainText("2 photos are complete again.");
  await expectPhotos(page, 4);
});

test("photos that are complete again are told of once the import beside them is done", async ({ page }) => {
  const files = await photos(page, 5);
  const folder = test.info().outputPath("photos");
  await writeFiles(files, folder);
  const paths = files.map(({ name }) => join(folder, name));
  await page.locator("#choose-photos").setInputFiles(paths.slice(0, 3));
  await expectPhotos(page, 3);
  await kept(page);
  await change(page, `stores("originals").delete((await ask(stores("originals").getAllKeys()))[0]);`);
  let goOn = () => {};
  const waiting = new Promise<void>((resolve) => (goOn = resolve));
  await page.route(/photo-worker/, async (route) => {
    await waiting;
    await route.continue();
  });
  await page.reload();
  const [note, bar] = [page.locator("#kept-note"), page.locator("#import-progress")];
  await expect(note).toContainText("Of 1 photo only a small copy is here");
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    if (width === 390) await page.locator("#choose-photos").setInputFiles(paths);
    await expect(bar).toBeVisible();
    await expect(note).toBeHidden();
  }
  goOn();
  await expect(bar).toBeHidden({ timeout: 15_000 });
  await expect(note).toBeVisible();
  await expect(note).toContainText("1 photo is complete again.");
  await expectPhotos(page, 5);
});

test("removing the only photo that can be shown leaves the others kept", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await change(page, `for (const key of (await ask(stores("originals").getAllKeys())).slice(1)) stores("originals").delete(key);`);
  await beforeKeepingWorker(page, OLD_FILES_UNREADABLE);
  await page.reload();
  await expectPhotos(page, 1);
  await removeFirstPhoto(page);
  await expect(page.locator("#empty")).toBeVisible();
  await expect(page.locator("#kept-note")).toContainText("The other photos of this collage can’t be shown now.");
  await page.unroute(/keeping-worker/);
  await page.reload();
  await page.locator("button.kept-collage").click();
  await expectPhotos(page, 2);
  await expect.poll(() => storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 0 });
});

test("what was arranged by hand is back in its first size also after a reload in another one", async ({ page }) => {
  const typed = async (field: Locator, value: string) => {
    await nextFrame(page); // The fields follow the picked photo then.
    await field.fill(value);
    await field.press("Enter");
  };
  await page.setViewportSize({ width: 1500, height: 1000 });
  await choose(page, await generatePhotos(page, Array.from({ length: 9 }, (_, i) => ({ name: `${i}.jpg`, width: 600, height: 600, color: colors[i % colors.length]! }))));
  await page.getByRole("radio", { name: "Scatter" }).click();
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#collage").focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press("Enter"); // The second one lies behind others.
  await typed(page.locator(".typed-slider:has(#tile-angle) ui-number-input input"), "40");
  await expect(page.locator("#tile-angle input[type=range]")).toHaveValue("40");
  await page.locator("#collage").focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Enter");
  await typed(page.locator(".typed-slider:has(#tile-width) ui-number-input input"), "45");
  await expect(page.locator("#tile-width input[type=range]")).toHaveValue("45");
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");
  await section(page, "Size");
  const [first, story] = ["Photo 3:2", "Story 9:16"].map((name) => page.locator("#size").getByRole("radio", { name })) as [Locator, Locator];
  await nextFrame(page);
  const before = await screenshotOf(page);
  await story.click();
  await kept(page);
  await page.reload();
  await expectPhotos(page, 9);
  await section(page, "Size");
  await first.click();
  await expect.poll(async () => differentPart(page, before, await screenshotOf(page)), { timeout: 10_000 }).toBeLessThan(0.005);
});

test("a photo that can't be shown in one visit keeps its place in Freeform", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  for (const key of ["ArrowRight", "Shift+ArrowDown", "ArrowDown"]) await page.keyboard.press(key);
  await page.keyboard.press("Escape");
  await kept(page);
  const places = async () => {
    await page.locator("#collage").focus();
    const all: string[][] = [];
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Enter");
      await nextFrame(page); // The marks and sliders follow in the next frame.
      all.push(await page.locator("#tile-width, #tile-height, #tile-angle").evaluateAll((sliders) => sliders.map((slider) => String((slider as HTMLElement & { value: unknown }).value))));
      all.at(-1)!.push(JSON.stringify(await page.locator("#picked-ring").boundingBox()));
    }
    await page.keyboard.press("Escape");
    return all;
  };
  const before = await places();
  await change(page, `stores("originals").delete((await ask(stores("originals").getAllKeys()))[0]);`);
  await beforeKeepingWorker(page, OLD_FILES_UNREADABLE);
  await page.reload();
  await expectPhotos(page, 2);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Escape");
  await kept(page);
  await page.unroute(/keeping-worker/);
  await page.reload();
  await expectPhotos(page, 3);
  const after = await places();
  expect(after[0]).toEqual(before[0]);
  expect(after[1]).not.toEqual(before[1]); // This one was moved.
});

test("a tab that opens slowly leaves a collage alone that another tab stored again meanwhile", async ({ page, context }) => {
  await choose(page, await photos(page, 2));
  await kept(page);
  const bringBack = await removeAllPhotos(page);
  await expect.poll(async () => (await storedIds(page)).collages).toBe(0);
  const slow = await context.newPage();
  await beforeKeepingWorker(slow, `{
    const { request } = LockManager.prototype;
    const wait = new Promise((resolve) => (new BroadcastChannel("go").onmessage = resolve));
    LockManager.prototype.request = function (...args) { return wait.then(() => request.apply(this, args)); };
  }`);
  await slow.goto("/");
  await slow.waitForTimeout(1500); // It has the list now, without this collage.
  await bringBack();
  await kept(page);
  await page.close();
  await expect.poll(() => slow.evaluate(async () => (await navigator.locks.query()).held!.filter(({ name }) => name!.startsWith("quilto-collage-")).length)).toBe(0);
  await slow.evaluate(() => new BroadcastChannel("go").postMessage(""));
  await expect(slow.locator("#empty")).toBeVisible();
  await slow.waitForTimeout(1000);
  expect(await storedIds(slow)).toEqual({ collages: 1, pictures: 2, originals: 2 });
});

test("the message that a collage can't be kept leaves Undo free once the photos are gone, and comes back with the photos", async ({ page }) => {
  test.slow();
  page.on("dialog", (dialog) => void dialog.accept());
  for (const [script, text] of [
    [`IDBFactory.prototype.open = () => { throw new Error("no"); };`, "This window doesn’t keep your collage."],
    [`StorageManager.prototype.estimate = async () => ({ usage: 1e9, quota: 1e9 });`, "There isn’t enough room on this device to keep 2 photos"],
  ] as const) {
    await page.unroute(/keeping-worker/);
    await beforeKeepingWorker(page, script);
    await page.reload();
    await choose(page, await photos(page, 2));
    await expect(page.locator("#kept-note")).toContainText(text, { timeout: 15_000 }); // Its worker takes a while on a busy computer.
    const bringBack = await removeAllPhotos(page);
    await expect(page.locator("#kept-note")).toBeHidden();
    await bringBack();
    await expectPhotos(page, 2);
    await expect(page.locator("#kept-note")).toContainText(text, { timeout: 15_000 });
  }
});

test("news about a photo that is gone by now doesn't bring back the message that there isn't enough room", async ({ page }) => {
  test.slow();
  page.on("dialog", (dialog) => void dialog.accept());
  await beforeKeepingWorker(page, `
    StorageManager.prototype.estimate = async () => ({ usage: 1e9, quota: 1e9 });
    const send = self.postMessage.bind(self);
    let held;
    self.postMessage = (news, options) => {
      if (!held && news.state?.partlyKept === 1) {
        held = [];
        new BroadcastChannel("held").postMessage("");
        new BroadcastChannel("let go").onmessage = () => {
          for (const [news, options] of held) send(news, options);
          self.postMessage = send;
        };
      }
      if (held) held.push([news, options]);
      else send(news, options);
    };`);
  await page.reload();
  await page.evaluate(() => {
    const isHeld = new Promise((resolve) => (new BroadcastChannel("held").onmessage = resolve));
    Object.assign(window, { isHeld });
  });
  await choose(page, await photos(page, 2));
  const note = page.locator("#kept-note");
  await expect(note).toContainText("There isn’t enough room on this device to keep 2 photos", { timeout: 15_000 });
  await removeFirstPhoto(page);
  await page.evaluate(() => (window as unknown as { isHeld: Promise<unknown> }).isHeld);
  const bringBack = await removeAllPhotos(page);
  await expect(note).toBeHidden();
  await page.evaluate(() => {
    const seen: boolean[] = [];
    new MutationObserver(() => seen.push(document.getElementById("kept-note")!.hidden)).observe(document.getElementById("kept-note")!, { attributeFilter: ["hidden"] });
    Object.assign(window, { seen });
    new BroadcastChannel("let go").postMessage("");
  });
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => (window as unknown as { seen: boolean[] }).seen), "when it showed itself or went").toEqual([]);
  await expect(note).toBeHidden();
  await bringBack();
  await expect(note).toContainText("There isn’t enough room on this device to keep 1 photo.", { timeout: 15_000 });
});

test("a saved picture leaves the storage a minute later, when the page closes or at the next start", async ({ page, context }) => {
  test.slow();
  await page.clock.install();
  await page.reload(); // So the page never has the real clock.
  await choose(page, await photos(page, 2));
  await page.clock.runFor(1000);
  await kept(page, 0);
  await exportPicture(page);
  await page.clock.runFor(5000);
  expect(await savedPictures(page)).toHaveLength(1);
  const bringBack = await removeAllPhotos(page);
  await page.clock.runFor(60_000);
  await expect.poll(() => savedPictures(page)).toEqual([]);
  await bringBack();
  await page.clock.runFor(1000);
  await kept(page, 0);

  await exportPicture(page);
  await page.clock.runFor(11_000);
  expect(await savedPictures(page)).toHaveLength(1);
  // Another tab leaves it alone, however old it is.
  const other = await context.newPage();
  await other.clock.install({ time: Date.now() + 3_600_000 });
  await other.goto("/");
  await expect(other.locator("#empty")).toBeVisible();
  await other.waitForTimeout(500);
  expect(await savedPictures(other)).toHaveLength(1);
  await page.close();
  await expect.poll(() => savedPictures(other)).toEqual([]);
});

test("another tab that opens while a picture is being finished doesn't remove it", async ({ page, context }) => {
  await choose(page, await photos(page, 2));
  await kept(page);
  // The moment between the worker letting go of the file and the page taking it.
  await page.evaluate(() => {
    const { getFile } = FileSystemFileHandle.prototype;
    FileSystemFileHandle.prototype.getFile = async function () {
      if (this.name.startsWith("picture_")) await new Promise((resolve) => new BroadcastChannel("go").addEventListener("message", resolve, { once: true }));
      return getFile.call(this);
    };
  });
  const download = page.waitForEvent("download", { timeout: 20_000 });
  await startExport(page);
  await expect.poll(() => savedPictures(page)).toHaveLength(1);
  await page.waitForTimeout(1500);
  const other = await context.newPage();
  await other.clock.install({ time: Date.now() + 3_600_000 });
  await other.goto("/");
  await expect(other.locator("#empty")).toBeVisible();
  await other.waitForTimeout(500);
  await other.evaluate(() => new BroadcastChannel("go").postMessage(""));
  expect((await readFile(await (await download).path())).length).toBeGreaterThan(1000);
  await expect(page.locator("#saving-result-text")).toHaveText("Your picture is now in Downloads");
});

test("leaving asks while a picture is being saved", async ({ page }) => {
  await choose(page, await photos(page, 2));
  await kept(page);
  await beforeWorker(page, "picture-worker", NEVER_ANSWERS);
  await startExport(page);
  await expect(page.locator("#saving")).toBeVisible();
  const asked = page.waitForEvent("dialog");
  void page.close({ runBeforeUnload: true });
  await (await asked).dismiss();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.reload(); // Without a question.
  await expectPhotos(page, 2);
});

for (const width of [390, 360])
  test(`at ${width} px, messages leave the collage visible`, async ({ page, context }) => {
    test.slow();
    await page.setViewportSize({ width, height: 844 });
    await choose(page, await photos(page, 4));
    await kept(page);
    await change(page, `stores("originals").delete((await ask(stores("originals").getAllKeys()))[0]);`);
    await page.close();
    const next = await context.newPage();
    await next.setViewportSize({ width, height: 844 });
    await next.goto("/");
    await expect(next.locator("#kept-note")).toContainText("Of 1 photo only a small copy is here");
    // The outline also has the collage's place while it isn't shown.
    const collage = () => next.locator("#collage-edge").evaluate(({ style }) => {
      const top = document.querySelector("#stage")!.getBoundingClientRect().top + new DOMMatrix(style.transform).f;
      return { bottom: top + parseFloat(style.height), width: parseFloat(style.width) };
    });
    await expect.poll(async () => (await collage()).bottom <= ((await next.locator("#kept-note").boundingBox())?.y ?? -1)).toBe(true); // The note isn't there at once.
    expect((await collage()).width).toBeGreaterThan(width * 0.7);
    const note = (await next.locator("#kept-note").boundingBox())!;
    const text = (await next.locator("#kept-note-text").boundingBox())!;
    expect(note.height).toBeLessThan(220);
    expect(text.width).toBeGreaterThan(note.width * 0.85);
    await next.locator("#dismiss-kept-note").click();
    await expect.poll(async () => (await collage()).width).toBeGreaterThan(width - 40);
  });

for (const [width, height] of [[390, 844], [844, 390]] as const)
  test(`on a phone of ${width} × ${height}, the collage doesn't move after its first frame when a message comes with it`, async ({ page, context }) => {
    await page.setViewportSize({ width, height });
    await choose(page, await photos(page, 12));
    await kept(page);
    await page.close();
    const next = await context.newPage();
    await next.setViewportSize({ width, height });
    await next.addInitScript(() => {
      const places: string[] = [];
      Object.assign(window, { places });
      const look = () => {
        const { transform, width, height } = document.querySelector<HTMLElement>("#collage-edge")?.style ?? {};
        if (transform && !document.body.hasAttribute("data-empty")) places.push(`${transform} ${width} ${height}`);
        requestAnimationFrame(() => setTimeout(look)); // After the page has drawn.
      };
      look();
    });
    await next.goto("/");
    await expect(next.locator("#kept-note")).toContainText("Your last collage is back.");
    await expect(next.locator("#photo-count")).toHaveText("12 photos", { timeout: 15_000 });
    await next.waitForTimeout(500);
    const placesSoFar = () => next.evaluate(() => (window as unknown as { places: string[] }).places);
    await expect.poll(async () => (await placesSoFar()).length).toBeGreaterThan(3); // A Mac without a graphics card draws a few a second.
    const places = await placesSoFar();
    expect([...new Set(places)]).toHaveLength(1);
  });

test("a damaged small copy is made again from the original", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page);
  await change(page, `
    const keys = await ask(stores("pictures").getAllKeys());
    const first = await ask(stores("pictures").get(keys[0]));
    stores("pictures").put(first.slice(0, first.size - 300), keys[0]);
    stores("pictures").put(new Blob(["broken"]), keys[1]);`);
  await page.reload();
  await expectPhotos(page, 3);
  await expect(page.locator("#kept-note")).toBeHidden();
  await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
  await exportPicture(page);
});

test("a damaged collage opens with what can be read", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await page.getByRole("radio", { name: "Patchwork", exact: true }).click();
  await kept(page);
  await changeCollage(page, `Object.assign(choices, { background: { kind: "mesh", points: 7 }, size: 4, photoIds: "all" });`);
  await page.reload();
  await expectPhotos(page, 3);
  await expect(page.getByRole("radio", { name: "Patchwork", exact: true })).toBeChecked();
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
  await expect(page.locator("#kept-note")).toContainText("There isn’t enough room on this device to keep 3 photos. Next time, only small copies of them will be here.");
  await expect(page.locator("#keeping")).toHaveText("Not all kept");
  await page.getByRole("radio", { name: "Grid" }).click();
  await exportPicture(page);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expectPhotos(page, 3);
  await expect(page.getByRole("radio", { name: "Grid" })).toBeChecked();
});

test("where the storage can't say how much room is left, photos are kept whole until it refuses one", async ({ page }) => {
  const cannotSay = "delete StorageManager.prototype.estimate;";
  await beforeKeepingWorker(page, cannotSay);
  await page.reload();
  await choose(page, await photos(page, 2));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
  await page.reload();
  await expectPhotos(page, 2);
  await exportPicture(page);

  await page.unroute(/keeping-worker/);
  await beforeKeepingWorker(page, `${cannotSay} const { put } = IDBObjectStore.prototype; IDBObjectStore.prototype.put = function (...input) {
    if (this.name !== "originals") return put.apply(this, input);
    this.transaction.abort();
    throw new DOMException("", "QuotaExceededError");
  };`);
  page.on("dialog", (dialog) => void dialog.accept());
  await removeAllPhotos(page);
  await page.reload();
  await choose(page, await photos(page, 3));
  await expect(page.locator("#kept-note")).toContainText("There isn’t enough room on this device to keep 3 photos.");
});

test("a full disk with another name for it is not taken for moved files, and they are tried again", async ({ page }) => {
  await withShortMinute(page, `let refusedUntil = 0; const { put } = IDBObjectStore.prototype; IDBObjectStore.prototype.put = function (...input) {
    refusedUntil ||= this.name === "originals" ? Date.now() + 4000 : 0;
    if (this.name !== "originals" || Date.now() > refusedUntil) return put.apply(this, input);
    this.transaction.abort();
    throw new DOMException("", "UnknownError");
  };`);
  await page.reload();
  await choose(page, await photos(page, 2));
  await expect(page.locator("#kept-note")).toContainText("There isn’t enough room on this device to keep 2 photos.");
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
});

/** From now on, nothing more fits on the disk. Deleting still works. */
const fullDisk = `{
  const { put } = IDBObjectStore.prototype;
  let isFull = false;
  new BroadcastChannel("disk").onmessage = () => (isFull = true);
  IDBObjectStore.prototype.put = function (...input) {
    if (!isFull) return put.apply(this, input);
    this.transaction.abort(); // The browser finds out after the call too.
  };
}`;
const fillDisk = (page: Page) => page.evaluate(() => new BroadcastChannel("disk").postMessage(""));

for (const [what, change, left] of [
  ["removed", removeFirstPhoto, 2],
  ["replaced", replaceFirstPhoto, 3],
  ["removed and brought back with Undo", async (page: Page) => {
    await removeFirstPhoto(page);
    await expectPhotos(page, 2);
    await page.locator("#undo").click();
  }, 3],
] as const)
  test(`on a full disk, a photo that is ${what} is never lost, because only a stored collage says which files may go`, async ({ page, context }) => {
    await withShortMinute(page, fullDisk);
    await page.reload();
    await choose(page, await photos(page, 3));
    await kept(page, 2000); // The originals too.
    const before = await storedNames(page);
    await fillDisk(page);
    await change(page);
    await expectPhotos(page, left);
    await expect(page.locator("#keeping")).toHaveText("Not kept", { timeout: 15_000 });
    await page.waitForTimeout(1000); // More than the short minute.
    expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
    expect(await page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true); // So nobody thinks that it is done.
    await page.close(); // It tries once more then, and deletes what left the collage.
    const later = await openTab(context);
    await expectPhotos(later, 3);
    await expect(later.locator("#kept-note")).not.toContainText("couldn’t");
    await kept(later, 2000);
    expect(await storedNames(later)).toEqual(before);
    expect(await storedIds(later)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  });

test("a kept collage opens although old files can't be deleted, and they are deleted at the next visit", async ({ page, context }) => {
  await choose(page, await photos(page, 3));
  await kept(page, 2000);
  await change(page, `
    const [key] = await ask(stores("originals").getAllKeys());
    const file = await ask(stores("originals").get(key));
    stores("originals").put(file, [key[0], "photo-removed"]);
    stores("originals").put(file, ["a collage that is gone", "photo-removed"]);`);
  await page.close();
  const next = await context.newPage();
  await beforeKeepingWorker(next, `IDBObjectStore.prototype.delete = function () { this.transaction.abort(); throw new DOMException("", "UnknownError"); };`);
  await next.goto("/");
  await expectPhotos(next, 3);
  await expect(next.locator("#kept-note-text")).toHaveText("Your last collage is back. It stays on this device.");
  expect((await storedIds(next)).originals).toBe(5);
  await next.close();
  const later = await openTab(context);
  await expectPhotos(later, 3);
  await kept(later, 2000);
  expect(await storedIds(later)).toEqual({ collages: 1, pictures: 3, originals: 3 });
});

test("no photo is deleted when its collage isn't stored without it, although the browser says it is", async ({ page, context, browserName }) => {
  test.slow();
  // WebKit does that when a file can't be stored. The page closes while the worker is busy with the change.
  await withShortMinute(page, `{
    const { put } = IDBObjectStore.prototype;
    let drops = false, isFirst = true;
    new BroadcastChannel("drops").onmessage = () => (drops = true);
    IDBObjectStore.prototype.put = function (value, key) {
      if (!drops || this.name !== "collages") return put.call(this, value, key);
      new BroadcastChannel("dropped").postMessage("");
      for (const until = Date.now() + 1000; isFirst && Date.now() < until; );
      isFirst = false;
      return this.getKey(key);
    };
  }`);
  await page.reload();
  await choose(page, await photos(page, 3));
  await kept(page, 2000);
  await page.evaluate(() => {
    new BroadcastChannel("dropped").addEventListener("message", () => dispatchEvent(new Event("pagehide")), { once: true });
    new BroadcastChannel("drops").postMessage("");
  });
  await removeFirstPhoto(page);
  // It reads again for 4 seconds first. In WebKit nothing of it is left when the page goes.
  if (browserName !== "webkit") await expect(page.locator("#keeping")).toHaveText("Not kept", { timeout: 15_000 });
  await page.waitForTimeout(1000); // More than the short minute.
  await page.close();
  const later = await openTab(context);
  // In WebKit the page noted the change when it went. That alone never deletes the photo.
  await expectPhotos(later, browserName === "webkit" ? 2 : 3);
  await kept(later, 2000);
  expect(await storedIds(later)).toMatchObject({ collages: 1, originals: 3 });
});

/** Reads of one value that was just written find nothing: the first `times`, or all until told to stop. */
const notFound = (store: string, times: number) => `{
  const { get } = IDBObjectStore.prototype;
  let left = ${times};
  new BroadcastChannel("found again").onmessage = () => (left = 0);
  IDBObjectStore.prototype.get = function (key) { return get.call(this, this.name === "${store}" && left-- > 0 ? "nothing" : key); };
}`;

for (const [what, store] of [["an original", "originals"], ["a small copy", "pictures"], ["the choices", "collages"]] as const) {
  test(`${what} that can't be read back once is read again, and the collage is kept`, async ({ page }) => {
    test.slow();
    await beforeKeepingWorker(page, notFound(store, 1));
    await page.reload();
    await noteKeeping(page);
    await choose(page, await photos(page, 3));
    await kept(page, 2000);
    expect(await said(page)).not.toContain("Not kept");
    await expect(page.locator("#kept-note")).toBeHidden();
    expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  });

  test(`${what} that can't be read back again and again makes the collage not kept, until it can`, async ({ page }) => {
    test.setTimeout(90_000);
    await withShortMinute(page, notFound(store, 1e9));
    await page.reload();
    await noteKeeping(page);
    await choose(page, await photos(page, 3));
    await expect(page.locator("#keeping")).toHaveText("Not kept", { timeout: 15_000 });
    await expect(page.locator("#kept-note")).toContainText("This window doesn’t keep your collage.");
    // With its small copies, the next visit can open it. Without them, it must not look for it.
    expect(await page.evaluate(() => localStorage.getItem("last-open-collage") !== null)).toBe(store === "originals");
    // A change doesn't make it sound better, and New doesn't wait for what doesn't come.
    await page.getByRole("radio", { name: "Grid" }).click();
    await page.waitForTimeout(6000); // It is written again, and read back until that ends.
    await expect(page.locator("#keeping")).toHaveText("Not kept");
    expect((await said(page)).filter((text) => text === "Kept on this device")).toEqual([]);
    await page.locator("#new-collage").click();
    await expect(page.getByRole("dialog")).toContainText("It can’t be kept on this device");
    await page.keyboard.press("Escape");

    await page.evaluate(() => new BroadcastChannel("found again").postMessage(""));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    await expect(page.locator("#kept-note")).toBeHidden();
    await expect.poll(() => storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
    await page.unroute(/keeping-worker/);
    await page.reload();
    await expectPhotos(page, 3);
    await expect(page.getByRole("radio", { name: "Grid" })).toBeChecked();
  });
}

for (const [what, method, broken] of [
  ["reads that find nothing", "get", `(key) => get.call(store, store.name === "collages" ? "nothing" : key)`],
  ["writes that fail", "put", `() => { store.transaction.abort(); throw new DOMException("", "UnknownError"); }`],
] as const) for (const isAfterNew of [false, true]) {
  test(`after ${what}, the collage is kept again without anybody touching the page${isAfterNew ? ", also after New" : ""}`, async ({ page }) => {
    test.slow();
    await withShortMinute(page, `{
      const { ${method} } = IDBObjectStore.prototype;
      let isBroken = false;
      new BroadcastChannel("broken").onmessage = ({ data }) => (isBroken = data);
      IDBObjectStore.prototype.${method} = function (...input) { const store = this; return isBroken ? (${broken})(...input) : ${method}.apply(this, input); };
    }`);
    const setBroken = (isBroken: boolean) => page.evaluate((isBroken) => new BroadcastChannel("broken").postMessage(isBroken), isBroken);
    await page.reload();
    await choose(page, await photos(page, 3));
    await kept(page, 2000);
    if (isAfterNew) {
      await page.locator("#new-collage").click();
      await expectPhotos(page, 0);
      await choose(page, await photos(page, 2));
      await kept(page, 2000);
    }
    await setBroken(true);
    await page.getByRole("radio", { name: "Grid" }).click();
    await expect(page.locator("#keeping")).toHaveText("Not kept", { timeout: 15_000 });
    await page.waitForTimeout(1500); // Nothing is on its way any more but the next try.
    await setBroken(false);
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
    await expect(page.locator("#kept-note")).toBeHidden();
    await page.reload();
    await expectPhotos(page, isAfterNew ? 2 : 3);
    await expect(page.getByRole("radio", { name: "Grid" })).toBeChecked();
  });
}

for (const [what, method, broken] of [["reads that find nothing", "get", `get.call(this, "nothing")`], ["writes that fail", "put", `this.transaction.abort()`]] as const)
  test(`after ${what}, a change is tried at once, and once more when the program closes`, async ({ page, context }) => {
    test.slow();
    // The next try would come after 30 s.
    await beforeKeepingWorker(page, `{
      const { ${method} } = IDBObjectStore.prototype;
      let isBroken = false;
      new BroadcastChannel("broken").onmessage = ({ data }) => (isBroken = data);
      IDBObjectStore.prototype.${method} = function (...input) { return isBroken && this.name === "collages" ? ${broken} : ${method}.apply(this, input); };
    }`);
    const setBroken = (isBroken: boolean) => page.evaluate((isBroken) => new BroadcastChannel("broken").postMessage(isBroken), isBroken);
    await page.reload();
    await choose(page, await photos(page, 3));
    await kept(page, 2000);
    await setBroken(true);
    await page.getByRole("radio", { name: "Grid" }).click();
    await expect(page.locator("#keeping")).toHaveText("Not kept", { timeout: 15_000 });
    await setBroken(false);
    await page.getByRole("radio", { name: "Patchwork", exact: true }).click();
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 });

    await setBroken(true);
    await page.getByRole("radio", { name: "Grid" }).click();
    await expect(page.locator("#keeping")).toHaveText("Not kept", { timeout: 15_000 });
    await setBroken(false);
    await page.evaluate(() => window.prepareToClose());
    page.on("dialog", (dialog) => void dialog.accept());
    await page.close();
    const next = await openTab(context);
    await expectPhotos(next, 3);
    await expect(next.getByRole("radio", { name: "Grid" })).toBeChecked();
  });

test("without room, it is said that photos removed from an earlier visit make some once the page is loaded again", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 2));
  await kept(page);
  await beforeKeepingWorker(page, `StorageManager.prototype.estimate = async () => {
    const database = await new Promise((resolve) => { const request = indexedDB.open("quilto"); request.onsuccess = () => resolve(request.result); });
    const count = await new Promise((resolve) => { const request = database.transaction("originals").objectStore("originals").count(); request.onsuccess = () => resolve(request.result); });
    database.close();
    return { usage: count >= 2 ? 1e9 : 0, quota: 1e9 };
  };`);
  await page.reload();
  await expectPhotos(page, 2);
  const [added] = await photos(page, 1, "later");
  await choose(page, [added!]);
  const note = page.locator("#kept-note");
  await expect(note).toContainText("There isn’t enough room on this device to keep 1 photo.");
  await expect(note).not.toContainText("Load the page again");
  await removeFirstPhoto(page);
  await expect(note).toContainText("Photos you removed still take up room. Load the page again to free it, then add the same files again.");
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expectPhotos(page, 2);
  await choose(page, [added!]);
  await expect.poll(() => storedIds(page)).toMatchObject({ collages: 1, originals: 2 });
});

test("without room, it is said that photos added and removed in this visit make some once the page is loaded again", async ({ page }) => {
  test.slow();
  // As in Chromium, which goes on counting a file that was deleted for as long as the page is there.
  await withShortMinute(page, `let everKept = 0;
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (value, key) { if (this.name === "originals") everKept += value.size; return put.call(this, value, key); };
    StorageManager.prototype.estimate = async () => {
      const database = await new Promise((resolve) => { const request = indexedDB.open("quilto"); request.onsuccess = () => resolve(request.result); });
      const files = await new Promise((resolve) => { const request = database.transaction("originals").objectStore("originals").getAll(); request.onsuccess = () => resolve(request.result); });
      database.close();
      return { usage: Math.max(everKept, files.reduce((sum, { size }) => sum + size, 0)), quota: 4e6 };
    };`);
  await page.reload();
  const large = async (count: number, name?: string) => (await photos(page, count, name)).map((photo) => ({ ...photo, buffer: Buffer.concat([photo.buffer, Buffer.alloc(1e6 - photo.buffer.length)]) }));
  await choose(page, await large(3));
  await kept(page);
  for (let i = 0; i < 2; i++) await removeFirstPhoto(page);
  const added = await large(2, "later");
  await choose(page, added);
  const note = page.locator("#kept-note");
  const freed = "Photos you removed still take up room. Load the page again to free it, then add the same files again.";
  await expect(note).toContainText("There isn’t enough room on this device to keep 2 photos.");
  await expect(note).toContainText(freed);
  await expect.poll(async () => (await storedIds(page)).originals, { timeout: 15_000 }).toBe(1);
  await page.waitForTimeout(2000);
  await expect(note).toContainText(freed);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expectPhotos(page, 3);
  await choose(page, added);
  await expect.poll(() => storedIds(page), { timeout: 15_000 }).toMatchObject({ collages: 1, originals: 3 });
});

test("a removed photo is deleted together with the change when the page closes right then", async ({ page, context }) => {
  await choose(page, await photos(page, 3));
  await kept(page, 2000);
  await removeFirstPhoto(page);
  await page.close();
  const later = await openTab(context);
  await expectPhotos(later, 2);
  await expect.poll(() => storedIds(later)).toEqual({ collages: 1, pictures: 2, originals: 2 });
});

test("a new tab opens the last collage also when the closed one still holds it for a moment, and doesn't wait beside an open one", async ({ page, context }) => {
  await choose(page, await photos(page, 3));
  await kept(page, 2000);
  // Another page takes its place, one that isn't Quilto and so says nothing.
  await context.route("**/holder", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  const holder = await context.newPage();
  await holder.goto("/holder");
  await holder.evaluate(async () => {
    const { held } = await navigator.locks.query();
    const { name } = held!.find(({ name }) => name!.startsWith("quilto-collage-"))!;
    void navigator.locks.request(name!, () => new Promise((resolve) => {
      new BroadcastChannel("open-tabs").onmessage = () => setTimeout(resolve, 500); // The new tab waits.
      setTimeout(resolve, 8000);
    }));
  });
  const second = await openTab(context);
  await expect(second.locator("#kept-collages li")).toHaveCount(1, { timeout: 2500 });
  await expect(second.locator("#photo-count")).toHaveText("0 photos");
  // The empty one stays, and answers for itself only.
  await page.close();
  await expectPhotos(await openTab(context), 3);
});

test("a text in the browser's small storage never decides which photos stay", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 3));
  await kept(page, 2000);
  // An earlier version wrote such a note, and it can have any shape.
  for (const note of [{}, { photoIds: null }, { photoIds: "photo-0" }, { photoIds: [] }, { photoIds: ["photo-0"] }]) {
    await page.evaluate((note) => localStorage.setItem("photos-left", JSON.stringify({ collageId: sessionStorage.getItem("collage"), changedAt: Date.now() + 1e6, ...note })), note);
    await page.reload();
    await expectPhotos(page, 3);
    await kept(page);
    expect(await storedIds(page)).toEqual({ collages: 1, pictures: 3, originals: 3 });
  }
});

test("a change that couldn't be written is never written into the next collage", async ({ page }) => {
  await choose(page, await photos(page, 3));
  await kept(page, 2000);
  await change(page, `for (const key of (await ask(stores("originals").getAllKeys())).slice(1)) stores("originals").delete(key);`);
  await beforeKeepingWorker(page, `
    ${OLD_FILES_UNREADABLE}
    const { put } = IDBObjectStore.prototype;
    let isRefused = false;
    IDBObjectStore.prototype.put = function (...input) {
      if (this.name === "collages") console.log("written as " + input[1]);
      if (isRefused || this.name !== "collages") return put.apply(this, input);
      isRefused = true;
      this.transaction.commit = () => {}; // After that it couldn't fail any more.
      const request = put.apply(this, input);
      const until = Date.now() + 300; // By then, the page has gone on.
      const refuse = () => (Date.now() < until ? (this.count().onsuccess = refuse) : this.transaction.abort());
      request.onsuccess = refuse;
      return request;
    };`);
  await page.reload();
  await expectPhotos(page, 1);
  const names = new Set<string>();
  page.on("console", (message) => message.text().startsWith("written as ") && names.add(message.text()));
  await removeFirstPhoto(page); // The others can't be shown, so the page goes on with a new collage.
  await expect(page.locator("#kept-note")).toContainText("The other photos of this collage can’t be shown now.");
  await page.waitForTimeout(1000);
  expect(names.size).toBe(1);
  expect(await storedIds(page)).toMatchObject({ collages: 1 });
});

test("the picture of a collage isn't drawn while its photos come back after the graphics stopped", async ({ page }) => {
  await choose(page, await photos(page, 2));
  await kept(page);
  await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>("#collage")!;
    const lost = canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    const isLost = new Promise((resolve) => canvas.addEventListener("webglcontextlost", resolve, { once: true }));
    lost.loseContext();
    await isLost;
    await new Promise((resolve) => setTimeout(resolve));
    canvas.addEventListener("webglcontextrestored", () => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      delete (document as { visibilityState?: unknown }).visibilityState;
      document.body.dataset.wasHidden = "";
    }, { once: true });
    lost.restoreContext();
  });
  await expect(page.locator("body")).toHaveAttribute("data-was-hidden");
  await page.waitForTimeout(1000);
  expect(await storedCollagePictures(page)).toBe(0);
  await hide(page);
  await expect.poll(() => storedCollagePictures(page)).toBe(1);
});

test("a program that knows how much room the disk has is asked before each photo is kept", async ({ page }) => {
  await withShortMinute(page);
  await page.addInitScript(() => {
    let room: number | undefined; // Not known at first.
    window.roomToKeep = async () => {
      if (room === undefined) throw new Error("no answer");
      return room;
    };
    Object.assign(window, { setRoom: (bytes: number) => (room = bytes) });
  });
  await page.reload();
  await choose(page, await photos(page, 2));
  await expect(page.locator("#kept-note")).toContainText("There isn’t enough room on this device to keep 2 photos.");
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 0 });
  await page.evaluate(() => (window as unknown as { setRoom(bytes: number): void }).setRoom(100));
  await page.waitForTimeout(2500);
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 0 });
  await page.evaluate(() => (window as unknown as { setRoom(bytes: number): void }).setRoom(1e9));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  expect(await storedIds(page)).toEqual({ collages: 1, pictures: 2, originals: 2 });
});

/** Files of an earlier visit are read as a whole. Of what is written now, one byte is read to see that it is there. */
const OLD_FILES_UNREADABLE = `{
  const { arrayBuffer } = Blob.prototype;
  Blob.prototype.arrayBuffer = function () { return this.size > 1 ? Promise.reject(new DOMException("no", "NotReadableError")) : arrayBuffer.call(this); };
}`;

/** As in WebKit when the files of the first two originals are gone too: their size is 0, also in a new file that is made from one. */
const OLD_FILES_GONE = `${OLD_FILES_UNREADABLE} {
  const { get } = Object.getOwnPropertyDescriptor(Blob.prototype, "size");
  const gone = new WeakSet();
  const { getAll } = IDBObjectStore.prototype;
  IDBObjectStore.prototype.getAll = function (...args) {
    const request = getAll.apply(this, args);
    if (this.name === "originals") request.addEventListener("success", () => request.result.slice(0, 2).forEach((file) => gone.add(file)));
    return request;
  };
  Object.defineProperty(Blob.prototype, "size", { get() { return gone.has(this) ? 0 : get.call(this); } });
  self.File = new Proxy(File, { construct: (File, [parts, ...rest]) => new File(parts.map((part) => (gone.has(part) ? new Blob() : part)), ...rest) });
}`;

/** What the page says about keeping from now on, for `said`. */
function noteKeeping(page: Page): Promise<void> {
  return page.evaluate(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    const keeping = document.querySelector("#keeping")!;
    new MutationObserver(() => said.push(keeping.textContent!)).observe(keeping, { childList: true });
  });
}
const said = (page: Page) => page.evaluate(() => (window as unknown as { said: string[] }).said);

/** As in some private windows. */
const KEEPS_NOTHING = `IDBObjectStore.prototype.put = function (value, key) { return this.getKey(key); };`;

const NOT_KEPT = "This window doesn’t keep your collage. Save the picture before you close it.";
for (const [name, words, script] of [
  ["a full disk", NOT_KEPT, `IDBObjectStore.prototype.put = function () { this.transaction.abort(); throw new DOMException("", "QuotaExceededError"); };`],
  ["a browser without storage", NOT_KEPT, `IDBFactory.prototype.open = () => { throw new DOMException("", "SecurityError"); };`],
  ["a worker that fails to start", "The storage on this device doesn’t answer. What you make now is only in this window, so save the picture before you close it. Then open Quilto again to try once more.", `throw new Error("no");`],
  ["storage that takes everything and keeps nothing", NOT_KEPT, KEEPS_NOTHING],
  ["storage that gives back empty files", NOT_KEPT, `const { put } = IDBObjectStore.prototype; IDBObjectStore.prototype.put = function (value, key) { return put.call(this, value instanceof Blob ? new Blob([]) : { ...value, data: new Blob([]) }, key); };`],
] as const)
  test(`${name}: the collage works, and it is said that it won't be kept`, async ({ page }) => {
    await beforeKeepingWorker(page, script);
    await page.reload();
    await choose(page, await photos(page, 2));
    await expect(page.locator("#kept-note")).toContainText(words, { timeout: 15_000 });
    await expect(page.locator("#keeping")).toHaveText("Not kept", { timeout: 15_000 });
    await page.getByRole("radio", { name: "Grid" }).click();
    await exportPicture(page);
  });

test("a window that keeps nothing says so once, and asks before it is closed or reloaded", async ({ page }) => {
  await beforeKeepingWorker(page, KEEPS_NOTHING);
  await page.reload();
  await noteKeeping(page);
  await choose(page, await photos(page, 2));
  await expect(page.locator("#keeping")).toHaveText("Not kept", { timeout: 15_000 });
  await page.getByRole("button", { name: "Dismiss" }).click();
  await page.getByRole("radio", { name: "Grid" }).click();
  await page.waitForTimeout(1500); // Changes are written after half a second.
  await expect(page.locator("#kept-note")).toBeHidden();
  await expect(page.locator("#keeping")).toHaveText("Not kept", { timeout: 15_000 });
  expect(await said(page)).not.toContain("Kept on this device");
  for (const leave of [() => page.close({ runBeforeUnload: true }), () => page.evaluate(() => location.reload())]) {
    const asked = page.waitForEvent("dialog");
    void leave().catch(() => {});
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
  }
  await expectPhotos(page, 2);
});

test("nothing is written while a slider is held", async ({ page }) => {
  await choose(page, await photos(page, 2));
  await kept(page);
  const changedAt = () => read(page, `(await ask(stores("collages").getAll()))[0].changedAt`);
  const before = await changedAt();
  const thumb = (await (await adjusting(page, "Gap")).slider.locator("xpath=ancestor-or-self::ui-slider-thumb").boundingBox())!;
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

async function replaceFirstPhoto(page: Page): Promise<void> {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  const chosen = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace with another photo" }).click();
  await (await chosen).setFiles(await photos(page, 1, "other"));
  await expect(page.locator("#status")).toHaveText("Photo replaced");
}

async function removeFirstPhoto(page: Page): Promise<void> {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
}

/** Enlarges it twice and moves it down and to the right. */
test("after Freeform, presets have their own layouts again, also after a reload, unless the person turned Keep layout on", async ({ page }) => {
  await choose(page, await photos(page, 6));
  const keepLayout = page.getByRole("checkbox", { name: "Keep layout" });
  const layout = (name: string) => page.locator("#layout").getByRole("radio", { name, exact: true });
  const summary = page.locator("#layout-summary");
  const preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
  const moveOne = async () => {
    await page.locator("#collage").focus();
    if (await page.locator("#photo-toolbar").isHidden()) await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowLeft");
  };
  await layout("Freeform").click();
  await expect(keepLayout).toBeChecked();
  await moveOne();
  await kept(page);
  await page.reload();
  await expectPhotos(page, 6);
  await expect(keepLayout).toBeChecked();
  await layout("Large photos").click();
  await expect(keepLayout).not.toBeChecked();
  await preset("Sunshine").click();
  await expect(summary).toContainText("Patchwork");

  await keepLayout.click();
  await layout("Freeform").click();
  await moveOne();
  await kept(page);
  await page.reload();
  await expectPhotos(page, 6);
  await layout("Large photos").click();
  await expect(keepLayout).toBeChecked();
  await preset("Gallery").click();
  await expect(summary).toContainText("Large photos");
});

test("spaces follow the number of photos after a reload too, until the person moves a slider", async ({ page }) => {
  test.slow();
  await choose(page, await photos(page, 12));
  await expectPhotos(page, 12);
  await page.locator("#preset-strip").getByText("Exhibition").click();
  const margin = () => page.locator("#margin").evaluate((slider) => (slider as HTMLElement & { value: number }).value);
  await expect.poll(margin).toBe(76);
  await kept(page);
  await page.reload();
  await expectPhotos(page, 12);
  await expect.poll(margin).toBe(76);
  await choose(page, await photos(page, 48, "more"));
  await expectPhotos(page, 60);
  await expect.poll(margin).toBeLessThan(45);
  await expect(page.locator("#preset-name")).toHaveText("Exhibition");
  await page.locator("#undo").click();
  await expectPhotos(page, 12);
  await expect.poll(margin).toBe(76);

  await setSlider(page, "Padding", 1);
  await expect.poll(margin).toBe(77);
  await page.locator("#undo").click();
  await expect.poll(margin).toBe(76);
  await page.locator("#redo").click();
  await expect.poll(margin).toBe(77);
  await kept(page);
  await page.reload();
  await expectPhotos(page, 12);
  await choose(page, await photos(page, 48, "more"));
  await expectPhotos(page, 60);
  await expect.poll(margin).toBe(77);
});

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

function savedPictures(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const names: string[] = [];
    for await (const name of (await navigator.storage.getDirectory() as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
    return names;
  });
}

async function writeFiles(files: readonly PhotoFile[], folder: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  for (const { name, buffer } of files) await writeFile(join(folder, name), buffer);
}

/** Files in the folder and its subfolders that hold any of these bytes. */
async function filesWith(folder: string, traces: readonly Buffer[]): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const content = await readFile(path).catch(() => Buffer.alloc(0));
    traces.forEach((trace, i) => content.includes(trace) && found.push(`${path.slice(folder.length)} has trace ${i}`));
  }
  return found;
}

/** Browsers don't always tell a page that is closed, above all busy ones. They do when it goes to another address. */
async function leave(page: Page): Promise<void> {
  await page.goto("about:blank");
  await page.close();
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
  await expect(page.locator("#collage")).toBeVisible(); // A phone has no room for the number of photos.
}

const copyButton = (page: Page) => page.getByRole("button", { name: /^Make a copy of/ });

async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function expectPhotos(page: Page, count: number): Promise<void> {
  // Opening a large collage again can take a while on a busy computer.
  await expect(page.locator("#photo-count")).toHaveText(count === 1 ? "1 photo" : `${count} photos`, { timeout: 15_000 });
}

async function kept(page: Page, settledMs = 600): Promise<void> {
  await page.waitForTimeout(settledMs); // A change is written half a second later.
  // On a slow machine that comes later, and until it is written, leaving asks.
  await expect.poll(() => page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    return dispatchEvent(new Event("beforeunload", { cancelable: true }));
  }), { timeout: 10_000 }).toBe(true);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 });
}

async function section(page: Page, name: string): Promise<void> {
  await page.locator("aside > details > summary", { hasText: name }).click();
}

async function setSlider(page: Page, name: Parameters<typeof adjusting>[1], presses: number): Promise<void> {
  await (await adjusting(page, name)).slider.focus();
  for (let i = 0; i < presses; i++) await page.keyboard.press("ArrowRight");
}

/** Without the messages that lie over the collage. */
async function screenshotOf(page: Page): Promise<Buffer> {
  return page.locator("#collage").screenshot({ style: "body * { visibility: hidden !important; } :is(#collage, #texts, #captions, #upper-captions) { visibility: visible !important; }" });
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
  await Promise.all([page.waitForEvent("download", { timeout: 15_000 }), startExport(page)]);
}

/** Runs `script` in the database. `stores` gives a store by name, and `ask` waits for a request. */
function change(page: Page, script: string): Promise<unknown> {
  return page.evaluate(`(async () => {
    const ask = (request) => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const database = await ask(indexedDB.open("quilto"));
    const transaction = database.transaction(["collages", "pictures", "originals"], "readwrite");
    const stores = (name) => transaction.objectStore(name);
    const done = new Promise((resolve) => (transaction.oncomplete = resolve));
    let later;
    const result = await (async () => { ${script} })();
    await done;
    await later?.();
    database.close();
    return result;
  })()`);
}

const read = (page: Page, value: string) => change(page, `return ${value}`);

/** As when another tab is chosen. */
function hide(page: Page): Promise<void> {
  return page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    delete (document as { visibilityState?: unknown }).visibilityState;
  });
}

const storedCollagePictures = (page: Page) => read(page, `(await ask(stores("pictures").getAllKeys())).filter(([owner]) => owner === "collage picture").length`);

/** Without the small pictures of whole collages. */
async function storedIds(page: Page): Promise<{ collages: number; pictures: number; originals: number }> {
  return (await change(page, `return { collages: await ask(stores("collages").count()), pictures: (await ask(stores("pictures").getAllKeys())).filter(([owner]) => owner !== "collage picture" && owner !== "unneeded").length, originals: await ask(stores("originals").count()) }`)) as never;
}

/** How many collages are noted as having files that they don't need. */
const notedIds = (page: Page) => read(page, `(await ask(stores("pictures").getAllKeys())).filter(([owner]) => owner === "unneeded").length`);

/** Of the photos in the collage that is stored. */
function storedNames(page: Page): Promise<string[]> {
  return page.evaluate(() => new Promise<string[]>((resolve, reject) => {
    const opening = indexedDB.open("quilto");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const asked = opening.result.transaction("collages").objectStore("collages").getAll();
      asked.onsuccess = async () => {
        opening.result.close();
        resolve(JSON.parse(await asked.result[0].data.text()).photoNames);
      };
    };
  }));
}

/** What left the collage is deleted after 0.3 s instead of a minute. */
async function withShortMinute(page: Page, script = ""): Promise<void> {
  await page.route(/keeping-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, headers: { ...answer.headers(), "cache-control": "no-store" }, body: `${script}\n${(await answer.text()).replace(/6e4|60000|60_000/, "300").replaceAll(/3e4|30000|30_000/g, "1000")}` });
  });
}

/** Changes the stored `choices`. */
function changeCollage(page: Page, script: string): Promise<unknown> {
  return change(page, `
    const [key] = await ask(stores("collages").getAllKeys());
    const collage = await ask(stores("collages").get(key));
    const packed = collage.data.text(); // The database doesn't wait for a file, so this comes later.
    later = async () => {
      const { choices, ...rest } = JSON.parse(await packed);
      ${script}
      const next = database.transaction("collages", "readwrite");
      next.objectStore("collages").put({ ...collage, data: new Blob([JSON.stringify({ ...rest, choices })]) }, key);
      await new Promise((resolve) => (next.oncomplete = resolve));
    };`);
}

/** For `beforeKeepingWorker`. Opening the database takes that long, without stopping the page, which has the script in a frame in WebKit. */
const lateDatabase = (ms: number, fails = false) => `{
  const { open } = IDBFactory.prototype;
  IDBFactory.prototype.open = function (...args) {
    const late = {};
    setTimeout(() => {
      if (${fails}) return late.onerror(Object.assign(late, { error: new DOMException("", "UnknownError") }));
      const request = open.apply(this, args);
      Object.defineProperties(late, { result: { get: () => request.result }, error: { get: () => request.error } });
      for (const name of ["onupgradeneeded", "onsuccess", "onerror"]) request[name] = late[name];
    }, ${ms});
    return late;
  };
}`;

async function beforeKeepingWorker(page: Page, script: string): Promise<void> {
  await page.route(/keeping-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    // WebKit would use this one again after `unroute`.
    await route.fulfill({ response: answer, headers: { ...answer.headers(), "cache-control": "no-store" }, body: `${script}\n${await answer.text()}` });
  });
}

/** Two photos on each page. */
async function spreadOver(page: Page, pageCount: number): Promise<void> {
  await section(page, "Size");
  await page.locator("#page-count input").focus();
  await page.keyboard.press("Home");
  for (let i = 2; i < pageCount; i++) await page.keyboard.press("ArrowRight");
  await page.locator("#spread-photos").click();
  await expect(page.locator("#page-strip li")).toHaveCount(pageCount);
}

test("photos on all pages get their originals again, and none is added twice", async ({ page }) => {
  const files = await photos(page, 6);
  await writeFiles(files, test.info().outputPath("again"));
  const paths = files.map(({ name }) => join(test.info().outputPath("again"), name));
  await page.locator("#choose-photos").setInputFiles(paths);
  await expectPhotos(page, 6);
  await spreadOver(page, 3);
  await page.locator("#page-strip li button").nth(1).click();
  await kept(page);
  await change(page, `for (const key of await ask(stores("originals").getAllKeys())) stores("originals").delete(key);`);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 3, 2 of 6 photos");
  await expect(page.locator("#kept-note")).toContainText("Of 6 photos only small copies are here.");
  await page.locator("#choose-photos").setInputFiles(paths);
  await expect(page.locator("#kept-note")).toContainText("6 photos are complete again.");
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 3, 2 of 6 photos");
  await expect.poll(async () => (await storedIds(page)).originals).toBe(6);
});

test("when no photo of the open page can be shown, another page is open and a message says why", async ({ page }) => {
  await choose(page, await photos(page, 6));
  await expectPhotos(page, 6);
  await spreadOver(page, 3);
  await kept(page);
  await change(page, `for (const key of (await ask(stores("originals").getAllKeys())).slice(0, 2)) stores("originals").delete(key);`);
  await beforeKeepingWorker(page, OLD_FILES_UNREADABLE);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 3, 2 of 4 photos");
  await expect(page.locator("#kept-note")).toContainText("2 photos can’t be shown now.");
  await expect(page.locator("#kept-note")).toContainText("No photo on page 1 can be shown, so page 2 is open.");
  await page.locator("#page-strip li button").first().click();
  await expect(page.locator("#page-note")).toHaveText("The photos on this page can’t be shown now.");
  await page.unroute(/keeping-worker/);
  await kept(page);
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 3, 2 of 6 photos");
});

test("a copy of a collage has all its pages, and two tabs with one collage don't write over each other", async ({ page, context }) => {
  test.slow();
  await choose(page, await photos(page, 6));
  await expectPhotos(page, 6);
  await spreadOver(page, 3);
  await kept(page);
  await page.waitForTimeout(700);
  const second = await context.newPage();
  await second.goto("/");
  await expect(second.locator("#kept-collages li:not(.coming)")).toContainText("Open in another tab");
  await expect(second.locator("#page-strip")).toBeHidden();
  await choose(second, await photos(second, 2, "second"));
  await expectPhotos(second, 2);
  await expect(second.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 }); // Two tabs that draw are slow without a graphics card.
  await kept(second);
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 3, 2 of 6 photos");
  await second.close();

  await page.locator("#new-collage").click();
  const inList = page.locator("#kept-collages li:not(.coming)");
  await expect(inList).toHaveCount(2);
  await page.getByRole("button", { name: /^Make a copy of .+3 pages/ }).click();
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 3, 2 of 6 photos", { timeout: 20_000 });
  // The copy goes its own way.
  await page.locator("#page-strip li button").nth(1).click();
  await page.locator("#collage").focus();
  for (const key of ["Enter", "Delete", "Enter", "Delete"]) await page.keyboard.press(key);
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 3, 0 of 4 photos");
  await page.waitForTimeout(700);
  await kept(page);
  await page.locator("#new-collage").click();
  await expect(inList).toHaveCount(3);
  await expect(inList.filter({ hasText: "6 photos, 3 pages" })).toHaveCount(1);
  await expect(inList.filter({ hasText: "4 photos, 3 pages" })).toHaveCount(1);
});
