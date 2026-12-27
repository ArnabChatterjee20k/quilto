import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { openRow } from "./export-rows.ts";
import { beforeWorker } from "./before-worker.ts";
import { holdFaceFinder } from "./face-finder.ts";
import { showBothFrames } from "./frames.ts";
import { generatePhotos, taken } from "./generated-photos.ts";
import { pagesOf, spread, start } from "./spread-pages.ts";

/** A size in pixels that is drawn soon. */
async function chooseSmallSize(page: Page): Promise<void> {
  await page.evaluate(() => (document.querySelector<HTMLDetailsElement>("#size-section")!.open = true));
  await page.getByRole("radio", { name: "Your own" }).click();
  for (const [name, side] of [["Width", "600"], ["Height", "750"]] as const) {
    await page.getByRole("textbox", { name }).fill(side);
    await page.keyboard.press("Enter");
  }
}

async function pickPhoto(page: Page): Promise<void> {
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  await page.mouse.click(x + width * 0.45, y + height * 0.45);
  await expect(page.locator("#photo-toolbar")).toBeVisible();
}

const exportButton = (page: Page) => page.getByRole("button", { name: "Export", exact: true });
const result = (page: Page) => page.locator("#saving-result-text");

async function saved(page: Page): Promise<{ readonly name: string; readonly bytes: Buffer }> {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 150_000 }), page.locator("#save-picture").click()]);
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

/** By the list at its end. The files are in it as they are. */
function filesIn(zip: Buffer): Map<string, Buffer> {
  const end = zip.length - 22;
  let entry = zip.readUInt32LE(end + 16);
  return new Map(Array.from({ length: zip.readUInt16LE(end + 10) }, () => {
    const [size, nameBytes, start] = [zip.readUInt32LE(entry + 24), zip.readUInt16LE(entry + 28), zip.readUInt32LE(entry + 42)];
    const name = zip.toString("utf8", entry + 46, entry + 46 + nameBytes);
    entry += 46 + nameBytes;
    return [name, zip.subarray(start + 30 + nameBytes, start + 30 + nameBytes + size)];
  }));
}

/** Instead of drawing it, all that a picture is drawn from. */
const TELLS_WHAT_IT_GETS = `addEventListener("message", (event) => {
  if (!event.data.picture) return;
  event.stopImmediatePropagation();
  const { photos, ...picture } = event.data.picture;
  const text = JSON.stringify({ ...picture, photos: photos.map(({ file, width, height }) => [file.name, width, height]) }, (_, value) => (ArrayBuffer.isView(value) ? Array.from(value) : value));
  postMessage({ file: new Blob([text]) });
});`;

for (const isDrawn of [true, false]) test(`all pages are saved in one ZIP file, each exactly as when it is open, ${isDrawn ? "to the last pixel" : "with faces, a frame and a photomosaic"}`, async ({ page }) => {
  test.setTimeout(300_000);
  await start(page, [3, 4, 6]);
  if (!isDrawn) { // The only one on the first day that shows somebody.
    const [photo] = await generatePhotos(page, [{ name: "face.jpg", width: 600, height: 600, color: "#7fa8c9", face: [0.5, 0.3, 0.12] }]);
    await page.setInputFiles("#choose-photos", [taken(photo!, "2026:07:10 18:00:00")]);
    await expect(page.locator("#photo-count")).toHaveText("14 photos");
  }
  await chooseSmallSize(page);
  await spread(page, 3);
  // Something else on each page, also what is only found out while it is open.
  await page.evaluate(() => document.querySelectorAll<HTMLDetailsElement>("aside > details").forEach((details) => (details.removeAttribute("name"), (details.open = true))));
  await showBothFrames(page);
  await pickPhoto(page);
  await page.locator("#caption-words").fill("Grandma at the lake");
  await page.locator("#add-title").click();
  await page.keyboard.type("SUMMER");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add heart", exact: true }).click();
  await page.keyboard.press("Escape");
  if (!isDrawn) {
    await page.locator("#collage-frame-kind").getByRole("radio", { name: "Viewfinder", exact: true }).click();
    await expect(page.locator("#collage-frame-summary")).toHaveText("Viewfinder");
  }
  await pagesOf(page).nth(1).click();
  await page.getByRole("radio", { name: "Freeform", exact: true }).click();
  await pickPhoto(page);
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Escape");
  await pagesOf(page).nth(2).click();
  if (!isDrawn) {
    await page.getByRole("radio", { name: "Photomosaic", exact: true }).click();
    await expect(page.locator("#status")).toContainText("The photomosaic is ready");
    await beforeWorker(page, "picture-worker", TELLS_WHAT_IT_GETS);
    // A page is saved as it is on screen, so without faces that weren't found yet.
    await pagesOf(page).nth(0).click();
    await expect(async () => {
      await exportButton(page).click();
      await page.getByRole("radio", { name: "This page", exact: true }).click();
      const { bytes } = await saved(page);
      await page.locator("#dismiss-saving-result").click(); // They wait for that.
      expect(JSON.parse(bytes.toString()).crops.some((crop?: { faces?: unknown }) => crop?.faces)).toBe(true);
    }).toPass({ timeout: 120_000, intervals: [3000] }); // Found faces are used once nothing was pressed for a second.
    await exportButton(page).click();
    await page.getByRole("radio", { name: "All 3 pages" }).click();
    await page.keyboard.press("Escape");
  }
  await pagesOf(page).nth(1).click();

  await exportButton(page).click();
  await expect(page.getByRole("radio", { name: "All 3 pages" })).toBeChecked();
  await expect(page.locator("#export-pages-note")).toHaveText("All pictures go to Downloads in one ZIP file.");
  await expect(page.locator("#save-picture")).toHaveText("Save all 3 pages");
  for (const name of ["JPEG", "PNG"]) await page.locator("#export-format").getByRole("radio", { name }).click(); // The photomosaic would be a JPEG by itself, because it has so many pixels.
  const zip = await saved(page);
  await expect(result(page)).toHaveText("Your 3 pictures are now in Downloads, in one ZIP file");
  expect(zip.name).toBe("SUMMER, 600 x 750 px.zip");
  const files = filesIn(zip.bytes);
  expect([...files.keys()]).toEqual(["1 SUMMER, 600 x 750 px.png", expect.stringMatching(/^2 Quilto 600 x 750 px [\d-]+\.png$/), expect.stringMatching(/^3 Quilto 600 x 750 px [\d-]+\.png$/)]);
  for (const [i, [name, bytes]] of [...files].entries()) {
    await pagesOf(page).nth(i).click();
    await exportButton(page).click();
    await page.getByRole("radio", { name: "This page", exact: true }).click();
    const alone = await saved(page);
    expect(alone.name).toBe(name);
    if (isDrawn) expect(alone.bytes.equals(bytes), `page ${i + 1} is the same`).toBe(true);
    else {
      const [open, among] = [alone.bytes, bytes].map((one) => ({ ...JSON.parse(one.toString()), focus: undefined, stops: undefined })); // Only a video needs these two.
      expect(among).toEqual(open);
      expect(open.photos.length > 100).toBe(i === 2);
      if (i === 0) expect(open.crops.some((crop?: { faces?: unknown }) => crop?.faces)).toBe(true);
    }
  }
});

test("a PDF has one page for each, and an empty one is left out", async ({ page }) => {
  test.slow();
  await start(page, [3, 2]);
  await chooseSmallSize(page);
  await spread(page, 2);
  await page.locator("#add-page").click();
  await pagesOf(page).nth(0).click();
  await exportButton(page).click();
  await expect(page.locator("#export-pages-note")).toHaveText("Page 2 has no photos and is left out. All pictures go to Downloads in one ZIP file.");
  await expect(page.locator("#save-picture")).toHaveText("Save 2 pages");
  await page.locator("#export-format").getByRole("radio", { name: "PDF" }).click();
  await expect(page.locator("#export-pages-note")).toHaveText("Page 2 has no photos and is left out.");
  const pdf = await saved(page);
  await expect(result(page)).toHaveText("Your PDF is now in Downloads");
  expect(pdf.name).toMatch(/^Quilto 600 x 750 px [\d-]+\.pdf$/);
  expect(pdf.bytes.toString("latin1").match(/\/MediaBox \[[^\]]+\]/g)).toEqual(["/MediaBox [0 0 673.60 842.00]", "/MediaBox [0 0 673.60 842.00]"]);
  expect(pdf.bytes.toString("latin1").match(/\/DCTDecode/g)).toHaveLength(2);
});

test("on a phone all pages are shared together, in their order", async ({ browser }) => {
  test.slow();
  const page = await (await browser.newContext({ hasTouch: true, isMobile: true })).newPage();
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async ({ files = [] } = {}) => void (document.title = files.map(({ name, size }) => `${name.replace(/ .*\./, ".")} ${size > 1000}`).join(", "));
  });
  await start(page, [2, 3, 2], { width: 390, height: 780 });
  await spread(page, 3);
  await exportButton(page).tap();
  await expect(page.locator("#save-picture")).toHaveText("Save all 3 pages");
  await expect(page.locator("#export-pages-note")).toHaveText("You pick where all pictures go, such as your photos.");
  await expect(page.locator("#share-picture")).toBeHidden(); // It would do the same.
  await openRow(page, "export-file");
  await page.locator("#export-scale").getByRole("radio", { name: "Quick share" }).tap();
  await page.evaluate(() => Object.defineProperty(navigator, "userActivation", { configurable: true, value: { isActive: false } })); // As after a few seconds.
  await page.locator("#save-picture").tap();
  await expect(result(page)).toHaveText("Your 3 pages are ready", { timeout: 60_000 });
  await pagesOf(page).nth(2).tap(); // Looking at another page changes nothing.
  await expect(result(page)).toHaveText("Your 3 pages are ready");
  await page.locator("#share-saved").filter({ hasText: "Save them" }).tap();
  await expect(page).toHaveTitle("1.jpg true, 2.jpg true, 3.jpg true");
  await expect(result(page)).toBeHidden();

  // While the press is fresh, the device asks at once.
  await page.evaluate(() => {
    document.title = "";
    Object.defineProperty(navigator, "userActivation", { configurable: true, value: { isActive: true } });
  });
  await exportButton(page).tap();
  await openRow(page, "export-file");
  await page.locator("#export-format").getByRole("radio", { name: "PNG" }).tap();
  await page.locator("#save-picture").tap();
  await expect(page).toHaveTitle("1.png true, 2.png true, 3.png true", { timeout: 60_000 });
  await expect(result(page)).toBeHidden();

  // A ZIP is there too, and is what Save does the next time.
  await exportButton(page).tap();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "As one ZIP file" }).tap()]);
  expect(download.suggestedFilename()).toMatch(/\.zip$/);
  await page.locator("#dismiss-saving-result").tap();
  await exportButton(page).tap();
  await expect(page.locator("#export-pages-note")).toHaveText("All pictures go to Downloads in one ZIP file.");
  await expect(page.locator("#save-another-way")).toHaveText("Pick where…");
  await page.context().close();
});

test("in a browser that can write into a folder, the pictures go there and replace nothing", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    let isAsked = false;
    window.showDirectoryPicker = async () => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("Trip", { create: true });
      if (isAsked) return folder;
      isAsked = true;
      throw new DOMException("Changed their mind", "AbortError");
    };
  });
  await start(page, [2, 2]);
  await chooseSmallSize(page);
  await spread(page, 2);
  const save = async () => {
    await exportButton(page).click();
    await expect(page.locator("#save-picture")).toHaveText("Save all 2 pages…"); // The folder was used last.
    await page.locator("#save-picture").click();
  };
  const isDone = async () => {
    await expect(page.locator("#saving-result")).toBeVisible();
    await expect(result(page)).toHaveText("Your 2 pictures are now in Trip");
  };
  await exportButton(page).click();
  await expect(page.locator("#save-picture")).toHaveText("Save all 2 pages");
  await page.getByRole("button", { name: "Into a folder…" }).click();
  await expect(page.locator("#export-dialog ui-dialog-content")).toBeVisible(); // Nothing was picked, so the dialog is as it was.
  await page.getByRole("button", { name: "Into a folder…" }).click();
  await isDone();
  await page.locator("#dismiss-saving-result").click();
  await save();
  await isDone();
  const names = await page.evaluate(async () => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("Trip") as FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemFileHandle> };
    const names: string[] = [];
    for await (const file of folder.values()) if ((await file.getFile()).size > 1000) names.push(file.name.replace(/ .*\d{4}-\d\d-\d\d/, ""));
    return names.sort();
  });
  expect(names).toEqual(["1 (2).png", "1.png", "2 (2).png", "2.png"]);
});

test("a page that fails is named, and the others are saved", async ({ page }) => {
  test.slow();
  await start(page, [2, 2, 2]);
  await chooseSmallSize(page);
  await spread(page, 3);
  const failing = `addEventListener("message", (event) => {
    if (!event.data.picture?.photos.some(({ file }) => file.name === "day-1-0.jpg")) return;
    event.stopImmediatePropagation();
    postMessage({ problem: { kind: "unreadable photos", names: ["day-1-0.jpg"] } });
  });`;
  await beforeWorker(page, "picture-worker", failing);
  await exportButton(page).click();
  const zip = await saved(page);
  await expect(result(page)).toHaveText("Your 2 pictures are now in Downloads, in one ZIP file. Page 2 is missing. The file day-1-0.jpg can’t be read now. It may have been moved, deleted or changed. Put it back or remove the photo, then export again.");
  expect([...filesIn(zip.bytes).keys()].map((name) => name.replace(/ .*\./, "."))).toEqual(["1.png", "3.png"]);
});

test("pages with a photo over their cut are equally large, also where only one of them can't be made large", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page, [2, 2, 2]);
  await spread(page, 3);
  await pickPhoto(page);
  await page.getByRole("button", { name: "Continue on next page" }).click();
  await beforeWorker(page, "picture-worker", `let isSecond = false;
  addEventListener("message", ({ data }) => (isSecond ||= Boolean(data.picture?.photos.some(({ file }) => file.name === "day-1-0.jpg"))));
  Object.defineProperty(OffscreenCanvas.prototype, "getContext", { value: ((getContext) => function (...asked) {
    return isSecond && this.width > 2000 ? null : getContext.apply(this, asked);
  })(OffscreenCanvas.prototype.getContext) });`);
  await exportButton(page).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  await page.getByRole("radio", { name: "Full quality" }).click();
  const zip = await saved(page);
  const [first, second, third] = [...filesIn(zip.bytes).values()].map((file) => [file.readUInt32BE(16), file.readUInt32BE(20)] as const);
  expect(second![0]).toBeLessThanOrEqual(2000);
  expect(first).toEqual(second);
  expect(third![0]).toBeGreaterThan(2000); // Nothing goes over its cut.
  await expect(result(page)).toContainText(`not all as large as you chose: the smallest has ${second![0]} × ${second![1]} pixels.`);
  // The other page isn't made with it now, so the person is told.
  await pagesOf(page).nth(1).click();
  await exportButton(page).click();
  await page.getByRole("radio", { name: "This page", exact: true }).click();
  await saved(page);
  await expect(result(page)).toContainText("Save the page next to it in the same size, so that they fit together.");
});

test("a page that can't be made again as small as the one it goes on in is still saved, and the person is told", async ({ page }) => {
  test.setTimeout(300_000);
  await start(page, [2, 2]);
  await spread(page, 2);
  await pickPhoto(page);
  await page.getByRole("button", { name: "Continue on next page" }).click();
  await beforeWorker(page, "picture-worker", `let isSecond = false;
  addEventListener("message", (event) => {
    const { picture, scale } = event.data;
    if (!picture) return;
    isSecond = picture.photos.some(({ file }) => file.name === "day-1-0.jpg");
    if (isSecond || scale >= 1) return;
    event.stopImmediatePropagation();
    postMessage({ problem: { kind: "unknown", reason: "Tried" } });
  });
  Object.defineProperty(OffscreenCanvas.prototype, "getContext", { value: ((getContext) => function (...asked) {
    return isSecond && this.width > 2000 ? null : getContext.apply(this, asked);
  })(OffscreenCanvas.prototype.getContext) });`);
  await exportButton(page).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  await page.getByRole("radio", { name: "Full quality" }).click();
  const [first, second] = [...filesIn((await saved(page)).bytes).values()].map((file) => file.readUInt32BE(16));
  expect(second).toBeLessThanOrEqual(2000);
  expect(first).toBeGreaterThan(2000);
  await expect(result(page)).toContainText("Page 1 couldn’t be made as small, so its edges don’t fit the other pages.");
});

test("canceling stops all pages, and leaves nothing", async ({ page }) => {
  test.setTimeout(180_000); // A finished picture stays for a minute.
  await start(page, [2, 2, 2]);
  await spread(page, 3);
  let downloads = 0;
  page.on("download", () => downloads++);
  // The second page is never ready, or a fast computer would be at the third one already.
  await beforeWorker(page, "picture-worker", `addEventListener("message", (event) => {
    if (event.data.picture?.photos.some(({ file }) => file.name === "day-1-0.jpg")) event.stopImmediatePropagation();
  });`);
  await exportButton(page).click();
  await page.locator("#save-picture").click();
  await expect(page.locator("#saving-text")).toHaveText("Saving your collage, page 2 of 3.", { timeout: 60_000 });
  await page.locator("#cancel-saving").click();
  await expect(page.locator("#saving")).toBeHidden();
  await expect(page.locator("#status")).toHaveText("Export canceled");
  await expect.poll(() => page.evaluate(async () => {
    const names: string[] = [];
    for await (const name of (await navigator.storage.getDirectory() as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> }).keys()) if (name.startsWith("picture")) names.push(name);
    return names;
  }), { timeout: 90_000 }).toEqual([]); // A finished one stays for a minute, as after every save.
  expect(downloads).toBe(0);
  await expect(exportButton(page)).toBeEnabled();
});

/** Counts the workers that draw a picture. */
const countDrawn = (page: Page) => page.addInitScript(() => {
  const { Worker } = window;
  let drawn = 0;
  window.Worker = class extends Worker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      if (options?.name === "picture-worker") document.documentElement.dataset.drawn = `${++drawn}`;
    }
    override postMessage(message: { format?: string; picture?: unknown }, other?: unknown) {
      if (message.picture && message.format) document.documentElement.dataset.formats = `${document.documentElement.dataset.formats ?? ""}${message.format} `;
      super.postMessage(message, other as Transferable[]);
    }
  };
});
const drawnCount = (page: Page) => page.evaluate(() => Number(document.documentElement.dataset.drawn ?? 0));

test("on a phone, all pages are drawn while Export is open, so that one press is enough", async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await (await browser.newContext({ hasTouch: true, isMobile: true })).newPage();
  await countDrawn(page);
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async ({ files = [] } = {}) => void (document.title = files.map(({ name, size }) => `${name.replace(/ .*\./, ".")} ${size > 1000}`).join(", "));
  });
  await start(page, [2, 3, 2], { width: 390, height: 780 });
  await spread(page, 3);
  const areDrawn = (count: number) => expect.poll(() => drawnCount(page), { intervals: [50], timeout: 90_000 }).toBeGreaterThanOrEqual(count);

  // Closed soon, nothing begins. Closed later, nothing goes on.
  await exportButton(page).tap();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
  expect(await drawnCount(page)).toBe(0);
  await exportButton(page).tap();
  await areDrawn(1);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(3000);
  expect(await drawnCount(page)).toBe(1);

  // With another file type it begins again. A press in the middle goes on from there.
  await exportButton(page).tap();
  await areDrawn(2);
  await openRow(page, "export-file");
  await page.locator("#export-format").getByRole("radio", { name: "JPEG" }).tap();
  const jpegs = () => page.evaluate(() => document.documentElement.dataset.formats?.match(/jpeg/g)?.length ?? 0);
  await expect.poll(jpegs, { intervals: [50], timeout: 90_000 }).toBeGreaterThanOrEqual(2);
  await page.locator("#save-picture").tap();
  await expect.poll(async () => (await page.title()) === "1.jpg true, 2.jpg true, 3.jpg true" || await page.locator("#share-saved").isVisible(), { timeout: 90_000 }).toBe(true);
  expect(await jpegs()).toBe(3);

  // Once they are the same, nothing is drawn. After a change, all are, and the press has only to hand them over.
  if (await page.locator("#share-saved").isVisible()) await page.locator("#share-saved").tap();
  await exportButton(page).tap();
  await page.waitForTimeout(2000);
  expect(await jpegs()).toBe(3);
  await openRow(page, "export-file");
  await page.locator("#export-scale").getByRole("radio", { name: "Quick share" }).tap();
  await expect.poll(jpegs, { timeout: 90_000 }).toBe(6);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("saving-")).length), { timeout: 60_000 }).toBe(0); // The last one is ready.
  await page.evaluate(() => (document.title = ""));
  await page.locator("#save-picture").tap();
  await expect(page).toHaveTitle("1.jpg true, 2.jpg true, 3.jpg true", { timeout: 5000 });
  await expect(result(page)).toBeHidden();
  expect(await jpegs()).toBe(6);
  await page.context().close();
});

test("on a phone, a page that is missing is named before the others are shared", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await browser.newContext({ hasTouch: true, isMobile: true })).newPage();
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async ({ files = [] } = {}) => void (document.title = `shared ${files.length}`);
    Object.defineProperty(navigator, "userActivation", { value: { isActive: true, hasBeenActive: true } }); // However long the drawing takes here.
  });
  await start(page, [2, 2, 2], { width: 390, height: 780 });
  await spread(page, 3);
  await beforeWorker(page, "picture-worker", `addEventListener("message", (event) => {
    if (!event.data.picture?.photos.some(({ file }) => file.name === "day-1-0.jpg")) return;
    event.stopImmediatePropagation();
    postMessage({ problem: { kind: "unreadable photos", names: ["day-1-0.jpg"] } });
  });`);
  await exportButton(page).tap();
  await page.locator("#save-picture").tap();
  await expect(result(page)).toContainText("Page 2 is missing.", { timeout: 90_000 });
  await expect(page).not.toHaveTitle(/shared/);
  await page.locator("#share-saved").tap();
  await expect(page).toHaveTitle("shared 2");
  await page.context().close();
});

test("a phone that closed the page while pages were drawn ahead doesn't do it again, and says nothing", async ({ browser }) => {
  test.slow();
  const page = await (await browser.newContext({ hasTouch: true, isMobile: true })).newPage();
  await countDrawn(page);
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    if (sessionStorage.hasDied) return;
    sessionStorage.hasDied = "yes";
    localStorage.setItem("saving-1-1", JSON.stringify({ kind: "pages ahead", hasDied: true }));
  });
  await start(page, [2, 2], { width: 390, height: 780 });
  await spread(page, 2);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("export-choices"))).toContain("died");
  await expect(page.locator("#saving-result")).toBeHidden();
  await exportButton(page).tap();
  await page.waitForTimeout(3000);
  expect(await drawnCount(page)).toBe(0);
  await page.context().close();
});

/** The second picture can't be written into it while `data-folder` is "fails" or "is slow". */
const pickTrip = (page: Page) => page.addInitScript(() => {
  localStorage.setItem("export-choices", JSON.stringify({ way: "folder" }));
  window.showDirectoryPicker = async () => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("Trip", { create: true });
    const getFileHandle = folder.getFileHandle.bind(folder);
    folder.getFileHandle = async (name, options) => {
      const handle = await getFileHandle(name, options);
      const how = document.documentElement.dataset.folder;
      if (!options?.create || !name.startsWith("2") || !how) return handle;
      handle.createWritable = async () => {
        if (how === "fails") throw new DOMException("Not any more", "NotAllowedError");
        return new WritableStream({ write: () => new Promise((resolve) => setTimeout(resolve, 3000)) }) as FileSystemWritableFileStream;
      };
      return handle;
    };
    return folder;
  };
});

test("a folder that fails in the middle has the first pictures, and nothing is drawn again for another one", async ({ page }) => {
  test.setTimeout(120_000);
  await countDrawn(page);
  await pickTrip(page);
  await start(page, [2, 2, 2]);
  await chooseSmallSize(page);
  await spread(page, 3);
  await page.evaluate(() => (document.documentElement.dataset.folder = "fails"));
  const save = async () => {
    await exportButton(page).click();
    await page.locator("#save-picture").click();
  };
  await save();
  await expect(result(page)).toHaveText("Your picture is now in Trip. Pages 2 and 3 are missing. Files can’t be saved in that folder. Export again and pick another one.", { timeout: 60_000 });
  expect(await drawnCount(page)).toBe(3);

  // Another page is open now, but they are the same pictures.
  await pagesOf(page).nth(2).click();
  await page.evaluate(() => (document.documentElement.dataset.folder = "is slow"));
  await save();
  await expect(page.locator("#saving-percent")).toHaveText("66%"); // The second one is being written, and can still get there.
  await page.locator("#cancel-saving").click();
  await expect(result(page)).toHaveText(/^Export canceled\. (1 of 3 pictures is|2 of 3 pictures are) in Trip already\.$/);
  await page.evaluate(() => delete document.documentElement.dataset.folder);
  await save();
  await expect(result(page)).toHaveText("Your 3 pictures are now in Trip");
  expect(await drawnCount(page)).toBe(3);
});

test("each page that fails has its own reason, and all files are listed", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, [2, 2, 2, 2]);
  await chooseSmallSize(page);
  await spread(page, 4);
  await beforeWorker(page, "picture-worker", `addEventListener("message", (event) => {
    const name = event.data.picture?.photos[0].file.name ?? "day-0";
    if (name.startsWith("day-0")) return;
    event.stopImmediatePropagation();
    postMessage({ problem: name.startsWith("day-3") ? { kind: "no font" } : { kind: "unreadable photos", names: [name] } });
  });`);
  await exportButton(page).click();
  await saved(page);
  await expect(result(page)).toHaveText("Your picture is now in Downloads. Pages 2 and 3 are missing. The files of 2 photos can’t be read now. They may have been moved, deleted or changed. Put them back or remove the photos, then export again. Page 4 is missing. The font of a text couldn’t be loaded. Check your connection, then export again.");
  await page.locator("#unreadable-names summary").click();
  await expect(page.locator("#unreadable-names li")).toHaveText([/^day-1-\d\.jpg$/, /^day-2-\d\.jpg$/]);
});

for (const kind of ["ZIP", "PDF"]) test(`a saved ${kind} doesn’t need the private files of its pages any more`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (file) => {
      if (/zip|pdf/.test((file as Blob).type)) Object.assign(window, { savedFile: file });
      return create(file);
    };
  });
  await start(page, [2, 2]);
  await chooseSmallSize(page);
  await spread(page, 2);
  await exportButton(page).click();
  if (kind === "PDF") await page.locator("#export-format").getByRole("radio", { name: "PDF" }).click();
  const { bytes } = await saved(page);
  const size = await page.evaluate(async () => {
    const { savedFile } = window as unknown as { readonly savedFile: File };
    const root = await navigator.storage.getDirectory() as FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
    for await (const entry of root.values()) if (entry instanceof FileSystemFileHandle && entry.name.startsWith("picture") && (await entry.getFile()).size !== savedFile.size) await root.removeEntry(entry.name);
    return (await savedFile.arrayBuffer()).byteLength;
  });
  expect(size).toBe(bytes.length);
});

test("after sharing failed, saving them instead shows how far it is and can be canceled", async ({ page }) => {
  test.setTimeout(120_000);
  await pickTrip(page);
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = () => Promise.reject(new DOMException("Too large", "NotAllowedError"));
  });
  await start(page, [2, 2]);
  await chooseSmallSize(page);
  await spread(page, 2);
  await page.evaluate(() => (document.documentElement.dataset.folder = "is slow"));
  await exportButton(page).click();
  await page.locator("#share-picture").click();
  await expect(result(page)).toHaveText("Your 2 pictures are ready to share", { timeout: 60_000 });
  await page.locator("#share-saved").click();
  await expect(result(page)).toContainText("Sharing didn’t work.");
  await page.locator("#save-instead").click();
  await expect(page.locator("#saving-text")).toHaveText("Saving your collage.");
  await expect(page.locator("#saving-percent")).toHaveText("100%"); // As above.
  await expect(page.locator("#cancel-saving")).toBeFocused();
  await page.locator("#cancel-saving").click();
  await expect(result(page)).toHaveText(/^Export canceled\. (1 of 2 pictures is|2 of 2 pictures are) in Trip already\.$/);
  await expect(exportButton(page)).toBeEnabled();
});

test("a face that is found after a save counts in the next one, also when its photo stays as it is", async ({ page }) => {
  test.setTimeout(180_000);
  await countDrawn(page);
  const bringFaceFinder = await holdFaceFinder(page);
  await page.goto("/");
  await page.setInputFiles("#choose-photos", await generatePhotos(page, [{ name: "face.jpg", width: 600, height: 750, color: "#7fa8c9", face: [0.5, 0.75, 0.2] }]));
  await expect(exportButton(page)).toBeEnabled();
  await chooseSmallSize(page);
  await page.evaluate(() => document.querySelectorAll<HTMLDetailsElement>("aside > details").forEach((details) => (details.removeAttribute("name"), (details.open = true))));
  await pickPhoto(page);
  await page.locator("#caption-words").fill("Grandma at the lake"); // It goes beside the face.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const save = async () => {
    await exportButton(page).click();
    await saved(page);
    await page.locator("#dismiss-saving-result").click();
  };
  await save();
  await save();
  expect(await drawnCount(page)).toBe(1);
  bringFaceFinder();
  await expect(async () => {
    await page.waitForTimeout(1500); // Found faces are used once nothing was pressed for a second.
    await save();
    expect(await drawnCount(page)).toBe(2);
  }).toPass({ timeout: 60_000 });
});

test("faces that are found on another page after a save count in the next one", async ({ page }) => {
  test.setTimeout(180_000);
  await countDrawn(page);
  const bringFaceFinder = await holdFaceFinder(page);
  await page.goto("/");
  const drawn = await generatePhotos(page, [0, 1].map((day) => ({ name: `${day}.jpg`, width: 600, height: 400, color: "#7fa8c9", ...(day === 1 && { face: [0.5, 0.6, 0.3] as const }) })));
  await page.setInputFiles("#choose-photos", drawn.map((photo, day) => taken(photo, `2026:07:1${day} 10:00:00`)));
  await expect(exportButton(page)).toBeEnabled();
  await chooseSmallSize(page);
  await spread(page, 2);
  const save = async () => {
    await exportButton(page).click();
    await saved(page);
    await expect(result(page)).toContainText("Your 2 pictures are now in Downloads");
    await page.locator("#dismiss-saving-result").click();
  };
  await save();
  await save();
  expect(await drawnCount(page)).toBe(2); // They are the same.
  bringFaceFinder();
  await expect(async () => {
    await page.waitForTimeout(1000);
    await save();
    expect(await drawnCount(page)).toBe(4);
  }).toPass({ timeout: 90_000 });
});
