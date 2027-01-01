import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Dialog, Locator, Page } from "@playwright/test";
import { fitView, lookOf, photoArea, photoIndexAt, placeLayout, placePhotos, presetsIn, presetsInAll, presetsInOrder, shuffledLook, spacesOf } from "@quilto/engine";
import type { Point, PresetGroup } from "@quilto/engine";
import type { RendererStats } from "@quilto/renderer";
import { collageFrom, startingChoices, withSpacesFor } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { unitsFor } from "../src/own-size.ts";
import { writtenNumber } from "../src/written-number.ts";
import { beforeWorker } from "./before-worker.ts";
import { adjusting } from "./adjusting.ts";
import { holdFaceFinder } from "./face-finder.ts";
import { openFrames } from "./frames.ts";
import { generatePhotos } from "./generated-photos.ts";
import { inPhotoSize } from "./photo-size.ts";
import { changeRequests } from "./keeping-requests.ts";
import { dropLateAnswers } from "./late-answers.ts";
import { removeAllPhotos } from "./removing-photos.ts";
import type { PhotoFile, PhotoSpec } from "./generated-photos.ts";
import { resizeWindow } from "./window-size.ts";
import { carried, edge, swipe } from "./picked-frame.ts";
import { moveView } from "./moving-view.ts";
import { kept } from "./kept.ts";
import { openMore } from "./more-for-photo.ts";
import { showGroupOf } from "./preset-group.ts";

const colors = ["#d02020", "#20a040", "#2050d0", "#d0a020", "#8020c0", "#20b0b0", "#e06090", "#505050", "#a06030", "#90c030", "#3080f0", "#f07020"];

type Box = Point & { readonly width: number; readonly height: number };

let pageErrors: Error[];

/** What the page and its workers do with pictures, counted by `watchPictures`. */
interface PictureCounts {
  /** Files being decoded, or held back until `letFilesDecode()`. */
  decoding: number;
  opened: number;
  closed: number;
  /** Thumbnails, or news that there is none, that reached the page. */
  received: number;
  /** Drawn by the background worker and not closed yet. */
  openBackgrounds: number;
  /** The ones among them that say a file could not be opened. */
  refused: number;
  /** Thumbnails read for the GPU in each frame. */
  copiedInFrames: number[];
}
declare global {
  interface Window {
    pictures: PictureCounts;
    letFilesDecode(): void;
    holdFrames(): void;
    drawHeldFrames(): void;
    rendererStats(): RendererStats;
  }
}

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(dropLateAnswers);

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test("photos of mixed sizes fill every layout in the order they were chosen", async ({ page }) => {
  // The first photos are the biggest, so they finish decoding last.
  const sizes = colors.map((_, i) => (i < 3 ? [4000, 3000] : i % 2 ? [300, 500] : [640, 200]));
  await choose(page, await solidPhotos(page, sizes));
  await importFinished(page, "12 photos");
  await previewsDrawn(page); // Until then, the first picture can take long.
  await expectPhotoColors(page, colors, {}, sizes);
  for (const [name, layout] of [["Grid", { kind: "grid", columns: "auto" }], ["Columns", { kind: "masonry", columns: "auto" }], ["Patchwork", { kind: "mosaic", seed: 3 }], ["Large photos", { kind: "feature", at: "corner" }], ["Scatter", { kind: "scatter" }], ["Honeycomb", { kind: "honeycomb", isCentered: true }], ["Circles", { kind: "circles", isCentered: true }]] as const) {
    await page.getByRole("radio", { name, exact: true }).click();
    await expectPhotoColors(page, colors, { layout }, sizes);
  }
});

for (const viewport of [{ width: 1200, height: 800 }, { width: 390, height: 844 }]) {
  test.describe(`in a window of ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport });
    test("the collage has its right shape and place from its first frame, also when it comes back", async ({ page }) => {
      await page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
        if (window !== top) return; // In WebKit, the keeping has a frame of its own.
        const [canvas, edge] = [document.querySelector<HTMLCanvasElement>("#collage")!, document.querySelector<HTMLElement>("#collage-edge")!];
        const frames: string[] = [];
        // Observers are called when the app has drawn a frame and before it is on the screen.
        const ticker = document.body.appendChild(document.createElement("div"));
        ticker.style.position = "fixed";
        const tick = () => {
          ticker.style.width = ticker.offsetWidth === 1 ? "2px" : "1px";
          requestAnimationFrame(tick);
        };
        tick();
        new ResizeObserver(() => {
          if (canvas.hidden || [canvas, edge].every((part) => getComputedStyle(part).opacity === "0")) return;
          const stretched = [canvas.clientWidth / canvas.width, canvas.clientHeight / canvas.height].map((by) => (by * devicePixelRatio).toFixed(2));
          frames.push(`${stretched.join(" x ")}, ${edge.style.cssText}`); // The edge is at the place of the drawn collage.
        }).observe(ticker);
        Object.assign(window, { frames });
      }));
      await page.goto("/");
      const looks = () => page.evaluate(() => [...new Set((window as unknown as { frames: string[] }).frames.splice(0))]);
      await page.locator("#choose-photos").setInputFiles(await solidPhotos(page, Array(8).fill([200, 200])));
      await importFinished(page, "8 photos");
      await nextFrame(page);
      const right = `1.00 x 1.00, ${await page.locator("#collage-edge").getAttribute("style")}`;
      expect(await looks()).toEqual([right]);

      await page.keyboard.press("Control+z");
      await expect(page.locator("#empty")).toBeVisible();
      await looks();
      await page.keyboard.press("Control+Shift+z");
      await expect(page.locator("#empty")).toBeHidden();
      await nextFrame(page);
      await nextFrame(page);
      expect(await looks()).toEqual([right]);

      await kept(page);
      await page.reload();
      await expect(page.locator("#photo-count")).toHaveText("8 photos");
      await nextFrame(page);
      await nextFrame(page);
      expect(await looks()).toEqual([right]);
    });
  });
}

/** Notes in `data-styles` each program for shadows and frames that is made, and in `data-shapes` those for a collage in a shape. */
async function countStylePrograms(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const { linkProgram } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.linkProgram = function (program) {
      const { dataset } = document.documentElement;
      const sources = this.getAttachedShaders(program)!.map((shader) => this.getShaderSource(shader)!).join();
      const kind = sources.includes("#define SHAPED") ? "shapes" : "styles";
      if (sources.includes("#define STYLED")) dataset[kind] = `${dataset[kind] ?? ""}made `;
      linkProgram.call(this, program);
    };
  });
}

test("the empty page gets ready for shadows and frames, and the first photos and presets then have nothing to wait for", async ({ page }) => {
  test.slow(); // All previews are drawn first.
  await countStylePrograms(page);
  await page.reload();
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-styles", "made ", { timeout: 15_000 });
  await expect(html).toHaveAttribute("data-shapes", "made ", { timeout: 15_000 });
  await choose(page, await generatePhotos(page, [{ name: "a.png", width: 400, height: 300, color: "#a33" }, { name: "b.png", width: 300, height: 400, color: "#33a" }]));
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
  await page.locator("#preset-strip").getByRole("radio", { name: "Snapshots" }).click();
  await page.waitForTimeout(300);
  await expect(html).toHaveAttribute("data-styles", "made ");
  await expect(html).toHaveAttribute("data-shapes", "made ");
});

test("the empty page prepares nothing while photos are dragged over it and read, and goes on when none come", async ({ page }) => {
  await countStylePrograms(page);
  // From before the page can be used. The folder that is dropped isn't read until "finish-reading".
  await page.addInitScript(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["photo"], "photo.jpg"));
    const send = (type: string) => document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    const drag = setInterval(() => document.body && send("dragover"), 10);
    addEventListener("drop-folder", () => {
      clearInterval(drag);
      DataTransferItem.prototype.webkitGetAsEntry = () => ({
        isDirectory: true, isFile: false, name: "trip",
        createReader: () => ({ readEntries: (onRead: (entries: []) => void) => addEventListener("finish-reading", () => onRead([])) }),
      }) as unknown as FileSystemEntry;
      send("drop");
    });
  });
  await page.reload();
  const html = page.locator("html");
  await expect(page.locator("body")).toHaveAttribute("data-dragging-files", "unknown");
  await page.waitForTimeout(1500);
  await expect(html).not.toHaveAttribute("data-styles");
  await page.evaluate(() => dispatchEvent(new Event("drop-folder")));
  await expect(page.locator("body")).not.toHaveAttribute("data-dragging-files");
  await page.waitForTimeout(1000);
  await expect(html).not.toHaveAttribute("data-styles");
  await page.evaluate(() => dispatchEvent(new Event("finish-reading")));
  await expect(html).toHaveAttribute("data-styles", "made ", { timeout: 15_000 });
});

for (const isLost of [false, true]) {
  test(`a collage that opens again is there before anything else is prepared, and then all previews come${isLost ? ", also when the graphics stop meanwhile" : ""}`, async ({ page }) => {
    test.slow();
    await choose(page, await generatePhotos(page, [{ name: "a.png", width: 400, height: 300, color: "#a33" }, { name: "b.png", width: 300, height: 400, color: "#33a" }]));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
    await countStylePrograms(page);
    await page.reload();
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-styles", /made/, { timeout: 15_000 });
    expect(await page.evaluate(() => ["collage-back", "first-thumbnail"].map((name) => performance.getEntriesByName(name).length > 0))).toEqual([true, true]);
    if (isLost) {
      await page.evaluate(async () => {
        const lost = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
        lost.loseContext();
        await new Promise((resolve) => setTimeout(resolve, 50));
        lost.restoreContext();
      });
    }
    await allPreviewsDrawn(page);
    const isDrawn = await page.locator("#preset-strip ui-segmented-control-item:not([hidden]) canvas").evaluateAll((canvases) => (canvases as HTMLCanvasElement[]).map((canvas) =>
      canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data.some((value) => value > 0)));
    expect(isDrawn.length).toBeGreaterThan(10);
    expect(isDrawn).not.toContain(false);
  });
}

test("a photo with EXIF rotation is shown upright", async ({ page }) => {
  await choose(page, await generatePhotos(page, [
    { name: "turned.jpg", width: 800, height: 1200, topColor: "#d02020", color: "#2050d0", orientation: 6 },
  ]));
  await importFinished(page, "1 photo");
  const { x, y, width } = await wholeCanvas(page);
  const middle = y + width / 2;
  // Turning clockwise moves the stored top to the right.
  await expectColors(page, [
    [{ x: x + width * 0.2, y: middle }, "#2050d0"],
    [{ x: x + width * 0.8, y: middle }, "#d02020"],
  ]);
});

test("a broken file is listed by name and the rest are kept in order", async ({ page }) => {
  const [first, second, third] = (await solidPhotos(page, [[300, 200], [200, 300], [300, 300]])) as [PhotoFile, PhotoFile, PhotoFile];
  const brokenName = "<img src=x onerror=alert(1)>.jpg";
  await choose(page, [
    first,
    { name: brokenName, mimeType: "image/jpeg", buffer: Buffer.from("not a photo") },
    second,
    { name: "clip.mp4", mimeType: "video/mp4", buffer: Buffer.from("not a photo") },
    third,
  ]);
  await importFinished(page, "3 photos");
  await expect(page.locator("#skipped-summary")).toHaveText("1 photo couldn’t be opened, and 1 file isn’t a photo");
  await page.locator("#skipped-list").getByText("Show names").click();
  await expect(page.getByText(brokenName)).toBeVisible();
  await expect(page.locator("#skipped li")).toHaveText([brokenName, "clip.mp4"]);
  await expect(page.locator("#skipped").getByRole("list", { name: "Couldn’t be opened" })).toHaveText(brokenName);
  await expect(page.locator("#skipped").getByRole("list", { name: "Not photos" })).toHaveText("clip.mp4");
  await expectPhotoColors(page, colors.slice(0, 3), {}, [[300, 200], [200, 300], [300, 300]]);
});

test("a JPEG that ends too early is named, also where the browser opens it with an empty part", async ({ page }) => {
  const [first, second, cut] = await solidPhotos(page, [[300, 200], [200, 300], [300, 300]]);
  await beforeWorker(page, "photo-worker", `{
    const open = createImageBitmap;
    const upperHalf = new OffscreenCanvas(300, 200);
    upperHalf.getContext("2d").fillRect(0, 0, 300, 100);
    self.createImageBitmap = (from, ...rest) => open(from.name === "cut.jpg" || from.name === "drawing.png" ? upperHalf : from, ...rest);
  }`);
  await choose(page, [first!, { ...cut!, name: "cut.jpg" }, second!]);
  await importFinished(page, "2 photos");
  await expect(page.locator("#skipped-summary")).toHaveText("1 photo couldn’t be opened: cut.jpg");
  // Others can be transparent.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  await page.locator("#choose-photos").setInputFiles([{ name: "drawing.png", mimeType: "image/png", buffer: png }]);
  await importFinished(page, "3 photos");
  await expect(page.locator("#skipped")).toBeHidden();
});

for (const [width, height] of [[390, 844], [320, 568]] as const)
  test(`at ${width}x${height}, what is wrong with chosen files can be read in full, and so can all names`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const broken = (name: string) => ({ name, mimeType: "image/jpeg", buffer: Buffer.from("no photo") });
    await choose(page, [...await solidPhotos(page, [[60, 60], [60, 60], [60, 60]]), broken("first.jpg"), broken("last.jpg"), ...Array.from({ length: 12 }, (_, i) => ({ name: `notes-${i}.txt`, mimeType: "text/plain", buffer: Buffer.from("no photo") }))]);
    await expect(page.locator("#import-progress")).toBeHidden();
    const summary = page.locator("#skipped-summary");
    await expect(summary).toHaveText("2 photos couldn’t be opened, and 12 files aren’t photos");
    expect(await summary.evaluate((text) => text.scrollWidth <= text.clientWidth && text.scrollHeight <= text.clientHeight)).toBe(true);
    await page.locator("#skipped-list summary").click();
    const [list, stage] = await Promise.all([page.locator("#skipped-list > div").boundingBox(), page.locator("#stage").boundingBox()]);
    expect(list!.y).toBeGreaterThanOrEqual(stage!.y);
    expect(list!.height).toBeGreaterThan(80);
    await expect(page.getByText("first.jpg")).toBeInViewport({ ratio: 1 });
    await page.getByText("notes-11.txt").scrollIntoViewIfNeeded();
    await expect(page.getByText("notes-11.txt")).toBeInViewport({ ratio: 1 });

    await page.locator("#choose-photos").setInputFiles([broken("IMG_20261219_1905.jpg")]);
    await expect(summary).toHaveText("1 photo couldn’t be opened: IMG_20261219_1905.jpg");
    expect(await summary.evaluate((text) => text.scrollWidth <= text.clientWidth && text.scrollHeight <= text.clientHeight)).toBe(true);
  });

test("files that aren't photos are all named at the end, however many times photos are added meanwhile", async ({ page }) => {
  const photos = await solidPhotos(page, Array.from({ length: 5 }, () => [60, 60] as [number, number]));
  const text = (name: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from("no photo") });
  const [summary, names] = [page.locator("#skipped-summary"), page.locator("#skipped li")];
  await watchPictures(page); // Nothing is decoded until letFilesDecode().
  await choose(page, [photos[0]!, photos[1]!, { name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no photo") }, text("a.txt")]);
  await expect(page.locator("#import-progress")).toBeVisible();
  await page.locator("#choose-photos").setInputFiles([photos[2]!, text("b.txt")]);
  await page.locator("#choose-photos").setInputFiles(photos[3]!);
  await expect(page.locator("#skipped")).toBeHidden();
  await page.locator("#choose-photos").setInputFiles(text("c.txt"));
  await expect(summary).toHaveText("3 files aren’t photos");
  await page.evaluate(() => window.letFilesDecode());
  await importFinished(page, "4 photos");
  await expect(summary).toHaveText("1 photo couldn’t be opened, and 3 files aren’t photos");
  await expect(names).toHaveText(["broken.jpg", "a.txt", "b.txt", "c.txt"]);

  await page.locator("#choose-photos").setInputFiles(photos[4]!);
  await importFinished(page, "5 photos");
  await expect(page.locator("#skipped")).toBeHidden(); // Those of an earlier import were told.
});

test("the other files of an import that was undone don't come up with the next photos", async ({ page }) => {
  const photos = await solidPhotos(page, [[60, 60], [60, 60], [60, 60]]);
  await watchPictures(page); // Nothing is decoded until letFilesDecode().
  await choose(page, [photos[0]!, { name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("no photo") }]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#photo-count")).toBeHidden();
  await page.locator("#choose-photos").setInputFiles(photos.slice(1));
  await page.evaluate(() => window.letFilesDecode());
  await importFinished(page, "2 photos");
  await expect(page.locator("#skipped")).toBeHidden();
});

test("a message about files that was dismissed while photos are added doesn't come again", async ({ page }) => {
  const photos = await solidPhotos(page, [[60, 60], [60, 60]]);
  await watchPictures(page);
  await choose(page, photos);
  await page.locator("#choose-photos").setInputFiles({ name: "a.txt", mimeType: "text/plain", buffer: Buffer.from("no photo") });
  await expect(page.locator("#skipped-summary")).toHaveText("1 file isn’t a photo: a.txt");
  await page.locator("#dismiss-skipped").click();
  await page.evaluate(() => window.letFilesDecode());
  await importFinished(page, "2 photos");
  await expect(page.locator("#skipped")).toBeHidden();
});

test("leaving asks first while there are photos to lose, and not on an empty start screen", async ({ page }) => {
  const [photo] = await solidPhotos(page, [[60, 60]]);
  await watchPictures(page); // Nothing is decoded until letFilesDecode().
  const heading = page.getByRole("heading", { name: "Make a collage from your photos" });
  await heading.click(); // Browsers only ask after the person has done something on the page.
  expect(await asksBeforeReload(page)).toBe(false);

  await heading.click();
  await changeRequests(page, ({ task }, send) => task !== "keep choices" && send()); // Once all is kept, there is nothing to lose.
  await choose(page, [photo!]);
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  expect(await asksBeforeReload(page), "while adding").toBe(true);
  await page.evaluate(() => window.letFilesDecode());
  await importFinished(page, "1 photo"); // Staying keeps everything going.
  expect(await asksBeforeReload(page), "with a collage").toBe(true);

  await removeAllPhotos(page);
  await expect(heading).toBeVisible();
  expect(await asksBeforeReload(page), "after removing it").toBe(false);
});

test("leaving doesn't ask after an import in which nothing opened", async ({ page }) => {
  await choose(page, [{ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("no") }]);
  await expect(page.locator("#skipped")).toBeVisible();
  await page.getByRole("heading", { name: "Make a collage from your photos" }).click();
  expect(await asksBeforeReload(page)).toBe(false);
});

test("only broken files leads back to the start", async ({ page }) => {
  await choose(page, [{ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("no") }]);
  await expect(page.locator("#skipped-summary")).toHaveText("1 photo couldn’t be opened: broken.png");
  await expect(page.getByRole("heading", { name: "Make a collage from your photos" })).toBeVisible();
  await expect(page.locator("#status")).toHaveText("1 photo couldn’t be opened");
  await expect(page.getByRole("button", { name: "Undo" })).toBeHidden();
  const choosePhotos = page.getByRole("button", { name: "Choose photos" });
  await expect(choosePhotos).toBeFocused();
  await page.getByRole("button", { name: "Dismiss" }).press("Enter");
  await expect(page.locator("#skipped")).toBeHidden();
  await expect(choosePhotos).toBeFocused();
});

test("a clicked button has the focus, also in a browser that gives it none", async ({ page }) => {
  await page.evaluate(() => addEventListener("mousedown", (event) => (event.preventDefault(), (document.activeElement as HTMLElement).blur()))); // As Safari does it.
  await choose(page, await solidPhotos(page, [[300, 200], [300, 200]]));
  await importFinished(page, "2 photos");
  await page.getByRole("button", { name: "Undo" }).click(); // It goes away together with the photos.
  await expect(page.getByRole("button", { name: "Choose photos" })).toBeFocused();
});

test("focus stays on something visible when the control that had it goes away", async ({ page }) => {
  const broken = { name: "broken.png", mimeType: "image/png", buffer: Buffer.from("no") };
  const choosePhotos = page.getByRole("button", { name: "Choose photos" });
  const dismiss = page.getByRole("button", { name: "Dismiss" });
  page.on("filechooser", () => {}); // Playwright only catches the window while something listens, and a key press is quick.
  const chooseWithKeyboard = async (files: PhotoFile[]) => {
    const chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Enter");
    await (await chooser).setFiles(files);
  };

  await choosePhotos.focus();
  await chooseWithKeyboard([broken]);
  await expect(dismiss).toBeVisible();
  await expect(choosePhotos).toBeFocused();
  await dismiss.press("Enter");
  await expect(dismiss).toBeHidden();
  await expect(choosePhotos).toBeFocused();

  await chooseWithKeyboard([broken, ...(await solidPhotos(page, [[200, 200]]))]);
  await importFinished(page, "1 photo");
  await expect(page.locator("#collage")).toBeFocused();
  await dismiss.press("Enter");
  await expect(dismiss).toBeHidden();
  await expect(page.locator("#collage")).toBeFocused();

  // A new import also takes the message away.
  await choose(page, [broken]);
  await expect(dismiss).toBeVisible();
  await dismiss.focus();
  await page.locator("#choose-photos").setInputFiles(await solidPhotos(page, [[200, 200]]));
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await expect(page.locator("#collage")).toBeFocused();
});

test("zoom and arrow keys before there are photos don't change how the first ones open", async ({ page }) => {
  const photos = await solidPhotos(page, [[600, 400]]);
  const spoilView = async () => {
    for (const key of ["-", "-", "-", "ArrowRight", "ArrowDown"]) await page.keyboard.press(key);
    await nextFrame(page);
  };
  await spoilView();
  await choose(page, photos);
  await importFinished(page, "1 photo");
  await expectFitted(page);

  await removeAllPhotos(page);
  await spoilView();
  await choose(page, photos);
  await importFinished(page, "1 photo");
  await expectFitted(page);

  // Also when the keys come during an import in which nothing can be opened.
  await removeAllPhotos(page);
  await watchPictures(page);
  await choose(page, [{ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("no") }]);
  await spoilView();
  await page.evaluate(() => window.letFilesDecode());
  await expect(page.locator("#skipped")).toBeVisible();
  await expect(page.locator("#collage")).toBeHidden();
  await choose(page, photos);
  await importFinished(page, "1 photo");
  await expectFitted(page);
});

test("arrow keys move over the collage, but typing a color doesn't", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([400, 400])));
  await importFinished(page, "4 photos");
  const [first] = (await photoMiddles(page, 4)) as [Point];
  const { x, y } = await wholeCanvas(page);
  const besideFirst = { x: x + 10, y: first.y };
  const aboveFirst = { x: first.x, y: y + 10 };
  await page.locator("#collage").focus();
  for (const [key, dx, dy] of [["ArrowLeft", 80, 0], ["ArrowUp", 80, 80], ["ArrowRight", 0, 80], ["ArrowDown", 0, 0]] as const) {
    await page.keyboard.press(key);
    await expectColors(page, [
      [{ x: besideFirst.x + dx, y: besideFirst.y + dy }, "#ffffff"], [{ x: besideFirst.x + dx - 20, y: besideFirst.y + dy }, "#161617"],
      [{ x: aboveFirst.x + dx, y: aboveFirst.y + dy }, "#ffffff"], [{ x: aboveFirst.x + dx, y: aboveFirst.y + dy - 20 }, "#161617"],
    ]);
  }

  const fitted = await zoomLevel(page);
  await page.keyboard.press("+");
  await expect.poll(() => zoomLevel(page)).toBeGreaterThan(fitted);
  const closer = await zoomLevel(page);
  await openSection(page, "Background");
  await page.locator("#background-color").getByText("Your own color").click();
  await page.getByRole("textbox").focus();
  for (const key of ["-", "+", "0"]) {
    await page.keyboard.press(key);
    await nextFrame(page);
    expect(await zoomLevel(page), `after typing ${key}`).toBe(closer);
  }
});

test("zooming keeps what is under the cursor in place, and 0 fits the canvas again", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([400, 400])));
  await importFinished(page, "4 photos");
  // Where the four photos meet, in two rows of two.
  const { x, y, width, height } = await wholeCanvas(page);
  const meeting = { x: x + width / 2, y: y + height / 2 };
  const around = (distance: number): [Point, string][] => [
    [{ x: meeting.x - distance, y: meeting.y - distance }, colors[0]!],
    [{ x: meeting.x + distance, y: meeting.y - distance }, colors[1]!],
    [{ x: meeting.x - distance, y: meeting.y + distance }, colors[2]!],
    [{ x: meeting.x + distance, y: meeting.y + distance }, colors[3]!],
  ];

  // Off center first, so zooming at the middle of the window would not pass.
  await moveView(page, -150, 120);
  meeting.x -= 150;
  meeting.y += 120;
  await page.mouse.move(meeting.x, meeting.y);
  const levelBefore = await zoomLevel(page);
  await page.keyboard.down("Control");
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await expect.poll(() => zoomLevel(page)).toBeGreaterThan(levelBefore * 3);
  await expectColors(page, around(60));

  await page.keyboard.press("0");
  await expect.poll(() => zoomLevel(page)).toBe(levelBefore);
  await expectPhotoColors(page, colors.slice(0, 4));
});

test("dragging beside the photos or with the middle button pans, and resizing the window only refits an untouched view", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[600, 400]]));
  await importFinished(page, "1 photo");
  const fitted = await zoomLevel(page);
  await page.setViewportSize({ width: 1000, height: 500 });
  await expect.poll(() => zoomLevel(page)).toBeLessThan(fitted);
  const small = await zoomLevel(page);

  const { x, y, width, height } = await wholeCanvas(page);
  const middle = { x: x + width / 2, y: y + height / 2 };
  await drag(page, middle, { x: middle.x + 60, y: middle.y + 40 }, "middle");
  await drag(page, { x: 20, y: 440 }, { x: 80, y: 440 });
  const moved = { x: middle.x + 120, y: middle.y + 40 };
  const corner = { x: x + 4, y: y + 4 };
  await expectColors(page, [[corner, "#161617"], [{ x: corner.x + 120, y: corner.y + 40 }, "#ffffff"], [moved, colors[0]!]]);

  await page.setViewportSize({ width: 1200, height: 800 });
  await expectColors(page, [[corner, "#161617"], [moved, colors[0]!]]);
  expect(await zoomLevel(page)).toBe(small);
});

test("two fingers pinch to zoom", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[400, 400]]));
  await importFinished(page, "1 photo");
  const before = await zoomLevel(page);
  const { x, y, width, height } = await wholeCanvas(page);
  const middle = { x: x + width / 2, y: y + height / 2 };
  const fingers = (apart: number) => [
    { id: 1, x: middle.x - apart / 2, y: middle.y },
    { id: 2, x: middle.x + apart / 2, y: middle.y },
  ];
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(100) });
  for (const apart of [140, 170, 200]) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(apart) });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(async () => Math.abs((await zoomLevel(page)) - before * 2)).toBeLessThanOrEqual(2);
});

test("the collage can't be moved out of sight", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[400, 400]]));
  await importFinished(page, "1 photo");
  await (await adjusting(page, "Padding")).slider.press("Home");
  const stage = (await page.locator("#stage").boundingBox())!;
  const top = stage.y + 20;
  for (let i = 0; i < 4; i++) await moveView(page, 350, 250);
  await expectColors(page, [[{ x: stage.width - 20, y: stage.y + stage.height - 100 }, colors[0]!]]);
  for (let i = 0; i < 8; i++) await moveView(page, -350, -250);
  await expectColors(page, [[{ x: 20, y: top }, colors[0]!]]);

  // A smaller window must not lose it either.
  for (let i = 0; i < 8; i++) await moveView(page, 350, 250);
  await page.setViewportSize({ width: 900, height: 500 });
  const smaller = (await page.locator("#stage").boundingBox())!;
  await expectColors(page, [[{ x: smaller.width - 20, y: smaller.y + smaller.height - 80 }, colors[0]!]]);
});

for (const size of [{ width: 1440, height: 900 }, { width: 1024, height: 700 }, { width: 900, height: 600 }, { width: 390, height: 844 }, { width: 844, height: 390 }])
  test(`nothing covers the fitted collage at ${size.width} by ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    const [photo] = await solidPhotos(page, [[60, 60]]);
    const files = Array.from({ length: 40 }, (_, i) => ({ ...photo!, name: `${i}.jpg` }));
    await choose(page, [...files, { ...photo!, name: `${"long name ".repeat(30)}.jpg`, buffer: Buffer.from("no") }]);
    await importFinished(page, "40 photos");
    await showSettings(page);
    await (await adjusting(page, "Padding")).slider.press("Home");
    for (const name of ["Square", "Photo 3:2", "Story 9:16"]) {
      await page.locator("#size").locator("xpath=ancestor::details").evaluate((section: HTMLDetailsElement) => (section.open = true));
      await page.getByRole("radio", { name }).click();
      // Every frame until then hides the progress again. On a phone the settings hide the strip, so only the frame after the pause comes.
      if (await page.locator("#preset-strip").isVisible()) await previewsDrawn(page);
      else {
        await page.waitForTimeout(400);
        await nextFrame(page);
      }
      for (const box of ["skipped", "import-progress", "photo-toolbar"]) {
        // Two of these are never shown together, so each is checked on its own.
        const { stage, zoom, message } = await shownBoxes(page, box);
        expect(message.width, `${box} is shown`).toBeGreaterThan(0);
        const canvas = await wholeCanvas(page, { size: name });
        expect(canvas.x).toBeGreaterThanOrEqual(stage.x);
        const covered = [zoom, message]
          .filter((shape) => shape.width > 0)
          .filter((shape) => shape.y < canvas.y + canvas.height && shape.x < canvas.x + canvas.width && shape.x + shape.width > canvas.x);
        expect(covered, `${name}, ${box}`).toEqual([]);
        if (zoom.width > 0) expect(message.x + message.width).toBeLessThanOrEqual(zoom.x);
      }
      const corners = await wholeCanvas(page, { size: name });
      await expectColors(page, [1, 3].flatMap((i) => [1, 3].map((j) => [
        { x: corners.x + (i === 1 ? 4 : corners.width - 4), y: corners.y + (j === 1 ? 4 : corners.height - 4) }, colors[0]!,
      ] as const)));
    }

    // A message about saving comes on top of another one, and the collage makes room for it. On a phone it is alone, or above the buttons of a photo.
    const isPhone = (await page.locator("#stage").boundingBox())!.width < 600;
    const tall = { size: "Story 9:16" };
    for (const saving of ["saving", "saving-result"]) {
      await page.evaluate((saving) => {
        document.getElementById("saving-result-text")!.textContent = "Nothing was saved. Something went wrong. Try again, or pick a smaller size.";
        for (const element of document.querySelectorAll<HTMLElement>(".message")) element.hidden = element.id !== saving;
      }, saving);
      const { y, height } = (await page.locator(`#${saving}`).boundingBox())!;
      const stage = (await page.locator("#stage").boundingBox())!;
      const canvas = await wholeCanvas(page, tall, isPhone ? Math.max(0, stage.y + stage.height - y + 8 - 72) : height + 10);
      await expectColors(page, [[{ x: canvas.x + canvas.width / 2, y: canvas.y + 3 }, colors[0]!], [{ x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height + 3 }, "#161617"]]);
      for (const box of ["import-progress", "photo-toolbar", "skipped", undefined]) {
        const { message: upper, other } = await shownBoxes(page, saving, box);
        if (isPhone && box === "photo-toolbar") continue; // Nothing is picked here, so the collage hasn't made room for both.
        if (isPhone && box) {
          await expect(page.locator(`#${box}`), `${box} waits`).toHaveCSS("visibility", "hidden");
          continue;
        }
        expect(upper.y, `${saving} above ${box}`).toBeGreaterThanOrEqual(canvas.y + canvas.height);
        if (other) expect(upper.y + upper.height, `${saving} above ${box}`).toBeLessThanOrEqual(other.y);
      }
    }
    await page.evaluate(() => (document.getElementById("saving-result")!.hidden = true));
    const canvas = await wholeCanvas(page, tall);
    await expectColors(page, [[{ x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height - 3 }, colors[0]!]]);
  });

test("the import count stays on one line at every width", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[60, 60]]));
  await importFinished(page, "1 photo");
  for (const width of [1440, 1280, 1201, 1100, 960, 922, 900, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const [line, row, hintIsWholeOrGone] = await page.evaluate(() => {
      const progress = document.getElementById("import-progress")!;
      progress.hidden = false;
      const count = document.getElementById("import-count")!;
      count.textContent = "1";
      const line = count.offsetHeight;
      count.textContent = "1,000 of 1,000";
      const row = count.parentElement!;
      const area = row.getBoundingClientRect();
      const hint = [...row.querySelector(".hint")!.getClientRects()];
      const isWhole = hint.length === 1 && hint[0]!.top < area.bottom && hint[0]!.right <= count.getBoundingClientRect().left;
      const isOutOfSight = hint.every(({ top }) => top >= area.bottom);
      return [line, row.offsetHeight, isWhole || isOutOfSight] as const;
    });
    expect(row, `${width} wide`).toBe(line);
    expect(hintIsWholeOrGone, `${width} wide`).toBe(true);
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the zoom buttons stay within reach while photos are added", async ({ page }) => {
    await watchPictures(page);
    const files = await solidPhotos(page, Array(3).fill([200, 200]));
    await page.evaluate(() => window.letFilesDecode());
    await choose(page, [...files.slice(0, 2), { ...files[2]!, name: "slow.jpg" }]);
    await expect(page.locator("#import-count")).toHaveText("2 of 3");
    const boxOf = async (id: string) => (await page.locator(id).boundingBox())!;
    for (const [width, height] of [[390, 844], [320, 568], [480, 320], [667, 375]] as const) {
      await page.setViewportSize({ width, height });
      await nextFrame(page);
      const [progress, zoom, stage] = [await boxOf("#import-progress"), await boxOf("#zoom"), await boxOf("#stage")];
      expect(progress.x + progress.width <= zoom.x || progress.y + progress.height <= zoom.y, `${width} x ${height}`).toBe(true);
      expect(progress.x).toBeGreaterThanOrEqual(stage.x);
      expect(progress.y).toBeGreaterThan(stage.y + stage.height - 72); // Where the collage never is.
      for (const button of ["All photos", "Zoom in", "Fit"]) await page.locator("#zoom").getByRole("button", { name: button }).click({ trial: true });
    }

    // Also with a message that was left open before, whichever it is.
    await page.setViewportSize({ width: 390, height: 844 });
    for (const left of ["everybody-note", "sorting-note", "added-twice", "kept-note", "without-room", "removed", "photo-round", "new-version", "saving-result"]) {
      await page.evaluate((id) => (document.getElementById(id)!.hidden = false), left);
      await page.locator("#zoom").getByRole("button", { name: "Fit" }).click({ trial: true });
      await page.evaluate((id) => (document.getElementById(id)!.hidden = true), left);
    }

    // The number of finished ones is always whole and in sight, also with large letters.
    for (const letters of [100, 130, 150])
      for (const width of [320, 360, 380, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        const [seen, isOver] = await page.evaluate((letters) => {
          document.documentElement.style.setProperty("-webkit-text-size-adjust", `${letters}%`);
          const [bar, count] = [document.getElementById("import-progress")!, document.getElementById("import-count")!];
          const text = count.firstChild!;
          const before = text.nodeValue!;
          text.nodeValue = "1,000 of\u00a01,200";
          const room = count.getBoundingClientRect();
          const isInSight = (from: number, to: number) => {
            const range = document.createRange();
            range.setStart(text, from);
            range.setEnd(text, to);
            const { left, right, top, bottom } = range.getBoundingClientRect();
            return left >= room.left - 1 && right <= room.right + 1 && top >= room.top - 2 && bottom <= room.bottom + 2;
          };
          const seen = [isInSight(0, 5), isInSight(0, text.nodeValue.length)];
          text.nodeValue = before;
          return [seen, bar.getBoundingClientRect().right > document.getElementById("zoom")!.getBoundingClientRect().left] as const;
        }, letters);
        expect([seen[0], isOver], `${width} wide, letters at ${letters} %`).toEqual([true, false]);
        if (letters === 100) expect(seen[1], `${width} wide`).toBe(true);
      }
    await page.evaluate(() => document.documentElement.style.removeProperty("-webkit-text-size-adjust"));

    await page.locator("#zoom").getByRole("button", { name: "All photos" }).tap();
    await expect(page.locator("#all-photos")).toBeVisible();
    await page.evaluate(() => new BroadcastChannel("pictures").postMessage("decode slow"));
    await expect(page.locator("#import-progress")).toBeHidden();
  });

  test("the number of photos stays in view beside the zoom buttons, and the header fits", async ({ page }) => {
    await page.addStyleTag({ content: "#sorting-note { display: none; }" }); // Any message takes the place of the number, and some of these photos are dark.
    await page.evaluate(() => document.querySelector("#sorting-note")!.classList.remove("message"));
    await choose(page, await solidPhotos(page, Array(24).fill([60, 60])));
    await importFinished(page, "24 photos");
    const count = page.locator("#photo-count");
    for (const width of [320, 360, 390, 430, 599]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(count).toBeVisible();
      const [counted, zoom, canvas] = [(await count.boundingBox())!, (await page.locator("#zoom").boundingBox())!, await wholeCanvas(page)];
      expect(counted.y, `${width} wide`).toBeGreaterThanOrEqual(canvas.y + canvas.height);
      expect(counted.y + counted.height).toBeLessThanOrEqual(zoom.y + zoom.height);
      expect(counted.x + counted.width).toBeLessThan(zoom.x);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      for (const button of await page.locator("header button:visible").all()) {
        const box = (await button.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
    }
    // Above that it is in the header again, which has to hold a longer number too.
    for (const width of [600, 607, 640, 679, 680, 760]) {
      await page.setViewportSize({ width, height: 960 });
      const right = await page.evaluate(() => {
        document.getElementById("photo-count")!.firstElementChild!.textContent = "1,000";
        return document.getElementById("export")!.getBoundingClientRect().right;
      });
      expect(right, `${width} wide`).toBeLessThanOrEqual(width - 12);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await resizeWindow(page, { width: 390, height: 844 });
    await expect(page.getByRole("button", { name: "Add photos" })).toHaveText("Add photos");
    const [{ x, y }] = (await photoMiddles(page, 24)) as [Point];
    await page.touchscreen.tap(x, y);
    await expect(page.locator("#photo-toolbar")).toBeVisible();
    await expect(count).toBeHidden(); // The toolbar takes its place.
    await page.getByRole("button", { name: "Done" }).click();
    await expect(count).toBeVisible();
  });

  for (const [width, height, smallest] of [[390, 664, 11], [360, 664, 11], [320, 568, 7]] as const)
    test(`six of a photo's buttons are in sight in one row, ${width} pixels wide, and a save leaves the collage large enough to use`, async ({ page }) => {
      await choose(page, await solidPhotos(page, Array(12).fill([400, 400])));
      await importFinished(page, "12 photos");
      await showSettings(page);
      await page.setViewportSize({ width, height });
      await page.locator("#collage").focus();
      await page.keyboard.press("Enter");
      const names = () => page.locator("#photo-toolbar button:visible").evaluateAll((all) => all.map((button) => button.ariaLabel ?? button.textContent));
      for (const layout of ["Rows", "Freeform"]) {
        if (layout === "Freeform") await page.getByRole("radio", { name: layout }).click();
        await nextFrame(page);
        expect(await names()).toEqual(["Swap", "Crop", "Replace with another photo", "More", "Remove", "Done"]);
        expect((await page.locator("#photo-toolbar").boundingBox())!.height).toBeLessThan(64);
        for (const button of await page.locator("#photo-toolbar button:visible").all()) await expectForFinger(button, width);
        const [more, bin] = [(await page.locator("[data-photo=more]").boundingBox())!, (await page.locator("[data-photo=remove]").boundingBox())!];
        expect(bin.x - more.x - more.width).toBeGreaterThanOrEqual(11.9);
        await page.getByRole("button", { name: "More", exact: true }).click();
        expect((await names()).slice(4, -2)).toEqual(layout === "Rows"
          ? ["Make large", "Lock place", "Caption", "Colors", "Move and resize"]
          : ["Lock place", "Caption", "Colors", "Bring to front", "Send to back"]);
        for (const button of await page.locator("#more-for-photo button:visible").all()) await expectForFinger(button, width);
        await page.getByRole("button", { name: "Lock place" }).click();
        await openMore(page);
        await expect(page.getByRole("button", { name: "Unlock place" })).toHaveText("Unlock place", { useInnerText: true });
        await page.getByRole("button", { name: "Unlock place" }).click();
      }
      const toolbar = (await page.locator("#photo-toolbar").boundingBox())!;
      await page.evaluate(() => (document.getElementById("saving")!.hidden = false));
      await expect(page.locator("#saving")).toBeVisible();
      await nextFrame(page);
      await nextFrame(page);
      expect(await zoomLevel(page)).toBeGreaterThanOrEqual(smallest);
      const [message, ring] = [(await page.locator("#saving").boundingBox())!, (await page.locator("#picked-ring").boundingBox())!];
      expect(message.y + message.height).toBeLessThan(toolbar.y);
      expect(ring.y + ring.height).toBeLessThan(message.y);
    });

  /** In sight, large enough, and with letters that can be read. */
  async function expectForFinger(button: Locator, width: number) {
    const name = await button.textContent();
    const { left, right, height, across, letters, isOnTop } = await button.evaluate((element) => {
      const { left, right, top, width, height } = element.getBoundingClientRect();
      const isOnTop = [0.1, 0.5, 0.9].every((part) => element.contains(document.elementFromPoint(left + width * part, top + height / 2)));
      return { left, right, height, across: width, letters: parseFloat(getComputedStyle(element).fontSize), isOnTop };
    });
    expect(isOnTop, `${name}`).toBe(true);
    expect(height, `${name}`).toBeGreaterThanOrEqual(43.99);
    expect(across, `${name}`).toBeGreaterThanOrEqual(43.99);
    expect(letters, `${name}`).toBeGreaterThanOrEqual(13);
    expect(left).toBeGreaterThanOrEqual(6);
    expect(right).toBeLessThanOrEqual(width - 6);
  }

  test("what is behind More closes first with Escape, the back button and a press beside it, which does nothing else", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(4).fill([400, 400])));
    await importFinished(page, "4 photos");
    await resizeWindow(page, { width: 390, height: 664 });
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    const [more, list] = [page.getByRole("button", { name: "More", exact: true }), page.locator("#more-for-photo")];
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Make large" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
    await expect(more).toBeFocused();
    await more.click();
    await expect(list).toBeVisible();
    await page.goBack();
    await expect(list).toBeHidden();
    await expect(more).toBeVisible();
    const ring = page.locator("#picked-ring");
    await nextFrame(page);
    const before = await ring.boundingBox();
    const stage = (await page.locator("#stage").boundingBox())!, crop = page.getByRole("button", { name: "Crop" });
    const middleOf = async (button: Locator) => {
      const { x, y, width, height } = (await button.boundingBox())!;
      return [x + width / 2, y + height / 2] as const;
    };
    for (const [x, y] of [[stage.x + 5, stage.y + 5], await middleOf(crop), await middleOf(page.getByRole("button", { name: "Undo" })), await middleOf(more)] as const) {
      await more.click();
      await expect(list).toBeVisible();
      await page.mouse.click(x, y);
      await expect(list).toBeHidden();
      await expect(more).toBeVisible();
      await expect(page.locator("#photo-count")).toContainText("4");
      await nextFrame(page);
      expect(await ring.boundingBox()).toEqual(before);
    }
    await crop.click();
    await expect(page.locator("#crop-toolbar")).toBeVisible();
  });

  for (const [width, height, letters] of [[320, 568, "100%"], [568, 320, "100%"], [844, 390, "100%"], [320, 568, "200%"]] as const)
    test(`what is behind More leaves some of the photo in sight, at ${width} × ${height} with letters of ${letters}`, async ({ page }) => {
      await choose(page, await solidPhotos(page, Array(9).fill([400, 400])));
      await importFinished(page, "9 photos");
      await page.addStyleTag({ content: `html { font-size: ${letters} }` });
      await resizeWindow(page, { width, height });
      const stage = (await page.locator("#stage").boundingBox())!, collage = page.locator("#collage"), ring = page.locator("#picked-ring");
      await collage.focus();
      await page.keyboard.press("Enter");
      for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown"); // The one closest to the buttons.
      await nextFrame(page);
      const before = (await ring.boundingBox())!;
      const more = page.getByRole("button", { name: "More", exact: true });
      await more.click();
      const list = page.locator("#more-for-photo");
      await expect.poll(async () => {
        const [{ y, height }, { y: listTop }] = [(await ring.boundingBox())!, (await list.boundingBox())!];
        return Math.min(listTop, y + height) - Math.max(stage.y, y);
      }).toBeGreaterThan(Math.min(16, before.height / 2));
      expect((await list.boundingBox())!.height).toBeLessThanOrEqual(100.1); // Two lines.
      expect(await list.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
      await page.keyboard.press("Escape");
      await expect.poll(() => ring.boundingBox()).toEqual(before);
    });

  test("the buttons behind More are back in the row in a wide window, in their order", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(4).fill([400, 400])));
    await importFinished(page, "4 photos");
    await resizeWindow(page, { width: 1280, height: 800 });
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    const names = () => page.locator("#photo-toolbar button:visible").evaluateAll((all) => all.map((button) => (button as HTMLElement).dataset.photo));
    const all = ["swap", "enlarge", "lock", "crop", "replace", "caption", "colors", "arrange", "remove", "done"];
    await expect.poll(names).toEqual(all);
    await resizeWindow(page, { width: 390, height: 664 });
    await page.getByRole("button", { name: "More", exact: true }).click();
    await resizeWindow(page, { width: 1280, height: 800 });
    await expect.poll(names).toEqual(all);
  });

  test("all six of the photo's buttons fit on every phone", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(5).fill([400, 400])));
    await importFinished(page, "5 photos");
    await resizeWindow(page, { width: 390, height: 664 });
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#photo-toolbar")).toBeVisible();
    await page.addStyleTag({ content: "#photo-toolbar button { letter-spacing: 0.012em }" }); // Letters are about 2% wider on some devices.
    for (const state of ["at rest", "swapping"]) {
      if (state === "swapping") await page.getByRole("button", { name: "Swap" }).click(); // Its words are longer then.
      for (const width of [320, 346, 359, 360, 375, 389, 390, 412, 430, 460, 500, 590]) {
        await page.setViewportSize({ width, height: 664 });
        await nextFrame(page);
        const { hiddenPart, left, right } = await page.locator("#photo-toolbar").evaluate((bar) => {
          const { left, right } = bar.getBoundingClientRect();
          return { hiddenPart: bar.scrollWidth - bar.clientWidth, left, right: innerWidth - right };
        });
        expect(hiddenPart, `${state} at ${width}`).toBe(0);
        expect(Math.abs(left - right), `${state} at ${width}`).toBeLessThan(1); // In the middle.
        expect(left).toBeGreaterThanOrEqual(6);
      }
    }
  });

  test("Make large is behind More on a phone, and says there that the only large photo stays large", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(5).fill([400, 400])));
    await importFinished(page, "5 photos");
    await showSettings(page);
    await page.getByRole("radio", { name: "Large photos" }).click();
    await nextFrame(page); // The arrow keys go by the layout that is on screen.
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowRight");
    await openMore(page);
    await page.getByRole("button", { name: "Make large" }).click();
    await expect(page.locator("#more-for-photo")).toBeHidden();
    await openMore(page);
    await expect(page.getByRole("button", { name: "Make small" })).toHaveAttribute("aria-disabled", "true"); // The only large one.
  });

  test("messages leave the collage its size, and never make it smaller twice", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(6).fill([400, 400])));
    await importFinished(page, "6 photos");
    await showSettings(page);
    await page.evaluate(() => (document.getElementById("unreadable-names")!.hidden = true));
    const show = (id: string, text?: string) => page.evaluate(({ id, text }) => {
      const message = document.getElementById(id)!;
      message.hidden = text === undefined;
      if (text !== undefined) message.querySelector(":scope > span")!.textContent = text;
    }, { id, text });
    const settled = async () => {
      for (let i = 0; i < 4; i++) await nextFrame(page);
    };
    // It has the place of the collage, although it isn't shown.
    const collage = () => page.locator("#collage-edge").evaluate((edge: HTMLElement) => {
      const { width, height, transform } = edge.style;
      return { y: edge.parentElement!.getBoundingClientRect().y + new DOMMatrix(transform).f, width: parseFloat(width), height: parseFloat(height) };
    });
    const seen = () => page.locator("#stage > .message:visible").evaluateAll((all) => all.map(({ id }) => id));
    // One that Quilto itself doesn't look at again here, and long.
    const note = "2 people are cut off at the edge of their places, and 3 more are only half in sight in the photos of this collage.";

    const open = (part: string) => page.locator(part).locator("xpath=ancestor::details").evaluate((section: HTMLDetailsElement) => (section.open = true));
    await open("#size");
    for (const size of ["Story 9:16", "Banner 2:1"]) {
      await page.getByRole("radio", { name: size }).click();
      await settled();
      const before = await collage();
      await show("saving-result", "Your picture is now in Downloads.");
      await settled();
      expect(await seen()).toEqual(["saving-result"]);
      expect(await collage(), size).toEqual(before);
      await show("saving-result");

      await show("kept-note", size === "Banner 2:1" ? "2 people are cut off." : note);
      await settled();
      const withNote = await collage();
      expect(withNote.y + withNote.height).toBeLessThanOrEqual((await boxOf(page, "#kept-note")).y);
      if (size === "Banner 2:1") expect(withNote).toEqual(before); // There is room enough below it.
      else expect(withNote.width).toBeLessThan(before.width);
      // Each next one takes the place of the one before, which is back when it goes.
      await show("saving-result", "Your picture is now in Downloads.");
      await settled();
      expect(await seen()).toEqual(["saving-result"]);
      await show("removed", "Photo removed");
      await settled();
      expect(await seen()).toEqual(["removed"]);
      expect(await collage(), size).toEqual(withNote);
      await show("removed");
      await settled();
      expect(await seen()).toEqual(["saving-result"]);
      await show("saving-result");
      await settled();
      expect(await seen()).toEqual(["kept-note"]);
      expect(await collage(), size).toEqual(withNote);
      await show("kept-note");
      await settled();
      expect(await collage(), size).toEqual(before);
    }
  });

  test("a long message about saving stays above the buttons in Freeform, and off the collage", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(4).fill([400, 400])));
    await importFinished(page, "4 photos");
    await showSettings(page);
    await page.getByRole("radio", { name: "Freeform" }).click();
    await page.evaluate(() => {
      document.getElementById("saving-result-text")!.textContent = `Nothing was saved. The file ${"long-name".repeat(28)}.jpg can’t be read now. It may have been moved, deleted or changed. Put it back or remove the photo, then export again.`;
      document.getElementById("saving-result")!.hidden = false;
    });
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    const toolbar = page.locator("#photo-toolbar");
    await expect(toolbar).toBeVisible();
    await nextFrame(page);
    const [message, buttons, stage, ring] = await Promise.all(["#saving-result", "#photo-toolbar", "#stage", "#picked-ring"].map(async (id) => (await page.locator(id).boundingBox())!));
    expect(message!.height).toBeLessThan(130);
    expect(message!.y + message!.height).toBeLessThanOrEqual(buttons!.y);
    // The picked photo is at the top of the collage and as high as half of it, less the space around.
    expect(ring!.y).toBeGreaterThanOrEqual(stage!.y);
    expect(ring!.y + ring!.height).toBeLessThan(message!.y);
  });

  test("a message about saving that comes during a crop doesn't cover the photo, and moves nothing under a drag", async ({ page }) => {
    await startWithTallPhotos(page, 24);
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    const { frame } = await startCropping(page);
    const show = (isShown: boolean) => page.evaluate(async (isShown) => {
      document.getElementById("saving-result-text")!.textContent = `Nothing was saved. The file ${"long-name".repeat(28)}.jpg can’t be read now. It may have been moved, deleted or changed.`;
      document.getElementById("saving-result")!.hidden = !isShown;
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    }, isShown);
    const { x, y } = middleOf(frame);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await show(true);
    await page.mouse.move(x + 5, y, { steps: 2 });
    await nextFrame(page);
    expect(await boxOf(page, "#crop-frame")).toEqual(frame);
    await page.mouse.up();
    await nextFrame(page);
    const [raised, message, stage] = [await boxOf(page, "#crop-frame"), await boxOf(page, "#saving-result"), await boxOf(page, "#stage")];
    expect(frame.y + frame.height).toBeGreaterThan(message.y); // It would be covered.
    expect(raised.y + raised.height).toBeLessThan(message.y);
    expect(raised.y).toBeGreaterThan(stage.y);

    await show(false);
    expect(await boxOf(page, "#crop-frame")).toEqual(frame);
    await show(true);
    expect(await boxOf(page, "#crop-frame")).toEqual(raised);
  });

  test("photos get sharper after a tap on a slider and after a touch that is cut off", async ({ page }) => {
    await page.goto("/?stats");
    await sharpAfter(page, async () => {
      await choose(page, await solidPhotos(page, [[1200, 1200]]));
      await importFinished(page, "1 photo");
    });
    await showSettings(page);
    const slider = (await adjusting(page, "Padding")).track;
    await slider.scrollIntoViewIfNeeded();
    const { x, y, height } = (await slider.boundingBox())!;
    await sharpAfter(page, () => page.touchscreen.tap(x + 10, y + height / 2));
    expect(await sharperCopyCount(page)).toBe(1);

    const session = await page.context().newCDPSession(page);
    const canvas = await wholeCanvas(page);
    await sharpAfter(page, async () => {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: canvas.x + 20, y: canvas.y + 20 }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    });
  });

  test("swiping up over the settings scrolls them and changes nothing, but sideways drags and taps move sliders", async ({ page }) => {
    await choose(page, await solidPhotos(page, colors.map(() => [200, 200])));
    await importFinished(page, "12 photos");
    await showSettings(page);
    const settings = page.getByRole("complementary");
    const values = () => page.locator("ui-slider, ui-color-picker").evaluateAll((controls) => controls.map((control) => `${control.id} ${(control as HTMLElement & { value: unknown }).value}`));
    const openSection = (title: string) => settings.locator("summary:visible", { hasText: title }).first().click();
    const before = await values();
    const session = await page.context().newCDPSession(page);
    const swipe = async (from: Point, dx: number, dy: number) => {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      for (let i = 1; i <= 8; i++)
        await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + (dx * i) / 8, y: from.y + (dy * i) / 8 }] });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    // A swipe keeps the settings rolling for a moment, and a touch in that time only stops them.
    const scrollTo = async (control: Locator) => {
      let last = -1;
      await expect(async () => {
        await control.evaluate((element) => element.scrollIntoView({ block: "center" }));
        await page.waitForTimeout(150);
        const now = await settings.evaluate((element) => element.scrollTop);
        const isStill = now === last;
        last = now;
        expect(isStill).toBe(true);
      }).toPass();
    };
    let checked = 0;
    for (const section of ["Background", "Adjust", "Layout"]) {
      await openSection(section);
      if (section === "Background") await openSection("Your own color");
      if (section === "Background") await page.locator("#background-adjustments > summary").click();
      for (const control of await settings.locator("ui-slider-control, ui-color-picker-slider, ui-color-picker-area").all()) {
        if (!(await control.isVisible())) continue;
        await scrollTo(control);
        const box = (await control.boundingBox())!;
        const scrolled = () => settings.evaluate((element) => element.scrollTop);
        const start = await scrolled();
        // The last one is near the end, where only down is left to scroll.
        const up = await settings.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop > 60);
        await swipe({ x: box.x + box.width * 0.8, y: box.y + box.height / 2 }, 6, up ? -120 : 120);
        await expect.poll(async () => Math.abs((await scrolled()) - start)).toBeGreaterThan(40);
        expect(await values()).toEqual(before);
        checked++;
      }
    }
    expect(checked).toBe(9);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Add 12 photos");

    const gap = (await adjusting(page, "Gap")).track;
    await scrollTo(gap);
    const { x, y, width, height } = (await gap.boundingBox())!;
    const gapText = (await adjusting(page, "Gap")).number;
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await expect(gapText).toHaveValue("25");
    await swipe({ x: x + width / 2, y: y + height / 2 }, width / 4, 10);
    await expect(gapText).toHaveValue(/^3[78]$/);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(gapText).toHaveValue("25");
  });

  test("a finger pans at once, and picks up a photo when it rests first", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
    await importFinished(page, "4 photos");
    const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) => session.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
    await touch("touchStart", first);
    await page.waitForTimeout(450);
    await touch("touchMove", second);
    await expect(page.locator("#swap-target-ring")).toBeVisible();
    await touch("touchEnd");
    await expectPhotoColors(page, [colors[1]!, colors[0]!, colors[2]!, colors[3]!]);
    await page.getByRole("button", { name: "Done" }).click();

    await Promise.all([touch("touchStart", first), touch("touchMove", { x: first.x + 60, y: first.y })]); // No wait for a slow page, or it is a rest.
    await touch("touchEnd");
    await expectColors(page, [[{ x: first.x + 60, y: first.y }, colors[1]!]]);
    await expect(page.locator("#photo-toolbar")).toBeHidden();
    await page.touchscreen.tap(first.x + 60, first.y);
    await expect(page.locator("#photo-toolbar")).toBeVisible();

    // Zoomed in, a finger that rests first still picks up a photo that wasn't picked.
    await page.getByRole("button", { name: "Done" }).click();
    await page.keyboard.press("0");
    const seam = { x: (first.x + second.x) / 2, y: first.y };
    await zoomInAt(page, seam, 2);
    await touch("touchStart", { x: seam.x - 60, y: seam.y });
    await page.waitForTimeout(450);
    await touch("touchMove", { x: seam.x + 60, y: seam.y });
    await expect(page.locator("#swap-target-ring")).toBeVisible();
    await touch("touchEnd");
    await expect(page.locator("#status")).toHaveText("Swapped");
    await expectColors(page, [[{ x: seam.x - 60, y: seam.y }, colors[0]!], [{ x: seam.x + 60, y: seam.y }, colors[1]!]]);
  });

  test("on a page too busy to notice, a finger that rested still picks up a photo, and a quick one still pans", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
    await importFinished(page, "4 photos");
    const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) => session.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
    /** The page hears of none of this before it is over. */
    const whileBusy = async (does: () => Promise<Promise<unknown>[]>) => {
      await page.evaluate(() => void setTimeout(() => { for (const start = performance.now(); performance.now() - start < 1200; ); }));
      await Promise.all(await does());
    };
    await whileBusy(async () => {
      const sent = [touch("touchStart", first)];
      for (const tremble of [2, -2, 1]) {
        await page.waitForTimeout(150);
        sent.push(touch("touchMove", { x: first.x + tremble, y: first.y + 1 }));
      }
      return [...sent, touch("touchMove", second)];
    });
    await expect(page.locator("#swap-target-ring")).toBeVisible();
    await touch("touchEnd");
    await expectPhotoColors(page, [colors[1]!, colors[0]!, colors[2]!, colors[3]!]);
    await page.getByRole("button", { name: "Done" }).click();

    await whileBusy(async () => {
      // The browser hands on the first move alone, and the others as parts of one.
      const sent = [touch("touchStart", first), ...[2, 60].map((by) => touch("touchMove", { x: first.x + by, y: first.y }))];
      await page.waitForTimeout(450); // Where it is now, it rests.
      return [...sent, touch("touchMove", { x: first.x + 61, y: first.y })];
    });
    await expect(page.locator("#swap-target-ring")).toBeHidden();
    await touch("touchEnd");
    await expectColors(page, [[{ x: first.x + 60, y: first.y }, colors[1]!]]);
    await expect(page.locator("#photo-toolbar")).toBeHidden();
  });

  for (const layout of ["Rows", "Freeform"])
    test(`${layout}: a late move decides by its own time whether the finger rested, and takes a wrong pick-up back`, async ({ page }) => {
      await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
      await importFinished(page, "4 photos");
      const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
      await showSettings(page);
      await page.getByRole("radio", { name: layout }).click();
      await page.touchscreen.tap(second.x, second.y);
      const [toolbar, undo] = [page.locator("#photo-toolbar"), page.locator("#undo")];
      await expect(toolbar).toBeVisible();
      const place = async (selector: string) => {
        await expect(page.locator(selector)).toBeVisible(); // It comes a frame after the toolbar.
        await nextFrame(page);
        return (await page.locator(selector).boundingBox())!;
      };
      // Zoomed in, a finger that didn't rest also moves the collage in Freeform.
      if (layout === "Freeform") await page.locator("[data-zoom=in]").evaluate((button: HTMLElement) => button.click());
      const before = await place("#picked-ring");
      const steps = (await undo.getAttribute("title"))!;
      const { lift } = await fingers(page);
      /** The finger moves this long after the press, but the page only hears of it once it has picked the photo up. */
      const swipe = async (restedFor: number) => {
        await page.locator("#collage").evaluate((collage, { from, restedFor }) => {
          const make = (type: string, x: number, coalescedEvents: PointerEvent[] = []) =>
            new PointerEvent(type, { pointerId: 1, clientX: x, clientY: from.y, pointerType: "touch", bubbles: true, coalescedEvents });
          collage.dispatchEvent(make("pointerdown", from.x));
          for (const start = performance.now(); performance.now() - start < restedFor; );
          Object.assign(window, { lateMove: make("pointermove", from.x + 60, [make("pointermove", from.x + 2), make("pointermove", from.x + 30), make("pointermove", from.x + 60)]) });
        }, { from: first, restedFor });
        await expect(toolbar).toBeHidden(); // Something is carried.
        await page.locator("#collage").evaluate((collage) => collage.dispatchEvent((window as unknown as { lateMove: Event }).lateMove));
        await nextFrame(page);
      };

      await swipe(100);
      await expect(toolbar).toBeVisible();
      const after = await place("#picked-ring");
      expect(after.x).toBeCloseTo(before.x + 60, 0);
      expect(after.y).toBeCloseTo(before.y, 0);
      await lift(1, first.x + 60, first.y);
      await expect(undo).toHaveAttribute("title", steps);

      await page.keyboard.press("0");
      const fitted = await place("#picked-ring");
      await swipe(400);
      await expect(toolbar).toBeHidden();
      await lift(1, first.x + 60, first.y);
      await expect(toolbar).toBeVisible();
      expect((await place("#picked-ring")).x).toBeLessThan(fitted.x - 20); // The first photo is picked now.
    });

  test("presets scroll sideways and a tap chooses one", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
    await importFinished(page, "4 photos");
    const strip = (await page.locator("#preset-strip").boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const y = strip.y + 40;
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 340, y }] });
    for (let x = 320; x > 60; x -= 20) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => page.locator("#preset-strip").evaluate((element) => element.scrollLeft)).toBeGreaterThan(150);
    await expect(preset(page, "Gallery")).toBeChecked();
    // While a row still glides after a swipe, a tap only stops it, in every page.
    await page.locator("#preset-strip").evaluate(async (row) => {
      for (let [last, stillSince] = [row.scrollLeft, performance.now()]; performance.now() - stillSince < 300;) {
        await new Promise(requestAnimationFrame);
        if (row.scrollLeft !== last) [last, stillSince] = [row.scrollLeft, performance.now()];
      }
    });
    await preset(page, "Darkroom").tap();
    await expect(page.locator("#layout-summary")).toHaveText("Columns");
    await expect(preset(page, "Darkroom")).toBeChecked();
  });

  test("a second finger puts a carried photo back", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
    await importFinished(page, "4 photos");
    const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...points: Point[]) =>
      session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((point, id) => ({ ...point, id })) });
    await touch("touchStart", first);
    await page.waitForTimeout(450);
    await touch("touchMove", second);
    await expect(page.locator("#swap-target-ring")).toBeVisible();
    await touch("touchStart", second, { x: second.x, y: second.y + 80 });
    await expect(page.locator("#swap-target-ring")).toBeHidden();
    await touch("touchEnd");
    await page.keyboard.press("0");
    await expectPhotoColors(page, colors.slice(0, 4));
  });
});

test("letting go swaps with the photo under the pointer, also when others arrived during the drag", async ({ page }) => {
  const files = await solidPhotos(page, Array(12).fill([200, 200]));
  await choose(page, files.slice(0, 4));
  await importFinished(page, "4 photos");
  const [from, ...others] = (await photoMiddles(page, 4)) as [Point, ...Point[]];
  const indexAt = await placesOf(page, 12);
  // On one of the first four now, and on another photo among twelve.
  const to = others.flatMap((at, i) => [[0, 0], [-40, -40], [40, 40]].map(([dx, dy]) => ({ x: at.x + dx!, y: at.y + dy!, i: i + 1 })))
    .find((at) => indexAt(at) > 0 && indexAt(at) !== at.i)!;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  const ring = page.locator("#swap-target-ring");
  await expect(ring).toBeVisible();
  await page.locator("#choose-photos").setInputFiles(files.slice(4)); // Without the mouse, which is busy.
  await importFinished(page, "12 photos");
  const target = indexAt(to);
  await expect.poll(async () => Math.round((await ring.boundingBox())!.x + (await ring.boundingBox())!.width / 2))
    .toBe(Math.round((await photoMiddles(page, 12))[target]!.x));
  await page.mouse.up();
  await expectPhotoColors(page, colors.with(0, colors[target]!).with(target, colors[0]!));
});

for (const pointer of ["resting finger", "mouse that moved a little", "mouse that moves a little again"] as const) {
  test(`a photo held by a ${pointer} swaps with none when others arrive under it`, async ({ page }) => {
    const files = await solidPhotos(page, Array(12).fill([200, 200]));
    await choose(page, files.slice(0, 4));
    await importFinished(page, "4 photos");
    const { x, y } = (await photoMiddles(page, 4))[3]!;
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchEnd", ...points: Point[]) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    if (pointer === "resting finger") await touch("touchStart", { x, y });
    else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 8, y);
    }
    await expect(page.locator("#carried-photo")).toBeVisible();
    await page.locator("#choose-photos").setInputFiles(files.slice(4));
    await importFinished(page, "12 photos");
    if (pointer === "mouse that moves a little again") for (let i = 1; i <= 4; i++) await page.mouse.move(x + 8 + i, y); // Slowly, as a hand that shakes.
    await nextFrame(page);
    await expect(page.locator("#swap-target-ring")).toBeHidden();
    if (pointer === "resting finger") await touch("touchEnd");
    else await page.mouse.up();
    await expect(page.locator("#carried-photo")).toBeHidden();
    await expect(page.locator("#status")).not.toHaveText("Swapped");
    await expectPhotoColors(page, colors.slice(0, 12));
  });
}

test("a carried photo is over the next one as soon as the pointer is", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
  expect(second.y).toBe(first.y);
  const between = (first.x + second.x) / 2;
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(between - 3, first.y, { steps: 4 });
  await nextFrame(page);
  await expect(page.locator("#swap-target-ring")).toBeHidden();
  await page.mouse.move(between + 3, first.y);
  await expect(page.locator("#swap-target-ring")).toBeVisible();
  await page.mouse.up();
  await expectPhotoColors(page, [colors[1]!, colors[0]!, colors[2]!, colors[3]!]);
});

test("a held photo can still be carried to another one after others arrived under it", async ({ page }) => {
  const files = await solidPhotos(page, Array(12).fill([200, 200]));
  await choose(page, files.slice(0, 4));
  await importFinished(page, "4 photos");
  const { x, y } = (await photoMiddles(page, 4))[3]!;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 8, y);
  await expect(page.locator("#carried-photo")).toBeVisible();
  await page.locator("#choose-photos").setInputFiles(files.slice(4));
  await importFinished(page, "12 photos");
  const to = (await photoMiddles(page, 12))[0]!;
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await expect(page.locator("#swap-target-ring")).toBeVisible();
  await page.mouse.up();
  await expectPhotoColors(page, colors.with(0, colors[3]!).with(3, colors[0]!));
});

test("a photo carried onto a locked one swaps with the one that others move there", async ({ page }) => {
  const files = await solidPhotos(page, Array(12).fill([200, 200]));
  await choose(page, files.slice(0, 4));
  await importFinished(page, "4 photos");
  const [from, ...others] = (await photoMiddles(page, 4)) as [Point, ...Point[]];
  const indexAt = await placesOf(page, 12);
  // On one of the first four now, and on a free photo among twelve.
  const locked = others.flatMap((at, i) => [[0, 0], [-40, -40], [40, 40]].map(([dx, dy]) => ({ x: at.x + dx!, y: at.y + dy!, i: i + 1 })))
    .find((at) => indexAt(at) > 0 && indexAt(at) !== at.i)!;
  const target = indexAt(locked);
  await page.mouse.click(locked.x, locked.y);
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(locked.x, locked.y, { steps: 4 });
  await expect(page.locator("#carried-photo")).toBeVisible();
  const ring = page.locator("#swap-target-ring");
  await expect(ring).toBeHidden();
  await page.locator("#choose-photos").setInputFiles(files.slice(4));
  await importFinished(page, "12 photos");
  await expect(ring).toBeVisible();
  await page.mouse.up();
  await expectPhotoColors(page, colors.with(0, colors[target]!).with(target, colors[0]!));
});

test("a photo that is only held swaps with none, also after an earlier one was carried off its place", async ({ page }) => {
  const files = await solidPhotos(page, Array(12).fill([200, 200]));
  await choose(page, files.slice(0, 4));
  await importFinished(page, "4 photos");
  const [first, second, , { x, y }] = (await photoMiddles(page, 4)) as [Point, Point, Point, Point];
  await drag(page, first, second);
  await expect(page.locator("#status")).toHaveText("Swapped");
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await expect(page.locator("#carried-photo")).toBeVisible();
  await page.locator("#choose-photos").setInputFiles(files.slice(4));
  await importFinished(page, "12 photos");
  await nextFrame(page);
  await expect(page.locator("#swap-target-ring")).toBeHidden();
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator("#carried-photo")).toBeHidden();
  await expectPhotoColors(page, colors.with(0, colors[1]!).with(1, colors[0]!));
});

test("with many photos, the corners slider stays where it is put and shows what is drawn", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(60).fill([60, 60])));
  await importFinished(page, "60 photos");
  const { slider, number } = await adjusting(page, "Corners");
  await slider.focus();
  for (let i = 1; i <= 5; i++) {
    await page.keyboard.press("ArrowRight");
    await expect(number).toHaveValue(`${i}`);
    await expect(page.locator("#adjust-summary")).toContainText(`Corners ${i}`);
  }
});

test("undoing an import cancels it", async ({ page }) => {
  const [photo] = await generatePhotos(page, [{ name: "big.jpg", width: 3000, height: 2000, color: colors[0]! }]);
  await choose(page, Array.from({ length: 150 }, (_, i) => ({ ...photo!, name: `${i}.jpg` })));
  const progress = page.getByText(/^\d+ of\s150$/);
  await expect(progress).toBeVisible();
  await page.locator("#undo").click();
  await expect(page.getByRole("heading", { name: "Make a collage from your photos" })).toBeVisible();
  await expect(page.locator("#import-progress")).toBeHidden();

  // Redo brings it back, and it carries on by itself.
  await page.locator("#redo").click();
  await expect(page.locator("#photo-count")).toHaveText("150 photos");
  await expect(page.locator("#import-count")).toHaveText(/^\d+ of\s\d+$/); // Fewer than 150: the first ones were done.
  await page.locator("#undo").click();

  await choose(page, await generatePhotos(page, [{ name: "after.jpg", width: 300, height: 300, color: colors[2]! }]));
  await importFinished(page, "1 photo");
  await page.waitForTimeout(500); // Long enough for a photo that was being decoded to finish.
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expectPhotoColors(page, [colors[2]!]);
});

test("at most six photos are decoded at once, and every picture is closed", async ({ page }) => {
  await watchPictures(page, { processorCores: 16 });
  await choose(page, await solidPhotos(page, colors.map(() => [120, 80])));
  await expect.poll(() => pictures(page).then(({ decoding }) => decoding)).toBe(6);
  await page.waitForTimeout(300); // Long enough for one more to start.
  expect((await pictures(page)).decoding).toBe(6);

  await page.evaluate(() => window.letFilesDecode());
  await importFinished(page, "12 photos");
  // Each photo is opened as an original and as a thumbnail.
  await expect.poll(() => pictures(page)).toMatchObject({ decoding: 0, opened: 24, closed: 24 });
});

test("undoing imports closes the pictures waiting to be drawn, and photos that undo can no longer reach free their space", async ({ page }) => {
  await watchPictures(page);
  const photos = await solidPhotos(page, colors.map(() => [120, 80]));
  await page.evaluate(() => window.letFilesDecode());
  await choose(page, photos.slice(0, 3));
  await importFinished(page, "3 photos");
  expect((await page.evaluate(() => window.rendererStats())).thumbnailCount).toBe(3);

  // Four decoded and waiting for the next frame.
  await page.evaluate(() => window.holdFrames());
  await choose(page, photos.slice(0, 4));
  await expect.poll(() => pictures(page).then(({ received }) => received)).toBe(7);
  for (let i = 0; i < 2; i++) await page.locator("#undo").click();
  await page.evaluate(() => window.drawHeldFrames());
  await expect.poll(() => pictures(page)).toMatchObject({ opened: 14, closed: 14 });
  expect((await page.evaluate(() => window.rendererStats())).thumbnailCount).toBe(3); // For redo.

  // On with another photo: nothing leads to the earlier ones any more.
  await choose(page, photos.slice(0, 1));
  await importFinished(page, "1 photo");
  await expect.poll(async () => (await page.evaluate(() => window.rendererStats())).thumbnailCount).toBe(1);
});

test("undoing an import closes the pictures that are on their way", async ({ page }) => {
  await watchPictures(page, { processorCores: 7 });
  await choose(page, await solidPhotos(page, colors.map(() => [120, 80])));
  await expect.poll(() => pictures(page).then(({ decoding }) => decoding)).toBe(6);
  await page.locator("#undo").click();
  await page.evaluate(() => window.letFilesDecode());
  await expect.poll(() => pictures(page)).toMatchObject({ decoding: 0, received: 6, opened: 12, closed: 12 });
  expect((await page.evaluate(() => window.rendererStats())).thumbnailCount).toBe(0);
});

test("one frame copies only a few thumbnails, however many are waiting", async ({ page }) => {
  await watchPictures(page, { copyTakesMs: 3 });
  await page.evaluate(() => {
    window.letFilesDecode();
    window.holdFrames();
  });
  await choose(page, await solidPhotos(page, colors.map(() => [120, 80])));
  await expect.poll(() => pictures(page).then(({ received }) => received)).toBe(12);
  await page.evaluate(() => window.drawHeldFrames());
  await importFinished(page, "12 photos");
  const { copiedInFrames } = await pictures(page);
  expect(copiedInFrames.reduce((sum, count) => sum + count, 0)).toBe(12);
  // The budget is 4 ms, so a second copy may start but never a third.
  expect(Math.max(...copiedInFrames)).toBeLessThanOrEqual(2);
});

test("a photo that crashes its worker is listed, and the rest still import", async ({ page }) => {
  await watchPictures(page, { processorCores: 2 }); // One worker, so a crash that isn't noticed stops everything.
  await page.evaluate(() => window.letFilesDecode());
  const files = await solidPhotos(page, [[200, 200], [200, 200], [200, 200]]);
  files.splice(1, 0, { ...files[0]!, name: "crash.jpg" });
  await choose(page, files);
  await importFinished(page, "3 photos");
  await expect(page.locator("#skipped li")).toHaveText(["crash.jpg"]);
  await expectPhotoColors(page, colors.slice(0, 3));
  pageErrors = pageErrors.filter(({ message }) => message !== "Crashed on purpose"); // WebKit tells errors of workers too.
});

test("originals decoded for sharper copies are closed, and so are the copies", async ({ page }) => {
  await watchPictures(page);
  await page.evaluate(() => window.letFilesDecode());
  await choose(page, await solidPhotos(page, [[1200, 1200]]));
  await importFinished(page, "1 photo");
  await expect.poll(() => sharperCopyCount(page)).toBe(1);
  // The original twice, the thumbnail and the copy.
  await expect.poll(() => pictures(page)).toMatchObject({ decoding: 0, opened: 4, closed: 4, openBackgrounds: 0 });
});

test("photos added during an import go after the earlier ones", async ({ page }) => {
  const sizes = colors.map((_, i) => (i < 6 ? [4000, 3000] : [200, 200]));
  const files = await solidPhotos(page, sizes);
  await choose(page, files.slice(0, 6));
  await choose(page, files.slice(6));
  await importFinished(page, "12 photos");
  await expectPhotoColors(page, colors, {}, sizes);
});

test("a dropped folder is read in name order", async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const files = await solidPhotos(page, Array(3).fill([200, 200]));
    await mkdir(join(folder, "trip", "10-end"), { recursive: true });
    await writeFile(join(folder, "trip", ".DS_Store"), "x");
    await writeFile(join(folder, "trip", "2.jpg"), files[0]!.buffer);
    await writeFile(join(folder, "trip", "9.jpg"), files[1]!.buffer);
    await writeFile(join(folder, "trip", "10-end", "1.jpg"), files[2]!.buffer);
    await drop(page, [join(folder, "trip")]);
    await importFinished(page, "3 photos");
    await expectPhotoColors(page, colors.slice(0, 3));
    await expect(page.locator("#skipped")).toBeHidden();
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a drop counts also when something else has just come under the mouse", async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const [photo] = await solidPhotos(page, [[200, 200]]);
    const path = join(folder, "photo.jpg");
    await writeFile(path, photo!.buffer);
    const session = await page.context().newCDPSession(page);
    const send = (type: "dragEnter" | "dragOver" | "drop", y: number) => session.send("Input.dispatchDragEvent", { type, x: 700, y, data: { items: [], files: [path], dragOperationsMask: 1 } });
    await page.evaluate(() => Object.assign(document.body.appendChild(document.createElement("div")), { id: "below" }).style.cssText = "position: fixed; inset: 400px 0 0; z-index: 9");
    await send("dragEnter", 200);
    await send("dragOver", 200);
    await expect(page.locator("[data-dragging-files]")).toBeAttached();
    await send("drop", 600);
    await expect(page.locator("#photo-count")).toHaveText("1 photo");
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a folder says at once that it is being read, and later that it is empty or can't be read", async ({ page }) => {
  const dropFolder = () => page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(["folder"], "trip"));
    DataTransferItem.prototype.webkitGetAsEntry = () => ({
      isDirectory: true, isFile: false, name: "trip",
      createReader: () => ({ readEntries(onRead: (entries: []) => void, onError: () => void) {
        addEventListener("read", () => onRead([]), { once: true });
        addEventListener("fail", onError, { once: true });
      } }),
    }) as unknown as FileSystemEntry;
    document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  });
  const [note, status] = [page.locator("#folder-note"), page.locator("#status")];
  for (const end of ["read", "fail"]) {
    await dropFolder();
    for (const place of [note, status]) await expect(place).toHaveText("Reading the folder…");
    await expect(note).toBeVisible();
    await page.evaluate((end) => dispatchEvent(new Event(end)), end);
    await expect(note).toBeHidden();
    if (end === "read") for (const place of [page.locator("#skipped-summary"), status]) await expect(place).toHaveText("There are no photos in the folder.");
  }
  await expect(note).toBeHidden();
  await expect(page.locator("#skipped-summary")).toHaveText("1 folder couldn’t be read: trip");
});

test("a folder without photos, and one that can't be read, are still told when an import ends after them", async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    await writeFile(join(folder, "a.txt"), "words");
    await watchPictures(page); // Nothing is opened until then.
    const summary = page.locator("#skipped-summary");
    await choose(page, [...await solidPhotos(page, Array(2).fill([200, 200])), { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("words") }]);
    await page.locator("#choose-folder").setInputFiles(folder);
    await expect(summary).toHaveText("There are no photos in the folder, only 1 other file. 1 file isn’t a photo.");
    await page.evaluate(() => window.letFilesDecode());
    await importFinished(page, "2 photos");
    await expect(summary).toHaveText("There are no photos in the folder, only 1 other file. 1 file isn’t a photo.");
    await expect(page.locator("#skipped-list li")).toHaveText(["notes.txt"]);

    // A folder inside of another one can be locked.
    const [photo] = await solidPhotos(page, [[200, 200]]);
    await page.evaluate((bytes) => {
      const file = new File([Uint8Array.from(bytes)], "new.jpg", { type: "image/jpeg" });
      const reads = (read: (onRead: (entries: unknown[]) => void, onError: () => void) => void) => ({ createReader: () => ({ readEntries: read }) });
      const inside = [{ isFile: true, name: "new.jpg", file: (onFile: (file: File) => void) => onFile(file) }, { isFile: true, name: "broken.jpg", file: (onFile: (file: File) => void) => onFile(new File(["words"], "broken.jpg", { type: "image/jpeg" })) }, { isDirectory: true, name: "locked", ...reads((_, onError) => onError()) }];
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["folder"], "trip"));
      DataTransferItem.prototype.webkitGetAsEntry = () => ({ isDirectory: true, isFile: false, name: "trip", ...reads((onRead) => onRead(inside.splice(0))) }) as unknown as FileSystemEntry;
      document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    }, [...photo!.buffer]);
    await importFinished(page, "3 photos");
    await expect(summary).toHaveText("1 photo couldn’t be opened, and 1 folder couldn’t be read");
    await page.locator("#skipped-list summary").click();
    for (const [kind, name] of [["Couldn’t be opened", "broken.jpg"], ["Folders that couldn’t be read", "locked"]] as const) await expect(page.locator("#skipped").getByRole("list", { name: kind })).toHaveText(name);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("other files in a folder are left out, and nowhere are they called photos", async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const [photo] = await solidPhotos(page, [[200, 200]]);
    for (const name of ["a.txt", "b.md", "Thumbs.db", "clip.mov", "IMG_1.AAE"]) await writeFile(join(folder, name), "words");
    const [summary, list] = [page.locator("#skipped-summary"), page.locator("#skipped-list")];
    // The message can't be seen behind the dialog, so it is still there after it.
    await choose(page, [photo!]);
    await importFinished(page, "1 photo");
    await page.locator("#export").click();
    await page.locator("#choose-folder").setInputFiles(folder);
    await expect(summary).toHaveText("There are no photos in the folder, only 5 other files.");
    await expect(list).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(summary).toBeVisible();

    await writeFile(join(folder, "photo.jpg"), photo!.buffer);
    await page.locator("#choose-folder").setInputFiles(folder);
    await importFinished(page, "2 photos");
    await expect(page.locator("#skipped")).toBeHidden();

    await writeFile(join(folder, "scan"), "no photo");
    await page.locator("#choose-folder").setInputFiles(folder);
    await expect(summary).toHaveText("1 photo couldn’t be opened: scan");

    await page.locator("#choose-photos").setInputFiles([join(folder, "a.txt")]);
    await expect(summary).toHaveText("1 file isn’t a photo: a.txt");
    await page.locator("#choose-photos").setInputFiles(["a.txt", "b.md", "photo.jpg"].map((name) => join(folder, name)));
    await expect(summary).toHaveText("2 files aren’t photos");
    await expect(list.locator("li")).toHaveText(["a.txt", "b.md"]);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("choosing a folder skips hidden files and folders, and reads the rest in name order", async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const [first, second, hidden] = await solidPhotos(page, Array(3).fill([200, 200]));
    await mkdir(join(folder, "trip", ".thumbnails", "small"), { recursive: true });
    await writeFile(join(folder, "trip", ".DS_Store"), "x");
    await writeFile(join(folder, "trip", ".thumbnails", "2.jpg"), hidden!.buffer);
    await writeFile(join(folder, "trip", ".thumbnails", "small", "2.jpg"), hidden!.buffer);
    await writeFile(join(folder, "trip", "2.jpg"), first!.buffer);
    await writeFile(join(folder, "trip", "10.jpg"), second!.buffer);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Choose a folder" }).click();
    await (await chooser).setFiles(join(folder, "trip"));
    await importFinished(page, "2 photos");
    await expectPhotoColors(page, colors.slice(0, 2));
    await expect(page.locator("#skipped")).toBeHidden();
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a hidden folder the person picks themselves is read, without the hidden ones inside it", async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const [photo, hidden] = await solidPhotos(page, Array(2).fill([200, 200]));
    const picked = join(folder, ".wallpapers");
    await mkdir(join(picked, ".thumbnails"), { recursive: true });
    await writeFile(join(picked, ".thumbnails", "1.jpg"), hidden!.buffer);
    await writeFile(join(picked, "2.jpg"), photo!.buffer);
    await writeFile(join(folder, ".DS_Store"), "x");

    await page.locator("#choose-folder").setInputFiles(picked);
    await importFinished(page, "1 photo");
    await previewsDrawn(page); // Until then, a screenshot can take seconds on a slow machine.
    await expectPhotoColors(page, colors.slice(0, 1));

    await removeAllPhotos(page);
    await drop(page, [picked, join(folder, ".DS_Store")]);
    await importFinished(page, "1 photo");
    await previewsDrawn(page);
    await expectPhotoColors(page, colors.slice(0, 1));
    await expect(page.locator("#skipped")).toBeHidden();
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a big drop keeps photos and folders in order and doesn't ask about every photo", async ({ page }) => {
  await watchPictures(page);
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const files = await solidPhotos(page, colors.map(() => [60, 60]));
    await mkdir(join(folder, "trip"));
    await writeFile(join(folder, "trip", "a.jpg"), files[1]!.buffer);
    await writeFile(join(folder, "broken.jpg"), "no");
    await writeFile(join(folder, ".hidden.jpg"), files[0]!.buffer);
    const paths = await Promise.all(Array.from({ length: 118 }, async (_, i) => {
      const path = join(folder, `${i}.jpg`);
      await writeFile(path, files[(i === 0 ? 0 : i + 1) % colors.length]!.buffer);
      return path;
    }));
    paths.splice(1, 0, join(folder, "trip"), join(folder, "broken.jpg"), join(folder, ".hidden.jpg"));
    await page.evaluate(() => {
      const ask = DataTransferItem.prototype.webkitGetAsEntry;
      DataTransferItem.prototype.webkitGetAsEntry = function () {
        performance.mark("asked");
        return ask.call(this);
      };
    });
    await drop(page, paths);
    await expect(page.locator("#photo-count")).toHaveText("120 photos"); // Nobody knows yet that one won't open.
    await page.evaluate(() => window.letFilesDecode());
    await importFinished(page, "119 photos");
    await expect(page.locator("#skipped li")).toHaveText(["broken.jpg"]);
    await page.getByRole("button", { name: "Dismiss" }).click(); // The message covers a photo.
    await expectPhotoColors(page, Array.from({ length: 119 }, (_, i) => colors[i % colors.length]!));
    expect(await page.evaluate(() => performance.getEntriesByName("asked").length)).toBe(1);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("pasting adds photos", async ({ page }) => {
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(100, 100);
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#d02020";
    context.fillRect(0, 0, 100, 100);
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([await canvas.convertToBlob()], "pasted.png", { type: "image/png" }));
    // Firefox leaves the files out of one that a page makes.
    document.body.dispatchEvent(Object.defineProperty(new ClipboardEvent("paste", { bubbles: true, cancelable: true }), "clipboardData", { value: clipboardData }));
  });
  await importFinished(page, "1 photo");
  await expectPhotoColors(page, [colors[0]!]);
});

test("settings change the picture without decoding again", async ({ page }) => {
  await page.evaluate(() => performance.clearResourceTimings());
  await choose(page, await solidPhotos(page, Array(4).fill([400, 400])));
  await importFinished(page, "4 photos");
  await page.evaluate(() => performance.clearMarks());

  await page.getByRole("radio", { name: "Grid" }).click();
  const columns = page.getByRole("slider", { name: "Columns" });
  await columns.press("ArrowRight");
  await expectPhotoColors(page, colors.slice(0, 4), { layout: { kind: "grid", columns: 1 } });
  await columns.press("Home");
  await (await adjusting(page, "Padding")).slider.press("End");
  await openSection(page, "Size");
  await page.getByRole("radio", { name: "Wide 16:9" }).click();
  await openSection(page, "Background");
  await page.getByRole("option", { name: "Brick" }).click();
  await expect(page.locator("#background-summary")).toHaveText("Brick");
  const wide = { layout: { kind: "grid", columns: "auto" }, size: "Wide 16:9", margin: 140 } as const;
  await expectPhotoColors(page, colors.slice(0, 4), wide);
  const corner = await wholeCanvas(page, wide);
  await expectColors(page, [[{ x: corner.x + 10, y: corner.y + 10 }, "#b9472f"]]);

  const [first, second] = (await photoMiddles(page, 4, wide)) as [Point, Point];
  const between = { x: (first.x + second.x) / 2, y: first.y };
  await expectColors(page, [[between, "#b9472f"]]);
  await openSection(page, "Layout");
  await (await adjusting(page, "Gap")).slider.press("Home");
  await expect(expectColors(page, [[between, "#b9472f"]])).rejects.toThrow();
  await page.keyboard.press("Control+z");

  await (await adjusting(page, "Corners")).slider.press("End");
  await expect(page.locator("#adjust-summary")).toContainText("Corners 80");
  const middle = (await photoMiddles(page, 4, wide))[0]!;
  const placements = placePhotos(Array.from({ length: 4 }, (_, i) => ({ id: `${i}`, width: 1, height: 1 })), collageFrom({ ...startingChoices, ...wide }, 4));
  await expectColors(page, [[{ x: corner.x + placements[0]! * corner.scale + 4, y: corner.y + placements[1]! * corner.scale + 4 }, "#b9472f"], [middle, colors[0]!]]);
  expect(await page.evaluate(() => performance.getEntriesByName("import-started").length)).toBe(0);
});

test("one settings section is open at a time", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await openSection(page, "Size");
  await expect(page.locator("aside > details[open]")).toHaveCount(1);
  await expect(page.getByRole("slider", { name: "Rows" })).toBeHidden();
  await openSection(page, "Adjust");
  await expect(page.locator("aside > details[open]")).toHaveCount(1);
  await expect(page.getByRole("slider", { name: "Gap" })).toBeVisible();
});

test("the rows and columns sliders show the number drawn", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(11).fill([200, 200])));
  await importFinished(page, "11 photos");
  await expect(page.locator("#count ui-slider-value")).toHaveText(/^Auto \(\d\)$/);
  await page.getByRole("radio", { name: "Grid" }).click();
  const columns = page.getByRole("slider", { name: "Columns" });
  await columns.press("End");
  await expect(page.locator("#count ui-slider-value")).toHaveText("5");
  await expectPhotoColors(page, colors.slice(0, 11), { layout: { kind: "grid", columns: 5 } });
  await page.getByRole("radio", { name: "Patchwork", exact: true }).click();
  await expect(columns).toBeHidden();
});

test("one photo has no rows to choose", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await expect(page.getByRole("slider", { name: "Rows" })).toBeDisabled();
});

test("a slider drag is one undo step, and Escape takes it back", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const undo = page.getByRole("button", { name: "Undo" });
  const redo = page.getByRole("button", { name: "Redo" });
  const gap = (await adjusting(page, "Gap")).number;
  const { x, y, width, height } = (await (await adjusting(page, "Gap")).track.boundingBox())!;
  const at = (part: number): Point => ({ x: x + width * part, y: y + height / 2 });

  await drag(page, at(0.3), at(0.8));
  await expect(gap).toHaveValue(/^4\d$/);
  const dragged = await gap.inputValue();
  await expect(undo).toHaveAttribute("title", "Undo: Gap");
  await undo.click();
  await expect(gap).toHaveValue("14");
  await expect(undo).toHaveAttribute("title", "Undo: Add 4 photos");
  await redo.click();
  await expect(gap).toHaveValue(dragged!);
  await page.keyboard.press("Control+z");
  await expect(gap).toHaveValue("14");
  await page.keyboard.press("Control+Shift+z");
  await expect(gap).toHaveValue(dragged!);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+y");
  await expect(gap).toHaveValue(dragged!);

  await page.mouse.move(at(0.8).x, at(0.8).y);
  await page.mouse.down();
  await page.mouse.move(at(0.2).x, at(0.2).y, { steps: 5 });
  await expect(gap).toHaveValue(/^(8|9|10)$/);
  await page.keyboard.press("Escape");
  await expect(gap).toHaveValue(dragged!);
  await page.mouse.move(at(0.5).x, at(0.5).y, { steps: 5 });
  await expect(gap).toHaveValue(dragged!);
  await page.mouse.up();
  await expect(gap).toHaveValue(dragged!);
  await undo.click();
  await expect(gap).toHaveValue("14");
});

test("photos that arrive during a slider drag don't split it", async ({ page }) => {
  await choose(page, await solidPhotos(page, colors.map(() => [4000, 3000])));
  const { x, y, width, height } = (await (await adjusting(page, "Gap")).track.boundingBox())!;
  await page.mouse.move(x + width * 0.3, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.5, y + height / 2, { steps: 3 });
  await importFinished(page, "12 photos");
  await page.mouse.move(x + width * 0.8, y + height / 2, { steps: 3 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect((await adjusting(page, "Gap")).number).toHaveValue("14");
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Add 12 photos");
});

test("photos swap by dragging, with the toolbar and with the keyboard, unless one is locked", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [red, green, blue, yellow] = colors as [string, string, string, string];
  const [first, second, third] = (await photoMiddles(page, 4)) as [Point, Point, Point];

  // From just beside the photo, where a press still counts.
  const { x, y, scale } = await wholeCanvas(page);
  const edge = { x: x + (startingChoices.margin * 2400 * scale) / 1000 - 1, y: y + (startingChoices.margin * 2400 * scale) / 1000 + 20 };
  await drag(page, edge, third);
  await expectPhotoColors(page, [blue, green, red, yellow]);
  await expect(page.locator("#status")).toHaveText("Swapped");

  await page.mouse.click(first.x, first.y);
  await page.getByRole("button", { name: "Swap" }).click();
  await expect(page.getByRole("button", { name: "Now pick another" })).toBeVisible();
  await page.mouse.click(second.x, second.y);
  await expectPhotoColors(page, [green, blue, red, yellow]);
  await page.keyboard.press("Escape");

  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#status")).toHaveText("Photo 1 of 4: photo 1.jpg");
  await page.getByRole("button", { name: "Swap" }).press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expectPhotoColors(page, [blue, green, red, yellow]);

  await page.getByRole("button", { name: "Lock place" }).click();
  await expect(page.getByRole("button", { name: "Swap" })).toBeDisabled();
  await page.getByRole("button", { name: "Done" }).click();
  await drag(page, first, second);
  const note = page.locator("#photo-note");
  await expect(note).toBeVisible();
  await expect(note).toBeHidden(); // It covers the middle of the photo.
  await expectPhotoColors(page, [blue, green, red, yellow]);
  await page.keyboard.press("0");
  // The lock and the three swaps. The refused swap left no step.
  for (let i = 0; i < 4; i++) await page.keyboard.press("Control+z");
  await expectPhotoColors(page, [red, green, blue, yellow]);
});

test("Photo booth and Film strip join photos into strips, and stay so with another number of strips and after a reload", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(7).fill([400, 400])));
  await importFinished(page, "7 photos");
  const count = page.locator("#count ui-slider-value");
  const strips = page.getByRole("slider", { name: "Strips" });
  for (const name of ["Photo booth", "Film strip"]) {
    await page.locator("#preset-strip").getByRole("radio", { name, exact: true }).click();
    await expect(count).toHaveText(/^Auto \(\d\)$/);
    await strips.press("ArrowRight");
    await strips.press("ArrowRight");
    await expect(count).toHaveText("2");
    await strips.press("ArrowRight");
    await expect(count).toHaveText("3");
    await expect(page.getByRole("slider", { name: "Columns" })).toBeHidden();
  }
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("7 photos");
  await expect(count).toHaveText("3");
});

test("two presses count as two, also when the collage is drawn again only after the second one", async ({ page }) => {
  await page.evaluate(() => {
    const { requestAnimationFrame } = window;
    window.requestAnimationFrame = (draw) => requestAnimationFrame((time) => {
      if (!document.documentElement.dataset.waits) return draw(time);
      addEventListener("goon", () => draw(performance.now()), { once: true });
    });
  });
  await choose(page, await solidPhotos(page, Array(7).fill([400, 400])));
  await importFinished(page, "7 photos");
  const count = page.locator("#count ui-slider-value");
  for (const [preset, name] of [["Photo booth", "Strips"], ["Classic", "Columns"]] as const) {
    await page.locator("#preset-strip").getByRole("radio", { name: preset, exact: true }).click();
    await expect(count).toHaveText(/^Auto \(\d\)$/);
    const slider = page.getByRole("slider", { name });
    await slider.focus();
    await page.evaluate(() => (document.documentElement.dataset.waits = "true"));
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveValue("1");
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveValue("2");
    await page.evaluate(() => {
      delete document.documentElement.dataset.waits;
      dispatchEvent(new Event("goon"));
    });
    await expect(count).toHaveText("2");
    await expect(slider).toHaveValue("2");
  }
});

test("in Columns, exactly the two swapped photos trade places, and stay so", async ({ page }) => {
  // Trading 6 and 7 in the order alone would fill the columns in the same way again.
  const sizes = [[400, 300], [300, 400], [450, 300], [300, 450], [300, 300], [400, 300], [300, 400], [480, 270], [270, 480]];
  const inColumns = { layout: { kind: "masonry", columns: "auto" } } as const;
  await choose(page, await solidPhotos(page, sizes));
  await importFinished(page, "9 photos");
  await page.getByRole("radio", { name: "Columns" }).click();
  await expectPhotoColors(page, colors.slice(0, 9), inColumns, sizes);

  const middles = await photoMiddles(page, 9, inColumns, sizes);
  await drag(page, middles[6]!, middles[7]!);
  await expect(page.locator("#status")).toHaveText("Swapped");
  await page.keyboard.press("Escape");
  const swapped = colors.slice(0, 9).with(6, colors[7]!).with(7, colors[6]!);
  await expectPhotoColors(page, swapped, inColumns, sizes);

  await page.getByRole("radio", { name: "Patchwork", exact: true }).click();
  await page.getByRole("radio", { name: "Columns" }).click();
  await expectPhotoColors(page, swapped, inColumns, sizes);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  await expectPhotoColors(page, colors.slice(0, 9), inColumns, sizes);
});

test("two photos swapped before their shapes are known have traded places once they are", async ({ page }) => {
  const sizes = [[400, 300], [300, 400], [450, 300], [300, 450], [300, 300], [400, 300], [300, 400], [480, 270], [270, 480]];
  const inColumns = { layout: { kind: "masonry", columns: "auto" } } as const;
  let letShapesBeRead = () => {};
  const held = new Promise<void>((resolve) => (letShapesBeRead = resolve));
  await watchPictures(page);
  await page.route(/shape-worker/, async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await choose(page, await solidPhotos(page, sizes));
  await page.getByRole("radio", { name: "Columns" }).click();
  await nextFrame(page);
  const middles = await photoMiddles(page, 9, inColumns); // All count as square.
  await drag(page, middles[6]!, middles[7]!);
  await expect(page.locator("#status")).toHaveText("Swapped");
  await page.keyboard.press("Escape");

  letShapesBeRead();
  await page.evaluate(() => window.letFilesDecode());
  await importFinished(page, "9 photos");
  await expectPhotoColors(page, colors.slice(0, 9).with(6, colors[7]!).with(7, colors[6]!), inColumns, sizes);
});

test("a swapped photo gets a place in its own shape when the other one is removed, and undo brings the swap back", async ({ page }) => {
  const sizes = [[300, 400], [450, 300], [300, 400], [300, 400], [300, 450]];
  await choose(page, await solidPhotos(page, sizes));
  await importFinished(page, "5 photos");
  const [first, second] = (await photoMiddles(page, 5, {}, sizes)) as [Point, Point];
  await drag(page, first, second);
  await expect(page.locator("#status")).toHaveText("Swapped");
  await page.keyboard.press("Escape");
  const afterSwap = [colors[1]!, colors[0]!, ...colors.slice(2, 5)];
  await expectPhotoColors(page, afterSwap, {}, sizes);

  await page.mouse.click(first.x, first.y);
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  await expectPhotoColors(page, [colors[0]!, ...colors.slice(2, 5)], {}, sizes.toSpliced(1, 1));

  await page.keyboard.press("Control+z");
  await expect(page.locator("#photo-count")).toHaveText("5 photos");
  await expectPhotoColors(page, afterSwap, {}, sizes);
});

test("Escape puts a carried photo back", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(second.x, second.y, { steps: 4 });
  await expect(page.locator("#swap-target-ring")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator("#swap-target-ring")).toBeHidden();
  await expectPhotoColors(page, colors.slice(0, 4));
});

test("a removed photo comes back with undo", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [, second] = (await photoMiddles(page, 4)) as [Point, Point];
  await page.mouse.click(second.x, second.y);
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expectPhotoColors(page, [colors[0]!, colors[2]!, colors[3]!]);
  await page.keyboard.press("Control+z");
  await expectPhotoColors(page, colors.slice(0, 4));
});

test("an import in which nothing opens leaves an open slider drag and later steps alone", async ({ page }) => {
  await watchPictures(page);
  await page.evaluate(() => window.letFilesDecode());
  await choose(page, await solidPhotos(page, Array(4).fill([100, 100]))); // Too small to get sharper copies, which would be received too.
  await importFinished(page, "4 photos");
  const undo = page.getByRole("button", { name: "Undo" });
  const gap = (await adjusting(page, "Gap")).number;
  const broken = (name: string) => ({ name, mimeType: "image/jpeg", buffer: Buffer.from("no") });

  await page.evaluate(() => window.holdFrames());
  await choose(page, [broken("a.jpg"), broken("b.jpg")]);
  await page.getByRole("radio", { name: "Grid" }).click();
  const { x, y, width, height } = (await (await adjusting(page, "Gap")).track.boundingBox())!;
  await page.mouse.move(x + width * 0.3, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.6, y + height / 2, { steps: 3 });
  // Sharper copies of the first four can arrive meanwhile.
  await expect.poll(() => pictures(page).then(({ refused }) => refused)).toBe(2);
  await page.evaluate(() => window.drawHeldFrames());
  await expect(page.locator("#skipped")).toBeVisible();
  await expect(gap).toHaveValue(/^(29|30|31)$/);
  await page.mouse.up();
  await expect(gap).toHaveValue(/^(29|30|31)$/);
  await expect(undo).toHaveAttribute("title", "Undo: Gap");
  await undo.click();
  await expect(gap).toHaveValue("14");
  await expect(undo).toHaveAttribute("title", "Undo: Grid layout");
  await undo.click();
  await expect(undo).toHaveAttribute("title", "Undo: Add 4 photos");
});

/** The first two are read at once, and the last waits for letFilesDecode(). */
const broken = ["at once 1.jpg", "at once 2.jpg", "c.jpg"].map((name) => ({ name, mimeType: "image/jpeg", buffer: Buffer.from("no") }));

test("Undo and Redo during an import of only broken files still name them all, and leave no step", async ({ page }) => {
  await watchPictures(page);
  await choose(page, broken);
  await expect(page.locator("#import-count")).toHaveText("2 of 3");
  await page.locator("#undo").click();
  await page.locator("#redo").click();
  await expect(page.locator("#import-count")).toHaveText("2 of 3");
  await page.evaluate(() => window.letFilesDecode());
  await expect(page.locator("#skipped li")).toHaveText(["at once 1.jpg", "at once 2.jpg", "c.jpg"]);
  for (const id of ["undo", "redo"]) await expect(page.locator(`#${id}`)).toBeDisabled();
});

test("Undo and Redo during an import still name the files that failed before", async ({ page }) => {
  await watchPictures(page);
  await choose(page, [...broken.slice(0, 2), ...await solidPhotos(page, [[200, 200]])]);
  await expect(page.locator("#import-count")).toHaveText("2 of 3");
  await page.locator("#undo").click();
  await page.evaluate(() => window.letFilesDecode());
  await expect.poll(() => pictures(page).then(({ received }) => received)).toBe(3);
  await page.locator("#redo").click();
  await importFinished(page, "1 photo");
  await expect(page.locator("#skipped li")).toHaveText(["at once 1.jpg", "at once 2.jpg"]);
  await previewsDrawn(page); // Until then, a screenshot can take seconds on a slow machine.
  await expectPhotoColors(page, [colors[0]!]);
});

test("zoomed in, dragging moves the view until a photo is picked", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
  await zoomInAt(page, { x: (first.x + second.x) / 2, y: first.y }, 2);
  const seam = { x: (first.x + second.x) / 2, y: first.y };
  const beside = (dx: number): [Point, string][] => [[{ x: seam.x - 60 + dx, y: seam.y }, colors[0]!], [{ x: seam.x + 60 + dx, y: seam.y }, colors[1]!]];
  await expectColors(page, beside(0));

  await drag(page, { x: seam.x - 60, y: seam.y }, { x: seam.x + 40, y: seam.y });
  await expectColors(page, beside(100));
  await expect(page.locator("#picked-ring")).toBeHidden();

  await page.mouse.click(seam.x + 40, seam.y);
  await drag(page, { x: seam.x + 40, y: seam.y }, { x: seam.x + 160, y: seam.y });
  await expect(page.locator("#status")).toHaveText("Swapped");
  await expectColors(page, [[{ x: seam.x + 40, y: seam.y }, colors[1]!], [{ x: seam.x + 160, y: seam.y }, colors[0]!]]);
});

test("Space and drag moves the view, wherever the focus is", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
  const { x } = await wholeCanvas(page);
  const besideFirst = { x: x + 10, y: first.y };
  const sliderText = await (await adjusting(page, "Gap")).number.inputValue();
  for (const focused of [page.locator("#collage"), page.getByRole("radio", { name: "Rows" }), (await adjusting(page, "Gap")).slider]) {
    await focused.focus();
    await page.keyboard.down("Space");
    await drag(page, first, { x: first.x + 100, y: first.y });
    await page.keyboard.up("Space");
    await expectColors(page, [[{ x: besideFirst.x + 100, y: first.y }, "#ffffff"], [{ x: besideFirst.x + 80, y: first.y }, "#161617"], [{ x: first.x + 100, y: first.y }, colors[0]!]]);
    await page.keyboard.press("0");
    await expectColors(page, [[besideFirst, "#ffffff"], [first, colors[0]!], [second, colors[1]!]]);
  }
  await expect((await adjusting(page, "Gap")).number).toHaveValue(sliderText!);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Add 4 photos");
});

test("a locked photo has a mark, says why it won't move, and keeps its place", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await page.getByRole("radio", { name: "Grid" }).click();
  await nextFrame(page); // A click goes by the layout that is on screen.
  const grid = { layout: { kind: "grid", columns: "auto" } } as const;
  const [first, second, third] = (await photoMiddles(page, 4, grid)) as [Point, Point, Point];
  const note = page.locator("#photo-note");
  await page.mouse.click(third.x, third.y);
  await expect(page.locator("#picked-ring")).toBeVisible(); // From the next frame on.
  const photo = (await page.locator("#picked-ring").boundingBox())!;
  const mark = { x: photo.x + photo.width - 6 - 11, y: photo.y + 6 + 14 }; // Inside the padlock.
  await expectColors(page, [[mark, colors[2]!]]);
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expectColors(page, [[mark, "#f4f3f1"], [third, colors[2]!]]);

  await drag(page, first, third);
  await expect(note).toBeVisible();
  await expect(page.locator("#status")).toHaveText("That photo is locked");
  const at = (await note.boundingBox())!;
  expect(Math.abs(at.x + at.width / 2 - third.x)).toBeLessThan(2);
  await expect(note).toBeHidden();

  await drag(page, third, first);
  await expect(note).toBeVisible();
  await expect(note).toBeHidden();
  await expectPhotoColors(page, colors.slice(0, 4), grid);

  await page.keyboard.press("Escape");
  await page.mouse.click(first.x, first.y);
  await page.keyboard.press("Delete");
  await expectPhotoColors(page, [colors[1]!, colors[3]!, colors[2]!], grid);
  await page.keyboard.press("Control+z");
  await expectPhotoColors(page, colors.slice(0, 4), grid);
  // Moves with the view.
  await moveView(page, 60, 0);
  await expectColors(page, [[{ x: mark.x + 60, y: mark.y }, "#f4f3f1"], [mark, colors[2]!]]);
});

test("Escape lets go of a photo from a slider too, and focus goes to the collage or the start screen", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  const collage = page.locator("#collage");
  const toolbar = page.locator("#photo-toolbar");
  await collage.focus();
  await page.keyboard.press("Enter");
  await expect(toolbar).toBeVisible();
  await (await adjusting(page, "Gap")).slider.press("Escape");
  await expect(toolbar).toBeHidden();

  await collage.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Lock place" }).press("Escape");
  await expect(toolbar).toBeHidden();
  await expect(collage).toBeFocused();

  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect(page.getByRole("button", { name: "Choose photos" })).toBeFocused();
});

test("the keys remove one photo after the other, also before the next picture is drawn", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  await expectPhotoColors(page, colors.slice(0, 4));
  await page.locator("#collage").evaluate((canvas) => {
    for (const key of ["Enter", "Delete", "Enter", "Delete"]) canvas.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await expectPhotoColors(page, colors.slice(2, 4));
  await page.keyboard.press("Control+z");
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
});

test("Escape on a button of a photo gives the focus to the collage before the next picture is drawn", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  // As on a busy device. The browser takes the focus from a hidden button by itself.
  await page.evaluate(() => {
    const draw = requestAnimationFrame;
    window.requestAnimationFrame = (run) => setTimeout(() => draw(run), 1000) as unknown as number;
  });
  await page.getByRole("button", { name: "Lock place" }).press("Escape");
  await page.waitForTimeout(1500);
  await expect(page.locator("#collage")).toBeFocused();
  await page.keyboard.press("Enter"); // The next key counts.
  await expect(page.locator("#photo-toolbar")).toBeVisible();
});

test("a small copy of a dragged photo travels with the pointer", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
  const carried = page.locator("#carried-photo");
  const { y } = await wholeCanvas(page);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(second.x, y - 14, { steps: 5 });
  await expect(carried).toBeVisible();
  const box = (await carried.boundingBox())!;
  expect(Math.max(box.width, box.height)).toBeCloseTo(112, 0);
  expect(Math.abs(box.x + box.width / 2 - second.x)).toBeLessThan(1); // Some browsers have whole pixels only.
  // Four fifths of the photo's red over the dark window.
  await expectColors(page, [[{ x: second.x, y: y - 14 }, "#ab1e1f"]]);
  await page.mouse.up();
  await expect(carried).toBeHidden();
  await expectPhotoColors(page, colors.slice(0, 4));
});

test("photos have their own shape in Rows before they are decoded, and stay there", async ({ page }) => {
  await watchPictures(page);
  const sizes = colors.map((_, i) => [[600, 400], [400, 600], [900, 400], [300, 300]][i % 4]!);
  const files = await generatePhotos(page, sizes.map(([width, height], i): PhotoSpec => ({
    name: `${i}.jpg`, color: colors[i]!, ...(i === 1 ? { width: height!, height: width!, orientation: 6 } : { width: width!, height: height! }),
  })));
  await choose(page, files);
  const middles = await photoMiddles(page, 12, {}, sizes);
  const ring = page.locator("#picked-ring");
  const boxes = async () => {
    const found = [];
    for (const { x, y } of middles) {
      await page.mouse.click(x, y);
      await expect(ring).toBeVisible();
      await nextFrame(page);
      found.push(await ring.boundingBox());
    }
    await page.getByRole("button", { name: "Done" }).click();
    return found;
  };
  await expect.poll(async () => {
    await page.mouse.click(middles[1]!.x, middles[1]!.y);
    await nextFrame(page);
    const box = await ring.boundingBox();
    return box && box.width / box.height;
  }).toBeLessThan(0.8);
  const before = await boxes();
  expect((await pictures(page)).opened).toBe(0);
  await page.evaluate(() => window.letFilesDecode());
  await importFinished(page, "12 photos");
  expect(await boxes()).toEqual(before);
  await expectPhotoColors(page, colors, {}, sizes);
});

test("photos that undo can't reach any more give their thumbnails back", async ({ page }) => {
  await page.goto("/?stats");
  const thumbnailCount = () => page.evaluate(() => window.rendererStats().thumbnailCount);
  const photos = await solidPhotos(page, Array(5).fill([200, 200]));
  await choose(page, photos.slice(0, 3));
  await importFinished(page, "3 photos");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#photo-count")).toBeHidden();
  expect(await thumbnailCount()).toBe(3); // Redo can bring them back.
  await choose(page, photos.slice(3));
  await importFinished(page, "2 photos");
  expect(await thumbnailCount()).toBe(2);
});

test("at most 1,000 thumbnails are kept for removed photos", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/?stats");
  const [photo] = await solidPhotos(page, [[8, 8]]);
  const files = Array.from({ length: 520 }, (_, i) => ({ ...photo!, name: `${i}.jpg` }));
  for (let round = 0; round < 2; round++) {
    await choose(page, files);
    await expect(page.locator("#status")).toContainText("Added", { timeout: 60_000 });
  }
  for (let i = 0; i < 2; i++) await page.locator("#undo").click();
  await nextFrame(page);
  expect(await page.evaluate(() => window.rendererStats().thumbnailCount)).toBe(1000);
});

test("a photo that is being decoded isn't decoded again when more are added", async ({ page }) => {
  await watchPictures(page, { processorCores: 16 });
  const photos = await solidPhotos(page, Array(3).fill([200, 200]));
  await choose(page, photos.slice(0, 2));
  await expect.poll(() => pictures(page).then(({ decoding }) => decoding)).toBe(2);
  await choose(page, photos.slice(2));
  await expect.poll(() => pictures(page).then(({ decoding }) => decoding)).toBe(3);
  await page.evaluate(() => window.letFilesDecode());
  await importFinished(page, "3 photos");
  await expect.poll(() => sharperCopyCount(page)).toBe(3);
  // Of each photo the original twice, the thumbnail and the sharper copy.
  await expect.poll(() => pictures(page)).toMatchObject({ decoding: 0, opened: 12, closed: 12 });
});

test("a held key is one undo step, and an interrupted slider drag ends", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const gap = (await adjusting(page, "Gap")).number;
  const slider = (await adjusting(page, "Gap")).slider;
  await slider.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect(gap).toHaveValue("18");
  await page.keyboard.press("Control+z");
  await expect(gap).toHaveValue("14");

  const { x, y, width, height } = (await (await adjusting(page, "Gap")).track.boundingBox())!;
  for (const interruption of ["pointercancel", "blur"]) {
    await page.mouse.move(x + width * 0.3, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width * 0.6, y + height / 2, { steps: 3 });
    await expect(gap).toHaveValue(/^(29|30|31)$/); // Not every browser has drawn it by now.
    const dragged = (await gap.inputValue())!;
    await page.evaluate((type) => {
      dispatchEvent(type === "blur" ? new Event(type) : new PointerEvent(type, { pointerId: 1 }));
      return new Promise((resolve) => setTimeout(resolve, 20));
    }, interruption);
    await slider.press("ArrowRight");
    await expect(gap).toHaveValue(`${Number(dragged) + 1}`);
    await page.keyboard.press("Control+z");
    await expect(gap, interruption).toHaveValue(dragged);
    await page.mouse.up();
    await page.keyboard.press("Control+z");
    await expect(gap).toHaveValue("14");
  }
});

test("Ctrl+Z in the color field undoes typing, not the collage", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await openSection(page, "Background");
  await page.locator("#background-color").getByText("Your own color").click();
  await page.getByRole("textbox").press("a");
  await page.keyboard.press("Control+z");
  await nextFrame(page);
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();
});

test("arrow keys bring the photo they pick into the window", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [first] = (await photoMiddles(page, 4)) as [Point];
  await zoomInAt(page, first, 4);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#status")).toContainText("Photo 2 of 4");
  await nextFrame(page);
  const stage = (await page.locator("#stage").boundingBox())!;
  const ring = (await page.locator("#picked-ring").boundingBox())!;
  const visible = Math.min(ring.x + ring.width, stage.x + stage.width) - Math.max(ring.x, stage.x);
  expect(visible).toBeGreaterThan(Math.min(ring.width, stage.width) * 0.9);
});

test("dropped files and folders that can't be read are listed by name", async ({ page }) => {
  const [photo] = await solidPhotos(page, [[200, 200]]);
  await page.evaluate((base64) => {
    const good = new File([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))], "good.jpg", { type: "image/jpeg" });
    const file = (name: string, read: (resolve: (file: File) => void, reject: () => void) => void) => ({ name, isFile: true, file: read });
    const folder = (name: string, batches: unknown[][] | null) => ({
      name, isFile: false,
      createReader: () => ({
        readEntries: (resolve: (entries: unknown[]) => void, reject: () => void) => (batches ? resolve(batches.shift() ?? []) : reject()),
      }),
    });
    const trip = folder("trip", [[folder("private", null), file("locked.jpg", (_, reject) => reject())], [file("good.jpg", (resolve) => resolve(good))]]);
    const drop = new DragEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], items: [{ kind: "file", webkitGetAsEntry: () => trip }] } });
    document.body.dispatchEvent(drop);
  }, photo!.buffer.toString("base64"));
  await importFinished(page, "1 photo");
  await expect(page.locator("#skipped li")).toHaveText(["locked.jpg", "private"]);
  await expectPhotoColors(page, [colors[0]!]);
});

const preset = (page: Page, name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
const undoTitle = (page: Page) => page.locator("#undo").getAttribute("title");

/** Counts every time a preview is drawn from now on. During an import, `areDrawn` can only wait for those in sight. */
async function countPreviews(page: Page, areDrawn = allPreviewsDrawn): Promise<() => Promise<number>> {
  await areDrawn(page);
  await page.evaluate(() => {
    const counted = window as unknown as { previews: number; previewNames: string[] };
    counted.previews = 0;
    counted.previewNames = [];
    new MutationObserver((changes) => {
      const drawn = changes.filter(({ attributeName }) => attributeName === "height");
      counted.previews += drawn.length;
      counted.previewNames.push(...drawn.map(({ target }) => target.parentElement!.closest("[value]")!.textContent!.trim()));
    })
      .observe(document.querySelector("#preset-strip")!, { subtree: true, attributes: true, attributeFilter: ["height"] });
  });
  return async () => {
    await areDrawn(page);
    return page.evaluate(() => (window as unknown as { previews: number }).previews);
  };
}

/** Which were drawn since `countPreviews`. */
const drawnNames = (page: Page) => page.evaluate(() => (window as unknown as { previewNames: string[] }).previewNames);

/** How many were drawn since `countPreviews`, also when some still have to wait. */
async function previewsAfterPause(page: Page): Promise<number> {
  await page.waitForTimeout(700);
  return page.evaluate(() => (window as unknown as { previews: number }).previews);
}

/** The color of one pixel of a preset's preview, x and y from 0 to 1. */
function previewColor(page: Page, name: string, x: number, y: number): Promise<string> {
  return preset(page, name).locator("canvas").evaluate((canvas: HTMLCanvasElement, [x, y]) => {
    const pixel = canvas.getContext("2d")!.getImageData(canvas.width * x!, canvas.height * y!, 1, 1).data;
    return `#${[...pixel].slice(0, 3).map((value) => value.toString(16).padStart(2, "0")).join("")}`;
  }, [x, y]);
}

/** Which photo's color a pixel of a preview has. JPEG can change it by a step. */
async function photoColorIn(page: Page, name: string, x: number, y: number): Promise<string | undefined> {
  const seen = await previewColor(page, name, x, y);
  return colors.find((color) => isAlmost(seen, color));
}

function isAlmost(seen: string, color: string): boolean {
  const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return channels(color).every((value, i) => Math.abs(value - channels(seen)[i]!) <= 2);
}

test("after a change of the size, the presets move at once and then stay where they are", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await allPreviewsDrawn(page);
  await openSection(page, "Size");
  const places = await page.evaluateHandle(() => {
    const seen: number[] = [];
    const item = document.querySelector("#preset-strip")!.children[8]!;
    const look = () => {
      const { left } = item.getBoundingClientRect();
      if (left !== seen.at(-1)) seen.push(left);
      requestAnimationFrame(look);
    };
    look();
    return seen;
  });
  for (const [size, moves] of [["Square", 1], ["Story 9:16", 2]] as const) {
    await page.getByRole("radio", { name: size }).click();
    await allPreviewsDrawn(page);
    expect(await places.jsonValue(), size).toHaveLength(1 + moves);
  }
});

test("a preset sets everything at once, keeps the size, and is one undo step", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await openSection(page, "Size");
  await page.getByRole("radio", { name: "Square" }).click();
  await expect(page.locator("#preset-name")).toHaveText("Gallery");
  await preset(page, "Sunshine").click();
  await expect(page.locator("#layout-summary")).toHaveText("Patchwork");
  await expect(page.locator("#size-summary")).toHaveText("Square");
  await expect(page.locator("#preset-name")).toHaveText("Sunshine");
  const { layout, gap, margin, corners, background } = lookOf(presetsInOrder.find(({ id }) => id === "sunshine")!, { ids: ["", "", "", ""], colors: [] });
  const square = { size: "Square", layout, gap, margin, corners, background };
  await expectPhotoColors(page, colors.slice(0, 4), square);
  const { x, y } = await wholeCanvas(page, square);
  await expectColors(page, [[{ x: x + 5, y: y + 5 }, "#ffd447"]]);
  expect(await undoTitle(page)).toBe("Undo: Preset");

  await page.keyboard.press("Control+z");
  await expect(preset(page, "Gallery")).toBeChecked();
  await expect(page.locator("#layout-summary")).toHaveText("Rows");
  expect(await undoTitle(page)).toBe("Undo: Size");
  await page.keyboard.press("Control+Shift+z");
  await expect(preset(page, "Sunshine")).toBeChecked();

  // Changing anything about it makes it the person's own.
  await openSection(page, "Layout");
  await (await adjusting(page, "Gap")).slider.press("ArrowRight");
  await expect(page.locator("#preset-strip [data-checked]")).toHaveCount(0);
  await preset(page, "Sunshine").click();
  await expect(page.locator("#layout-summary")).toHaveText("Patchwork");
});

test("presets are found by group, by mouse and by keys, and the collage stays as it is", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await allPreviewsDrawn(page);
  const shown = page.locator("#preset-strip").getByRole("radio");
  const groups = page.getByRole("radiogroup", { name: "Kind of presets" });
  await expect(shown).toHaveCount(presetsInAll.length);
  await groups.getByRole("radio", { name: "Occasions" }).click();
  const names = (group: PresetGroup) => presetsIn(group).map(({ name }) => name);
  await expect(shown).toHaveText(names("Occasions"));
  await expect(page.locator("#preset-name")).toHaveText("Gallery"); // Only the list is another.
  expect(await undoTitle(page)).not.toBe("Undo: Preset");

  await page.keyboard.press("Tab");
  await expect(preset(page, "Birthday")).toBeFocused(); // Though the chosen one isn't in this group.
  await page.keyboard.press("ArrowRight");
  await expect(preset(page, "Sweetheart")).toBeChecked();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft"); // Around to the last one that shows.
  await expect(preset(page, names("Occasions").at(-1)!)).toBeChecked();
  await preset(page, "Year in review").click();
  await expect(page.locator("#layout-summary")).toHaveText("Grid");
  await openSection(page, "Background");
  await expect(page.locator("#background-summary")).toHaveText("Midnight dots");
  await page.setViewportSize({ width: 320, height: 568 }); // Not all groups have room there, so the chosen one comes into sight.
  await groups.getByRole("radio", { name: "Colorful" }).click();
  await expect(groups.getByRole("radio", { name: "Dark" })).toBeInViewport({ ratio: 0.5 });
  await groups.getByRole("radio", { name: "Dark" }).click();
  await expect(shown).toHaveText(names("Dark"));
  await expect(page.locator("#preset-name")).toHaveText("Year in review");

  await groups.getByRole("radio", { name: "Dark" }).focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft"); // Past Mine, to All.
  await expect(shown).toHaveText(presetsInAll.map(({ name }) => name));
  await expect(preset(page, "Year in review")).toBeChecked();
});

for (const [on, viewport] of [["a computer", { width: 1280, height: 800 }], ["a phone", { width: 390, height: 844 }]] as const)
  test(`the chosen preset stays in sight when another size makes the previews wider or narrower, on ${on}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
    await importFinished(page, "4 photos");
    const showPanel = async (name: string) => {
      const panel = page.locator("#panel-choice");
      if (await panel.isVisible()) await panel.getByText(name, { exact: true }).click();
    };
    const chosen = preset(page, "Birthday");
    await chosen.click();
    for (const size of ["A3", "Banner 2:1", "Story 9:16"]) {
      await showPanel("Settings");
      const tile = page.getByRole("radio", { name: size, exact: true });
      if (!(await tile.isVisible())) await page.locator("#size-section > summary").click();
      await tile.click();
      await showPanel("Presets");
      await expect(chosen, size).toBeInViewport({ ratio: 0.9 });
    }
    // Also when the row was scrolled just before, as somebody's finger or many sizes one after the other do it.
    const strip = page.locator("#preset-strip");
    for (const size of ["Banner 2:1", "Story 9:16"]) {
      await showPanel("Settings");
      await page.getByRole("radio", { name: size, exact: true }).evaluate((tile: HTMLElement) => {
        const row = document.querySelector("#preset-strip")!;
        row.dispatchEvent(new Event("scroll"));
        row.scrollLeft += 30;
        row.dispatchEvent(new Event("scroll"));
        tile.click();
      });
      await showPanel("Presets");
      await expect(chosen, size).toBeInViewport({ ratio: 0.9 });
    }
    // In sight already, so nothing moves.
    await preset(page, "Spotlight").click();
    await strip.evaluate((row) => (row.scrollLeft = 40));
    await showPanel("Settings");
    await page.waitForTimeout(600); // It no longer counts as scrolling.
    await page.getByRole("radio", { name: "A3", exact: true }).click();
    await showPanel("Presets");
    await expect(preset(page, "Spotlight")).toBeInViewport({ ratio: 0.9 });
    expect(await strip.evaluate(({ scrollLeft }) => scrollLeft)).toBe(40);
  });

test("some presets show only in their group, and under All while they are in use", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const shown = page.locator("#preset-strip").getByRole("radio");
  const groups = page.getByRole("radiogroup", { name: "Kind of presets" });
  const open = (group: string) => groups.getByRole("radio", { name: group, exact: true }).click();
  const more = page.locator("#more-in-groups");
  const names = (without: readonly string[] = []) => presetsInOrder.filter((one) => presetsInAll.includes(one) || without.includes(one.id)).map(({ name }) => name);
  await expect(shown).toHaveText(names());
  await expect(more).toHaveText("18 more in the groups");
  await expect(more).toHaveAccessibleName("18 more in the groups Occasions, On a surface, Calm, Colorful, and Dark");

  await more.click();
  await expect(groups.getByRole("radio", { name: "Calm" })).toBeChecked();
  await expect(more).toBeHidden();
  await expect(preset(page, "Pastel name")).toBeFocused();
  await expect(preset(page, "Pastel name")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#preset-name")).toHaveText("Gallery"); // Only the list is another.

  await open("Colorful");
  await preset(page, "Picnic").click();
  await open("All");
  await expect(shown).toHaveText(names(["picnic"])); // At its old place.
  await expect(preset(page, "Picnic")).toBeChecked();
  await expect(preset(page, "Picnic")).toBeInViewport({ ratio: 1 });
  await expect(more).toHaveText("17 more in the groups");
  await preset(page, "Gallery").click();
  await expect(shown).toHaveText(names(["picnic"])); // Nothing goes while somebody looks at them.
  await open("Dark");
  await open("All");
  await expect(shown).toHaveText(names());
  await page.keyboard.press("Control+z");
  await expect(preset(page, "Picnic")).toBeChecked();
  await expect(shown).toHaveText(names(["picnic"]));

  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.reload();
  await expect(preset(page, "Picnic")).toBeChecked({ timeout: 20_000 });
  await expect(preset(page, "Picnic")).toBeInViewport({ ratio: 1 });
});

test("on a phone held sideways, presets are found by group without going past all of them", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const group = page.getByRole("combobox", { name: "Kind of presets" });
  const shown = page.locator("#preset-strip").getByRole("radio");
  const [first, last] = [presetsIn("Occasions")[0]!, presetsInAll.at(-1)!];
  for (const [width, height] of [[480, 320], [667, 375], [844, 390], [880, 390], [960, 430]] as const) {
    await page.setViewportSize({ width, height });
    await expect(group).toBeInViewport({ ratio: 1 });
    expect(await group.evaluate((list) => parseFloat(getComputedStyle(list).fontSize))).toBeGreaterThanOrEqual(16); // Or iPhones zoom in.
    await preset(page, last.name).scrollIntoViewIfNeeded(); // Chosen from the far end, a group still begins with its first one.
    await group.selectOption("Occasions");
    const free = await page.evaluate(() => {
      const [button, line] = ["#preset-group", "#presets"].map((id) => document.querySelector(id)!.getBoundingClientRect());
      return { left: button!.right, right: line!.right };
    });
    const places = await shown.evaluateAll((items) => items.map((item) => item.getBoundingClientRect()).map(({ left, right }) => ({ left, right })));
    expect(places[0]!.left, `${first.name} at ${width} px`).toBeGreaterThanOrEqual(free.left);
    expect(places[1]!.right, `two at ${width} px`).toBeLessThanOrEqual(free.right);
    await expect(shown).toHaveCount(presetsInOrder.filter((preset) => preset.group === "Occasions").length);
    await expect(preset(page, first.name)).toBeInViewport({ ratio: 1 });
    await group.selectOption("All");
    await expect(shown).toHaveCount(presetsInAll.length);
  }
  // Far to the side it is still there, and keys don't bring a preset under it.
  await preset(page, presetsInAll.at(-1)!.name).scrollIntoViewIfNeeded();
  await expect(group).toBeInViewport({ ratio: 1 });
  await preset(page, presetsInAll.at(-1)!.name).click();
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowLeft");
  const chosen = page.locator("#preset-strip [data-checked]");
  await expect(chosen).toHaveText(presetsInAll.at(-13)!.name);
  await expect.poll(async () => (await chosen.boundingBox())!.x - (await group.boundingBox())!.x - (await group.boundingBox())!.width).toBeGreaterThan(0);
  await group.selectOption("Occasions");
  await preset(page, "Birthday").click();
  await expect(preset(page, "Birthday")).toBeChecked();
  await group.selectOption("Dark");
  await page.setViewportSize({ width: 390, height: 844 }); // Held upright again, it is the same group.
  await expect(group).toBeHidden();
  await expect(page.getByRole("radiogroup", { name: "Kind of presets" }).getByRole("radio", { name: "Dark" })).toBeChecked();
});

test("three groups of presets or more are in sight in a window of any width, also with large text, and keys go through the page as it is seen", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const groups = page.getByRole("radiogroup", { name: "Kind of presets" });
  await groups.getByRole("radio", { name: "Calm" }).click();
  for (const [size, order] of [[{ width: 1280, height: 720 }, ["shuffle", "Calm", "Gallery"]], [{ width: 844, height: 390 }, ["shuffle", "preset-group", "Gallery"]], [{ width: 390, height: 844 }, ["shuffle", "Calm", "Gallery"]]] as const) {
    await page.setViewportSize(size);
    if (size.height < 520) await expect(page.getByRole("combobox", { name: "Kind of presets" })).toHaveValue("Calm");
    else await expect(groups.getByRole("radio", { name: "Calm" })).toBeChecked();
    await page.locator("#shuffle").focus();
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      seen.push(await page.evaluate(() => document.activeElement!.id || document.activeElement!.textContent!.trim()));
      await page.keyboard.press("Tab");
    }
    expect(seen).toEqual(order);
  }

  await groups.getByRole("radio", { name: "All", exact: true }).click();
  /** Without those under the faded end. */
  const inSight = () => groups.evaluate((line) => {
    const { left, right } = line.getBoundingClientRect();
    const end = right - (line.hasAttribute("data-more") ? 48 : 0);
    return [...line.children].filter((item) => item.getBoundingClientRect().left >= left && item.getBoundingClientRect().right <= end).length;
  });
  for (const isLarge of [false, true]) {
    // As with a smallest text size of 24 px in the browser.
    if (isLarge) await page.addStyleTag({ content: "#presets, #presets * { font-size: 24px !important; line-height: 30px !important; }" });
    for (const width of [680, 879, 880, 900, 1000, 1100, 1239, 1240, 1600]) {
      await page.setViewportSize({ width, height: 760 });
      const label = `${width} px, ${isLarge ? "large" : "usual"} text`;
      await expect.poll(inSight, label).toBeGreaterThanOrEqual(3);
      await expect.poll(() => groups.evaluate((line) => line.hasAttribute("data-more") === line.scrollWidth > line.clientWidth + 1), label).toBe(true);
      expect(await page.locator("#shuffle").evaluate((button) => button.getBoundingClientRect().right <= document.querySelector("#presets")!.getBoundingClientRect().right), `${width}`).toBe(true);
    }
    for (const width of [320, 390, 500]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.locator("#shuffle"), `${width} px, ${isLarge ? "large" : "usual"} text`).toBeInViewport({ ratio: 1 });
    }
  }
});

test("previews show the person's own photos, and only change when choosing one would do something else", async ({ page }) => {
  await watchPictures(page);
  await page.evaluate(() => window.letFilesDecode());
  await choose(page, await solidPhotos(page, [[150, 100]])); // So small that the collage needs no sharper copy.
  await importFinished(page, "1 photo");
  const drawn = await countPreviews(page);
  expect(await photoColorIn(page, "Gallery", 0.5, 0.5)).toBe(colors[0]);
  expect(await previewColor(page, "Gallery", 0.01, 0.01)).toBe("#ffffff");
  expect(await previewColor(page, "Sunshine", 0.01, 0.01)).toBe("#ffd447");
  const { opened } = await pictures(page);

  const gap = (await adjusting(page, "Padding")).slider;
  for (let i = 0; i < 5; i++) await gap.press("ArrowRight");
  await page.getByRole("button", { name: "Shuffle" }).click();
  await preset(page, "Blush").click();
  // The row scrolls to it, and only surfaces that come near are drawn then: until now they had just their color.
  const surfaces = presetsInOrder.filter(({ background }) => typeof background === "object" && "kind" in background && background.kind === "surface").map(({ name }) => name);
  await drawn();
  const come = await drawnNames(page);
  expect(come.filter((name) => !surfaces.includes(name))).toEqual([]);
  expect(new Set(come).size).toBe(come.length);
  await openSection(page, "Size");
  await page.getByRole("radio", { name: "Square" }).click();
  expect(await drawn()).toBe(come.length + presetsInAll.length);
  expect(await preset(page, "Gallery").locator("canvas").evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.height)).toBe(1);
  expect((await pictures(page)).opened).toBe(opened);

  // Colors from the photos follow the photos.
  const picture = () => preset(page, "Centerpiece").locator("canvas").evaluate((canvas: HTMLCanvasElement) => [...canvas.getContext("2d")!.getImageData(0, 0, canvas.width, 8).data].join());
  const before = await picture(); // Only its upper edge, where no photo is.
  await choose(page, (await solidPhotos(page, [[200, 200], [200, 200], [200, 200]])).slice(1));
  await importFinished(page, "3 photos");
  await allPreviewsDrawn(page);
  expect(await picture()).not.toBe(before);
});

test("the colors from the photos come from all of them once an import is done", async ({ page }) => {
  await watchPictures(page, { copyTakesMs: 3 }); // So that the first photos are in the previews before the last ones arrive.
  await page.evaluate(() => window.letFilesDecode());
  const [grey, red] = (await generatePhotos(page, ["#808080", "#e02020"].map((color) => ({ name: "photo.jpg", width: 200, height: 200, color })))) as [PhotoFile, PhotoFile];
  await choose(page, [...Array(12).fill(grey), ...Array(60).fill(red)]);
  await importFinished(page, "72 photos");
  await allPreviewsDrawn(page);
  const [redness, , blueness] = [...Buffer.from((await previewColor(page, "Centerpiece", 0.02, 0.02)).slice(1), "hex")] as [number, number, number];
  expect(redness - blueness).toBeGreaterThan(25);
});

test("colors from the photos that are found late still reach the previews", async ({ page }) => {
  const [grey, red] = (await generatePhotos(page, ["#808080", "#e02020"].map((color) => ({ name: "photo.jpg", width: 200, height: 200, color })))) as [PhotoFile, PhotoFile];
  await choose(page, [grey]);
  await importFinished(page, "1 photo");
  await allPreviewsDrawn(page);
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    const held: (() => void)[] = [];
    Worker.prototype.postMessage = function (message: { request?: { task?: string } }, ...rest: []) {
      if (message?.request?.task === "find colors") held.push(() => post.call(this, message, ...rest));
      else post.call(this, message, ...rest);
    };
    (window as unknown as { findColors: () => number }).findColors = () => {
      Worker.prototype.postMessage = post;
      return held.splice(0).map((ask) => ask()).length;
    };
  });
  const lastPreview = () => preset(page, "Centerpiece").locator("canvas").evaluate((canvas: HTMLCanvasElement) => [...canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data].join());
  await preset(page, "Centerpiece").scrollIntoViewIfNeeded(); // Those out of sight wait for the end of the import, and then for the colors.
  const before = await lastPreview();
  await choose(page, Array(8).fill(red));
  await importFinished(page, "9 photos");
  // Frames in the meantime, here from moving the view, draw the previews with the new photos but the old colors.
  await page.waitForTimeout(400);
  await moveView(page, 0, -40);
  await expect.poll(lastPreview).not.toBe(before);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as { findColors: () => number }).findColors())).toBeGreaterThan(0);
  await allPreviewsDrawn(page);
  const [redness, , blueness] = [...Buffer.from((await previewColor(page, "Centerpiece", 0.02, 0.02)).slice(1), "hex")] as [number, number, number];
  expect(redness - blueness).toBeGreaterThan(25);
});

test("a preset chosen while previews still wait for a pause has the colors from the photos", async ({ page }) => {
  const [red] = await generatePhotos(page, [{ name: "photo.jpg", width: 200, height: 200, color: "#e02020" }]);
  await page.evaluate(() => {
    // The pause never ends, as if changes kept coming.
    const wait = window.setTimeout.bind(window);
    window.setTimeout = ((run: () => void, ms?: number) => (ms === 300 ? 0 : wait(run, ms))) as typeof window.setTimeout;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: { id?: number; request?: { task?: string } }, ...rest: []) {
      if (message?.request?.task === "find colors")
        this.addEventListener("message", ({ data }) => {
          if (data.id === message.id) document.body.dataset.foundColors = "";
        });
      post.call(this, message, ...rest);
    };
  });
  await choose(page, Array(3).fill(red!));
  await importFinished(page, "3 photos");
  await expect(page.locator("body")).toHaveAttribute("data-found-colors");
  await nextFrame(page);
  await preset(page, "Centerpiece").click();
  const { x, y } = await wholeCanvas(page);
  await expect.poll(async () => {
    const [redness, , blueness] = await page.evaluate(async (screenshot) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${screenshot}`)).blob());
      const context = new OffscreenCanvas(1, 1).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      return [...context.getImageData(0, 0, 1, 1).data] as [number, number, number];
    }, (await page.screenshot({ clip: { x: Math.ceil(x) + 4, y: Math.ceil(y) + 4, width: 1, height: 1 } })).toString("base64"));
    return redness - blueness;
  }).toBeGreaterThan(25);
});

test("previews still get drawn after the graphics card was gone for a moment", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[300, 200]]));
  await importFinished(page, "1 photo");
  await allPreviewsDrawn(page);
  await openSection(page, "Size");
  await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!;
    (window as unknown as { lost: WEBGL_lose_context }).lost = gl.getExtension("WEBGL_lose_context")!;
    (window as unknown as { lost: WEBGL_lose_context }).lost.loseContext();
  });
  await page.getByRole("radio", { name: "Square" }).click();
  await nextFrame(page);
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "true");
  await page.evaluate(() => (window as unknown as { lost: WEBGL_lose_context }).lost.restoreContext());
  await allPreviewsDrawn(page);
  expect(await preset(page, "Exhibition").locator("canvas").evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.height)).toBe(1);
  expect(await photoColorIn(page, "Gallery", 0.5, 0.5)).toBe(colors[0]);
});

test("a preview that got lost with the graphics card is drawn again", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await openSection(page, "Size");
  await allPreviewsDrawn(page);
  await page.evaluate(() => {
    const lost = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    const { fenceSync } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.fenceSync = function (...how) { // Right after the first preview was drawn, before it could be read.
      WebGL2RenderingContext.prototype.fenceSync = fenceSync;
      const fence = fenceSync.apply(this, how);
      lost.loseContext();
      setTimeout(() => lost.restoreContext(), 100);
      return fence;
    };
  });
  await page.getByRole("radio", { name: "Square" }).click();
  await allPreviewsDrawn(page);
  const shapes = await page.locator("#preset-strip ui-segmented-control-item:not([hidden]) canvas").evaluateAll((canvases) => canvases.map((canvas) => (canvas as HTMLCanvasElement).width / (canvas as HTMLCanvasElement).height));
  expect(shapes).toEqual(presetsInAll.map(() => 1));
});

test("during an import, previews wait until all their photos have arrived", async ({ page }) => {
  await watchPictures(page);
  await page.evaluate(() => window.letFilesDecode());
  const files = await solidPhotos(page, Array(4).fill([200, 200]));
  await choose(page, files.slice(0, 1));
  await importFinished(page, "1 photo");
  const drawn = await countPreviews(page);
  await choose(page, [...files.slice(1, 3), { ...files[3]!, name: "slow.jpg" }]);
  await expect(page.locator("#import-count")).toContainText("2 of 3");
  expect(await previewsAfterPause(page)).toBe(0);
  await page.evaluate(() => new BroadcastChannel("pictures").postMessage("decode slow"));
  await importFinished(page, "4 photos");
  expect(await drawn()).toBeGreaterThan(0);
  expect(new Set(await Promise.all([0.25, 0.75].flatMap((x) => [0.3, 0.7].map((y) => photoColorIn(page, "Gallery", x, y))))).size).toBe(4);
});

test("spacing gets smaller with many photos for presets and Shuffle, and previews show as much background as the collage", async ({ page }) => {
  const [photo] = (await solidPhotos(page, [[60, 60]])) as [PhotoFile];
  await choose(page, Array(12).fill(photo));
  await importFinished(page, "12 photos");
  await preset(page, "Sunshine").click();
  await expect(page.locator("#layout-summary")).toHaveText("Patchwork");
  await choose(page, Array(84).fill(photo));
  await importFinished(page, "96 photos");
  await expect(preset(page, "Sunshine")).toBeChecked();
  await expect(page.locator("#layout-summary")).toHaveText("Patchwork");
  await allPreviewsDrawn(page);
  const { x, y, width, height } = await wholeCanvas(page);
  const screenshot = await page.screenshot({ clip: { x: Math.ceil(x), y: Math.ceil(y), width: Math.floor(width) - 1, height: Math.floor(height) - 1 } });
  const preview = await preset(page, "Sunshine").locator("canvas").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const [inCollage, inPreview] = (await page.evaluate((images) => Promise.all(images.map(async (image) => {
    const bitmap = await createImageBitmap(await (await fetch(image)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let yellow = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! > 235 && data[i + 1]! > 190 && data[i + 2]! < 110) yellow++;
    return yellow / (bitmap.width * bitmap.height);
  })), [`data:image/png;base64,${screenshot.toString("base64")}`, preview])) as [number, number];
  expect(inCollage).toBeGreaterThan(0.1);
  expect(inCollage).toBeLessThan(0.27);
  expect(Math.abs(inPreview - inCollage)).toBeLessThan(0.06);
  await preset(page, "Pebbles").click();
  await expect(page.locator("#adjust-summary")).toHaveText(new RegExp(`Corners ${Math.round(spacesOf(presetsInOrder.find(({ id }) => id === "pebbles")!, 96).corners / 2)} · Shadow \\d+$`));
  await preset(page, "Gallery").click();
  const photos = { ids: Array<string>(96).fill(""), colors: [] };
  const shuffled = (random: number) => shuffledLook(lookOf(presetsInOrder[0]!, photos), photos, { layout: false, background: false }, () => random);
  const luck = Array.from({ length: 1000 }, (_, i) => i / 1000).find((random) => shuffled(random).spacesFrom === "blush")!; // It has no frame or shadow.
  await page.evaluate((random) => (Math.random = () => random), luck);
  await page.getByRole("button", { name: "Shuffle" }).click();
  const expected = shuffled(luck);
  await expect(page.locator("#adjust-summary")).toHaveText(new RegExp(`Gap ${expected.gap} · Corners ${Math.round(expected.corners / 2)}$`));
});

test("a press on Grid gives the usual grid after a preset with strips, by mouse and by keys, as one step", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(7).fill([200, 200])));
  await importFinished(page, "7 photos");
  const grid = page.locator("#layout").getByRole("radio", { name: "Grid", exact: true });
  for (const press of [() => grid.click(), () => grid.press("Space"), () => grid.press("Enter")]) {
    await preset(page, "Photo booth").click();
    await expect(page.locator("#count-label")).toHaveText("Strips");
    await press();
    await expect(page.locator("#count-label")).toHaveText("Columns");
    expect(await undoTitle(page)).toBe("Undo: Grid layout");
    await press(); // Changes nothing, so it is no step.
    await page.keyboard.press("Control+z");
    await expect(page.locator("#count-label")).toHaveText("Strips");
  }
});

test("after Undo no preset of the group is marked when the collage has the look of another group again", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await preset(page, "Gallery").click();
  const group = (name: string) => page.locator("#preset-groups").getByRole("radio", { name, exact: true });
  await group("Occasions").click();
  await preset(page, "Travel").click();
  await expect(preset(page, "Travel")).toBeChecked();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#preset-name")).toHaveText("Gallery");
  await expect(page.locator("#preset-strip").getByRole("radio", { checked: true })).toHaveCount(0);
  await group("All").click();
  await expect(preset(page, "Gallery")).toBeChecked();
  await group("Occasions").click();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(preset(page, "Travel")).toBeChecked();
});

test("choosing the marked preset again gives what its preview shows now, once", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const keepBackground = page.getByRole("checkbox", { name: "Keep background" });
  await keepBackground.click();
  await preset(page, "Sunshine").click();
  await expect(page.locator("#background-summary")).toHaveText("White");
  await keepBackground.click();
  await preset(page, "Sunshine").click();
  await expect(page.locator("#background-summary")).not.toHaveText("White");
  await preset(page, "Sunshine").click(); // Changes nothing, so it is no step.
  await page.keyboard.press("Control+z");
  await expect(page.locator("#background-summary")).toHaveText("White");
  await expect(preset(page, "Sunshine")).toBeChecked();

  // The colors of photos that came later.
  await preset(page, "Centerpiece").click();
  await choose(page, await solidPhotos(page, Array(9).fill([200, 200])));
  await importFinished(page, "13 photos");
  await allPreviewsDrawn(page);
  expect(await undoTitle(page)).toBe("Undo: Add 9 photos");
  await preset(page, "Centerpiece").press("Space");
  expect(await undoTitle(page)).toBe("Undo: Preset");
  await preset(page, "Centerpiece").press("Space");
  await preset(page, "Centerpiece").click();
  await page.keyboard.press("Control+z");
  expect(await undoTitle(page)).toBe("Undo: Add 9 photos");
});

test("during an import, previews follow Shuffle, but not a photo that arrives among the first ones", async ({ page }) => {
  await watchPictures(page);
  await page.evaluate(() => window.letFilesDecode());
  const files = await solidPhotos(page, Array(14).fill([200, 200]));
  await choose(page, files.map((file, i) => (i === 1 ? { ...file, name: "slow.jpg" } : i === 13 ? { ...file, name: "slower.jpg" } : file)));
  await expect(page.locator("#import-count")).toContainText("12 of 14");
  const [, second] = (await photoMiddles(page, 14)) as [Point, Point];
  await page.mouse.click(second.x, second.y);
  await page.keyboard.press("Delete");
  await expect(page.locator("#photo-count")).toHaveText("13 photos");
  await previewsDrawn(page);
  expect(await photoColorIn(page, "Gallery", 0.1, 0.2)).toBe(colors[0]);

  await page.locator("#undo").click();
  await expect(page.locator("#photo-count")).toHaveText("14 photos");
  await page.waitForTimeout(700); // Previews show the spaces for one more photo.
  const drawn = await countPreviews(page, previewsDrawn);
  await page.evaluate(() => new BroadcastChannel("pictures").postMessage("decode slow"));
  await expect(page.locator("#import-count")).toContainText("13 of 14");
  expect(await previewsAfterPause(page)).toBe(0);

  await page.evaluate(() => (Math.random = () => 0)); // Then the first photo goes behind the last one.
  await page.getByRole("button", { name: "Shuffle" }).click();
  expect(await drawn()).toBeGreaterThan(0);
  await expect(page.locator("#import-count")).toContainText("13 of 14");
  expect(await photoColorIn(page, "Gallery", 0.1, 0.2)).toBe(colors[1]);
  await page.evaluate(() => new BroadcastChannel("pictures").postMessage("decode slower"));
  await importFinished(page, "14 photos");
});

test("previews wait for a pause between changes", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[300, 200]]));
  await importFinished(page, "1 photo");
  await openSection(page, "Size");
  const drawn = await countPreviews(page);
  expect(await page.evaluate(async () => {
    const sizes = [...document.querySelectorAll<HTMLElement>("aside ui-radio-group-item, aside ui-segmented-control-item")].filter((item) => /Square|Story/.test(item.textContent! + item.ariaLabel));
    for (let i = 0; i < 31; i++) {
      sizes[i % 2]!.click();
      await new Promise(requestAnimationFrame);
    }
    return (window as unknown as { previews: number }).previews;
  })).toBe(0);
  expect(await drawn()).toBe(presetsInAll.length);
});

test("previews in sight are drawn first, others once they come near or nobody does anything", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[300, 200]]));
  await importFinished(page, "1 photo");
  await openSection(page, "Size");
  await allPreviewsDrawn(page);
  const strip = page.locator("#preset-strip");
  /** Whether each preview has the shape of the collage, first those in sight. */
  const areNew = (ratio: number) => strip.evaluate((strip, ratio) => {
    const { left, right } = strip.getBoundingClientRect();
    const inSight: boolean[] = [], others: boolean[] = [];
    for (const item of strip.querySelectorAll<HTMLElement>("ui-segmented-control-item")) {
      if (item.hidden) continue;
      const box = item.getBoundingClientRect(), { width, height } = item.querySelector("canvas")!;
      (box.right > left && box.left < right ? inSight : others).push(Math.abs(width / height - ratio) < 0.02);
    }
    return { inSight, others };
  }, ratio);
  const all = (count: number) => Array(count).fill(true);

  await page.evaluate(() => { // Somebody goes on doing something.
    Object.assign(window, { use: setInterval(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true })), 50) });
  });
  await page.getByRole("radio", { name: "Square" }).click();
  await previewsDrawn(page);
  const { inSight, others } = await areNew(1);
  expect(inSight).toEqual(all(inSight.length));
  expect(others.filter((isNew) => isNew).length).toBeLessThan(6); // Only a few beside them.
  await expect(strip).toHaveAttribute("data-drawing");

  await strip.evaluate((strip) => (strip.scrollLeft = strip.scrollWidth / 2));
  await expect.poll(async () => (await areNew(1)).inSight.includes(false), { timeout: 15_000 }).toBe(false);
  expect((await areNew(1)).others).toContain(false);

  await page.getByRole("radio", { name: "Story" }).click(); // Starts again where the strip is now.
  await previewsDrawn(page);
  expect((await areNew(9 / 16)).inSight).not.toContain(false);
  expect((await areNew(9 / 16)).others).toContain(false);

  await page.evaluate(() => clearInterval((window as unknown as { use: number }).use));
  await allPreviewsDrawn(page);
  expect((await areNew(9 / 16)).others).not.toContain(false);
});

test("on a phone, previews are only drawn while they show", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await choose(page, await solidPhotos(page, [[300, 200]]));
  await importFinished(page, "1 photo");
  const drawn = await countPreviews(page);
  await showSettings(page);
  await openSection(page, "Size");
  await page.getByRole("radio", { name: "Square" }).click();
  expect(await previewsAfterPause(page)).toBe(0);
  await page.locator("#panel-choice").getByRole("radio", { name: "Presets" }).click();
  expect(await drawn()).toBe(presetsInAll.length);
  expect(await preset(page, "Gallery").locator("canvas").evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.height)).toBe(1);
});

test("previews wait while a photo is carried", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const drawn = await countPreviews(page);
  const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(second.x, second.y, { steps: 4 });
  await page.evaluate(() => document.querySelector<HTMLElement>("#keep-layout")!.click());
  expect(await previewsAfterPause(page)).toBe(0);
  await page.mouse.up();
  expect(await drawn()).toBeGreaterThan(0);
});

test("going through presets with a held key is one undo step", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await preset(page, "Gallery").focus();
  for (let i = 0; i < 6; i++) await page.keyboard.down("ArrowRight"); // Down again without up in between repeats the key.
  await page.keyboard.up("ArrowRight");
  await expect(preset(page, presetsInAll[6]!.name)).toBeChecked();
  await page.keyboard.press("ArrowRight");
  await expect(preset(page, presetsInAll[7]!.name)).toBeChecked(); // It lies on a surface, so it can still wait for its code. Undo would take back the one before.
  await page.keyboard.press("Control+z");
  await expect(preset(page, presetsInAll[6]!.name)).toBeChecked();
  await page.keyboard.press("Control+z");
  await expect(preset(page, "Gallery")).toBeChecked();
  expect(await undoTitle(page)).toBe("Undo: Add 4 photos");
});

test("Keep layout and Keep background hold for presets, their previews and Shuffle", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const drawn = await countPreviews(page);
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  await drawn();
  expect(await previewColor(page, "Sunshine", 0.01, 0.01)).toBe("#ffffff");
  await preset(page, "Sunshine").click();
  await expect(page.locator("#layout-summary")).toHaveText("Patchwork");
  await expect(page.locator("#background-summary")).toHaveText("White");

  await page.getByRole("checkbox", { name: "Keep background" }).click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await preset(page, "Blush").click();
  await expect(page.locator("#layout-summary")).toHaveText("Patchwork");
  await expect(page.locator("#adjust-summary")).toHaveText(/Corners 26/);
  await expect(page.locator("#background-summary")).not.toHaveText("White");
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(page.locator("#layout-summary")).toHaveText("Patchwork");

  // The previews show the kept layout, so they follow it, but not at every step of a drag.
  const before = await drawn();
  const { x, y, width, height } = (await (await adjusting(page, "Gap")).track.boundingBox())!;
  await page.mouse.move(x + width * 0.3, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.8, y + height / 2, { steps: 10 });
  await nextFrame(page);
  await nextFrame(page);
  expect(await page.evaluate(() => (window as unknown as { previews: number }).previews)).toBe(before);
  await page.mouse.up();
  expect(await drawn()).toBe(before + presetsInAll.length);
});

test("previews with a kept photo background show that photo once it has arrived", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[600, 600]]));
  await importFinished(page, "1 photo");
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  await allPreviewsDrawn(page);
  expect(await previewColor(page, "Sunshine", 0.01, 0.01)).toBe("#ffffff");
  await openSection(page, "Background");
  await page.getByRole("radio", { name: "Your photo", exact: true }).click();
  await page.evaluate(() => { // The picture arrives when all previews are drawn.
    const create = createImageBitmap;
    window.createImageBitmap = (async (source: ImageBitmapSource) => {
      do await new Promise((resolve) => setTimeout(resolve, 50)); while (document.querySelector("#preset-strip")!.hasAttribute("data-drawing"));
      return create(source);
    }) as typeof createImageBitmap;
  });
  await page.locator("#background-choices input").first().click();
  for (const name of ["Gallery", "Exhibition"]) await expect.poll(() => photoColorIn(page, name, 0.01, 0.01)).toBe(colors[0]);
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(page.locator("#background-summary")).toHaveText("Your photo, blurred");
});

test("previews are drawn again without drawing the collage each time, and wait while the view moves", async ({ page }) => {
  await page.goto("/?stats");
  await choose(page, await solidPhotos(page, Array(20).fill([200, 200])));
  await importFinished(page, "20 photos");
  await allPreviewsDrawn(page);
  await page.evaluate(() => {
    const { renderer } = window;
    const drawn = Object.assign(window, { drawn: { collage: 0, previews: 0 } }).drawn;
    const { draw, drawApart } = renderer;
    renderer.draw = () => (drawn.collage++, draw());
    renderer.drawApart = (...picture) => (drawn.previews++, drawApart(...picture));
  });
  const collage = page.locator("#collage");
  await collage.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.locator("#photo-count")).toHaveText("19 photos");
  await allPreviewsDrawn(page);
  const drawn = await page.evaluate(() => (window as unknown as { drawn: { collage: number; previews: number } }).drawn);
  expect(drawn.previews).toBeGreaterThan(await page.locator("#preset-strip ui-segmented-control-item:not([hidden]) canvas").count() / 2);
  expect(drawn.collage).toBeLessThan(drawn.previews / 2);

  // Longer than previews wait after a change, and in every frame.
  const whileMoving = await collage.evaluate(async (canvas) => {
    const { drawn } = window as unknown as { drawn: { previews: number } };
    const { x, y, width, height } = canvas.getBoundingClientRect();
    document.querySelector<HTMLElement>("#undo")!.click();
    const before = drawn.previews;
    for (const start = performance.now(); performance.now() - start < 1000;) {
      canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: -2, ctrlKey: true, clientX: x + width / 2, clientY: y + height / 2, bubbles: true, cancelable: true }));
      await new Promise(requestAnimationFrame);
    }
    return drawn.previews - before;
  });
  expect(whileMoving).toBe(0);
  await allPreviewsDrawn(page);
});

test("pressing where nothing changes doesn't draw the collage", async ({ page }) => {
  await page.goto("/?stats");
  await choose(page, await solidPhotos(page, Array(6).fill([200, 200])));
  await importFinished(page, "6 photos");
  await allPreviewsDrawn(page);
  await page.waitForTimeout(3000); // Faces are searched for, and photos get sharp.
  await page.evaluate(() => {
    const { renderer } = window;
    const drawn = Object.assign(window, { drawn: { collage: 0 } }).drawn;
    const { draw } = renderer;
    renderer.draw = () => (drawn.collage++, draw());
  });
  const drawn = () => page.evaluate(() => (window as unknown as { drawn: { collage: number } }).drawn.collage);
  await page.getByRole("button", { name: "Export" }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(2000); // A second without input counts as quiet.
  expect(await drawn()).toBe(0);
  await moveView(page, 0, -30);
  await expect.poll(drawn).toBeGreaterThan(0);
});

test("only the collage is drawn while a slider is held, and previews and the background's small picture follow after", async ({ page }) => {
  test.slow();
  await page.goto("/?stats");
  await choose(page, await solidPhotos(page, Array(6).fill([200, 200])));
  await importFinished(page, "6 photos");
  const openSectionOf = (id: string) => page.locator(`#${id}`).evaluate((control) => {
    for (let details = control.closest("details"); details; details = details.parentElement!.closest("details")) details.open = true; // Adjust is one in a section.
  });
  await openSectionOf("background-tab");
  await page.locator("#background-tab").getByRole("radio", { name: "Gradient" }).click();
  await page.locator("#background-choices input").first().check();
  await allPreviewsDrawn(page);
  await page.evaluate(() => {
    const { renderer } = window;
    const drawn = Object.assign(window, { drawn: { collage: 0, previews: 0, small: [] as string[] } }).drawn;
    const { draw, drawApart } = renderer;
    renderer.draw = () => (drawn.collage++, draw());
    renderer.drawApart = (...picture) => (drawn.previews++, drawApart(...picture));
    const { drawImage, fillRect, putImageData } = CanvasRenderingContext2D.prototype;
    const noted = <Arguments extends unknown[]>(draws: (...values: Arguments) => void) => function (this: CanvasRenderingContext2D, ...values: Arguments) {
      drawn.small.push(this.canvas.id || this.canvas.closest("[id]")?.id || "");
      draws.apply(this, values);
    };
    Object.assign(CanvasRenderingContext2D.prototype, { drawImage: noted(drawImage), fillRect: noted(fillRect), putImageData: noted(putImageData) });
  });
  const taken = () => page.evaluate(() => {
    const { drawn } = window as unknown as { drawn: { collage: number; previews: number; small: string[] } };
    const now = { ...drawn, small: [...new Set(drawn.small)] };
    Object.assign(drawn, { collage: 0, previews: 0, small: [] });
    return now;
  });

  for (const name of ["background-angle", "corners", "brightness", "contrast"]) {
    await openSectionOf(name);
    if (name === "contrast") {
      // Of one photo only.
      await page.locator("#collage").focus();
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: "Colors", exact: true }).click();
    }
    const track = page.locator(`#${name} ui-slider-control`);
    await track.scrollIntoViewIfNeeded();
    const { x, y, width, height } = (await track.boundingBox())!;
    // The looks and the choices of a background are drawn when their section opens.
    await expect.poll(async () => (await taken()).small, { intervals: [500] }).toEqual([]);
    await page.mouse.move(x + width * 0.4, y + height / 2);
    await page.mouse.down();
    for (const part of [0.5, 0.6, 0.7]) {
      await page.mouse.move(x + width * part, y + height / 2);
      await page.waitForTimeout(500); // A hand that rests longer than previews wait.
    }
    const held = await taken();
    expect(held, name).toMatchObject({ previews: 0, small: [] });
    expect(held.collage, name).toBeGreaterThan(0);
    await page.mouse.up();
    if (name === "background-angle") await expect.poll(async () => (await taken()).small).toContain("background-swatch");
    if (name === "brightness" || name === "contrast") await expect.poll(async () => (await taken()).previews).toBeGreaterThan(0);
    await allPreviewsDrawn(page);
  }
});

test("Shuffle puts others between photos of the same thing, but doesn't move a locked one", async ({ page }) => {
  test.slow(); // Many screenshots.
  const [ofSeries, ofOthers] = [colors[0]!, colors[1]!];
  const series = [{ place: 1 }, { place: 1, zoom: 1.25, x: 0.05 }, { place: 1, zoom: 1.1, x: -0.06 }, { place: 1, zoom: 0.9 }];
  const scenes = [...series, ...[2, 3, 4, 5, 6].map((place) => ({ place }))];
  const compared = page.waitForEvent("worker", { predicate: (worker) => worker.url().includes("alike") }).then((worker) => worker.waitForEvent("close"));
  await choose(page, await generatePhotos(page, scenes.map((scene, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color: i < series.length ? ofSeries : ofOthers, scene }))));
  await importFinished(page, "9 photos");
  await compared;
  await page.getByRole("radio", { name: "Grid" }).click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  const places = await photoMiddles(page, 9, { layout: { kind: "grid", columns: 3 } }, Array(9).fill([3, 2]));
  await page.mouse.click(places[0]!.x, places[0]!.y);
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#photo-note")).toBeHidden({ timeout: 15_000 });
  for (let i = 0; i < 8; i++) {
    await shuffleUnhurried(page);
    await nextFrame(page);
    const at = (await colorsAt(page, places)).flatMap((color, place) => (isAlmost(color, ofSeries) ? [place] : []));
    expect(at.length).toBe(4);
    expect(at[0]).toBe(0);
    for (const one of at) expect(at.filter((other) => other - one === 3 || (other - one === 1 && other % 3 > 0)), `${at}`).toEqual([]);
  }
});

test("Shuffle counts its time from the press, so many photos don't hold up the page for longer", async ({ page }) => {
  const compared = page.waitForEvent("worker", { predicate: (worker) => worker.url().includes("alike") }).then((worker) => worker.waitForEvent("close"));
  // Nothing can be put between them, so it would look for a way as long as it may.
  await choose(page, await generatePhotos(page, [1, 1.25, 1.1, 0.9].map((zoom, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color: colors[0]!, scene: { place: 1, zoom } }))));
  await importFinished(page, "4 photos");
  await compared;
  const took = await page.evaluate(() => {
    const { random } = Math;
    let time = performance.now();
    const start = time;
    performance.now = () => (time += 0.02);
    // The first look, which takes long with many photos.
    let isFirst = true;
    Math.random = () => {
      if (isFirst) time += 35;
      isFirst = false;
      return random();
    };
    document.querySelector<HTMLElement>("#shuffle")!.click();
    Math.random = random;
    delete (performance as Partial<Performance>).now; // The browser's own is there again.
    return time - start;
  });
  expect(took).toBeGreaterThan(35);
  expect(took).toBeLessThan(45);
});

test("Shuffle keeps photos of the same thing apart when one photo is much larger than the others", async ({ page }) => {
  test.slow(); // Many screenshots.
  const count = 12;
  const [ofSeries, ofOthers] = [colors[0]!, colors[1]!];
  const scenes = [{ place: 1 }, { place: 1, zoom: 1.25, x: 0.05 }, { place: 1, zoom: 1.1, x: -0.06 }, ...Array.from({ length: count - 3 }, (_, i) => ({ place: i + 2 }))];
  const compared = page.waitForEvent("worker", { predicate: (worker) => worker.url().includes("alike") }).then((worker) => worker.waitForEvent("close"));
  await choose(page, await generatePhotos(page, scenes.map((scene, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color: i < 3 ? ofSeries : ofOthers, scene }))));
  await importFinished(page, `${count} photos`);
  await compared;
  await preset(page, "Spotlight").click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  const choices = { ...startingChoices, ...lookOf(presetsInOrder.find(({ id }) => id === "spotlight")!, { ids: [], colors: [] }) };
  const sizes = Array(count).fill([3, 2]);
  const middles = await photoMiddles(page, count, choices, sizes);
  const placements = placePhotos(sizes.map(([width, height], i) => ({ id: `${i}`, width, height })), collageFrom(choices, count));
  /** Whether two places have a side in common, by where their edges are. */
  const haveSameSide = (one: number, other: number) => {
    const [a, b] = [one, other].map((i) => placements.subarray(i * 4, i * 4 + 4)) as [Float32Array, Float32Array];
    const between = (axis: 0 | 1) => Math.max(a[axis]!, b[axis]!) - Math.min(a[axis]! + a[axis + 2]!, b[axis]! + b[axis + 2]!);
    return Math.max(between(0), between(1)) < 40 && Math.min(between(0), between(1)) < -20;
  };
  for (let i = 0; i < 10; i++) {
    await shuffleUnhurried(page);
    await nextFrame(page);
    // The shapes in a small photo mix a little with its middle.
    const at = (await colorsAt(page, middles)).flatMap((color, place) => (colorDistance(color, [...Buffer.from(ofSeries.slice(1), "hex")]) < 40 ? [place] : []));
    expect(at.length).toBe(3);
    for (const one of at) expect(at.filter((other) => other < one && haveSameSide(one, other)), `${at}`).toEqual([]);
  }
});

test("previews show the photos in the collage's order, also after Shuffle and undo", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(6).fill([200, 200])));
  await importFinished(page, "6 photos");
  const look = { layout: startingChoices.layout, gap: 14, margin: 56 };
  const canvas = { width: 1000, height: 1000 / 1.5 };
  const seen = async () => {
    await allPreviewsDrawn(page);
    const places = placePhotos(Array.from({ length: 6 }, (_, i) => ({ id: `${i}`, width: 200, height: 200 })), { ...look, canvas, cornerRadius: 0, background: [1, 1, 1, 1] });
    return Promise.all(Array.from({ length: 6 }, (_, i) =>
      photoColorIn(page, "Gallery", (places[i * 4]! + places[i * 4 + 2]! / 2) / canvas.width, (places[i * 4 + 1]! + places[i * 4 + 3]! / 2) / canvas.height)));
  };
  expect(await seen()).toEqual(colors.slice(0, 6));
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await page.getByRole("button", { name: "Shuffle" }).click();
  const shuffled = (await seen()) as string[];
  expect(shuffled).not.toEqual(colors.slice(0, 6));
  await expectPhotoColors(page, shuffled);
  await page.keyboard.press("Control+z");
  expect(await seen()).toEqual(colors.slice(0, 6));
});

test("previews show swapped photos in each other's place, and Shuffle gives every photo its own shape again", async ({ page }) => {
  const sizes = [[600, 200], [200, 400], [200, 400]] as [number, number][];
  await choose(page, await solidPhotos(page, sizes));
  await importFinished(page, "3 photos");
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  const canvas = { width: 1000, height: 1000 / 1.5 };
  const [x, y, width, height] = placePhotos(
    sizes.map(([width, height], i) => ({ id: `${i}`, width, height })),
    { layout: startingChoices.layout, gap: 14, margin: 56, canvas, cornerRadius: 0, background: [1, 1, 1, 1] },
  ) as unknown as [number, number, number, number];
  const box = await wholeCanvas(page);
  const at = (fraction: number) => ({ x: box.x + ((x + width * fraction) * box.width) / 1000, y: box.y + ((y + height / 2) * box.width) / 1000 });
  const second = (await photoMiddles(page, 3, {}, sizes))[1]!;
  await drag(page, at(0.5), second);
  await expect(page.locator("#status")).toHaveText("Swapped");
  await allPreviewsDrawn(page);
  // The narrow photo fills the whole wide place.
  for (const fraction of [0.05, 0.95]) {
    await expectColors(page, [[at(fraction), colors[1]!]]);
    expect(await photoColorIn(page, "Gallery", (x + width * fraction) / canvas.width, (y + height / 2) / canvas.height)).toBe(colors[1]);
  }

  await page.evaluate(() => (Math.random = () => 0.99)); // Only moves the first photo to the end.
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(page.locator("#status")).toHaveText("Shuffled");
  await expectPhotoColors(page, [colors[0]!, colors[2]!, colors[1]!], {}, sizes);
  await allPreviewsDrawn(page);
  for (const fraction of [0.05, 0.95]) {
    await expectColors(page, [[at(fraction), colors[0]!]]);
    expect(await photoColorIn(page, "Gallery", (x + width * fraction) / canvas.width, (y + height / 2) / canvas.height)).toBe(colors[0]);
  }
});

test("previews show photos cropped, and drawing them leaves the crop in the collage", async ({ page }) => {
  await startWithTallPhotos(page, 1, 1200);
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await page.locator("#collage").focus();
  const { frame } = await startCropping(page);
  await drag(page, { x: frame.x + 200, y: frame.y + frame.height - 5 }, { x: frame.x + 200, y: frame.y - 250 });
  await page.getByRole("button", { name: "Done" }).click();
  await allPreviewsDrawn(page);
  expect(isAlmost(await previewColor(page, "Gallery", 0.5, 0.5), BOTTOM)).toBe(true);
  await expectColors(page, [[middleOf(frame), BOTTOM]]);

  // Other previews are drawn again now, and the collage in between.
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await allPreviewsDrawn(page);
  await expectColors(page, [[middleOf(frame), BOTTOM]]);
});

test("previews follow a crop made or taken back without a drag", async ({ page }) => {
  await startWithTallPhotos(page, 1, 1200);
  await startCropping(page);
  const drawn = await countPreviews(page);
  await page.keyboard.press("ArrowDown");
  expect(await drawn()).toBeGreaterThan(0);
  const drawnAgain = await countPreviews(page);
  await page.locator("#undo").click();
  expect(await drawnAgain()).toBeGreaterThan(0);
});

test("with Keep layout on, previews cut the photos out like Honeycomb does, also before a blurred photo and in Freeform", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[300, 200], [300, 200]]));
  await importFinished(page, "2 photos");
  // It has no button yet, so this stands in for a click on one.
  await page.locator("#layout").evaluate((layout) => layout.dispatchEvent(new CustomEvent("valuechange", { detail: { value: "honeycomb" } })));
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  const collage = collageFrom({ ...startingChoices, layout: { kind: "honeycomb" } }, 2);
  const [x, y, width, height] = placePhotos([{ id: "0", width: 300, height: 200 }, { id: "1", width: 300, height: 200 }], collage) as unknown as [number, number, number, number];
  /** In the rectangle around the hexagon, but not in the hexagon. */
  const nextToIt = [(x + width * 0.06) / collage.canvas.width, (y + height * 0.06) / collage.canvas.height] as const;
  const middle = [(x + width / 2) / collage.canvas.width, (y + height / 2) / collage.canvas.height] as const;
  const check = async () => {
    await allPreviewsDrawn(page);
    expect(await photoColorIn(page, "Daydream", ...nextToIt)).toBe(colors[0]); // The first photo, blurred.
    expect(await previewColor(page, "Gallery", ...nextToIt)).toBe("#ffffff");
    expect(await photoColorIn(page, "Gallery", ...middle)).toBe(colors[0]);
  };
  await check();
  await page.getByRole("radio", { name: "Freeform" }).click();
  await check();
});

test("with Keep layout on, previews turn the photos like Scatter does", async ({ page }) => {
  const sizes = [[600, 400], [600, 400]] as [number, number][];
  await choose(page, await solidPhotos(page, sizes));
  await importFinished(page, "2 photos");
  await page.getByRole("radio", { name: "Scatter" }).click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await allPreviewsDrawn(page);
  const collage = collageFrom({ ...startingChoices, layout: { kind: "scatter" } }, 2);
  const { placements, angles } = placeLayout(sizes.map(([width, height], i) => ({ id: `${i}`, width, height })), collage);
  // Just inside a corner of the photo on top, where a straight one doesn't reach.
  const [x, y, width, height] = placements.subarray(4) as unknown as [number, number, number, number];
  const turn = (angles[1]! * Math.PI) / 180;
  expect(Math.abs(angles[1]!)).toBeGreaterThan(2);
  const [dx, dy] = [(Math.sign(turn) * width) / 2 * 0.95, (height / 2) * 0.985];
  const corner = { x: x + width / 2 + dx * Math.cos(turn) - dy * Math.sin(turn), y: y + height / 2 + dx * Math.sin(turn) + dy * Math.cos(turn) };
  expect(corner.y).toBeGreaterThan(y + height);
  expect(await photoColorIn(page, "Gallery", corner.x / collage.canvas.width, corner.y / collage.canvas.height)).toBe(colors[1]);
});

test("a preset with the first photo, blurred, behind the others shows in its preview what it gives", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(3).fill([200, 200])));
  await importFinished(page, "3 photos");
  await allPreviewsDrawn(page);
  expect(await photoColorIn(page, "Daydream", 0.03, 0.5)).toBe(colors[0]);
  // It goes behind the photos, not over them. Another background in use doesn't matter.
  await showGroupOf(page, "Backdrop");
  await allPreviewsDrawn(page);
  expect(new Set(await Promise.all([0.2, 0.5, 0.8].flatMap((x) => [0.3, 0.7].map((y) => photoColorIn(page, "Backdrop", x, y)))))).toEqual(new Set(colors.slice(0, 3)));
  await preset(page, "Daydream").click();
  await expect(page.locator("#background-summary")).toHaveText("Your photo, blurred");
  const { x, y } = await wholeCanvas(page);
  await expectColors(page, [[{ x: x + 5, y: y + 5 }, colors[0]!]]);
  expect(await undoTitle(page)).toBe("Undo: Preset");
});

for (const [size, smallest] of [[{ width: 320, height: 568 }, 110], [{ width: 360, height: 640 }, 150], [{ width: 390, height: 844 }, 230]] as const)
  test(`on a screen of ${size.width} by ${size.height}, the collage stays large next to the presets, and presets and settings are a tap apart`, async ({ page }) => {
    await page.setViewportSize(size);
    await choose(page, await solidPhotos(page, [[200, 200]]));
    await importFinished(page, "1 photo");
    const [presets, settings] = ["Presets", "Settings"].map((name) => page.locator("#panel-choice").getByRole("radio", { name })) as [Locator, Locator];
    await expect(presets).toBeChecked();
    await expect(page.locator("aside")).toBeHidden();
    expect((await wholeCanvas(page)).width).toBe(size.width - 32);
    await settings.click();
    await expect(page.locator("#presets")).toBeHidden();
    await openSection(page, "Size");
    await page.getByRole("radio", { name: "Story 9:16" }).click();
    expect((await wholeCanvas(page, { size: "Story 9:16" })).width).toBeGreaterThan(smallest * 0.6);
    await settings.press("ArrowLeft"); // To the filters.
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("button", { name: "Shuffle" })).toBeInViewport({ ratio: 1 });
    await expect(preset(page, "Gallery")).toBeInViewport({ ratio: 1 });
    expect((await wholeCanvas(page, { size: "Story 9:16" })).width).toBeGreaterThan(smallest);
    // One colored pixel near the edge: it is really drawn there.
    const { x, y, width, height } = await wholeCanvas(page, { size: "Story 9:16" });
    await expectColors(page, [[{ x: x + width / 2, y: y + height / 2 }, colors[0]!]]);
  });

test("Shuffle is in sight at every width, also next to the name of the person's own mix", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  await expect(page.locator("#preset-name")).toHaveText("Your own mix");
  for (const [width, height] of [[320, 568], [480, 320], [520, 320], [533, 320], [551, 320], [552, 320], [568, 320], [599, 340], [600, 340], [619, 340], [620, 340], [667, 375], [739, 360], [740, 360], [932, 430], [680, 900], [768, 1024], [880, 800], [881, 800], [900, 800], [960, 700], [1024, 768]] as const) {
    await page.setViewportSize({ width, height });
    const isOnTop = () => page.locator("#shuffle").evaluate((button) => {
      const { left, right, top, height } = button.getBoundingClientRect();
      return [left + 2, right - 2].every((x) => button.contains(document.elementFromPoint(x, top + height / 2)));
    });
    await expect.poll(isOnTop, `${width} x ${height}`).toBe(true); // The settings can lie over it.
  }
});

test("on small phones held sideways, nothing lies over the choices beside Shuffle, and presets are in sight", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  for (const [width, height] of [[480, 320], [533, 320], [568, 320], [619, 340], [640, 360], [667, 375], [740, 360], [799, 390], [844, 390], [879, 390], [880, 390], [960, 430]] as const) {
    await page.setViewportSize({ width, height });
    const covered = () => page.locator("#preset-controls").evaluate((controls) => [...controls.querySelectorAll<HTMLElement>("label, button")].filter((choice) => choice.checkVisibility({ visibilityProperty: true })).filter((choice) => {
      const { left, right, top, bottom } = choice.getBoundingClientRect();
      return ![left + 2, right - 2].every((x) => [top + 6, bottom - 6].every((y) => choice.contains(document.elementFromPoint(x, y))));
    }).map(({ textContent }) => textContent));
    await expect.poll(covered, `${width} x ${height}`).toEqual([]);
    await page.locator("#keep").click();
    await expect(page.getByRole("checkbox", { name: "Keep background" })).toBeInViewport({ ratio: 1 });
    await expect.poll(covered, `${width} x ${height}, opened`).toEqual([]);
    await page.keyboard.press("Escape");
    for (const preset of await page.locator("#preset-strip canvas").all().then((all) => all.slice(0, 2))) await expect(preset).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("radio", { name: "Rows" })).toBeInViewport({ ratio: 1 });
  }
});

test("on a phone, the names of the layouts don't touch when the browser has a larger smallest text size or a wider font", async ({ playwright, browserName, baseURL }) => {
  test.slow(); // More browsers, because only the start of one sets this.
  for (const [smallest, columns, letters] of [[0, [4, 5], ""], [16, [3, 4], ""], [20, [3, 3], ""], [16, [3, 4], "font-family: sans-serif; letter-spacing: 1px"]] as const) {
    test.skip(browserName !== "chromium", "It is about a setting of Chromium.");
    const browser = await playwright.chromium.launch({ args: ["--enable-unsafe-swiftshader", "--font-render-hinting=full", `--blink-settings=minimumFontSize=${smallest}`] });
    const page = await browser.newPage({ baseURL, viewport: { width: 320, height: 844 } });
    await page.goto("/");
    await choose(page, await solidPhotos(page, [[200, 200]]));
    await importFinished(page, "1 photo");
    await openSection(page, "Layout");
    await page.evaluate(() => document.fonts.ready);
    if (letters) await page.addStyleTag({ content: `#layout * { ${letters} }` });
    for (const [i, width] of [320, 390].entries()) {
      await page.setViewportSize({ width, height: 844 });
      const { room, seen, widest, narrowest } = await page.locator("#layout").evaluate((layout) => {
        const boxes = [...layout.querySelectorAll("ui-segmented-control-item")].map((item) => {
          const name = document.createRange();
          name.selectNodeContents([...item.childNodes].findLast((node) => node.textContent!.trim())!);
          return { item: item.getBoundingClientRect(), name: name.getBoundingClientRect() };
        });
        const { right } = layout.getBoundingClientRect();
        const widths = boxes.map(({ item }) => item.width);
        return {
          widest: Math.max(...widths), narrowest: Math.min(...widths),
          room: Math.min(...boxes.map(({ item, name }) => Math.min(name.left - item.left, item.right - name.right))),
          seen: boxes.filter(({ item }) => item.top === boxes[0]!.item.top && item.left < right - 8).map(({ item }) => item.right <= right),
        };
      });
      expect(room, `${smallest} px ${letters} in ${width}`).toBeGreaterThanOrEqual(1);
      expect(seen, `${smallest} px ${letters} in ${width}`).toHaveLength(columns[i]!);
      expect(widest - narrowest, "columns of one width").toBeLessThan(1);
      expect(seen.at(-1), `${smallest} px ${letters} in ${width}`).toBe(false); // Cut, so there is more.
    }
    await browser.close();
  }
});

for (const [smallest, columns] of [[0, 3], [20, 2]] as const)
  test(`on a computer, the names of the layouts have room in ${columns} columns with a smallest text size of ${smallest} px`, async ({ playwright, browserName, baseURL }) => {
    test.skip(browserName !== "chromium", "It is about a setting of Chromium.");
    const browser = await playwright.chromium.launch({ args: ["--enable-unsafe-swiftshader", "--font-render-hinting=full", `--blink-settings=minimumFontSize=${smallest}`] });
    const page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } });
    await page.goto("/");
    await choose(page, await solidPhotos(page, [[200, 200]]));
    await importFinished(page, "1 photo");
    await page.evaluate(() => document.fonts.ready);
    const { room, across, isInside } = await page.locator("#layout").evaluate((layout) => {
      const items = [...layout.querySelectorAll("ui-segmented-control-item")];
      const boxes = items.map((item) => item.getBoundingClientRect());
      return {
        room: Math.min(...items.map((item, i) => {
          const name = document.createRange();
          name.selectNodeContents([...item.childNodes].findLast((node) => node.textContent!.trim())!);
          const { left, right } = name.getBoundingClientRect();
          return Math.min(left - boxes[i]!.left, boxes[i]!.right - right);
        })),
        across: boxes.filter(({ top }) => top === boxes[0]!.top).length,
        isInside: Math.max(...boxes.map(({ right }) => right)) <= layout.getBoundingClientRect().right + 0.5,
      };
    });
    expect(room).toBeGreaterThanOrEqual(1);
    expect(across).toBe(columns);
    expect(isInside).toBe(true);
    await browser.close();
  });

test("in a narrow window all layouts are in sight, also with large text", async ({ playwright, browserName, baseURL }) => {
  test.slow();
  for (const smallest of [0, 16, 18, 20, 22, 24]) {
    test.skip(browserName !== "chromium", "It is about a setting of Chromium.");
    const browser = await playwright.chromium.launch({ args: ["--enable-unsafe-swiftshader", `--blink-settings=minimumFontSize=${smallest}`] });
    const page = await browser.newPage({ baseURL, viewport: { width: 480, height: 900 } });
    await page.goto("/");
    await choose(page, await solidPhotos(page, [[200, 200]]));
    await importFinished(page, "1 photo");
    await openSection(page, "Layout");
    for (let width = 480; width < 600; width += 7) {
      await page.setViewportSize({ width, height: 900 });
      const outside = await page.locator("#layout").evaluate((layout) => {
        const { left, right } = layout.getBoundingClientRect();
        return [...layout.children].filter((item) => item.getBoundingClientRect().left < left || item.getBoundingClientRect().right > right).map((item) => item.textContent!.trim());
      });
      expect(outside, `${smallest} px in ${width}`).toEqual([]);
    }
    await browser.close();
  }
});

test("on a phone the layouts are in two rows that show there are more, also the photomosaic, and the chosen one is always in sight", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await choose(page, await solidPhotos(page, Array(12).fill([200, 200])));
  await importFinished(page, "12 photos");
  await page.getByRole("radio", { name: "Settings" }).click();
  const row = page.locator("#layout");
  const tile = (name: string) => row.getByRole("radio", { name, exact: true });
  const cut = () => row.evaluate((row) => {
    const { right } = row.getBoundingClientRect();
    const last = [...row.children].map((tile) => tile.getBoundingClientRect()).findLast(({ left }) => left < right)!;
    return Math.min(1, (right - last.left) / last.width);
  });
  for (const [width, height] of [[320, 568], [360, 740], [384, 740], [385, 740], [390, 844], [430, 932], [480, 900], [520, 900], [568, 320], [667, 375], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(cut, `${width} x ${height}`).toBeCloseTo(width >= 480 && height > 520 ? 1 : 0.5, 1); // There all fit.
    expect(await row.evaluate((row) => [...row.children].filter((tile) => tile.scrollWidth > tile.clientWidth).map((tile) => tile.textContent!.trim())), `${width} x ${height}`).toEqual([]);
    // On a low one, Size and Adjust above it leave only the first row in sight.
    if (height < 800) await page.locator("#layout-section > summary").evaluate((line) => line.scrollIntoView());
    for (const name of ["Rows", "Photomosaic"]) await expect(tile(name), `${width} x ${height}`).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await tile("Rows").press("ArrowRight");
  for (const name of ["Patchwork", "Large photos", "Scatter", "Photomosaic", "Honeycomb", "Circles", "Shape", "Freeform"]) {
    await page.keyboard.press("ArrowRight");
    await expect(tile(name)).toBeFocused();
    await expect(tile(name)).toBeInViewport({ ratio: 1 });
  }
  for (const [width, height, least] of [[390, 844, 1], [360, 640, 0.6], [320, 568, 0.3], [844, 390, 1], [667, 375, 0.9]] as const) {
    await page.setViewportSize({ width, height });
    await tile("Rows").click();
    await page.locator("aside").evaluate((settings) => (settings.scrollTop = 0));
    await tile("Photomosaic").click();
    await expect(page.locator("#formed-photos")).toBeInViewport({ ratio: least });
    await expect(tile("Photomosaic")).toBeInViewport({ ratio: 1 });
  }
  // Nothing scrolls back what the person scrolled.
  await expect(page.locator("#export")).toBeEnabled();
  await page.locator("aside").evaluate((settings) => (settings.scrollTop = 0));
  await page.locator("#formed-photos input").nth(2).evaluate((input: HTMLInputElement) => input.click());
  await expect(page.locator("#export")).toBeEnabled();
  expect(await page.locator("aside").evaluate((settings) => settings.scrollTop)).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  // Also when something else chooses it, or while the row can't be seen.
  await page.getByRole("radio", { name: "Presets" }).click();
  await page.locator("#preset-strip").getByRole("radio").first().click();
  await page.getByRole("radio", { name: "Settings" }).click();
  await expect(row.locator("[data-checked]")).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(tile("Photomosaic")).toBeInViewport({ ratio: 1 });
});

test("on the smallest phones held sideways, the number of photos and the size lie over no button", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await showSettings(page);
  await openSection(page, "Size");
  await page.locator("#size").getByRole("radio", { name: "70 × 100 cm" }).click(); // The longest.
  for (const [width, height] of [[480, 320], [500, 320], [533, 320], [552, 320], [568, 320], [579, 320], [580, 320], [599, 340], [600, 340]] as const) {
    await page.setViewportSize({ width, height });
    const hidden = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#show-size, #show-all-photos, #zoom button, header button")].filter((button) => {
      const { left, right, top, height, width } = button.getBoundingClientRect();
      return width > 0 && ![left + 2, right - 2].every((x) => button.contains(document.elementFromPoint(x, top + height / 2)));
    }).map(({ id, ariaLabel }) => id || ariaLabel));
    await expect.poll(hidden, `${width} x ${height}`).toEqual([]);
    await expect(page.locator("#photo-count")).toBeInViewport({ ratio: 1 });
    // The boxes around them don't touch either.
    const [facts, zoom] = [await boxOf(page, "#collage-facts"), await boxOf(page, "#zoom")];
    expect(facts.y + facts.height < zoom.y || facts.x + facts.width < zoom.x, `${width} x ${height}`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect((await boxOf(page, "#show-size")).height).toBeGreaterThanOrEqual(44);
  }
});

test("on a phone held sideways, a save leaves the collage as large as it was", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  for (const [width, height] of [[568, 320], [667, 375], [844, 390]] as const) {
    await page.setViewportSize({ width, height });
    await nextFrame(page);
    const before = await boxOf(page, "#picked-ring");
    await page.evaluate(() => (document.getElementById("saving")!.hidden = false));
    await expect(page.locator("#presets")).toBeHidden();
    await nextFrame(page);
    await nextFrame(page);
    const [ring, message, toolbar] = [await boxOf(page, "#picked-ring"), await boxOf(page, "#saving"), await boxOf(page, "#photo-toolbar")];
    expect(ring.height, `${width}`).toBeGreaterThanOrEqual(before.height);
    expect(ring.y + ring.height).toBeLessThan(message.y);
    expect(message.y + message.height).toBeLessThan(toolbar.y);
    expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(height);
    await page.evaluate(() => (document.getElementById("saving")!.hidden = true));
    await expect(page.locator("#presets")).toBeVisible();
  }
});

test("on the smallest phone held sideways, the collage is next to the settings", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await expect(page.locator("#panel-choice")).toBeHidden();
  await expect(page.locator("aside")).toBeVisible();
  await expect(page.locator("#presets")).toBeVisible();
  await expect(page.getByRole("button", { name: "Shuffle" })).toBeInViewport({ ratio: 1 });
  expect((await wholeCanvas(page)).width).toBeGreaterThan(150);
});

test("Shuffle changes the order and the look in one undo step, except for a locked photo", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(3).fill([200, 200])));
  await importFinished(page, "3 photos");
  const [first] = (await photoMiddles(page, 3)) as [Point];
  await page.mouse.click(first.x, first.y);
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(page.locator("#status")).toHaveText("Shuffled");
  await expectPhotoColors(page, [colors[0]!, colors[2]!, colors[1]!]);
  expect(await undoTitle(page)).toBe("Undo: Shuffle");
  await page.keyboard.press("Control+z");
  await expectPhotoColors(page, colors.slice(0, 3));
  expect(await undoTitle(page)).toBe("Undo: Keep background");
});

test("presets work with the keyboard, and wait while the view moves", async ({ page }) => {
  test.setTimeout(60_000); // It goes through the presets one by one.
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  await allPreviewsDrawn(page);
  await preset(page, "Gallery").focus();
  for (let i = 0; i < presetsInAll.findIndex(({ id }) => id === "sunshine"); i++) {
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("#preset-strip").getByRole("radio", { checked: true })).toBeInViewport({ ratio: 1 });
  }
  await expect(preset(page, "Sunshine")).toBeFocused();
  await expect(preset(page, "Sunshine")).toBeChecked();
  await expect(preset(page, "Sunshine")).toBeInViewport({ ratio: 1 });
  const drawn = await countPreviews(page);
  // A click and a wheel turn in one go, so both reach the same frame.
  const drawnWhileMoving = await page.evaluate(async () => {
    document.querySelector<HTMLElement>("#keep-layout")!.click();
    const canvas = document.querySelector("#collage")!;
    for (let i = 0; i < 10; i++) {
      canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 3, ctrlKey: true, cancelable: true }));
      await new Promise(requestAnimationFrame);
    }
    return (window as unknown as { previews: number }).previews;
  });
  expect(drawnWhileMoving).toBe(0);
  expect(await drawn()).toBe(presetsInAll.length - 1); // Sunshine already looks like this.
});

test("a photo shown large is drawn from the original's own pixels", async ({ page }) => {
  await page.goto("/?stats");
  // Neither loses height, so the line between the colors stays in the middle. A panorama too: its thumbnail holds few of the pixels needed.
  for (const [width, height] of [[2400, 1500], [4000, 1000]] as const) {
    await choose(page, await generatePhotos(page, [{ name: "halves.jpg", width, height, color: "#2050d0", topColor: "#ffffff" }]));
    await importFinished(page, "1 photo");
    const { x, y, width: canvasWidth, height: canvasHeight } = await wholeCanvas(page);
    const middle = { x: x + canvasWidth / 2, y: y + canvasHeight / 2 };
    // From the thumbnail, these two would be a mix of both colors.
    await expectColors(page, [[{ x: middle.x, y: middle.y - 2 }, "#ffffff"], [{ x: middle.x, y: middle.y + 2 }, "#2050d0"]]);
    expect(await sharperCopyCount(page)).toBe(1);
    await removeAllPhotos(page);
    await expect.poll(() => sharperCopyCount(page)).toBe(0);
  }
});

test("photos don't get sharper during a drag, and do after it", async ({ page }) => {
  await page.goto("/?stats");
  await choose(page, await solidPhotos(page, Array(4).fill([1200, 1200])));
  const { x, y, width, height } = (await (await adjusting(page, "Gap")).track.boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await importFinished(page, "4 photos");
  await page.waitForTimeout(600);
  expect(await sharperCopyCount(page)).toBe(0);
  await page.mouse.up();
  await expect.poll(() => sharperCopyCount(page)).toBe(4);
});

test("photos get sharper after zooming, panning, enlarging the window and losing the graphics context", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.goto("/?stats");
  await sharpAfter(page, async () => {
    await choose(page, await solidPhotos(page, Array(24).fill([1200, 1200])));
    await importFinished(page, "24 photos");
  });
  expect(await sharperCopyCount(page)).toBe(0); // Small enough for the thumbnails.

  // With the keyboard, because letting go of a button makes photos sharper too. All at once: on a slow machine, photos could
  // be still for long enough between two presses, when none is large yet.
  await sharpAfter(page, () => page.evaluate(() => {
    for (let i = 0; i < 6; i++) document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }));
  }));
  expect(await sharperCopyCount(page)).toBeGreaterThan(0);

  await page.mouse.move(300, 300);
  await sharpAfter(page, () => page.mouse.wheel(300, 0));
  // Zoomed in, a larger window shows more photos at the same size.
  await sharpAfter(page, () => page.setViewportSize({ width: 1400, height: 900 }));

  await sharpAfter(page, () => page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>("#collage")!;
    const context = canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    const lost = new Promise((resolve) => canvas.addEventListener("webglcontextlost", resolve, { once: true }));
    context.loseContext();
    await lost;
    await new Promise((resolve) => setTimeout(resolve)); // It can't be restored during the event.
    context.restoreContext();
  }));
  expect(await sharperCopyCount(page)).toBeGreaterThan(0);
});

test("a photo whose file is gone keeps its small picture", async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const [photo] = await solidPhotos(page, [[1200, 1200]]);
    const path = join(folder, "gone.jpg");
    await writeFile(path, photo!.buffer);
    const { x, y } = (await page.locator("#stage").boundingBox())!;
    await page.locator("#choose-photos").setInputFiles(path);
    await page.mouse.move(x + 100, y + 100);
    await page.mouse.down(); // Holds the sharper copy back until the file is gone.
    await importFinished(page, "1 photo");
    await rm(path);
    await page.mouse.up();
    await page.waitForFunction(() => performance.getEntriesByName("photos-sharp").length > 0 || null);
    await expectPhotoColors(page, [colors[0]!]);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a second photo becomes large, and the large ones can be in the middle", async ({ page }) => {
  const seen = [...colors, "#101060"];
  await choose(page, await generatePhotos(page, seen.map((color, i) => ({ name: `photo ${i}.jpg`, width: 200, height: 200, color }))));
  await importFinished(page, "13 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  const corner = { layout: { kind: "feature", at: "corner" } } as const;
  await expectPhotoColors(page, seen, corner);
  await page.getByRole("radio", { name: "In the middle" }).click();
  await expectPhotoColors(page, seen, { layout: { kind: "feature", at: "center" } });
  const [middle] = await photoMiddles(page, 13, { layout: { kind: "feature", at: "center" } });
  const whole = await wholeCanvas(page);
  expect(middle!.x).toBeCloseTo(whole.x + whole.width / 2, 0);
  await expect(page.locator("#stays-in-corner")).toBeHidden();
  // It is still in the middle after a look at another layout.
  await page.getByRole("radio", { name: "Scatter" }).click();
  await expect(page.locator("#large-photo")).toBeHidden();
  await page.getByRole("radio", { name: "Large photos" }).click();
  await expect(page.getByRole("radio", { name: "In the middle" })).toBeChecked();
  await expectPhotoColors(page, seen, { layout: { kind: "feature", at: "center" } });
  // Also when undo went past that and back.
  for (const name of ["Undo", "Undo", "Undo"]) await page.getByRole("button", { name }).click();
  await expect(page.getByRole("radio", { name: "In the corner" })).toBeChecked();
  for (const name of ["Redo", "Redo"]) {
    await page.getByRole("button", { name }).click();
    await nextFrame(page); // The settings follow what is drawn.
  }
  await page.getByRole("radio", { name: "Large photos" }).click();
  await expect(page.getByRole("radio", { name: "In the middle" })).toBeChecked();
  await page.getByRole("radio", { name: "In the corner" }).click();
  await expectPhotoColors(page, seen, corner); // Drawn before it is clicked.

  const large = page.getByRole("button", { name: "Make large" });
  const fifth = (await photoMiddles(page, 13, corner))[4]!;
  await page.mouse.click(fifth.x, fifth.y);
  await large.click();
  // It is another large one, next to the first.
  await expect(page.locator("#status")).toHaveText("Large, 2 of 4");
  const both = { layout: { kind: "feature", at: "corner", large: 2 } } as const;
  await expect(page.locator("#photo-note")).toBeHidden({ timeout: 15_000 }); // It covers a color.
  await expectPhotoColors(page, seen.with(1, seen[4]!).with(4, seen[1]!), both);
  await expect(large).toBeHidden();
  await expect(page.locator("#picked-ring")).toBeVisible();
  await expect(page.locator("#collage")).toBeFocused();
  // Without the first one it is the large one.
  const [first] = await photoMiddles(page, 13, both);
  await page.mouse.click(first!.x, first!.y);
  await page.getByRole("button", { name: "Make small" }).click();
  await expect(page.locator("#photo-note")).toBeHidden({ timeout: 15_000 });
  await expectPhotoColors(page, [seen[4]!, seen[0]!, ...seen.slice(2, 4), seen[1]!, ...seen.slice(5)], corner);
  // One always is.
  await page.mouse.click(first!.x, first!.y);
  await page.getByRole("button", { name: "Make small" }).click({ force: true });
  await expect(page.locator("#photo-note")).toContainText("One photo is always large here");
  // A locked one keeps its size.
  await page.getByRole("button", { name: "Lock place" }).click();
  await expect(page.getByRole("button", { name: "Make small" })).toBeDisabled();
  await page.getByRole("radio", { name: "Rows" }).click();
  await expect(large).toBeDisabled();
  await expect(page.locator("#large-photo")).toBeHidden();
});

for (const [count, size] of [[12, "Photo 3:2"], [60, "Story 9:16"], [300, "Photo 3:2"]] as const)
  test(`three favourites of ${count} photos are large on ${size}, also after Shuffle, a preset, undo and a reload`, async ({ page }) => {
    test.slow();
    const favourites = ["#ff0000", "#00c000", "#0000ff"];
    await choose(page, await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: 300, height: i % 3 ? 200 : 400, color: favourites[[2, 7, 10].indexOf(i)] ?? "#c0c0c0" }))));
    await expect(page.locator("#status")).toContainText("Added", { timeout: 60_000 }); // 300 take a while on a busy computer.
    await importFinished(page, `${count} photos`);
    await showSettings(page);
    await page.locator("summary:has(#size-summary)").click();
    await page.getByRole("radio", { name: size }).click();
    /** What part of the canvas each favourite fills, among those that fill at least 6%. The largest small one fills less. */
    const large = async () => (await whereColorsAre(page, favourites, { size })).filter(({ part }) => part > 0.06).length;
    const most = count === 12 ? 4 : 6;
    for (const [i, color] of favourites.entries()) {
      await nextFrame(page);
      const { middle } = (await whereColorsAre(page, [color], { size }))[0]!;
      await page.mouse.click(middle.x, middle.y);
      await page.getByRole("button", { name: "Make large" }).click();
      const news = i === 0 ? `Layout changed to Large photos, 1 of ${most}` : `Large, ${i + 1} of ${most}`;
      await expect(page.locator("#status")).toHaveText(news);
      await expect(page.locator("#photo-note")).toHaveText(news);
      await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Make large");
      await expect(page.locator("#picked-ring")).toBeVisible();
      await expect.poll(large).toBe(i + 1);
    }
    await page.keyboard.press("Escape");
    // The change of layout was part of the first step.
    for (let i = 0; i < 3; i++) await page.locator("#undo").click();
    await expect(page.locator("#layout-summary")).toContainText("Rows");
    for (let i = 0; i < 3; i++) await page.locator("#redo").click();
    await expect.poll(large).toBe(3);
    // Most looks that Shuffle has for others have no large photos.
    for (let i = 0; i < 5; i++) {
      await page.getByRole("button", { name: "Shuffle" }).click();
      await nextFrame(page);
      await expect(page.locator("#layout-summary")).toContainText("Large photos");
    }
    await page.locator("summary:has(#layout-summary)").click();
    // Shuffle can choose wide spaces, which leave less than those 6% for a large one.
    for (const name of ["Gap", "Padding"] as const) await (await adjusting(page, name)).slider.press("Home");
    await expect.poll(large).toBe(3);
    await page.locator("#preset-strip").getByRole("radio", { name: "Centerpiece" }).click();
    await expect(page.locator("#layout-summary")).toContainText("Large photos");
    await expect.poll(large).toBe(3);
    await kept(page);
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText(`${count} photos`);
    await expect.poll(large, { timeout: 30_000 }).toBe(3); // 300 photos come one after the other, for some seconds on a busy computer.
  });

test("the sizes of the large photos are found right after choosing their place, before anybody can drag the slider", async ({ page }) => {
  await page.clock.install();
  await choose(page, await generatePhotos(page, Array.from({ length: 40 }, (_, i) => ({ name: `${i}.jpg`, width: 300, height: i % 3 ? 200 : 400, color: "#c0c0c0" }))));
  await importFinished(page, "40 photos");
  await showSettings(page);
  await page.getByRole("radio", { name: "Large photos" }).click();
  const slider = page.locator("#large-size");
  const ends = () => slider.evaluate((slider: HTMLElementTagNameMap["ui-slider"]) => `${slider.min} to ${slider.max}`);
  await slider.scrollIntoViewIfNeeded();
  await expect.poll(ends).not.toBe("-100 to 100");
  await page.clock.pauseAt(Date.now() + 60_000);
  await slider.evaluate((slider: HTMLElementTagNameMap["ui-slider"]) => Object.assign(slider, { min: -99, max: 99 }));
  await page.getByRole("radio", { name: "In the middle" }).click();
  await page.clock.runFor(100);
  expect(await ends()).not.toBe("-99 to 99");
});

test("the large photos spread over the collage and get larger and smaller, also after another layout, undo and a reload", async ({ page }) => {
  test.slow();
  const favourites = ["#ff0000", "#00c000", "#0000ff"];
  await choose(page, await generatePhotos(page, Array.from({ length: 40 }, (_, i) => ({ name: `${i}.jpg`, width: 300, height: i % 3 ? 200 : 400, color: favourites[i] ?? "#c0c0c0" }))));
  await importFinished(page, "40 photos");
  await showSettings(page);
  await page.getByRole("radio", { name: "Large photos" }).click();
  const size = page.getByRole("slider", { name: "Size of the large photos" });
  const shownSize = page.locator("#large-size ui-slider-value");
  await expect(shownSize).toHaveText("Usual");
  await page.getByRole("radio", { name: "Spread", exact: true }).click();
  await expect(page.locator("#spreads-several")).toBeVisible();
  for (const color of favourites.slice(1)) {
    const { middle } = (await whereColorsAre(page, [color]))[0]!;
    await page.mouse.click(middle.x, middle.y);
    await page.getByRole("button", { name: "Make large" }).click();
  }
  await expect(page.locator("#status")).toHaveText("Large, 3 of 6");
  await expect(page.locator("#spreads-several")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator("#photo-note")).toBeHidden({ timeout: 15_000 });
  const parts = async () => (await whereColorsAre(page, favourites)).reduce((sum, { part }) => sum + part, 0);
  const usual = await parts();
  // Apart from each other: in the middle of all three is another photo or more.
  const middles = (await whereColorsAre(page, favourites)).map(({ middle }) => middle);
  const { width } = await wholeCanvas(page);
  for (const [i, one] of middles.entries()) for (const other of middles.slice(i + 1)) expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeGreaterThan(width / 4);

  // The slider ends where the collage has room for no smaller or larger ones.
  await expect.poll(() => size.getAttribute("min")).not.toBe("-100");
  await size.press("Home");
  await expect(shownSize).toHaveText(/^-\d+$/);
  const smallest = (await shownSize.textContent())!;
  await expect.poll(parts).toBeLessThan(usual * 0.9);
  const least = await parts();
  await size.press("End");
  await expect(shownSize).toHaveText(/^\+\d+$/);
  await expect.poll(parts).toBeGreaterThan(usual * 1.1);
  await page.locator("#undo").click();
  await expect(shownSize).toHaveText(smallest);
  await page.getByRole("radio", { name: "Scatter" }).click();
  await page.getByRole("radio", { name: "Large photos" }).click();
  await expect(page.getByRole("radio", { name: "Spread", exact: true })).toBeChecked();
  await expect(shownSize).toHaveText(smallest);
  await expect.poll(parts).toBeCloseTo(least, 2);
  await kept(page);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("40 photos");
  await expect.poll(parts).toBeCloseTo(least, 2);
  await expect(shownSize).toHaveText(smallest);
});

test("the large photo is back in the place and size it had last, also when the steps are faster than the drawing", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(7).fill([200, 200])));
  await importFinished(page, "7 photos");
  await showSettings(page);
  const layout = (name: string) => page.locator("#layout").getByRole("radio", { name });
  await layout("Large photos").click();
  await page.getByRole("slider", { name: "Size of the large photos" }).press("End");
  await page.getByRole("radio", { name: "In the middle" }).click();
  await nextFrame(page);
  const chosen = async () => ({ place: await page.locator("#large-at").getByRole("radio", { checked: true }).textContent(), size: await page.locator("#large-size ui-slider-value").textContent() });
  const middle = await chosen();
  await page.getByRole("radio", { name: "In the corner" }).click();
  await page.getByRole("slider", { name: "Size of the large photos" }).press("Home");
  await nextFrame(page);
  expect(await chosen()).not.toEqual(middle);

  // All in one go, so nothing is drawn in between: back to the middle, to another layout, and to the large photo again.
  await page.evaluate(() => {
    const press = (selector: string) => document.querySelector<HTMLElement>(selector)!.click();
    for (const step of ["#undo", "#undo", '#layout [value="grid"]', '#layout [value="feature"]']) press(step);
  });
  await nextFrame(page);
  await expect(layout("Large photos")).toBeChecked();
  expect(await chosen()).toEqual(middle);
});

test("each step of the slider for the large photos makes them larger, by keyboard and by hand, and says how large they are", async ({ page }) => {
  test.slow();
  await choose(page, await generatePhotos(page, Array.from({ length: 30 }, (_, i) => ({ name: `${i}.jpg`, width: 300, height: [200, 400, 300][i % 3]!, color: i ? "#c0c0c0" : "#ff0000" }))));
  await importFinished(page, "30 photos");
  await showSettings(page);
  await page.getByRole("radio", { name: "Large photos" }).click();
  const size = page.getByRole("slider", { name: "Size of the large photos" });
  const shownSize = page.locator("#large-size ui-slider-value");
  await page.locator("#large-size").scrollIntoViewIfNeeded(); // It finds its ends only in sight.
  await expect.poll(() => size.getAttribute("min")).not.toBe("-100");
  const part = async () => (await whereColorsAre(page, ["#ff0000"]))[0]!.part;
  await size.press("Home");
  await nextFrame(page);
  const [first, last] = [Number(await size.getAttribute("min")), Number(await size.getAttribute("max"))];
  expect(last - first).toBeGreaterThan(2);
  expect(last - first).toBeLessThan(25);
  const seen: { shown: string; part: number }[] = [];
  for (let step = first; step <= last; step++) {
    await expect(size).toHaveValue(`${step}`);
    seen.push({ shown: (await shownSize.textContent())!, part: await part() });
    await size.press("ArrowRight");
    await nextFrame(page);
  }
  for (const [i, { shown, part }] of seen.entries()) {
    expect(shown).toMatch(first + i === 0 ? /^Usual$/ : first + i < 0 ? /^-\d+$/ : /^\+\d+$/);
    if (i > 0) expect(part, `from ${seen[i - 1]!.shown} to ${shown}`).toBeGreaterThan(seen[i - 1]!.part * 1.02);
  }
  expect(new Set(seen.map(({ shown }) => shown)).size).toBe(seen.length);

  // By hand it goes to the same sizes, in even steps.
  const track = (await page.locator("#large-size ui-slider-track").boundingBox())!;
  await page.mouse.move(track.x + track.width, track.y + track.height / 2);
  await page.mouse.down();
  for (const i of [seen.length - 2, 1]) {
    await page.mouse.move(track.x + (track.width * (i + 0.3)) / (seen.length - 1), track.y + track.height / 2, { steps: 4 });
    await expect(shownSize).toHaveText(seen[i]!.shown);
    await nextFrame(page);
    expect(await part()).toBeCloseTo(seen[i]!.part, 3);
  }
  await page.mouse.up();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(shownSize).toHaveText(seen.at(-1)!.shown);
});

test("the slider for the large photos finds its ends only while it is in sight", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array.from({ length: 9 }, (_, i) => (i % 3 ? [300, 200] : [200, 300]))));
  await importFinished(page, "9 photos");
  await showSettings(page);
  // At once, before it starts to look for them.
  await page.getByRole("radio", { name: "Large photos" }).evaluate((radio: HTMLElement) => {
    radio.click();
    document.querySelector<HTMLElement>("summary:has(#layout-summary)")!.click();
  });
  await expect(page.locator("#layout-summary")).toContainText("Large photos");
  const size = page.locator("#large-size");
  await expect(size).toBeHidden();
  await page.waitForTimeout(1500);
  await expect(size).toHaveJSProperty("min", -100);
  await page.locator("summary:has(#layout-summary)").click();
  await size.scrollIntoViewIfNeeded();
  await expect.poll(() => size.evaluate(({ min }: HTMLElementTagNameMap["ui-slider"]) => min)).toBeGreaterThan(-100);
});

test("with three photos, the panel says that a spread one stays in the corner, and with more that it is in the middle", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(3).fill([300, 200])));
  await importFinished(page, "3 photos");
  await showSettings(page);
  await page.getByRole("radio", { name: "Large photos" }).click();
  await page.getByRole("radio", { name: "Spread", exact: true }).click();
  await expect(page.locator("#stays-in-corner")).toBeVisible();
  await expect(page.locator("#spreads-several")).toBeHidden();
  await choose(page, await solidPhotos(page, Array(17).fill([300, 200])));
  await importFinished(page, "20 photos");
  await expect(page.locator("#spreads-several")).toBeVisible();
  await expect(page.locator("#stays-in-corner")).toBeHidden();
});

test("Make large says why when enough photos are large, and Make small makes room", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(9).fill([200, 200])));
  await importFinished(page, "9 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  await nextFrame(page); // A click goes by the layout that is on screen.
  const note = page.locator("#photo-note");
  const pickLast = async (large: number) => {
    await nextFrame(page);
    const at = (await photoMiddles(page, 9, { layout: { kind: "feature", at: "corner", ...(large > 1 && { large }) } })).at(-1)!;
    await page.mouse.click(at.x, at.y);
  };
  for (const large of [1, 2]) {
    await pickLast(large);
    await page.getByRole("button", { name: "Make large" }).click();
    await expect(note).toHaveText(`Large, ${large + 1} of 3`);
  }
  await pickLast(3);
  const makeLarge = page.getByRole("button", { name: "Make large" });
  await expect(makeLarge).toHaveAttribute("aria-disabled", "true");
  await makeLarge.click({ force: true });
  await expect(note).toHaveText("3 photos are large already, the most with 9 photos. Make one small first.");
  await expect(page.locator("#status")).toHaveText((await note.textContent())!);
  // In another layout none looks large, so the reason leads to the one where it can be made small.
  await page.getByRole("radio", { name: "Rows" }).click();
  await expect(makeLarge).toHaveAttribute("title", "Large photos already has 3 large ones. Choose that layout to make one small.");
  await page.getByRole("radio", { name: "Large photos" }).click();
  await nextFrame(page);
  const [first] = await photoMiddles(page, 9, { layout: { kind: "feature", at: "corner", large: 3 } });
  await page.mouse.click(first!.x, first!.y);
  await page.getByRole("button", { name: "Make small" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Make small");
  await expect(note).toHaveText("Small again");
  await pickLast(2);
  await expect(makeLarge).not.toHaveAttribute("aria-disabled", "true");
  await page.getByRole("button", { name: "Move and resize" }).click();
  await expect(makeLarge).toBeHidden(); // In Freeform, every photo has its own size.
});

test("with five photos only one can be large, and it takes turns", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(5).fill([200, 200])));
  await importFinished(page, "5 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  await nextFrame(page); // A click goes by the layout that is on screen.
  const layout = { layout: { kind: "feature", at: "corner" } } as const;
  const [first, , , fourth] = await photoMiddles(page, 5, layout);
  await page.mouse.click(fourth!.x, fourth!.y);
  await page.getByRole("button", { name: "Make large" }).click();
  await expect(page.locator("#status")).toHaveText("Large");
  await expect(page.locator("#photo-note")).toBeHidden({ timeout: 15_000 }); // It covers a color.
  await expectPhotoColors(page, colors.slice(0, 5).with(0, colors[3]!).with(3, colors[0]!), layout);
  // A locked one doesn't give its place up.
  await page.mouse.click(first!.x, first!.y);
  await page.getByRole("button", { name: "Lock place" }).click();
  await page.mouse.click(fourth!.x, fourth!.y);
  await page.getByRole("button", { name: "Make large" }).click();
  await expect(page.locator("#photo-note")).toHaveText("This photo is locked");
});

test("the undo button names what was pressed: Make large, also after Replace, and Swap", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(9).fill([200, 200])));
  await importFinished(page, "9 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  await nextFrame(page); // A click goes by the layout that is on screen.
  const at = (await photoMiddles(page, 9, { layout: { kind: "feature", at: "corner" } }))[5]!;
  const undo = page.locator("#undo");
  await page.mouse.click(at.x, at.y);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace with another photo" }).click();
  await (await chooser).setFiles((await generatePhotos(page, [{ name: "new.jpg", width: 200, height: 200, color: "#101010" }]))[0]!);
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await expect(undo).toHaveAttribute("title", "Undo: Replace photo");
  await page.getByRole("button", { name: "Make large" }).click();
  await expect(undo).toHaveAttribute("title", "Undo: Make large");
  await undo.click();
  await expect(undo).toHaveAttribute("title", "Undo: Replace photo");
  await page.getByRole("button", { name: "Swap" }).click();
  const third = (await photoMiddles(page, 9, { layout: { kind: "feature", at: "corner" } }))[2]!;
  await page.mouse.click(third.x, third.y);
  await expect(undo).toHaveAttribute("title", "Undo: Swap photos");
});

test("Shuffle leaves the photo that was made large in its place, but not one that is only there by order", async ({ page }) => {
  test.slow(); // Many screenshots.
  const { places, orders, makeLarge, expectLargeToChange } = await startShufflingOneLarge(page);
  await expectLargeToChange();
  const large = await makeLarge(6);
  const after = await orders(4);
  expect(after.map(([first]) => first)).toEqual(Array(4).fill(large));
  expect(new Set(after.map((order) => order.join())).size).toBeGreaterThan(1);
  // Once another photo is dragged into its place, nothing is held, also when it is large again.
  await drag(page, places[0]!, places[5]!);
  await expectLargeToChange();
  await drag(page, places[0]!, places[(await colorsAt(page, places)).indexOf(large)]!);
  expect((await colorsAt(page, places))[0]).toBe(large);
  await expectLargeToChange();
});

test("Shuffle doesn't hold a photo that was made small again, and undo brings back the one before", async ({ page }) => {
  test.slow(); // Many screenshots.
  const { orders, makeLarge } = await startShufflingOneLarge(page);
  const first = await makeLarge(6);
  const second = await makeLarge(3);
  expect(second).not.toBe(first);
  expect((await orders(3)).map(([large]) => large)).toEqual(Array(3).fill(second));
  for (let i = 0; i < 5; i++) await page.keyboard.press("Control+z"); // The shuffles, Make small and Make large.
  expect((await orders(3)).map(([large]) => large)).toEqual(Array(3).fill(first));
});

test("after a reload, Shuffle still leaves the photo that was made large in its place", async ({ page }) => {
  test.slow(); // Many screenshots.
  const { orders, makeLarge } = await startShufflingOneLarge(page);
  const large = await makeLarge(6);
  await kept(page);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("12 photos");
  await nextFrame(page);
  expect((await orders(4)).map(([first]) => first)).toEqual(Array(4).fill(large));
});

test("zoomed in, Make large shows all of the photo in its new place", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(60).fill([200, 200])));
  await importFinished(page, "60 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  await nextFrame(page); // A click goes by the layout that is on screen.
  const places = await photoMiddles(page, 60, { layout: { kind: "feature", at: "corner" } });
  const small = places.at(-1)!;
  await zoomInAt(page, small, 12);
  const level = await zoomLevel(page);
  await page.mouse.click(small.x, small.y);
  await page.getByRole("button", { name: "Make large" }).click();
  await nextFrame(page);
  const [ring, stage, toolbar] = [await boxOf(page, "#picked-ring"), await boxOf(page, "#stage"), await boxOf(page, "#photo-toolbar")];
  expect(ring.x).toBeGreaterThan(stage.x);
  expect(ring.y).toBeGreaterThan(stage.y);
  expect(ring.x + ring.width).toBeLessThan(stage.x + stage.width);
  expect(ring.y + ring.height).toBeLessThan(toolbar.y);
  expect(await zoomLevel(page)).toBeLessThan(level); // It didn't fit in the window.
  expect(await zoomLevel(page)).toBeGreaterThan(Math.round((await wholeCanvas(page)).scale * 100)); // No further away than needed.
});

test("Make large leaves the view alone when all of the photo is in it", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(5).fill([200, 200]))); // Too few for a second large one, so it takes the same place.
  await importFinished(page, "5 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  await nextFrame(page); // A click goes by the layout that is on screen.
  const places = await photoMiddles(page, 5, { layout: { kind: "feature", at: "corner" } });
  await zoomInAt(page, places[0]!, 1.05);
  const level = await zoomLevel(page);
  await page.mouse.click(places[0]!.x, places[0]!.y);
  await nextFrame(page);
  const large = await boxOf(page, "#picked-ring");
  await sharpAfter(page, () => page.mouse.click(places[4]!.x, places[4]!.y));
  await sharpAfter(page, () => page.getByRole("button", { name: "Make large" }).press("Enter")); // It may need more pixels there.
  await nextFrame(page);
  expect(await boxOf(page, "#picked-ring")).toEqual(large);
  expect(await zoomLevel(page)).toBe(level);
});

test("a portrait made large among wide photos gets a frame of its own shape", async ({ page }) => {
  const sizes = Array.from({ length: 12 }, (_, i) => (i === 7 ? [200, 300] : [300, 200]));
  const oneLarge = { layout: { kind: "feature", at: "corner" } } as const;
  await choose(page, await solidPhotos(page, sizes));
  await importFinished(page, "12 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  await expectPhotoColors(page, colors.slice(0, 12), oneLarge, sizes);
  const portrait = (await photoMiddles(page, 12, oneLarge, sizes))[7]!;
  await page.mouse.click(portrait.x, portrait.y);
  await expect(page.locator("#status")).toContainText("Photo 8 of 12");
  await page.getByRole("button", { name: "Make large" }).click();
  await expect.poll(async () => {
    const { width, height } = (await page.locator("#picked-ring").boundingBox())!;
    return width > 150 ? width / height : 0;
  }).toBeLessThan(0.8);
});

test("it says so when the large photo stays in the corner", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(2).fill([200, 200])));
  await importFinished(page, "2 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  const note = page.locator("#stays-in-corner");
  await expect(note).toBeHidden();
  await page.getByRole("radio", { name: "In the middle" }).click();
  await expect(note).toBeVisible(); // Two photos have no middle.
});

test("photos in Scatter are picked and swapped where they are seen, although they are turned", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(6).fill([200, 200])));
  await importFinished(page, "6 photos");
  await page.getByRole("radio", { name: "Scatter" }).click();
  await expect((await adjusting(page, "Gap")).slider).toBeHidden();
  await expect(page.locator("#layout-summary")).toHaveText("Scatter");
  const scatter = { layout: { kind: "scatter" } } as const;
  await expectPhotoColors(page, colors.slice(0, 6), scatter);

  // Points where another photo, or none, would be if the photos were straight. Away from edges, which are smoothed.
  const { x, y, scale } = await wholeCanvas(page, scatter);
  const view = { scale, offsetX: x, offsetY: y };
  const photos = Array.from({ length: 6 }, (_, i) => ({ id: `${i}`, width: 200, height: 200 }));
  const { placements, angles } = placeLayout(photos, collageFrom({ ...startingChoices, ...scatter }, 6));
  const turned: [Point, number][] = [];
  for (let left = x; left < x + 2400 * scale; left += 5)
    for (let top = y; top < y + 1600 * scale; top += 5) {
      const at = { x: Math.round(left), y: Math.round(top) };
      const near = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dy]) => ({ x: at.x + dx!, y: at.y + dy! }));
      const index = photoIndexAt(placements, view, at, angles);
      if (index >= 0 && near.every((point) => photoIndexAt(placements, view, point, angles) === index && photoIndexAt(placements, view, point) !== index)) turned.push([at, index]);
    }
  expect(turned.length).toBeGreaterThan(20);
  await expectColors(page, turned.map(([at, index]) => [at, colors[index]!]));
  const [at, index] = turned.at(-1)!;
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#status")).toContainText(`Photo ${index + 1} of 6`);
  await expect.poll(() => page.locator("#picked-ring").evaluate((ring: HTMLElement) => parseFloat(ring.style.transform.split("rotate(")[1]!))).toBeCloseTo(angles[index]!, 2);
  await page.keyboard.press("Escape");

  const other = (index + 1) % 6;
  await drag(page, at, (await photoMiddles(page, 6, scatter))[other]!);
  await expectPhotoColors(page, colors.slice(0, 6).with(index, colors[other]!).with(other, colors[index]!), scatter);
});

test("the padlock isn't covered by the next photo in Scatter", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(6).fill([200, 200])));
  await importFinished(page, "6 photos");
  const marked = () => page.locator("#lock-marks").evaluate((marks: HTMLCanvasElement) =>
    marks.hidden ? 0 : marks.getContext("2d")!.getImageData(0, 0, marks.width, marks.height).data.filter((value, i) => i % 4 === 3 && value > 100).length);
  const scatter = { layout: { kind: "scatter" } } as const;
  /** The photo on top at the middle of the padlock. */
  const photoUnderMark = async () => {
    const { x, y, scale } = await wholeCanvas(page, scatter);
    const stage = (await page.locator("#stage").boundingBox())!;
    const { placements, angles } = placeLayout(Array.from({ length: 6 }, (_, i) => ({ id: `${i}`, width: 200, height: 200 })), collageFrom({ ...startingChoices, ...scatter }, 6));
    const middle = await page.locator("#lock-marks").evaluate((marks: HTMLCanvasElement) => {
      const { data } = marks.getContext("2d")!.getImageData(0, 0, marks.width, marks.height);
      let [sumX, sumY, count] = [0, 0, 0];
      for (let i = 0; i < marks.width * marks.height; i++) {
        if (data[i * 4 + 3]! < 100) continue;
        sumX += i % marks.width;
        sumY += Math.floor(i / marks.width);
        count++;
      }
      return { x: sumX / count / devicePixelRatio, y: sumY / count / devicePixelRatio };
    });
    return photoIndexAt(placements, { scale, offsetX: x - stage.x, offsetY: y - stage.y }, middle, angles);
  };
  const lock = page.getByRole("button", { name: "Lock place" });
  const pick = async (i: number, choices: Partial<CollageChoices>) => {
    const at = (await photoMiddles(page, 6, choices))[i]!;
    await page.mouse.click(at.x, at.y);
  };
  await pick(0, {});
  await lock.click();
  await expect.poll(marked).toBeGreaterThan(300);
  const whole = await marked();
  await page.locator("#undo").click();
  await page.getByRole("radio", { name: "Scatter" }).click();
  await nextFrame(page); // A click goes by the layout that is on screen.
  for (let i = 0; i < 6; i++) {
    await pick(i, scatter);
    await lock.click();
    await expect.poll(marked).toBeGreaterThan(whole * 0.95);
    expect(await photoUnderMark()).toBe(i);
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect.poll(marked).toBe(0);
  }
});

test("the copy that follows a drag in Scatter is turned like its photo, and shows nothing else", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(6).fill([200, 200])));
  await importFinished(page, "6 photos");
  await page.getByRole("radio", { name: "Scatter" }).click();
  const scatter = { layout: { kind: "scatter" } } as const;
  await expectPhotoColors(page, colors.slice(0, 6), scatter);
  const { angles } = placeLayout(Array.from({ length: 6 }, (_, i) => ({ id: `${i}`, width: 200, height: 200 })), collageFrom({ ...startingChoices, ...scatter }, 6));
  const from = (await photoMiddles(page, 6, scatter))[5]!; // The last one is on top, so all of it can be seen.
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 60, from.y - 40, { steps: 4 });
  const copy = page.locator("#carried-photo");
  await expect(copy).toBeVisible();
  const { angle, corners } = await copy.evaluate((canvas: HTMLCanvasElement) => {
    const { width, height } = canvas;
    return {
      angle: parseFloat(canvas.style.transform.split("rotate(")[1]!),
      corners: [[2, 2], [width - 3, 2], [2, height - 3], [width - 3, height - 3]].map(([x, y]) => [...canvas.getContext("2d")!.getImageData(x!, y!, 1, 1).data.slice(0, 3)]),
    };
  });
  expect(angle).toBeCloseTo(angles[5]!, 2);
  for (const corner of corners) expect(colorDistance(colors[5]!, corner)).toBeLessThan(12);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

for (const [name, kind, shape] of [["Honeycomb", "honeycomb", "Hexagons"], ["Circles", "circles", "Circles"]] as const) {
  const choices = { layout: { kind } } as const;
  const isHexagon = kind === "honeycomb";

  test(`photos in ${name} are picked where they are seen and swapped, unless one is locked`, async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(7).fill([200, 200])));
    await importFinished(page, "7 photos");
    await page.getByRole("radio", { name }).click();
    await expect(page.locator("#layout-summary")).toHaveText(name);
    const seen = colors.slice(0, 7);
    await expectPhotoColors(page, seen, choices);
    const middles = await photoMiddles(page, 7, choices);

    // A corner of a photo's box shows the background, and a click there picks nothing.
    const { scale } = await wholeCanvas(page, choices);
    const placements = placeLayout(Array.from({ length: 7 }, (_, i) => ({ id: `${i}`, width: 200, height: 200 })), collageFrom({ ...startingChoices, ...choices }, 7)).placements;
    const [halfWidth, halfHeight] = [(placements[2]! * scale) / 2, (placements[3]! * scale) / 2];
    const corner = { x: middles[0]!.x - halfWidth * 0.9, y: middles[0]!.y - halfHeight * 0.9 };
    await expectColors(page, [[corner, "#ffffff"]]);
    const ring = page.locator("#picked-ring");
    await page.mouse.click(middles[0]!.x, middles[0]!.y - halfHeight * 0.85);
    await expect(ring).toBeVisible();
    await page.mouse.click(corner.x, corner.y);
    await expect(ring).toBeHidden();

    // What follows the pointer, and the ring around the other photo, have that shape too.
    await page.mouse.move(middles[1]!.x, middles[1]!.y);
    await page.mouse.down();
    await page.mouse.move(middles[4]!.x, middles[4]!.y, { steps: 6 });
    await expect(page.locator("#swap-target-ring")).toBeVisible();
    const copied = await page.locator("#carried-photo").evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      return [2 * canvas.width + 2, Math.floor(canvas.height / 2) * canvas.width + Math.floor(canvas.width / 2)].map((at) => data[at * 4 + 3]);
    });
    expect(copied).toEqual([0, 255]);
    const target = await page.locator("#swap-target-ring").evaluate((element) => {
      const { borderRadius, outlineStyle } = getComputedStyle(element);
      return { radius: parseFloat(borderRadius), outlineStyle, hexagon: getComputedStyle(element.querySelector("svg")!).display };
    });
    if (isHexagon) expect(target).toEqual({ radius: 0, outlineStyle: "none", hexagon: "block" });
    else expect(target).toEqual({ radius: expect.closeTo(halfWidth, 0), outlineStyle: "dashed", hexagon: "none" });
    await page.mouse.up();
    const swapped = seen.with(1, seen[4]!).with(4, seen[1]!);
    await expectPhotoColors(page, swapped, choices);
    await page.keyboard.press("Escape");

    await page.mouse.click(middles[4]!.x, middles[4]!.y);
    await expect(page.getByRole("button", { name: "Make large" })).toBeVisible(); // In another layout.
    await page.getByRole("button", { name: "Lock place" }).click();
    await drag(page, middles[2]!, middles[4]!);
    await expect(page.locator("#photo-note")).toBeVisible();
    await page.mouse.click(middles[0]!.x, middles[0]!.y);
    await page.keyboard.press("Delete");
    await expect(page.locator("#photo-count")).toHaveText("6 photos");
    await expect(page.locator("#photo-note")).toBeHidden(); // It lies over the locked one.
    // The locked one is still fifth.
    await expectPhotoColors(page, [seen[4]!, seen[2]!, seen[3]!, seen[5]!, seen[1]!, seen[6]!], choices);
    await page.keyboard.press("Control+z");
    await expectPhotoColors(page, swapped, choices);
  });

  test(`cropping in ${name} shows its shape, and the crop stays with the photo`, async ({ page }) => {
    await startWithTallPhotos(page, 3);
    await page.getByRole("radio", { name }).click();
    await expectPhotoColors(page, [TOP, TOP, TOP], choices);
    await page.locator("#collage").focus();
    const { frame, whole } = await startCropping(page);
    await expect.poll(() => page.locator("#crop-frame").evaluate((element) => {
      const { borderRadius, boxShadow } = getComputedStyle(element);
      return [parseFloat(borderRadius) > 0, boxShadow !== "none", getComputedStyle(element.querySelector("svg")!).display];
    })).toEqual(isHexagon ? [false, false, "block"] : [true, true, "none"]);
    // The photo is dimmed beside the shape and not in it.
    const middle = middleOf(frame);
    const dimmed = `#${Buffer.from([0xd0, 0x20, 0x20].map((channel, i) => Math.round(channel * 0.32 + [12, 12, 13][i]! * 0.68))).toString("hex")}`;
    await expectColors(page, [[{ x: middle.x, y: frame.y + 8 }, TOP], [{ x: frame.x + 6, y: frame.y + 8 }, dimmed]]);
    // It follows the pointer from the first step on, without a jump.
    await drag(page, middle, { x: middle.x, y: middle.y - 20 });
    await nextFrame(page);
    expect((await boxOf(page, "#crop-whole")).y).toBeCloseTo(whole.y - 20, 0);
    await drag(page, middle, { x: middle.x, y: middle.y - 4000 });
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Crop photo");
    await page.getByRole("button", { name: "Done" }).click();
    await expectPhotoColors(page, [BOTTOM, TOP, TOP], choices);
    await page.getByRole("radio", { name: isHexagon ? "Circles" : "Honeycomb" }).click();
    const other = { layout: { kind: isHexagon ? "circles" : "honeycomb" } } as const;
    await expectPhotoColors(page, [BOTTOM, TOP, TOP], other);
    await page.keyboard.press("Escape");
    const [first, , third] = await photoMiddles(page, 3, other);
    await drag(page, first!, third!);
    await expectPhotoColors(page, [TOP, TOP, BOTTOM], other);
  });

  test(`Freeform from ${name} keeps the shape of the photos, also of new ones and next to another layout`, async ({ page }) => {
    test.slow();
    await choose(page, await solidPhotos(page, Array(5).fill([200, 200])));
    await importFinished(page, "5 photos");
    await page.getByRole("radio", { name }).click();
    await expectPhotoColors(page, colors.slice(0, 5), choices);
    const [first] = await photoMiddles(page, 5, choices);
    await page.mouse.click(first!.x, first!.y);
    await page.getByRole("button", { name: "Move and resize" }).click();
    await expect(page.getByRole("button", { name: `Start again from ${name}` })).toBeVisible();
    await expectPhotoColors(page, colors.slice(0, 5), choices);
    await dragHandle(page, "se", { x: 60, y: 60 });
    const box = await boxOf(page, "#picked-ring");
    const [inCorner, onEdge] = [{ x: box.x + 12, y: box.y + 12 }, { x: box.x + box.width / 2, y: box.y + 12 }];
    await expectColors(page, [[inCorner, "#ffffff"], [onEdge, colors[0]!]]);

    // The shape stays that of the photos on the canvas when presets change the look around them.
    await expect(page.locator("#keep-layout")).toHaveAttribute("data-checked", "");
    await preset(page, "Sunshine").click();
    await expectColors(page, [[inCorner, "#ffd447"], [onEdge, colors[0]!]]);
    await page.getByRole("radio", { name: "Rows" }).click();
    await expectPhotoColors(page, colors.slice(0, 5));
    await page.getByRole("radio", { name: "Freeform" }).click();
    await expectColors(page, [[inCorner, "#ffd447"], [onEdge, colors[0]!]]);

    await choose(page, await generatePhotos(page, [{ name: "wide.jpg", width: 600, height: 200, color: "#101010" }]));
    await importFinished(page, "6 photos");
    await page.keyboard.press("Escape");
    const { x, y, width, height } = await wholeCanvas(page);
    const middle = { x: x + width / 2, y: y + height / 2 };
    await expectColors(page, [[middle, "#101010"]]);
    await page.mouse.click(middle.x, middle.y);
    await expect(page.locator("#status")).toContainText("Photo 6 of 6");
    await nextFrame(page); // Draws the ring.
    const added = await boxOf(page, "#picked-ring");
    expect(added.width / added.height).toBeCloseTo(isHexagon ? Math.sqrt(3) / 2 : 1, 1);
  });

  test(`Adjust says why ${name} has no corners slider`, async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
    await importFinished(page, "4 photos");
    const { slider } = await adjusting(page, "Corners");
    const summary = page.locator("#adjust-summary");
    await slider.press("End");
    for (const layout of [name, "Freeform"]) {
      await page.getByRole("radio", { name: layout }).click();
      await expect(slider).toBeHidden();
      await expect(summary).not.toContainText("Corners");
    }
    await expect(page.getByText(`${shape} have no corners to round.`)).toBeVisible();
    // The corners the person chose are back with the next layout.
    await page.getByRole("radio", { name: "Rows" }).click();
    await expect(summary).toContainText("Corners 80");
    await expect(slider).toBeVisible();
  });
}

test("Keep layout has previews with hexagons, also in front of a blurred photo", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(3).fill([200, 200])));
  await importFinished(page, "3 photos");
  await page.getByRole("radio", { name: "Honeycomb" }).click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await allPreviewsDrawn(page);
  const { placements } = placeLayout(Array.from({ length: 3 }, (_, i) => ({ id: `${i}`, width: 200, height: 200 })), collageFrom({ ...startingChoices, layout: { kind: "honeycomb" } }, 3));
  const [x, y, width, height] = [4, 5, 6, 7].map((i) => placements[i]!) as [number, number, number, number];
  const at = (partX: number, partY: number) => [(x + width * partX) / 2400, (y + height * partY) / 1600] as const;
  for (const name of ["Gallery", "Daydream"]) {
    const [middle, corner] = await Promise.all([previewColor(page, name, ...at(0.5, 0.5)), previewColor(page, name, ...at(0.08, 0.06))]);
    const channels = (hex: string) => [...Buffer.from(hex.slice(1), "hex")];
    expect(colorDistance(colors[1]!, channels(middle)), name).toBeLessThan(12);
    expect(colorDistance(colors[1]!, channels(corner)), name).toBeGreaterThan(30);
    // Outside the hexagon it is only the background, as right next to the tile.
    const beside = await previewColor(page, name, ...at(-0.02, 0.06));
    expect(colorDistance(corner, channels(beside)), name).toBeLessThan(12);
  }
});

/** It stands beside Edge to edge, for as long as All isn't opened anew. */
async function showQuietInAll(page: Page): Promise<void> {
  await showGroupOf(page, "Quiet");
  await preset(page, "Quiet").click();
  await showGroupOf(page, "Gallery");
}

const nothingNew = "With Keep layout and Keep background on, this preset changes nothing.";

for (const by of ["mouse", "finger", "arrow keys"] as const)
  test.describe(`with both Keep boxes on, by ${by}`, () => {
    test.use({ hasTouch: by === "finger" });

    test("a preset only says that it changes nothing when that is so, and once", async ({ page }) => {
      await choose(page, await solidPhotos(page, Array(3).fill([200, 200])));
      await importFinished(page, "3 photos");
      await showQuietInAll(page);
      await preset(page, "Seaside").click();
      for (const box of ["Keep layout", "Keep background"]) await page.getByRole("checkbox", { name: box }).click();
      const said = await page.evaluateHandle(() => {
        const texts: string[] = [];
        const status = document.querySelector("#status")!;
        new MutationObserver(() => texts.push(status.textContent!)).observe(status, { childList: true });
        return texts;
      });
      const note = page.locator("#nothing-new-note");
      const go = async (name: string, key: string) => {
        await said.evaluate((texts) => void (texts.length = 0));
        if (by === "arrow keys") await page.keyboard.press(key);
        else if (by === "finger") await preset(page, name).tap();
        else await preset(page, name).click();
        await nextFrame(page);
        return (await said.jsonValue()).filter((text) => text === nothingNew).length;
      };
      const expectMarked = async (name: string) => {
        await expect(preset(page, name)).toBeChecked();
        await expect(page.locator("#preset-strip").getByRole("radio", { checked: true })).toHaveCount(1);
        await expect(page.locator("#preset-name")).toHaveText(name);
      };
      await preset(page, "Seaside").focus(); // These are neighbours.

      expect(await go("Comic", "ArrowLeft")).toBe(0);
      await expect(note).toBeHidden();
      await expectMarked("Comic");
      expect(await go("Seaside", "ArrowRight")).toBe(0);
      await expect(note).toBeHidden();
      await expectMarked("Seaside");
      expect(await go("Edge to edge", "ArrowRight")).toBe(0);
      await expect(note).toBeHidden();
      await expectMarked("Edge to edge");

      // It only differs in what stays as it is.
      expect(await go("Quiet", "ArrowRight")).toBe(1);
      await expect(note).toBeVisible();
      await expectMarked("Edge to edge");

      // The marked one again. Enter does the same as a click there.
      if (by === "arrow keys") await preset(page, "Edge to edge").focus();
      await page.waitForTimeout(1000); // Sooner, it would count as part of the choice before.
      expect(await go("Edge to edge", "Enter")).toBe(1);
      await expectMarked("Edge to edge");

      await page.keyboard.press("Control+z");
      await expectMarked("Seaside");
    });
  });

const keepBoth = async (page: Page) => {
  for (const box of ["Keep layout", "Keep background"]) await page.getByRole("checkbox", { name: box }).click();
};

test("with both Keep boxes on, round corners on one photo and thin lines between touching ones are a change", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await keepBoth(page);
  await preset(page, "Blush").click();
  await expect(preset(page, "Blush")).toBeChecked();
  await expect(page.locator("#nothing-new-note")).toBeHidden();

  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await choose(page, await solidPhotos(page, Array(5).fill([200, 200])));
  await importFinished(page, "6 photos");
  await preset(page, "Edge to edge").click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await preset(page, "Spotlight").click();
  await expect(preset(page, "Spotlight")).toBeChecked();
  await expect(page.locator("#nothing-new-note")).toBeHidden();
});

test("two quick taps at one place, on two presets, are no double tap", async ({ browser }) => {
  const page = await browser.newPage({ hasTouch: true });
  await page.goto("/");
  await choose(page, await solidPhotos(page, Array(3).fill([200, 200])));
  await importFinished(page, "3 photos");
  await showQuietInAll(page);
  await preset(page, "Postage").click();
  await keepBoth(page);
  // Quiet only differs in what stays as it is. The row brings it to where Edge to edge was tapped.
  await preset(page, "Edge to edge").scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await preset(page, "Edge to edge").boundingBox())!;
  const counts = await page.evaluateHandle(() => {
    const taps: number[] = [];
    const strip = document.querySelector("#preset-strip")!;
    strip.addEventListener("click", (event) => {
      taps.push((event as MouseEvent).detail);
      const [from, to] = ["Edge to edge", "Quiet"].map((name) => [...strip.children].find((item) => item.textContent!.trim() === name)!.getBoundingClientRect().left);
      if (taps.length === 1) strip.scrollLeft += to! - from!;
    });
    return taps;
  });
  const devtools = await page.context().newCDPSession(page);
  const touchPoints = [{ x: Math.round(x + width / 2), y: Math.round(y + height / 2) }];
  for (const wait of [150, 0]) {
    await devtools.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
    await devtools.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(wait);
  }
  await expect.poll(() => counts.jsonValue()).toEqual([1, 2]);
  await expect(preset(page, "Edge to edge")).toBeChecked();
  await expect(page.locator("#nothing-new-note")).toBeVisible();
  await page.close();
});

test("the second half of a double click never says that a preset changes nothing", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(3).fill([200, 200])));
  await importFinished(page, "3 photos");
  await keepBoth(page);
  const said = await page.evaluateHandle(() => {
    const texts: string[] = [];
    const status = document.querySelector("#status")!;
    new MutationObserver(() => texts.push(status.textContent!)).observe(status, { childList: true });
    return texts;
  });
  const saidNothingNew = async () => (await said.jsonValue()).filter((text) => text === nothingNew).length;
  const note = page.locator("#nothing-new-note");

  await preset(page, "Snapshots").dblclick();
  await nextFrame(page);
  await expect(preset(page, "Snapshots")).toBeChecked();
  await expect(note).toBeHidden();
  expect(await saidNothingNew()).toBe(0);
  // Two clicks that are no double click, but follow each other within a second.
  await preset(page, "Prints").evaluate((item: HTMLElement) => {
    item.click();
    item.click();
  });
  await nextFrame(page);
  await expect(preset(page, "Prints")).toBeChecked();
  expect(await saidNothingNew()).toBe(0);
  await page.waitForTimeout(1000);
  await preset(page, "Prints").click();
  await expect(note).toBeVisible();
  expect(await saidNothingNew()).toBe(1);

  await preset(page, "Gallery").click();
  await expect(note).toBeHidden();
  await preset(page, "Classic").dblclick();
  await nextFrame(page);
  await expect(note).toBeVisible();
  await expect(preset(page, "Gallery")).toBeChecked();
  expect(await saidNothingNew()).toBe(2);
});

for (const { layout, count, isFreeform, from, keepsBackground = true } of [
  { layout: "Honeycomb", count: 3, isFreeform: true, from: "Edge to edge" }, { layout: "Honeycomb", count: 12, isFreeform: true, from: "Beehive" },
  { layout: "Circles", count: 1, isFreeform: false, from: "Edge to edge" }, { layout: "Rows", count: 1, isFreeform: false, from: "Gallery" },
  // Not Daydream: on a background made of a photo in one color, its corners can't be seen.
  { layout: "Rows", count: 1, isFreeform: true, from: "Blush" },
  // The photo hides the background.
  { layout: "Rows", count: 1, isFreeform: true, from: "Edge to edge", keepsBackground: false },
])
  test(`with ${keepsBackground ? "both Keep boxes" : "only Keep layout"} on, every Shuffle is seen: ${count} in ${layout}${isFreeform ? ", Freeform" : ""}, from ${from}`, async ({ page }) => {
    test.slow();
    await page.addInitScript(() => {
      let state = 5;
      Math.random = () => (state = (state * 48271) % 2147483647) / 2147483647;
    });
    await page.goto("/");
    await choose(page, await solidPhotos(page, Array(count).fill([200, 200])));
    await importFinished(page, count === 1 ? "1 photo" : `${count} photos`);
    await preset(page, from).click();
    await page.getByRole("radio", { name: layout }).click();
    if (isFreeform) await page.getByRole("radio", { name: "Freeform" }).click();
    else await page.getByRole("checkbox", { name: "Keep layout" }).click();
    if (keepsBackground) await page.getByRole("checkbox", { name: "Keep background" }).click();

    await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      let before: Uint8ClampedArray | undefined;
      Object.assign(window, {
        // The part of the picture that has clearly changed since the last call.
        changedPart: async (picture: string) => {
          const image = await createImageBitmap(await (await fetch(picture)).blob());
          [canvas.width, canvas.height] = [image.width, image.height];
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          const { data } = context.getImageData(0, 0, image.width, image.height);
          let changed = 0;
          for (let i = 0; i < data.length; i += 4) if (before && Math.max(...[0, 1, 2].map((k) => Math.abs(data[i + k]! - before![i + k]!))) > 12) changed++;
          before = data;
          return changed / (data.length / 4);
        },
      });
    });
    const changedPart = async () => {
      await nextFrame(page);
      const picture = `data:image/png;base64,${(await page.locator("#collage").screenshot()).toString("base64")}`;
      return page.evaluate((picture) => (window as unknown as { changedPart(picture: string): Promise<number> }).changedPart(picture), picture);
    };
    await changedPart();
    const parts: number[] = [];
    for (let i = 0; i < (keepsBackground ? 8 : 14); i++) {
      await page.getByRole("button", { name: "Shuffle" }).click();
      parts.push(await changedPart());
    }
    expect(Math.min(...parts), parts.map((part) => part.toFixed(4)).join(" ")).toBeGreaterThan(0.002);
    await expect(page.locator("#nothing-new-note")).toBeHidden();
    expect(await undoTitle(page)).toBe("Undo: Shuffle");
  });

for (const width of [320, 390, 640, 820, 1200])
  test(`the note that a preset changes nothing covers no zoom button, ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await choose(page, await solidPhotos(page, [[200, 200]]));
    await importFinished(page, "1 photo");
    if (width < 680) await page.locator("#keep").click();
    for (const box of ["Keep layout", "Keep background"]) await page.getByRole("checkbox", { name: box }).click();
    await preset(page, "Classic").click();
    const [note, zoom] = [await boxOf(page, "#nothing-new-note"), await boxOf(page, "#zoom")];
    expect(note.x + note.width <= zoom.x || note.y + note.height <= zoom.y, JSON.stringify([note, zoom])).toBe(true);
    expect(note.x).toBeGreaterThanOrEqual(0);
    expect(note.x + note.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/note-${width}.png` });
  });

test("zoomed in, the arrow keys bring all of a turned photo into view", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(12).fill([200, 200])));
  await importFinished(page, "12 photos");
  await page.getByRole("radio", { name: "Scatter" }).click();
  await nextFrame(page); // The arrow keys go by the layout that is on screen.
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  const stage = (await page.locator("#stage").boundingBox())!;
  let steps = 0;
  for (const key of ["ArrowUp", "ArrowUp", "ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowDown", "ArrowDown", "ArrowRight", "ArrowRight", "ArrowRight"]) {
    const before = await page.locator("#status").textContent();
    await page.keyboard.press(key);
    await nextFrame(page);
    if (await page.locator("#status").textContent() === before) continue; // There is no photo that way.
    steps++;
    const ring = (await page.locator("#picked-ring").boundingBox())!;
    expect(ring.width).toBeLessThan(stage.width);
    expect(ring.height).toBeLessThan(stage.height);
    expect(Math.min(ring.x - stage.x, ring.y - stage.y, stage.x + stage.width - ring.x - ring.width, stage.y + stage.height - ring.y - ring.height), key).toBeGreaterThan(-3); // The ring is around the photo.
  }
  expect(steps).toBeGreaterThan(4);
});

test("the toolbar in Large photos is next to the collage, in one row where it fits", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(6).fill([200, 200])));
  await importFinished(page, "6 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  await nextFrame(page); // The arrow keys go by the layout that is on screen.
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  const swap = page.locator("[data-photo=swap]");
  for (const width of [320, 390, 520, 600, 700, 740, 820, 1130, 1450, 1510]) {
    await page.setViewportSize({ width, height: 560 }); // Low, so the height limits the collage.
    await nextFrame(page);
    for (let i = 0; i < 2; i++) {
      const { top, height, collageBottom } = await page.evaluate(() => {
        const toolbar = document.querySelector<HTMLElement>("#photo-toolbar")!;
        const { transform, height } = document.querySelector<HTMLElement>("#collage-edge")!.style;
        return { top: toolbar.offsetTop, height: toolbar.offsetHeight, collageBottom: parseFloat(transform.split(",")[1]!) + parseFloat(height) };
      });
      expect(top, `${width}`).toBeGreaterThanOrEqual(collageBottom);
      expect(height, `${width}`).toBeLessThan(width < 520 ? 110 : 60);
      await swap.click(); // Its text is longer while the person picks the other photo.
    }
  }
});

test("no button of a photo in Freeform lies below another one, from a large phone to a large window", async ({ page }) => {
  await startFreeform(page, 6);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  for (const [width, height] of [[430, 800], [480, 800], [600, 800], [620, 800], [740, 800], [768, 1024], [820, 1180], [834, 1194], [1024, 768], [1194, 834], [1280, 720], [1366, 768], [1510, 900]] as const) {
    await page.setViewportSize({ width, height });
    await nextFrame(page);
    const covered = () => page.locator("#photo-toolbar button:visible, #zoom button:visible").evaluateAll((all) => all.filter((button) => {
      const { left, right, top, height } = button.getBoundingClientRect();
      return ![left + 2, right - 2].every((x) => button.contains(document.elementFromPoint(x, top + height / 2)));
    }).map((button) => button.textContent));
    expect(await covered(), `${width}`).toEqual([]);
    const toolbar = page.locator("#photo-toolbar");
    expect((await toolbar.boundingBox())!.height, `${width}`).toBeLessThan(64);
    if (width < 600) continue; // Phones may scroll while its text is longer.
    await page.locator("[data-photo=swap]").click();
    await nextFrame(page); // Its text gets longer.
    expect(await covered(), `${width}, swapping`).toEqual([]);
    expect((await toolbar.boundingBox())!.height, `${width}, swapping`).toBeLessThan(64);
    await page.locator("[data-photo=swap]").click();
  }
});

test("Move and resize from Scatter leaves every photo where it is", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(6).fill([200, 200])));
  await importFinished(page, "6 photos");
  await page.getByRole("radio", { name: "Scatter" }).click();
  await page.mouse.move(2, 2);
  await nextFrame(page);
  const picture = () => page.locator("#collage").screenshot();
  const before = await picture();
  const [first] = await photoMiddles(page, 6, { layout: { kind: "scatter" } });
  await page.mouse.click(first!.x, first!.y);
  await page.getByRole("button", { name: "Move and resize" }).click();
  const angles = placeLayout(Array.from({ length: 6 }, (_, i) => ({ id: `${i}`, width: 200, height: 200 })), collageFrom({ ...startingChoices, layout: { kind: "scatter" } }, 6)).angles;
  await expect.poll(() => page.locator("#tile-angle").evaluate((slider: HTMLElementTagNameMap["ui-slider"]) => slider.value)).toBeCloseTo(angles[0]!, 1);
  await expect(page.getByRole("button", { name: "Start again from Scatter" })).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await page.mouse.move(2, 2);
  await page.locator("#layout-summary").click(); // The collage has no focus ring then.
  await expect.poll(async () => (await picture()).equals(before)).toBe(true);
});

test("in Freeform a photo is moved, resized and turned by hand, each as one undo step", async ({ page }) => {
  const [first, second] = await startFreeform(page, 4);
  const canvasBox = await wholeCanvas(page);
  await expectPhotoColors(page, colors.slice(0, 4)); // Where they were.
  const shape = async () => {
    await nextFrame(page);
    return page.locator("#tile-shape ui-number-input input").evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  };
  const undo = page.getByRole("button", { name: "Undo" });

  // Down, with the middle over the lower edge of where it was.
  await drag(page, first, { x: first.x + 20, y: first.y + 90 });
  await expectColors(page, [[{ x: first.x + 20, y: first.y + 90 }, colors[0]!]]);
  await expect(undo).toHaveAttribute("title", "Undo: Move photo");
  await page.keyboard.press("Control+z");
  await expectPhotoColors(page, colors.slice(0, 4));

  await page.mouse.click(second.x, second.y);
  await expect(page.locator("#picked-ring i:visible")).toHaveCount(9);
  const [width, height] = (await shape()).map(parseFloat) as [number, number];
  const ratio = (width * canvasBox.width) / (height * canvasBox.height);
  await dragHandle(page, "sw", { x: -40, y: 60 });
  const [largerWidth, largerHeight] = (await shape()).map(parseFloat) as [number, number];
  expect(largerWidth).toBeGreaterThan(width + 2);
  expect((largerWidth * canvasBox.width) / (largerHeight * canvasBox.height)).toBeCloseTo(ratio, 1);
  await dragHandle(page, "e", { x: -50, y: 0 });
  expect(parseFloat((await shape())[0]!)).toBeLessThan(largerWidth - 2);
  expect(parseFloat((await shape())[1]!)).toBe(largerHeight);
  // A quarter around the middle, a little short of it: it snaps.
  const ring = (await page.locator("#picked-ring").boundingBox())!;
  await dragHandle(page, "turn", { x: ring.height / 2 + 30, y: ring.height / 2 + 28 });
  expect((await shape())[2]).toBe("90°");
  for (const label of ["Turn photo", "Resize photo", "Resize photo", "Freeform layout"]) {
    await expect(undo).toHaveAttribute("title", `Undo: ${label}`);
    await undo.click();
  }
  await expect(page.getByRole("radio", { name: "Rows" })).toBeChecked();
  await expectPhotoColors(page, colors.slice(0, 4));
});

test("Escape takes a move back, and guides show only while a photo is dragged", async ({ page }) => {
  const [first] = await startFreeform(page, 4);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x + 60, first.y + 3, { steps: 4 });
  await expect(page.locator(".guide:visible").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".guide:visible")).toHaveCount(0);
  await page.mouse.move(first.x + 200, first.y + 90, { steps: 4 });
  await page.mouse.up();
  await expectPhotoColors(page, colors.slice(0, 4));
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Freeform layout");

  await page.getByText("Snap to edges and other photos").click();
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x + 60, first.y + 3, { steps: 4 });
  await nextFrame(page);
  await expect(page.locator(".guide:visible")).toHaveCount(0);
  await page.mouse.up();
});

test("in Freeform the photo itself moves, not a copy, also after a swap in another layout", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
  await drag(page, first, second);
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x + 20, first.y + 90, { steps: 4 });
  await nextFrame(page);
  await expect(page.locator("#carried-photo")).toBeHidden();
  await expectColors(page, [[{ x: first.x + 20, y: first.y + 78 }, colors[1]!]]); // Beside the line it snaps to.
  await page.mouse.up();
});

test.describe("puts nothing in the page anew that stays the same, because the browser would work out the style of all settings for each step", () => {
  /** What was put in the page anew in 8 steps, after the first few, though it says the same. */
  async function putAnewWhile(page: Page, step: (i: number) => Promise<void>): Promise<readonly string[]> {
    const go = async (from: number, to: number) => {
      for (let i = from; i < to; i++) {
        await step(i);
        await nextFrame(page);
      }
    };
    await go(0, 4);
    await page.waitForTimeout(700); // What only comes once after a pause is no part of a step.
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      new MutationObserver((changes) => seen.push(...changes.flatMap(({ target, addedNodes, removedNodes }) => {
        const [before, after] = [removedNodes, addedNodes].map((nodes) => [...nodes].map(({ textContent }) => textContent).join(""));
        return before === after ? [`${(target as HTMLElement).id || target.parentElement?.id || target.nodeName}: ${after}`] : [];
      }))).observe(document.body, { subtree: true, childList: true });
    });
    await go(4, 12);
    return page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  }

  test.beforeEach(async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(6).fill([200, 200])));
    await importFinished(page, "6 photos");
    await previewsDrawn(page);
  });

  for (const layout of ["Freeform", "Grid"] as const) test(layout === "Grid" ? "swapping a photo" : "moving a photo in Freeform", async ({ page }) => {
    await page.getByRole("radio", { name: layout, exact: true }).click();
    await nextFrame(page);
    const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
    const to = (by: number) => page.mouse.move(x + width / 3 + by, y + height / 3 + by);
    await to(0);
    await page.mouse.down();
    await to(8);
    expect(await putAnewWhile(page, (i) => to(8 + i * 6))).toEqual([]);
    await expect(page.locator(layout === "Grid" ? "#carried-photo" : "#picked-ring")).toBeVisible(); // It really moves.
    await page.mouse.up();
  });

  for (const layout of ["Freeform", "Grid"] as const) test(`${layout === "Grid" ? "swapping" : "moving"} a photo doesn’t ask in each step how large the window is or what is shown`, async ({ page }) => {
    await page.getByRole("radio", { name: layout, exact: true }).click();
    await nextFrame(page);
    const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
    const to = (by: number) => page.mouse.move(x + width / 3 + by, y + height / 3 + by);
    await to(0);
    await page.mouse.down();
    for (let i = 0; i < 4; i++) {
      await to(8 + i * 6);
      await nextFrame(page);
    }
    await page.waitForTimeout(700); // What only comes once after a pause is no part of a step.
    await page.evaluate(() => {
      const asked: string[] = [];
      Object.assign(window, { asked });
      const { checkVisibility } = Element.prototype;
      Element.prototype.checkVisibility = function (...options) {
        asked.push(`shown: ${this.id || this.localName}`);
        return checkVisibility.apply(this, options);
      };
      for (const name of ["clientWidth", "clientHeight"] as const) {
        const { get } = Object.getOwnPropertyDescriptor(Element.prototype, name)!;
        Object.defineProperty(Element.prototype, name, { configurable: true, get(this: Element) {
          asked.push(`${name}: ${this.id || this.localName}`);
          return get!.call(this);
        } });
      }
    });
    for (let i = 4; i < 12; i++) {
      await to(8 + i * 6);
      await nextFrame(page);
    }
    expect(await page.evaluate(() => (window as unknown as { asked: string[] }).asked)).toEqual([]);
    await page.mouse.up();
  });

  test("the collage fits a window that gets smaller while a photo is held", async ({ page }) => {
    await page.getByRole("radio", { name: "Freeform", exact: true }).click();
    await nextFrame(page);
    const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
    await page.mouse.move(x + width / 3, y + height / 3);
    await page.mouse.down();
    await page.mouse.move(x + width / 3 + 20, y + height / 3 + 20, { steps: 3 });
    await nextFrame(page);
    const before = (await page.locator("#picked-ring").boundingBox())!;
    await page.setViewportSize({ width: 700, height: 460 });
    await expect.poll(async () => (await page.locator("#picked-ring").boundingBox())?.width ?? before.width).toBeLessThan(before.width * 0.8);
    await page.mouse.up();
  });

  test("zooming and panning", async ({ page }) => {
    const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    const zoomLevel = page.locator("#zoom-level");
    const before = await zoomLevel.textContent();
    await page.keyboard.down("Control");
    expect(await putAnewWhile(page, () => page.mouse.wheel(0, -40))).toEqual([]);
    await page.keyboard.up("Control");
    await expect(zoomLevel).not.toHaveText(before!);
    expect(await putAnewWhile(page, () => page.mouse.wheel(6, 6))).toEqual([]);
  });

  for (const [name, id] of [["Gap", "gap"], ["Brightness", "brightness"]] as const) test(`the slider ${name}`, async ({ page }) => {
    const row = page.locator(`#${id}`);
    await row.evaluate((slider) => {
      for (let part = slider.parentElement; part; part = part.parentElement) if (part.localName === "details") part.setAttribute("open", "");
    });
    const track = row.locator("ui-slider-control");
    await track.scrollIntoViewIfNeeded();
    const { x, y, width, height } = (await track.boundingBox())!;
    const value = row.getByRole("slider");
    const to = (i: number) => page.mouse.move(x + width * (0.3 + i * 0.04), y + height / 2);
    await to(0);
    await page.mouse.down();
    const before = await value.inputValue();
    expect(await putAnewWhile(page, to)).toEqual([]);
    expect(await value.inputValue()).not.toBe(before);
    await page.mouse.up();
  });
});

test("in Freeform with Keep layout on, Shuffle leaves the order alone and rounds corners also without a gap", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(6).fill([200, 200])));
  await importFinished(page, "6 photos");
  await (await adjusting(page, "Gap")).slider.press("Home");
  await page.getByRole("radio", { name: "Freeform" }).click();
  await expect(page.locator("#adjust-summary")).toHaveText("Nothing");
  // Some looks have square corners and another frame or shadow, so this picks one with round corners.
  const photos = { ids: Array<string>(6).fill(""), colors: [] };
  const luck = Array.from({ length: 100 }, (_, i) => i / 100)
    .find((random) => shuffledLook({ ...startingChoices, gap: 1 }, photos, { layout: true, background: false }, () => random).corners > 0)!;
  await page.evaluate((random) => (Math.random = () => random), luck);
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(page.locator("#adjust-summary")).toContainText(/Corners [1-9]/);
  await page.getByRole("radio", { name: "Rows" }).click();
  await expectPhotoColors(page, colors.slice(0, 6), { gap: 0 });
});

test("in Freeform, presets and Shuffle leave the photos where they are until Keep layout is off", async ({ page }) => {
  const [first] = await startFreeform(page, 4);
  const keepLayout = page.getByRole("checkbox", { name: "Keep layout" });
  await expect(keepLayout).toBeChecked();
  const { x: left, y: top, width } = await wholeCanvas(page);
  // Over the upper left corner of the canvas, where no layout puts a photo.
  await drag(page, first, { x: left + 30, y: top + 30 });
  const ring = (await page.locator("#picked-ring").boundingBox())!;
  const itsCorner = { x: ring.x + ring.width - 8, y: ring.y + ring.height - 8 };
  await expectColors(page, [[itsCorner, colors[0]!]]);
  const angle = page.getByRole("textbox", { name: "Angle in degrees" });
  await angle.fill("45");
  await angle.press("Enter");
  await page.getByRole("button", { name: "Done" }).click();
  const inCorner = { x: left + 8, y: top + 8 };
  await expectColors(page, [[inCorner, colors[0]!]]);
  await allPreviewsDrawn(page);
  await nextFrame(page);
  await expectColors(page, [[itsCorner, "#ffffff"]]); // Still turned after the previews were drawn.
  for (const name of ["Gallery", "Daydream", "Edge to edge"]) expect(await photoColorIn(page, name, 8 / width, 12 / width), name).toBe(colors[0]);

  await preset(page, "Sunshine").click();
  await expect(page.locator("#background-summary")).not.toHaveText("White");
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Shuffle" }).click();
  await expectColors(page, [[inCorner, colors[0]!]]);
  await expect(page.locator("#layout-summary")).toContainText("Freeform");

  await keepLayout.click();
  await allPreviewsDrawn(page);
  expect(await photoColorIn(page, "Gallery", 8 / width, 12 / width)).toBeUndefined();
  await preset(page, "Gallery").click();
  await expect(page.locator("#layout-summary")).toHaveText("Rows");
  await expectColors(page, [[inCorner, "#ffffff"]]);
  await page.keyboard.press("Control+z");
  await expectColors(page, [[inCorner, colors[0]!]]);
  await expect(keepLayout).not.toBeChecked();
  await page.keyboard.press("Control+z");
  await expect(keepLayout).toBeChecked();

  // The arrangement is still there to come back to.
  await page.keyboard.press("Control+Shift+z");
  await page.keyboard.press("Control+Shift+z");
  await page.getByRole("radio", { name: "Freeform" }).click();
  await expectColors(page, [[inCorner, colors[0]!]]);
});

test("what was arranged by hand fills a story in one undo step, and is as it was when the first size comes back", async ({ page }) => {
  const [first] = await startFreeform(page, 9);
  await drag(page, first, { x: first.x + 25, y: first.y + 15 });
  await page.getByRole("button", { name: "Done" }).click();
  /** What is drawn, as a picture without what is around the canvas. */
  const drawn = async (size: string) => {
    await nextFrame(page);
    const { x, y, width, height } = await wholeCanvas(page, { size });
    return { x, y, width, height, picture: (await page.screenshot({ clip: { x, y, width, height } })).toString("base64") };
  };
  const before = await drawn("Photo 3:2");
  await openSection(page, "Size");
  await page.locator("#size").getByRole("radio", { name: "Story 9:16" }).click();
  const { x, y, width, height } = await drawn("Story 9:16");
  // Before, everything stayed in a band across the middle, with nothing in the upper and lower third.
  const isPhotoAt = async (part: number) => {
    const points = Array.from({ length: 12 }, (_, i) => ({ x: x + (width * (i + 0.5)) / 12, y: y + height * part }));
    return (await colorsAt(page, points)).some((color) => color !== "#ffffff");
  };
  for (const part of [0.15, 0.5, 0.85]) expect(await isPhotoAt(part), `${part}`).toBe(true);
  await page.locator("#size").getByRole("radio", { name: "Photo 3:2" }).click();
  expect((await drawn("Photo 3:2")).picture).toBe(before.picture);
  await page.getByRole("button", { name: "Undo" }).click();
  expect(await isPhotoAt(0.15)).toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  expect((await drawn("Photo 3:2")).picture).toBe(before.picture);
});

test("a locked photo stays put in Freeform", async ({ page }) => {
  const [first] = await startFreeform(page, 4);
  await page.mouse.click(first.x, first.y);
  await page.getByRole("button", { name: "Lock place" }).click();
  await expect(page.locator("#picked-ring i:visible")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Bring to front" })).toBeDisabled();
  await expect(page.locator("#tile-shape")).toBeHidden();
  await drag(page, first, { x: first.x + 100, y: first.y + 60 });
  await expect(page.locator("#photo-note")).toBeVisible();
  await page.locator("#collage").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(page.locator("#photo-note")).toBeHidden(); // Until then it covers the middle of the photo.
  await expectPhotoColors(page, colors.slice(0, 4));
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Lock photo");
});

test("the keyboard alone moves and resizes a photo in Freeform", async ({ page }) => {
  await startFreeform(page, 4);
  const canvasBox = await wholeCanvas(page);
  const ring = page.locator("#picked-ring");
  const undo = page.getByRole("button", { name: "Undo" });
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(ring).toBeVisible();
  const start = (await ring.boundingBox())!;
  await page.keyboard.down("ArrowRight");
  for (let i = 0; i < 4; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect.poll(async () => (await ring.boundingBox())!.x - start.x).toBeCloseTo(canvasBox.width * 0.05, 0);
  await page.keyboard.press("Shift+ArrowUp");
  await expect.poll(async () => (await ring.boundingBox())!.height - start.height).toBeCloseTo(-canvasBox.width * 0.01, 0);
  await undo.click();
  await expect(undo).toHaveAttribute("title", "Undo: Move photo");
  await undo.click();
  await expect(undo).toHaveAttribute("title", "Undo: Freeform layout");

  await page.locator("#collage").focus();
  await page.keyboard.press("Enter"); // The first one is still picked.
  await expect(page.locator("#status")).toContainText("Photo 2 of 4");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Shift+Enter");
  await expect(page.locator("#status")).toContainText("Photo 4 of 4");
});

test("a photo low in an upright collage is there again after it was nudged sideways in a wide one", async ({ page }) => {
  const [first] = await startFreeform(page, 4);
  const turn = async (name: string) => {
    await page.evaluate(() => document.querySelector<HTMLElement>("#turn-size")!.click());
    await expect(page.locator("#size-summary")).toHaveText(name);
    await nextFrame(page);
  };
  await drag(page, first, { x: first.x + 20, y: first.y + 20 }); // From here on, there is empty room below in an upright one.
  await turn("Photo 2:3");
  const ring = page.locator("#picked-ring");
  const middle = async () => {
    const { x, y, width, height } = (await ring.boundingBox())!;
    return { x: x + width / 2, y: y + height / 2 };
  };
  const upright = await wholeCanvas(page);
  await drag(page, await middle(), { x: upright.x + upright.width / 2, y: upright.y + upright.height - 15 });
  const low = await middle();

  await turn("Photo 3:2");
  await page.locator("#collage").focus();
  await page.keyboard.press("ArrowRight"); // Not down: the photos fill this shape too, so it isn't at the edge here.
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move photo");
  await turn("Photo 2:3");
  const after = await middle();
  expect(after.y).toBeCloseTo(low.y, 0);
  expect(after.x).toBeGreaterThan(low.x);
});

test("a photo covers another, goes behind it and trades places with it", async ({ page }) => {
  const [first, second] = await startFreeform(page, 4);
  const between = { x: (first.x * 2 + second.x) / 3, y: first.y };
  await drag(page, first, { x: first.x + (second.x - first.x) / 2, y: first.y });
  const covered = { x: second.x - 20, y: second.y };
  await expectColors(page, [[covered, colors[1]!], [between, colors[0]!]]);
  await expect(page.getByRole("button", { name: "Send to back" })).toBeDisabled();
  // Its padlock would be on the photo above it.
  await page.getByRole("button", { name: "Lock place" }).click();
  const ring = (await page.locator("#picked-ring").boundingBox())!;
  await expectColors(page, [[{ x: ring.x + ring.width - 17, y: ring.y + 12 }, colors[1]!]]);
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.getByRole("button", { name: "Bring to front" }).click();
  await expectColors(page, [[covered, colors[0]!]]);
  // It could go under the other one, if it weren't locked.
  await page.getByRole("button", { name: "Lock place" }).click();
  await expect(page.getByRole("button", { name: "Send to back" })).toBeDisabled();
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.getByRole("button", { name: "Send to back" }).click();
  await expectColors(page, [[covered, colors[1]!]]);
  await page.getByRole("button", { name: "Swap" }).click();
  await page.mouse.click(second.x + 40, second.y);
  await expectColors(page, [[covered, colors[0]!], [between, colors[1]!]]);
});

test("one click brings a photo that was made larger over all others, or under them, as one undo step", async ({ page }) => {
  const [first, ...others] = await startFreeform(page, 12);
  const undo = page.getByRole("button", { name: "Undo" });
  const [front, back] = [page.getByRole("button", { name: "Bring to front" }), page.getByRole("button", { name: "Send to back" })];
  await page.mouse.click(first.x, first.y);
  await nextFrame(page);
  await expect(front).toBeDisabled(); // Nothing lies over it.
  const canvasBox = await wholeCanvas(page);
  await page.getByText("Snap to edges and other photos").click();
  await dragHandle(page, "se", { x: canvasBox.width * 0.75, y: canvasBox.width * 0.75 });
  await expect(front).toBeEnabled();
  await expect(back).toBeDisabled();
  await expectColors(page, others.map((middle, i) => [middle, colors[i + 1]!])); // Made larger, it stays under them.
  await front.click();
  await expectColors(page, others.map((middle) => [middle, colors[0]!]));
  await expect(front).toBeDisabled();
  await expect(undo).toHaveAttribute("title", "Undo: Bring to front");
  await back.click();
  await expectColors(page, others.map((middle, i) => [middle, colors[i + 1]!]));
  await undo.click();
  await undo.click();
  await expect(undo).toHaveAttribute("title", "Undo: Resize photo");
  await expectColors(page, others.map((middle, i) => [middle, colors[i + 1]!]));
});

test("a turned photo is drawn, clicked, framed and marked where it is", async ({ page }) => {
  const { x, y, width, height } = await startWithOnePhoto(page);
  const ring = page.locator("#picked-ring");
  await dragHandle(page, "turn", { x: height / 2 + 30, y: height / 2 + 28 });
  await expect(page.getByRole("textbox", { name: "Angle in degrees" })).toHaveValue("90°");
  const onlyTurned = { x, y: y + width / 2 - 20 };
  const onlyUnturned = { x: x + width / 2 - 20, y: y + 45 }; // Below the handle that turns it.
  await expectColors(page, [[onlyTurned, colors[0]!], [onlyUnturned, "#ffffff"]]);
  await page.mouse.click(onlyUnturned.x, onlyUnturned.y);
  await expect(ring).toBeHidden();
  await page.mouse.click(onlyTurned.x, onlyTurned.y);
  await expect(ring).toBeVisible();

  // The padlock is in the photo's own top right corner, which is at the bottom right now.
  await page.getByRole("button", { name: "Lock place" }).click();
  await expectColors(page, [[{ x: x + height / 2 - 17 - 2, y: y + width / 2 - 17 }, "#f4f3f1"], [{ x: x + height / 2 - 17, y: y + width / 2 - 17 + 9 }, "#371819"]]);
  await page.getByRole("button", { name: "Unlock" }).click();

  // Its top left corner is at the top right.
  await drag(page, { x: x + height / 2, y: y - width / 2 }, { x: x + height / 2 + 30, y: y - width / 2 - 50 });
  await nextFrame(page);
  const larger = (await ring.boundingBox())!;
  expect(larger.height).toBeGreaterThan(width + 20);
  expect(larger.x).toBeCloseTo(x - height / 2, 0);
});

test("a narrow photo has no handles on its short sides", async ({ page }) => {
  await startWithOnePhoto(page);
  await expect(page.locator("#picked-ring i:visible")).toHaveCount(9);
  await page.getByRole("button", { name: "Keep shape" }).click(); // Else the height gets smaller too.
  await page.getByRole("slider", { name: "Photo width" }).press("Home");
  await expect(page.locator("#picked-ring i:visible")).toHaveCount(7);
  for (const side of ["n", "s"]) await expect(page.locator(`#picked-ring [data-handle=${side}]`)).toBeHidden();
});

test("a padlock is never beside the collage", async ({ page }) => {
  const { x, y, width, height } = await startWithOnePhoto(page);
  const canvasBox = await wholeCanvas(page);
  await page.getByText("Snap to edges and other photos").click();
  // The middle of the mark would be 14 pixels to the right of the collage.
  const middle = { x: canvasBox.x + canvasBox.width + 14 + 17 - width / 2, y };
  await drag(page, { x, y }, middle);
  await page.getByRole("button", { name: "Lock place" }).click();
  // The body of the padlock is a little under the middle of the mark.
  await expectColors(page, [
    [{ x: middle.x + width / 2 - 17, y: y - height / 2 + 19 }, "#161617"],
    [{ x: middle.x - width / 2 + 17, y: y - height / 2 + 19 }, "#f4f3f1"],
  ]);
});

test("a turned photo in a paper frame is outlined where it shows, and follows the pointer while it is cropped", async ({ page }) => {
  await startWithOnePhoto(page);
  await openFrames(page, "Each photo");
  await page.locator("#frame").getByRole("radio", { name: "Paper" }).click();
  const ring = await boxOf(page, "#picked-ring");
  await dragHandle(page, "turn", { x: ring.height / 2 + 30, y: ring.height / 2 + 30 });
  const paper = await boxOf(page, "#picked-ring");
  expect(paper.width / paper.height).toBeCloseTo(ring.height / ring.width, 1); // By a quarter.
  await page.getByRole("button", { name: "Crop" }).click();
  await page.locator("#crop-toolbar").getByRole("slider").focus();
  for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowRight");
  await nextFrame(page);
  const [frame, whole] = [await boxOf(page, "#crop-frame"), await boxOf(page, "#crop-whole")];
  expect(whole.width).toBeGreaterThan(frame.width + 40);
  await drag(page, middleOf(frame), { x: middleOf(frame).x + 15, y: middleOf(frame).y - 10 });
  await nextFrame(page);
  const moved = await boxOf(page, "#crop-whole");
  expect(Math.abs(moved.x - whole.x - 15)).toBeLessThan(1);
  expect(Math.abs(moved.y - whole.y + 10)).toBeLessThan(1);

  const zoom = await zoomLevel(page);
  await page.getByRole("button", { name: "Done" }).click();
  await page.keyboard.press("Escape");
  await nextFrame(page);
  expect(await zoomLevel(page)).toBe(zoom); // So that the outline can be compared with what is drawn now.
  const { x, y } = middleOf(frame);
  const [left, right, top, bottom] = [frame.x, frame.x + frame.width, frame.y, frame.y + frame.height];
  await expectColors(page, [
    ...[{ x: left + 3, y }, { x: right - 3, y }, { x, y: top + 3 }, { x, y: bottom - 3 }].map((point) => [point, colors[0]!] as const),
    ...[{ x: left - 3, y }, { x: right + 2, y }, { x, y: top - 2 }, { x, y: bottom + 2 }].map((point) => [point, "#fbf9f2"] as const),
  ]);
  expect(left - paper.x).toBeGreaterThan((paper.x + paper.width - right) * 1.5); // The wide edge was below the photo.
});

test("the padlock of a turned photo is in the first of its own corners that is on the collage", async ({ page }) => {
  const { x, y, width, height } = await startWithOnePhoto(page);
  const canvasBox = await wholeCanvas(page);
  await dragHandle(page, "turn", { x: height / 2 + 30, y: height / 2 + 28 });
  await expect(page.getByRole("textbox", { name: "Angle in degrees" })).toHaveValue("90°");
  await page.getByText("Snap to edges and other photos").click();
  // Both of its top corners are on the right now, outside the collage. The next one is at the bottom left.
  const middle = { x: canvasBox.x + canvasBox.width + 14 + 17 - height / 2, y };
  await drag(page, { x, y }, middle);
  await page.getByRole("button", { name: "Lock place" }).click();
  await expectColors(page, [[{ x: middle.x - height / 2 + 17 - 2, y: y + width / 2 - 17 }, "#f4f3f1"]]);
});

test("Move and resize starts from what is on screen, unless a photo was moved by hand", async ({ page }) => {
  const [first] = await startFreeform(page, 4);
  await page.getByRole("radio", { name: "Grid" }).click();
  await choose(page, (await solidPhotos(page, Array(12).fill([200, 200]))).slice(4));
  await importFinished(page, "12 photos");
  const grid = { layout: { kind: "grid", columns: "auto" } } as const;
  await expectPhotoColors(page, colors, grid);
  const [corner] = (await photoMiddles(page, 12, grid)) as [Point];
  await page.mouse.click(corner.x, corner.y);
  await nextFrame(page);
  const before = (await page.locator("#picked-ring").boundingBox())!;
  await page.getByRole("button", { name: "Move and resize" }).click();
  await expect(page.locator("#picked-ring i:visible").first()).toBeVisible();
  expect((await page.locator("#picked-ring").boundingBox())!.width).toBeCloseTo(before.width, 0);
  await expectPhotoColors(page, colors, grid);

  const moved = { x: first.x + 40, y: first.y };
  await drag(page, corner, moved);
  await expectColors(page, [[corner, "#ffffff"]]);
  await page.getByRole("radio", { name: "Rows" }).click();
  await expectPhotoColors(page, colors);
  await page.getByRole("button", { name: "Move and resize" }).click();
  await expectColors(page, [[corner, "#ffffff"]]);
});

test("an interrupted drag is put back, and what the pointer does after it is ignored", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
  const undo = page.getByRole("button", { name: "Undo" });
  const loseWindow = () => page.evaluate(() => window.dispatchEvent(new Event("blur")));
  for (const [layout, step] of [["Rows", "Undo: Add 4 photos"], ["Freeform", "Undo: Freeform layout"]] as const) {
    await page.getByRole("radio", { name: layout }).click();
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    await page.mouse.move(second.x - 40, second.y, { steps: 4 });
    await loseWindow();
    await page.mouse.move(second.x, second.y, { steps: 8 });
    await page.mouse.up();
    await nextFrame(page);
    await expect(undo).toHaveAttribute("title", step);
    await expectPhotoColors(page, colors.slice(0, 4));
  }

  // A held key ends as one step, as on a slider.
  await page.mouse.click(first.x, first.y);
  await page.keyboard.down("ArrowRight");
  await page.keyboard.down("ArrowRight");
  await loseWindow();
  await page.keyboard.down("ArrowRight"); // Still down when the window is back.
  await page.keyboard.up("ArrowRight");
  await expect(undo).toHaveAttribute("title", "Undo: Move photo");
  await undo.click();
  await expect(undo).toHaveAttribute("title", "Undo: Move photo");
  await undo.click();
  await expect(undo).toHaveAttribute("title", "Undo: Freeform layout");
});

test("Shift during a held arrow key starts one new undo step, and the result is announced", async ({ page }) => {
  await startFreeform(page, 4);
  const undo = page.getByRole("button", { name: "Undo" });
  const status = page.locator("#status");
  await expect(page.locator("#collage")).toHaveAccessibleName(/Enter to pick a photo\. Then arrow keys move it, Shift and arrow keys resize it/);
  await expect(page.locator("#key-hint")).toBeHidden();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#key-hint")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(status).toHaveText(/^Moved to \d+% across, \d+% down$/);
  await undo.click();
  await page.locator("#collage").focus();

  await page.keyboard.down("Shift");
  for (let i = 0; i < 3; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("Shift");
  for (let i = 0; i < 5; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.down("Shift");
  await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await page.keyboard.up("Shift");
  await expect(status).toHaveText(/^Now \d+% wide, \d+% high$/);
  for (const label of ["Resize photo", "Move photo", "Resize photo", "Freeform layout"]) {
    await expect(undo).toHaveAttribute("title", `Undo: ${label}`);
    await undo.click();
  }
});

test("a click on a handle picks the other photo that is seen there", async ({ page }) => {
  const [first, , third] = await startFreeform(page, 4);
  await page.mouse.click(third!.x, third!.y);
  await nextFrame(page);
  const turn = (await page.locator("#picked-ring [data-handle=turn]").boundingBox())!;
  await page.mouse.click(turn.x + turn.width / 2, turn.y + turn.height / 2);
  await expect(page.locator("#status")).toContainText("Photo 1 of 4");
  // Where there is no other photo, nothing changes.
  await nextFrame(page);
  const corner = (await page.locator("#picked-ring [data-handle=nw]").boundingBox())!;
  await page.mouse.click(corner.x + 3, corner.y + 3);
  await expect(page.locator("#picked-ring")).toBeVisible();
  await page.mouse.click(first.x, first.y);
  await expect(page.locator("#picked-ring")).toBeVisible();
});

test("the arrangement is still there after another layout, and photos can come and go", async ({ page }) => {
  const [first, , , fourth] = await startFreeform(page, 4);
  const moved = { x: first.x + 20, y: first.y + 90 };
  await drag(page, first, moved);
  await page.getByRole("radio", { name: "Grid" }).click();
  await expectPhotoColors(page, colors.slice(0, 4), { layout: { kind: "grid", columns: "auto" } });
  await page.getByRole("radio", { name: "Freeform" }).click();
  await expectColors(page, [[moved, colors[0]!], [fourth!, colors[3]!]]);
  await choose(page, [{ ...(await solidPhotos(page, Array(5).fill([200, 200])))[4]!, name: "new.jpg" }]);
  await importFinished(page, "5 photos");
  await expectColors(page, [[moved, colors[0]!]]);
  await page.mouse.click(fourth!.x, fourth!.y);
  await page.getByRole("button", { name: "Remove" }).click();
  await expectColors(page, [[fourth!, "#ffffff"], [moved, colors[0]!]]);
  await page.keyboard.press("Control+z");
  await expectColors(page, [[fourth!, colors[3]!], [moved, colors[0]!]]);
  await page.getByRole("button", { name: "Start again from Grid" }).click();
  await expectPhotoColors(page, colors.slice(0, 5), { layout: { kind: "grid", columns: "auto" } });
});

test("Move and resize keeps the photo picked, and its sliders are one undo step", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
  await importFinished(page, "4 photos");
  const [first] = (await photoMiddles(page, 4)) as [Point];
  await openSection(page, "Size");
  await page.mouse.click(first.x, first.y);
  await page.getByRole("button", { name: "Move and resize" }).click();
  await expect(page.getByRole("radio", { name: "Freeform" })).toBeChecked();
  await expect(page.locator("#picked-ring i:visible")).toHaveCount(9);
  await expect(page.locator("#tile-width ui-slider-control")).toBeInViewport({ ratio: 0.99 }); // The button leads there.
  await page.locator("#tile-angle ui-slider-control").scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await page.locator("#tile-angle ui-slider-control").boundingBox())!;
  await drag(page, { x: x + width / 2, y: y + height / 2 }, { x: x + width * 0.75, y: y + height / 2 });
  await expect(page.getByRole("textbox", { name: "Angle in degrees" })).toHaveValue(/^(8|9)\d(\.\d)?°$/);
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Turn photo");
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Freeform layout");
});

test("undo and redo keep the photo picked, also in the middle of a drag and in other layouts", async ({ page }) => {
  const [first, second] = await startFreeform(page, 4);
  const ring = page.locator("#picked-ring");
  const box = async () => {
    await nextFrame(page);
    return (await ring.boundingBox())!;
  };
  await page.mouse.click(first.x, first.y);
  const start = await box();
  await page.locator("#collage").focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  const moved = await box();
  expect(moved.x).toBeGreaterThan(start.x + 5);
  await page.keyboard.press("Control+z");
  await expect(page.locator("#status")).toHaveText("Undone: Move photo");
  await expect(page.locator("#picked-ring i:visible")).toHaveCount(9);
  await expect(page.locator("#tile-shape")).toBeVisible();
  await page.keyboard.press("ArrowRight"); // The same photo goes on.
  expect((await box()).x).toBeCloseTo(moved.x, 0);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");
  expect((await box()).x).toBeCloseTo(start.x, 0);
  await page.keyboard.press("Control+y");
  expect((await box()).x).toBeGreaterThan(start.x + 1);
  await page.keyboard.press("Control+z");

  // Undo ends the drag, and the pointer has nothing in its hand after it.
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x + 60, first.y + 40, { steps: 4 });
  await page.keyboard.press("Control+z");
  await page.mouse.move(first.x + 90, first.y + 90, { steps: 4 });
  await page.mouse.up();
  expect((await box()).x).toBeCloseTo(start.x, 0);
  await expectPhotoColors(page, colors.slice(0, 4));

  // Out of Freeform, where it has no handles, and dragging swaps.
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("radio", { name: "Rows" })).toBeChecked();
  await expect(ring).toBeVisible();
  await expect(page.locator("#picked-ring i:visible")).toHaveCount(0);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(second.x, second.y, { steps: 4 });
  await expect(page.locator("#swap-target-ring")).toBeVisible();
  await page.keyboard.press("Control+y");
  await page.keyboard.press("Control+z");
  await expect(page.locator("#swap-target-ring")).toBeHidden();
  await page.mouse.move(second.x + 5, second.y, { steps: 2 });
  await page.mouse.up();
  await expectPhotoColors(page, colors.slice(0, 4));

  // It ends a swap too, so the next click only picks a photo.
  await page.getByRole("button", { name: "Swap" }).click();
  await page.keyboard.press("Control+y");
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("button", { name: "Swap" })).toBeVisible();
  await page.mouse.click(second.x, second.y);
  await expect(page.locator("#status")).toContainText("Photo 2 of 4");
  await expectPhotoColors(page, colors.slice(0, 4));
});

test("undo lets go of a photo that it takes out of the collage, and redo doesn't pick it again", async ({ page }) => {
  const photos = await solidPhotos(page, Array(5).fill([200, 200]));
  await choose(page, photos.slice(0, 4));
  await importFinished(page, "4 photos");
  await choose(page, [{ ...photos[4]!, name: "new.jpg" }]);
  await importFinished(page, "5 photos");
  const last = (await photoMiddles(page, 5))[4]!;
  await page.mouse.click(last.x, last.y);
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  await expect(page.locator("#picked-ring")).toBeHidden();
  await expect(page.locator("#photo-toolbar")).toBeHidden();
  await page.keyboard.press("Control+y");
  await expect(page.locator("#photo-count")).toHaveText("5 photos");
  await expect(page.locator("#picked-ring")).toBeHidden();
});

test("the angle slider stays at the end where it is", async ({ page }) => {
  const [first] = await startFreeform(page, 4);
  await page.mouse.click(first.x, first.y);
  const angle = page.getByRole("slider", { name: "Angle" });
  for (const [key, end] of [["Home", "-180"], ["End", "180"], ["Home", "-180"]] as const) {
    await angle.press(key);
    await nextFrame(page);
    await expect(angle).toHaveValue(end);
    await expect(page.getByRole("textbox", { name: "Angle in degrees" })).toHaveValue(`${end}°`);
  }
  await angle.press("ArrowRight");
  await expect(angle).toHaveValue("-179.9");
});

test("a photo's exact width, height and angle can be typed, each as one undo step", async ({ page }) => {
  const [first, second] = await startFreeform(page, 4);
  const canvasBox = await wholeCanvas(page);
  const undo = page.getByRole("button", { name: "Undo" });
  const ring = page.locator("#picked-ring");
  const [width, height, angle] = ["Photo width in percent", "Photo height in percent", "Angle in degrees"].map((name) => page.getByRole("textbox", { name })) as [Locator, Locator, Locator];
  await page.mouse.click(first.x, first.y);
  await page.getByRole("button", { name: "Keep shape" }).click();
  await nextFrame(page);
  const start = (await ring.boundingBox())!;
  const oldWidth = await width.inputValue();

  // A click selects the number, and nothing changes before Enter.
  await width.click();
  await page.keyboard.type("21.5");
  await nextFrame(page);
  expect((await ring.boundingBox())!.width).toBe(start.width);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(width).toHaveValue("21.5%");
  await expect.poll(async () => (await ring.boundingBox())!.width).toBeCloseTo(canvasBox.width * 0.215, 0);
  expect((await page.locator("#tile-width input[type=range]").inputValue())).toBe("21.5");
  const after = (await ring.boundingBox())!;
  expect(after.x + after.width / 2).toBeCloseTo(start.x + start.width / 2, 0);
  await expect(undo).toHaveAttribute("title", "Undo: Resize photo");
  // With no typing to take back, Ctrl+Z is for the collage.
  await page.keyboard.press("Control+z");
  await expect(width).toHaveValue(oldWidth);
  await expect(undo).toHaveAttribute("title", "Undo: Freeform layout");
  await expect(width).toBeFocused();

  // Leaving the field for another photo changes the first one.
  await width.fill("30");
  await page.mouse.click(second.x, second.y);
  await expect(page.locator("#status")).toContainText("Photo 2 of 4");
  await expect(width).toHaveValue(oldWidth);
  await expect(undo).toHaveAttribute("title", "Undo: Resize photo");
  await page.mouse.click(first.x, first.y);
  await expect(width).toHaveValue("30%");
  await undo.click();
  await expect(undo).toHaveAttribute("title", "Undo: Freeform layout");

  // Escape, nothing and half a number bring the old one back.
  await angle.fill("45");
  await page.keyboard.press("Escape");
  await expect(angle).toHaveValue("0°");
  await expect(ring).toBeVisible();
  for (const text of ["", "-", "."]) {
    await angle.fill("45");
    await angle.fill(text);
    await page.keyboard.press("Enter");
    await expect(angle).toHaveValue("0°");
  }
  await angle.fill("0");
  await height.focus();
  await expect(undo).toHaveAttribute("title", "Undo: Freeform layout");

  // Too large, too small and once around.
  await height.fill("999");
  await page.keyboard.press("Tab");
  await expect(height).toHaveValue("120%");
  await height.fill("0");
  await page.keyboard.press("Enter");
  await expect(height).toHaveValue("2%");
  await height.fill("0"); // Already as small as it gets, so no step.
  await page.keyboard.press("Enter");
  await expect(height).toHaveValue("2%");
  await angle.fill("270");
  await page.keyboard.press("Enter");
  await expect(angle).toHaveValue("-90°");
  await expect(page.getByRole("slider", { name: "Angle" })).toHaveAttribute("aria-valuetext", "-90°");
  await expect(page.getByRole("slider", { name: "Photo height" })).toHaveAttribute("aria-valuetext", "2%");
  for (const [typed, shown] of [["450", "90°"], ["326.7", "-33.3°"], ["33.3", "33.3°"], ["-1090", "-10°"]] as const) {
    await angle.fill(typed);
    await page.keyboard.press("Enter");
    await expect(angle).toHaveValue(shown);
  }
  // The comma in front of what is there stays where it was typed.
  await angle.fill("45");
  await page.keyboard.press("Home");
  await page.keyboard.type("2,9");
  await expect(angle).toHaveValue("2.945");
  await page.keyboard.press("Escape");
  await expect(angle).toHaveValue("-10°");
  await angle.fill("-12,5"); // The comma is all that many phones offer.
  await page.keyboard.press("Enter");
  await expect(angle).toHaveValue("-12.5°");
  for (const label of ["Turn photo", "Turn photo", "Turn photo", "Turn photo", "Turn photo", "Turn photo", "Resize photo", "Resize photo", "Freeform layout"]) {
    await expect(undo).toHaveAttribute("title", `Undo: ${label}`);
    await page.keyboard.press("Control+z");
  }
});

test("a field keeps every sign that is typed, and takes the number that the text says or none", async ({ page }) => {
  test.slow();
  const [first] = await startFreeform(page, 4);
  await page.locator("#size-section > summary").click();
  await page.locator("#size").getByRole("radio", { name: "30 × 40 cm" }).click();
  await page.mouse.click(first.x, first.y);
  await page.locator("summary", { has: page.getByText("Layout", { exact: true }) }).click();
  const width = page.getByRole("textbox", { name: "Photo width in cm" });
  const [least, most] = [0.8, 48]; // On 40 cm.
  const inCm = unitsFor("cm");
  let seed = 11;
  const below = (count: number) => (seed = (seed * 48271) % 2147483647) % count;
  const parts = ["1", "2", "8", "12", "1/2", "½", " ", " ", ".", ",", "/", "-", "+", "'", '"', "in", "ft", "cm", "mm", "x", "kg", "é", "~", "(", "€", "8 1/2 in", "4 in"];
  let understood = 0;
  for (let i = 0; i < 40; i++) {
    const text = Array.from({ length: 1 + below(4) }, () => parts[below(parts.length)]).join("");
    await width.fill("10");
    await width.press("Enter");
    await expect(width).toHaveValue("10");
    await width.focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.type(text);
    await expect(width).toHaveValue(text.replaceAll(",", "."));
    await width.press("Enter");
    const says = writtenNumber(text.replaceAll(",", "."), inCm);
    if (says !== undefined) understood++;
    const number = says === undefined || says < 0 ? 10 : Math.min(most, Math.max(least, says));
    expect(Math.abs(parseFloat(await width.inputValue()) - number), `"${text}" became ${await width.inputValue()}`).toBeLessThan(0.051);
  }
  expect(understood).toBeGreaterThan(5);
});

test("a photo's width and height count in cm or inches when the collage does, and no unit is read as another", async ({ page }) => {
  const [first] = await startFreeform(page, 4);
  const openSection = (name: string) => page.locator("summary", { has: page.getByText(name, { exact: true }) }).click();
  await openSection("Size");
  await page.locator("#size").getByRole("radio", { name: "30 × 40 cm" }).click(); // It lies, as the collage does.
  await openSection("Layout");
  const canvasBox = await wholeCanvas(page, { size: "40 × 30 cm" });
  await page.mouse.click(first.x, first.y);
  const ring = page.locator("#picked-ring");
  const [width, height] = ["Photo width in cm", "Photo height in cm"].map((name) => page.getByRole("textbox", { name })) as [Locator, Locator];
  const typeIn = async (field: Locator, text: string) => {
    await field.click();
    await page.keyboard.press("Control+a");
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  };
  // While the shape is kept, the other side follows in the same unit.
  const cmIn = async (field: Locator) => parseFloat(await field.inputValue());
  const shape = (await cmIn(width)) / (await cmIn(height));
  await typeIn(width, "12 cm");
  await expect(width).toHaveValue("12");
  await expect.poll(async () => Math.abs((await cmIn(height)) - 12 / shape)).toBeLessThan(0.15);
  await expect(height).toHaveValue(/^[\d.]+$/);
  await typeIn(height, "4 in");
  await expect(height).toHaveValue("10.2");
  await expect.poll(async () => Math.abs((await cmIn(width)) - 10.16 * shape)).toBeLessThan(0.15);
  await page.getByRole("button", { name: "Keep shape" }).click();
  await typeIn(width, "10 cm");
  await expect(width).toHaveValue("10");
  await expect.poll(async () => (await ring.boundingBox())!.width).toBeCloseTo(canvasBox.width / 4, 0);
  await expect(page.getByRole("slider", { name: "Photo width" })).toHaveAttribute("aria-valuetext", "10 cm");
  for (const [text, shown] of [["12,5", "12.5"], ["4 in", "10.2"], ["85 mm", "8.5"], ["25%", "10"], ["7 kg", "10"], ["cm", "10"], ["999", "48"]] as const) {
    await typeIn(width, text);
    await expect(width).toHaveValue(shown);
  }
  await typeIn(height, "50 %");
  await expect(height).toHaveValue("15");
  await expect.poll(async () => (await ring.boundingBox())!.height).toBeCloseTo(canvasBox.height / 2, 0);
  await page.getByRole("slider", { name: "Photo height" }).press("ArrowRight");
  await expect(height).toHaveValue("15.1");
  // Leaving the field takes the unit too, and turning the photo changes neither number.
  await height.fill("6 in");
  await page.keyboard.press("Tab");
  await expect(height).toHaveValue("15.2");
  await height.fill("6 in"); // And the number can still be changed in front of it.
  await page.keyboard.press("Home");
  await page.keyboard.press("Delete");
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect(height).toHaveValue("12.7");
  await height.fill("15.2");
  await page.keyboard.press("Enter");
  await typeIn(page.getByRole("textbox", { name: "Angle in degrees" }), "30°");
  await expect(page.getByRole("textbox", { name: "Angle in degrees" })).toHaveValue("30°");
  await expect(height).toHaveValue("15.2");
  await typeIn(page.getByRole("textbox", { name: "Angle in degrees" }), "10 cm");
  await expect(page.getByRole("textbox", { name: "Angle in degrees" })).toHaveValue("30°");

  // The collage's own sides understand units too, in inches here.
  await openSection("Size");
  await page.getByRole("radio", { name: "Your own", exact: true }).click();
  await page.locator("#size-unit").getByRole("radio", { name: "Inches" }).click();
  await typeIn(page.locator("#size-width input"), "50.8 cm");
  await expect(page.locator("#size-width input")).toHaveValue("20");
  await typeIn(page.locator("#size-width input"), "19 1/2 in");
  await expect(page.locator("#size-width input")).toHaveValue("19.5");
  await typeIn(page.locator("#size-width input"), "20");
  await typeIn(page.locator("#size-width input"), "300 px");
  await expect(page.locator("#size-width input")).toHaveValue("20");
  await openSection("Layout");
  const inInches = page.getByRole("textbox", { name: "Photo width in inches" });
  await typeIn(inInches, "3.25");
  await expect(inInches).toHaveValue("3.25");
  await typeIn(inInches, "5.08 cm");
  await expect(inInches).toHaveValue("2");

  for (const [text, shown] of [["2 1/2 in", "2.5"], ["3½", "3.5"], ["1/2 in", "0.5"], ["2-3/4 in", "2.75"], ["1'", "12"], ["1' 2\"", "14"], ["8 12 in", "14"]] as const) {
    await typeIn(inInches, text);
    await expect(inInches).toHaveValue(shown);
  }

  // Without a real size it is percent, and cm say nothing there.
  await openSection("Size");
  await page.locator("#size").getByRole("radio", { name: "Square", exact: true }).click();
  await openSection("Layout");
  const inPercent = page.getByRole("textbox", { name: "Photo width in percent" });
  await typeIn(inPercent, "20");
  await typeIn(inPercent, "10 cm");
  await expect(inPercent).toHaveValue("20%");
  await typeIn(inPercent, "30 %");
  await expect(inPercent).toHaveValue("30%");
});

test("a tap on the unit beside a photo's size changes it, so the number keyboard is enough", async ({ page }) => {
  await startFreeform(page, 4);
  await openSection(page, "Size");
  await page.locator("#size").getByRole("radio", { name: "50 × 70 cm" }).click();
  await openSection(page, "Layout");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Keep shape" }).click();
  const [width, height] = ["width", "height"].map((side) => page.locator(`#tile-shape div:has(> .row):has(#tile-${side}) input`).first()) as [Locator, Locator];
  const units = page.locator("#tile-shape .unit");
  await expect(units).toHaveText(["cm", "cm"]);
  await expect(width).toHaveAttribute("inputmode", "decimal");
  const before = [await width.inputValue(), await height.inputValue()];
  const undo = await undoTitle(page);
  await units.first().click();
  await expect(units).toHaveText(["in", "in"]);
  await expect(page.getByRole("textbox", { name: "Photo width in inches" })).toBeVisible();
  expect(parseFloat(await width.inputValue())).toBeCloseTo(parseFloat(before[0]!) / 2.54, 1);
  await units.last().click();
  await expect(units).toHaveText(["%", "%"]);
  expect(parseFloat(await width.inputValue())).toBeCloseTo((parseFloat(before[0]!) / 70) * 100, 0); // A print lies, as the collage does.
  await units.first().click();
  await expect(units).toHaveText(["cm", "cm"]);
  expect([await width.inputValue(), await height.inputValue()]).toEqual(before);
  expect(await undoTitle(page)).toBe(undo); // The photo stays as it is.

  // The unit stays for the next photo, and other units can still be typed.
  await units.first().click();
  await width.fill("4");
  await width.press("Enter");
  await expect(width).toHaveValue("4");
  await expect(page.locator("#tile-width")).toHaveJSProperty("value", 4);
  await width.fill("12.7 cm");
  await width.press("Enter");
  await expect(width).toHaveValue("5");
  await openSection(page, "Size");
  await page.locator("#size").getByRole("radio", { name: "Square", exact: true }).click();
  await openSection(page, "Layout");
  await expect(units).toHaveCount(2);
  await expect(units.first()).toBeHidden(); // Without a real size there is only percent.
  await expect(width).toHaveValue(/%$/);
});

test("a photo is exactly as large as it was typed, also when fewer digits are shown", async ({ page }) => {
  await startFreeform(page, 4);
  await openSection(page, "Size");
  await page.locator("#size").getByRole("radio", { name: "50 × 70 cm" }).click();
  await openSection(page, "Layout");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Keep shape" }).click();
  const [width, height] = ["Photo width", "Photo height"].map((name) => page.getByRole("textbox", { name })) as [Locator, Locator];
  await width.fill("4 in");
  await width.press("Enter");
  await height.fill("6 in");
  await height.press("Tab");
  await expect(width).toHaveValue(/^10\.2/);
  await expect(height).toHaveValue(/^15\.2/);
  await page.locator("#tile-shape .unit").first().click();
  await expect(width).toHaveValue("4");
  await expect(height).toHaveValue("6");
  // Going through a field changes nothing, and an arrow key goes on from what is shown.
  const undo = await undoTitle(page);
  await page.locator("#tile-shape .unit").first().click();
  await page.locator("#tile-shape .unit").first().click();
  await expect(width).toHaveValue(/^10\.2/);
  await width.focus();
  await page.keyboard.press("Tab");
  expect(await undoTitle(page)).toBe(undo);
  await width.focus();
  await page.keyboard.press("ArrowUp");
  await expect(width).toHaveValue(/^10\.3/);
});

test("arrow keys in a photo's number field change the number, not where the photo is", async ({ page }) => {
  const [first] = await startFreeform(page, 4);
  await page.mouse.click(first.x, first.y);
  await nextFrame(page);
  const ring = page.locator("#picked-ring");
  const middle = async () => {
    const { x, y, width, height } = (await ring.boundingBox())!;
    return [x + width / 2, y + height / 2].map(Math.round);
  };
  const before = await middle();
  const width = page.getByRole("textbox", { name: "Photo width in percent" });
  const old = parseFloat(await width.inputValue());
  await width.focus();
  for (const key of ["ArrowLeft", "ArrowRight", "Delete", "Escape"]) await page.keyboard.press(key);
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  await expect(ring).toBeVisible();
  await expect(width).toHaveValue(`${old}%`);
  const boxNow = async () => {
    await nextFrame(page);
    return (await ring.boundingBox())!;
  };
  // The photo follows while the key is still down, and Escape takes all of it back.
  const start = await boxNow();
  await page.keyboard.down("Shift"); // Ten times as far.
  for (let i = 0; i < 10; i++) await page.keyboard.down("ArrowUp");
  expect((await boxNow()).width).toBeGreaterThan(start.width * 1.1);
  await page.keyboard.press("Escape");
  await page.keyboard.down("ArrowUp");
  expect(await boxNow()).toEqual(start);
  await expect(width).toHaveValue(`${old}%`);
  await page.keyboard.up("ArrowUp");
  await page.keyboard.up("Shift");
  for (let i = 0; i < 5; i++) await page.keyboard.down("ArrowUp");
  expect((await boxNow()).width).toBeGreaterThan(start.width);
  await page.keyboard.up("ArrowUp");
  await expect(width).toHaveValue(`${Math.round((old + 0.5) * 10) / 10}%`);
  expect(await middle()).toEqual(before);
  await page.keyboard.press("Control+z");
  await expect(width).toHaveValue(`${old}%`);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Freeform layout");
});

test("undo right after typing puts the number back, also within the same frame", async ({ page }) => {
  const [first] = await startFreeform(page, 4);
  await page.mouse.click(first.x, first.y);
  await nextFrame(page);
  const width = page.getByRole("textbox", { name: "Photo width in percent" });
  const slider = page.locator("#tile-width input[type=range]");
  const before = [await width.inputValue(), await slider.inputValue()];
  await width.fill("31");
  // As a tap on a touchpad does.
  await page.getByRole("button", { name: "Undo" }).evaluate((button) => {
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, isPrimary: true }));
    button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, isPrimary: true }));
    (button as HTMLElement).click();
  });
  await expect(page.locator("#status")).toHaveText("Undone: Resize photo");
  await nextFrame(page);
  expect([await width.inputValue(), await slider.inputValue()]).toEqual(before);
});

test("a photo in Freeform keeps its shape with the fields and sliders, until the lock is opened", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[200, 300], [450, 300], [300, 300]]));
  await importFinished(page, "3 photos");
  await showSettings(page);
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  const undo = page.getByRole("button", { name: "Undo" });
  const lock = page.getByRole("button", { name: "Keep shape" });
  const [width, height, angle] = ["Photo width in percent", "Photo height in percent", "Angle in degrees"].map((name) => page.getByRole("textbox", { name })) as [Locator, Locator, Locator];
  const numbers = () => Promise.all([width, height].map(async (field) => parseFloat(await field.inputValue()))) as Promise<[number, number]>;
  const ratio = async () => {
    const [across, down] = await numbers();
    return across / down;
  };
  await expect(lock).toHaveAttribute("aria-pressed", "true");

  for (const [i, turned] of ["0", "0", "30"].entries()) {
    await expect(page.locator("#status")).toContainText(`Photo ${i + 1} of 3`);
    await nextFrame(page); // The fields show the picked photo from then on.
    await angle.fill(turned);
    await page.keyboard.press("Enter");
    const start = await numbers();
    const shape = start[0] / start[1];
    await width.fill("20");
    await page.keyboard.press("Enter");
    await expect(width).toHaveValue("20%");
    expect((await numbers())[1]).toBeCloseTo(20 / shape, 0);
    await expect(undo).toHaveAttribute("title", "Undo: Resize photo");
    await page.keyboard.press("Control+z");
    await expect.poll(numbers).toEqual(start); // Both sides are one step.
    await height.fill("25");
    await page.keyboard.press("Enter");
    await expect(height).toHaveValue("25%");
    expect((await numbers())[0]).toBeCloseTo(25 * shape, 0);

    // A whole drag is one step too, and passing the smallest size doesn't change the shape.
    const before = await numbers();
    const track = page.locator("#tile-height ui-slider-control");
    await track.scrollIntoViewIfNeeded();
    const box = (await track.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
    await page.mouse.down();
    for (const part of [0.1, 0, 0.2, 0.3]) await page.mouse.move(box.x + box.width * part, box.y + box.height / 2);
    await page.mouse.up();
    await nextFrame(page);
    expect((await numbers())[1]).toBeGreaterThan(before[1]);
    expect(Math.abs((await ratio()) / shape - 1)).toBeLessThan(0.01);
    await undo.click();
    await expect.poll(numbers).toEqual(before);
    await page.getByRole("slider", { name: "Photo width" }).press("ArrowRight");
    await nextFrame(page);
    expect((await numbers())[0]).toBeCloseTo(before[0] + 0.1, 5);
    expect(Math.abs((await ratio()) / shape - 1)).toBeLessThan(0.01);
    // The slider shows the size the photo has, also when it can't get smaller.
    await page.getByRole("slider", { name: "Photo width" }).press("Home");
    await nextFrame(page);
    const smallest = await numbers();
    await page.getByRole("slider", { name: "Photo width" }).press("Home");
    await nextFrame(page);
    expect(await numbers()).toEqual(smallest);
    expect(await page.locator("#tile-width input[type=range]").inputValue()).toBe(`${smallest[0]}`);
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
  }

  await page.keyboard.press("Enter");
  await nextFrame(page);
  await height.fill("30");
  await page.keyboard.press("Enter");
  await expect(height).toHaveValue("30%");
  await lock.focus();
  await page.keyboard.press("Space");
  await expect(lock).toHaveAttribute("aria-pressed", "false");
  const [, down] = await numbers();
  await width.fill("60");
  await page.keyboard.press("Enter");
  await expect(width).toHaveValue("60%");
  expect((await numbers())[1]).toBe(down);
  // Closed again, it keeps the shape the photo has now.
  await lock.click();
  await width.fill("30");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await numbers())[1]).toBeCloseTo(down / 2, 0);
});

test("in Freeform the toolbar never covers the fitted collage", async ({ page }) => {
  await choose(page, await solidPhotos(page, [[400, 400]]));
  await importFinished(page, "1 photo");
  await (await adjusting(page, "Padding")).slider.press("Home");
  await openSection(page, "Size");
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await openSection(page, "Layout");
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  for (const size of [{ width: 1440, height: 900 }, { width: 1300, height: 800 }, { width: 1024, height: 700 }, { width: 900, height: 600 }, { width: 390, height: 844 }, { width: 360, height: 740 }]) {
    await page.setViewportSize(size);
    await nextFrame(page);
    const [photo, toolbar, stage] = await Promise.all(["#picked-ring", "#photo-toolbar", "#stage"].map(async (id) => (await page.locator(id).boundingBox())!)) as [Box, Box, Box];
    expect(toolbar.y, `${size.width}`).toBeGreaterThanOrEqual(photo.y + photo.height);
    expect(toolbar.x).toBeGreaterThanOrEqual(0);
    expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(stage.width);
  }
});

test("zoomed in, dragging in Freeform moves the view until a photo is picked", async ({ page }) => {
  const [first] = await startFreeform(page, 4);
  await zoomInAt(page, first, 2);
  await drag(page, first, { x: first.x + 60, y: first.y + 60 });
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Freeform layout");
  await page.mouse.click(first.x + 60, first.y + 60);
  await nextFrame(page);
  const before = (await page.locator("#picked-ring").boundingBox())!;
  await drag(page, { x: first.x + 60, y: first.y + 60 }, { x: first.x + 160, y: first.y + 60 });
  await nextFrame(page);
  const after = (await page.locator("#picked-ring").boundingBox())!;
  expect(Math.abs(after.x - before.x - 100)).toBeLessThan(8);
  await page.keyboard.press("0");
  await expect.poll(() => zoomLevel(page)).toBe(Math.round((await wholeCanvas(page)).scale * 100));
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test("a pull in Freeform moves the photo under the finger, and the collage once that is zoomed in", async ({ page }) => {
    const [first, second] = await startFreeform(page, 4);
    const undo = page.locator("#undo");
    await expect(page.locator("#freeform-settings p").first()).toHaveText(/^Drag a photo to move it/);
    const to = { x: first.x + 30, y: first.y + 40 };
    await swipe(page, first, to);
    await expect(undo).toHaveAttribute("title", "Undo: Move photo");
    await nextFrame(page);
    const ring = (await page.locator("#picked-ring").boundingBox())!;
    expect(Math.abs(ring.x + ring.width / 2 - carried(first, to).x)).toBeLessThan(8);
    await undo.tap();
    await expect(undo).toHaveAttribute("title", "Undo: Freeform layout");

    await page.locator("#photo-toolbar [data-photo=done]").tap();
    await page.locator("[data-zoom=in]").evaluate((button: HTMLElement) => (button.click(), button.click(), button.click()));
    await expect(page.locator("#freeform-settings p").first()).toHaveText(/^Pick a photo first/);
    await swipe(page, second, { x: second.x - 30, y: second.y + 40 });
    await nextFrame(page);
    await expect(page.locator("#picked-ring")).toBeHidden();
    await expect(undo).toHaveAttribute("title", "Undo: Freeform layout");
  });

  test("a pull on a locked photo in Freeform moves the collage", async ({ page }) => {
    const [first] = await startFreeform(page, 4);
    await page.touchscreen.tap(first.x, first.y);
    await openMore(page);
    await page.getByRole("button", { name: "Lock place" }).tap();
    await page.locator("#photo-toolbar [data-photo=done]").tap();
    const before = await edge(page);
    await swipe(page, first, { x: first.x + 30, y: first.y + 40 });
    await expect.poll(async () => (await edge(page)).y - before.y).toBeCloseTo(40, 0);
    await expect(page.locator("#photo-note")).toBeHidden();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Lock photo");
  });

  test("a finger that slips a little still taps a photo in Freeform, and one that goes on moves it without a jump", async ({ page }) => {
    const [first, second] = await startFreeform(page, 4);
    const [undo, ring] = [page.locator("#undo"), page.locator("#picked-ring")];
    const done = page.locator("#photo-toolbar [data-photo=done]");
    await page.getByText("Snap to edges and other photos").click();
    await page.touchscreen.tap(first.x, first.y);
    const start = await boxOf(page, "#picked-ring");
    for (const [dx, dy] of [[5, 0], [10, 0], [0, -10], [7, 7]] as const) {
      await done.tap();
      await expect(ring).toBeHidden();
      await swipe(page, first, { x: first.x + dx, y: first.y + dy });
      expect(await boxOf(page, "#picked-ring"), `${dx}, ${dy}`).toEqual(start);
      await expect(undo).toHaveAttribute("title", "Undo: Freeform layout");
    }
    await done.tap(); // In between, or the browser takes the last tap and this pull for a double tap.
    const below = { x: first.x, y: first.y + 14 };
    await swipe(page, first, below);
    await expect(undo).toHaveAttribute("title", "Undo: Move photo");
    expect((await boxOf(page, "#picked-ring")).y - start.y).toBeCloseTo(carried(first, below).y - first.y, 0);

    // A mouse is steadier.
    await done.tap();
    await page.mouse.click(second.x, second.y);
    let other = await boxOf(page, "#picked-ring");
    await expect.poll(async () => { // The collage moves a little when the photo's buttons come.
      const last = other;
      await page.waitForTimeout(100);
      other = await boxOf(page, "#picked-ring");
      return other.y === last.y;
    }).toBe(true);
    await drag(page, second, { x: second.x, y: second.y + 6 });
    await nextFrame(page);
    expect((await boxOf(page, "#picked-ring")).y - other.y).toBeCloseTo(6, 0);
  });

  test("a finger that rests and then slips a little only picks the photo in Freeform, and one that goes on moves it without a jump", async ({ page }) => {
    const [first] = await startFreeform(page, 4);
    const [undo, ring] = [page.locator("#undo"), page.locator("#picked-ring")];
    const session = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) => session.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
    const restAndGo = async (...by: readonly (readonly [number, number])[]) => {
      await touch("touchStart", first);
      await page.waitForTimeout(450);
      for (const [dx, dy] of by) await touch("touchMove", { x: first.x + dx, y: first.y + dy });
      await touch("touchEnd");
      await expect(ring).toBeVisible();
      return boxOf(page, "#picked-ring");
    };
    await page.getByText("Snap to edges and other photos").click();
    await page.touchscreen.tap(first.x, first.y);
    const start = await boxOf(page, "#picked-ring");
    for (const by of [[[4, 0], [10, 0]], [[0, -10]], [[7, 7], [2, 1]]] as const) {
      await page.locator("#photo-toolbar [data-photo=done]").tap();
      await expect(ring).toBeHidden();
      expect(await restAndGo(...by), JSON.stringify(by)).toEqual(start);
      await expect(undo).toHaveAttribute("title", "Undo: Freeform layout");
    }
    await page.locator("#photo-toolbar [data-photo=done]").tap();
    const moved = await restAndGo([0, 8], [0, 20], [0, 31], [0, 36]);
    await expect(undo).toHaveAttribute("title", "Undo: Move photo");
    expect(moved.y - start.y).toBeCloseTo(25, 0);
    expect(moved.x).toBeCloseTo(start.x, 0);
  });

  test("a tap on another photo applies the number that was being typed to the first one", async ({ page }) => {
    const [first, second] = await startFreeform(page, 4);
    await page.touchscreen.tap(first.x, first.y);
    const width = page.getByRole("textbox", { name: "Photo width in percent" });
    await expect(width).toHaveAttribute("inputmode", "decimal");
    await nextFrame(page);
    const old = await width.inputValue();
    await width.tap();
    await page.keyboard.type("25,5");
    // At once, because the tap can pick the other photo before the browser moves the focus.
    await page.locator("#stage").dispatchEvent("pointerdown");
    await expect(width).toHaveValue("25.5%");
    await page.touchscreen.tap(second.x, second.y);
    await expect(page.locator("#status")).toContainText("Photo 2 of 4");
    await expect(width).toHaveValue(old);
    await page.touchscreen.tap(first.x, first.y);
    await expect(width).toHaveValue("25.5%");
    await width.tap();
    await page.keyboard.type("30");
    await page.keyboard.press("Enter");
    await expect(width).toHaveValue("30%");
    await expect(width).not.toBeFocused(); // So the phone's keyboard goes.
  });

  test("in Freeform one finger moves and resizes photos, picked or not, and two move the collage", async ({ page }) => {
    await choose(page, await solidPhotos(page, Array(4).fill([200, 200])));
    await importFinished(page, "4 photos");
    await showSettings(page);
    await page.getByRole("radio", { name: "Freeform" }).click();
    await nextFrame(page);
    const box = (await page.locator("#collage").boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const swipe = async (from: Point, to: Point) => {
      const send = (type: "touchStart" | "touchMove" | "touchEnd", points: Point[]) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
      await send("touchStart", [from]);
      for (const part of [0.25, 0.5, 0.75, 1]) await send("touchMove", [{ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part }]);
      await send("touchEnd", []);
      await nextFrame(page);
    };
    const ring = page.locator("#picked-ring");
    await page.touchscreen.tap(box.x + box.width * 0.3, box.y + (box.height - 72) * 0.45);
    await nextFrame(page);
    const start = (await ring.boundingBox())!;
    const photo = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
    const toolbar = (await page.locator("#photo-toolbar").boundingBox())!;
    expect(toolbar.x).toBeGreaterThanOrEqual(0);
    expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(390);
    const beside = { x: photo.x + 50, y: photo.y };
    await swipe(photo, beside);
    const moved = (await ring.boundingBox())!;
    expect(Math.abs(moved.x - start.x - (carried(photo, beside).x - photo.x))).toBeLessThan(8);
    await swipe({ x: moved.x + moved.width, y: moved.y + moved.height }, { x: moved.x + moved.width + 30, y: moved.y + moved.height + 30 });
    expect((await ring.boundingBox())!.width).toBeGreaterThan(moved.width + 10);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Resize photo");

    // The system takes the touch over.
    const resized = (await ring.boundingBox())!;
    const middle = { x: resized.x + resized.width / 2, y: resized.y + resized.height / 2 };
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [middle] });
    for (const dx of [20, 40]) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: middle.x + dx, y: middle.y }] });
    await nextFrame(page);
    expect((await ring.boundingBox())!.x).toBeGreaterThan(resized.x + 10);
    await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect.poll(async () => (await ring.boundingBox())!.x).toBeCloseTo(resized.x, 1);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Resize photo");

    await page.getByRole("button", { name: "Done" }).click();
    // A second finger means the collage, although the first one had moved the photo.
    const [first, second] = [{ x: photo.x + 20, y: photo.y }, { x: photo.x + 20, y: photo.y + 80 }];
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [photo] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [first] });
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: first.x + 10, y: first.y }, { x: second.x + 10, y: second.y }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await nextFrame(page);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Resize photo");
    await expect(ring).toBeHidden();
    await swipe(photo, { x: photo.x + 40, y: photo.y + 20 });
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Move photo");
    await expect(ring).toBeVisible();
  });
});

test("a photo is moved and zoomed inside its frame, each time as one undo step", async ({ page }) => {
  await startWithTallPhotos(page, 1, 1200);
  await inPhotoSize(page);
  await page.locator("#collage").focus();
  const undo = page.getByRole("button", { name: "Undo" }), stepBefore = (await undo.getAttribute("title"))!;
  const zoom = page.getByRole("slider", { name: "Photo zoom" });
  const { frame, whole } = await startCropping(page);
  await expectColors(page, [[middleOf(frame), TOP]]);
  await expect(page.locator("#photo-toolbar")).toBeHidden();
  await expect(page.locator("#picked-ring")).toBeHidden();
  // The hidden rest is seen too, but dimmed.
  expect(whole.height).toBeGreaterThan(frame.height * 3);

  await drag(page, { x: frame.x + 200, y: frame.y + frame.height - 5 }, { x: frame.x + 200, y: frame.y - 250 });
  await nextFrame(page);
  await expectColors(page, [[{ x: middleOf(frame).x, y: frame.y + frame.height * 0.9 }, BOTTOM]]); // The middle is close to where the colors meet.
  const moved = await boxOf(page, "#crop-whole");
  expect(moved.y).toBeCloseTo(whole.y - frame.height - 245, 0);
  await expect(undo).toHaveAttribute("title", "Undo: Crop photo");

  // The wheel keeps what is under the pointer in place.
  const at = { x: frame.x + frame.width / 4, y: frame.y + frame.height / 4 };
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -100);
  await nextFrame(page);
  const zoomed = await boxOf(page, "#crop-whole");
  expect(zoomed.width / moved.width).toBeCloseTo(Math.exp(0.6), 1);
  expect((at.y - zoomed.y) / zoomed.height).toBeCloseTo((at.y - moved.y) / moved.height, 2);
  expect(await zoomLevel(page)).toBe(Math.round((await wholeCanvas(page)).scale * 100));

  await page.keyboard.down("ArrowRight");
  for (let i = 0; i < 4; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await nextFrame(page);
  const nudged = await boxOf(page, "#crop-whole");
  expect(nudged.x - zoomed.x).toBeCloseTo(frame.height * 0.1, 0);
  await page.keyboard.press("+");
  await nextFrame(page);
  expect((await boxOf(page, "#crop-whole")).width / nudged.width).toBeCloseTo(1.1, 2);
  await zoom.press("End");
  await nextFrame(page);
  expect((await boxOf(page, "#crop-whole")).width / frame.width).toBeCloseTo(8, 1);
  await expect(zoom).toHaveAttribute("aria-valuetext", "800 %");

  // End, plus, the held arrow, the wheel, the drag. Undo stays in the crop.
  for (const width of [nudged.width * 1.1, nudged.width, zoomed.width, moved.width, whole.width]) {
    await page.keyboard.press("Control+z");
    await nextFrame(page);
    expect((await boxOf(page, "#crop-whole")).width).toBeCloseTo(width, 0);
  }
  expect(await boxOf(page, "#crop-whole")).toEqual(whole);
  await expect(undo).toHaveAttribute("title", stepBefore);
  await expect(page.locator("#reset-crop")).toBeDisabled();

  await page.keyboard.press("Control+Shift+z");
  await page.getByRole("button", { name: "Reset" }).click();
  await nextFrame(page);
  expect(await boxOf(page, "#crop-whole")).toEqual(whole);
  await expect(undo).toHaveAttribute("title", "Undo: Reset crop");
  await expect(page.locator("#collage")).toBeFocused();
});

test("a click, or a drag that Escape takes back, leaves no crop, and cropping ends in every usual way", async ({ page }) => {
  await startWithTallPhotos(page, 2);
  const undo = page.getByRole("button", { name: "Undo" });
  const [frame, toolbar] = [page.locator("#crop-frame"), page.locator("#photo-toolbar")];
  const { frame: box, whole } = await startCropping(page);
  const middle = middleOf(box);
  await page.mouse.click(middle.x, middle.y);
  await nextFrame(page);
  await expect(frame).toBeVisible();
  await expect(undo).toHaveAttribute("title", "Undo: Grid layout");

  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x, middle.y - 60, { steps: 4 });
  await nextFrame(page);
  expect((await boxOf(page, "#crop-whole")).y).toBeCloseTo(whole.y - 60, 0);
  await page.keyboard.press("Escape");
  await page.mouse.move(middle.x, middle.y - 90);
  await page.mouse.up();
  await nextFrame(page);
  expect(await boxOf(page, "#crop-whole")).toEqual(whole);
  await expect(undo).toHaveAttribute("title", "Undo: Grid layout");

  await page.keyboard.press("Escape");
  await expect(frame).toBeHidden();
  await expect(toolbar).toBeVisible();
  for (const end of [
    () => page.locator("#crop-done").click(),
    () => page.keyboard.press("Enter"),
    // On the other photo, which must not be picked by it.
    () => page.mouse.click(box.x + box.width * 1.5, middle.y),
  ]) {
    await page.mouse.dblclick(middle.x, middle.y);
    await expect(frame).toBeVisible();
    await end();
    await nextFrame(page);
    await expect(frame).toBeHidden();
    await expect(toolbar).toBeVisible();
    expect((await boxOf(page, "#picked-ring")).x).toBeLessThan(box.x + 10);
    await expect(page.locator("#collage")).toBeFocused();
  }
});

test("a crop goes with its photo through swaps, layouts and Freeform, also when its place is locked", async ({ page }) => {
  await startWithTallPhotos(page, 2);
  const canvas = page.locator("#collage");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Lock place" }).click();
  const { frame } = await startCropping(page);
  for (let i = 0; i < 2; i++) await drag(page, { x: middleOf(frame).x, y: frame.y + frame.height - 5 }, { x: middleOf(frame).x, y: frame.y - 200 }); // The photo is far taller than its frame.
  await page.getByRole("button", { name: "Done" }).click();
  await nextFrame(page);
  const middles = async () => {
    const all = [];
    for (let i = 0; i < 2; i++) {
      await canvas.focus();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Enter");
      if (i === 1) await page.keyboard.press(await page.getByRole("radio", { name: "Freeform" }).isChecked() ? "Enter" : "ArrowRight");
      await nextFrame(page);
      all.push(middleOf(await boxOf(page, "#picked-ring")));
    }
    return all as [Point, Point];
  };
  let [first, second] = await middles();
  await expectColors(page, [[first, BOTTOM], [second, TOP]]);
  await page.mouse.click(first.x, first.y);
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.keyboard.press("Escape");
  await drag(page, first, second);
  await expectColors(page, [[first, TOP], [second, BOTTOM]]);
  for (const layout of ["Rows", "Freeform", "Grid"]) {
    await page.getByRole("radio", { name: layout }).click();
    await nextFrame(page);
    [first, second] = await middles();
    if (layout === "Rows") continue; // Rows show nearly all of a photo.
    await expectColors(page, [[first, TOP], [second, BOTTOM]]);
  }
  // Another layout moves the frame, so it ends the crop. It must not start again by itself.
  await startCropping(page);
  await page.getByRole("radio", { name: "Rows" }).click();
  await nextFrame(page);
  await expect(page.locator("#crop-frame")).toBeHidden();
});

test("a crop goes with its photo through Large photos, Make large and Scatter", async ({ page }) => {
  await startWithTallPhotos(page, 4);
  await page.getByRole("radio", { name: "Large photos" }).click();
  await nextFrame(page);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  const picked = Number(/Photo (\d) of 4/.exec(await page.locator("#status").textContent() ?? "")?.[1]) - 1;
  expect(picked).toBeGreaterThan(0);
  const { frame } = await startCropping(page);
  await drag(page, { x: middleOf(frame).x, y: frame.y + frame.height - 5 }, { x: middleOf(frame).x, y: frame.y - 900 });
  await page.getByRole("button", { name: "Done" }).click();
  /** Only this one of the photos, counted in the order of the collage, shows its bottom. */
  const expectCropped = async (layout: CollageChoices["layout"], cropped: number) => {
    const { x, y, scale } = await wholeCanvas(page, { layout });
    const photos = Array.from({ length: 4 }, (_, i) => ({ id: `${i}`, width: 400, height: 2400 }));
    const { placements } = placeLayout(photos, collageFrom({ ...startingChoices, layout }, 4));
    await expectColors(page, photos.map((_, i) => {
      const [left, top, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      return [{ x: x + (left + width / 2) * scale, y: y + (top + height / 2) * scale }, i === cropped ? BOTTOM : TOP] as const;
    }));
  };
  await expectCropped({ kind: "feature", at: "corner" }, picked);
  await page.getByRole("button", { name: "Make large" }).click();
  await expectCropped({ kind: "feature", at: "corner" }, 0);
  await page.getByRole("radio", { name: "Scatter" }).click();
  await expectCropped({ kind: "scatter" }, 0);
  // Also while it is cropped again, turned as it is, and in Freeform, which starts from here.
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Enter");
  await startCropping(page);
  await page.getByRole("button", { name: "Done" }).click();
  await expectCropped({ kind: "scatter" }, 0);
  await page.getByRole("button", { name: "Move and resize" }).click();
  await expectCropped({ kind: "scatter" }, 0);
});

test("a small photo is shown larger while it is cropped, and the view is as before afterwards", async ({ page }) => {
  await startWithTallPhotos(page, 30);
  await page.keyboard.press("Enter");
  await nextFrame(page);
  const before = [await zoomLevel(page), await boxOf(page, "#picked-ring")];
  const { frame } = await startCropping(page);
  const stage = await boxOf(page, "#stage");
  expect(Math.max(frame.width / stage.width, frame.height / stage.height)).toBeGreaterThan(0.4);
  // What the frame hides is over the photo below, and dimmed.
  await expectColors(page, [[{ x: middleOf(frame).x, y: frame.y + frame.height * 1.25 }, "#12224b"]]);
  await page.keyboard.press("+");
  await page.keyboard.press("Escape");
  await nextFrame(page);
  expect([await zoomLevel(page), await boxOf(page, "#picked-ring")]).toEqual(before);
});

test("on a phone the photo's buttons fit in one row, and two fingers zoom the photo instead of the view", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startWithTallPhotos(page, 2);
  await page.keyboard.press("Enter");
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 740 });
    await nextFrame(page);
    expect((await boxOf(page, "#photo-toolbar")).height).toBeLessThan(64);
  }
  const { frame, whole } = await startCropping(page);
  const toolbar = await boxOf(page, "#crop-toolbar");
  expect(toolbar.x).toBeGreaterThanOrEqual(0);
  expect(toolbar.x + toolbar.width).toBeLessThanOrEqual(360);
  const done = await boxOf(page, "#crop-done");
  expect(done.x + done.width).toBeLessThanOrEqual(toolbar.x + toolbar.width);
  expect((await boxOf(page, "#crop-toolbar ui-slider-control")).width).toBeGreaterThan(100);
  const level = await zoomLevel(page);
  const { x, y } = middleOf(frame);
  const { touch, lift } = await fingers(page);
  // One finger moves the photo first, then a second one joins, then the first goes on alone.
  await touch("pointerdown", 1, x, y);
  await touch("pointermove", 1, x, y - 30);
  await touch("pointerdown", 2, x + 40, y - 30);
  await touch("pointermove", 1, x - 40, y - 30);
  await lift(2, x + 40, y - 30);
  await touch("pointermove", 1, x - 40, y - 50);
  await lift(1, x - 40, y - 50);
  await nextFrame(page);
  const zoomed = await boxOf(page, "#crop-whole");
  expect(zoomed.width / whole.width).toBeCloseTo(2, 1);
  // 30 pixels up, then twice as large around the fingers, then 20 up.
  expect(zoomed.y).toBeCloseTo(y - 30 + (whole.y - y) * 2 - 20, -1);
  expect(await zoomLevel(page)).toBe(level);
  await page.keyboard.press("Control+z");
  await nextFrame(page);
  expect(await boxOf(page, "#crop-whole")).toEqual(whole);
});

test("a drag goes no further once its crop has ended, also when an import ends it", async ({ page }) => {
  test.slow(); // Eight endings, and the previews are drawn again after each.
  await watchPictures(page);
  await choose(page, await solidPhotos(page, Array(4).fill([200, 600])));
  await page.getByRole("radio", { name: "Grid" }).click();
  await nextFrame(page); // A click goes by the layout that is on screen.
  const [first, second] = (await photoMiddles(page, 4, { layout: { kind: "grid", columns: "auto" } })) as [Point, Point];
  const undo = page.getByRole("button", { name: "Undo" });
  await page.mouse.click(first.x, first.y);
  await startCropping(page);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  await page.mouse.move(first.x, first.y - 40, { steps: 3 });
  await page.evaluate(() => window.letFilesDecode());
  await importFinished(page, "4 photos");
  await expect(page.locator("#crop-frame")).toBeHidden();
  const letGoOverSecond = async () => {
    await page.mouse.move(second.x, second.y, { steps: 4 });
    await nextFrame(page);
    await expect(page.locator("#carried-photo")).toBeHidden();
    await expect(page.locator("#swap-target-ring")).toBeHidden();
    await page.mouse.up();
    await nextFrame(page);
  };
  await letGoOverSecond();
  await expect(undo).toHaveAttribute("title", "Undo: Crop photo");
  await expect(page.locator("#photo-toolbar")).toBeVisible();

  const pickRadio = (name: string) => page.locator("#size, #layout").getByRole("radio", { name, exact: true, includeHidden: true }).evaluate((radio) => (radio as HTMLElement).click());
  // What ends the crop or its drag, and the newest step after letting go.
  const endings: [string, () => Promise<unknown>, string][] = [
    ["undo", () => page.keyboard.press("Control+z"), "Crop photo"],
    ["Escape", async () => {
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    }, "Crop photo"],
    ["another size", () => pickRadio("Post 4:5"), "Size"],
    ["another layout", () => pickRadio("Rows"), "Rows layout"],
  ];
  for (const hasMoved of [true, false])
    for (const [name, end, step] of endings) {
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await pickRadio("Photo 3:2");
      await pickRadio("Grid");
      await nextFrame(page);
      await page.mouse.click(first.x, first.y);
      await startCropping(page);
      await page.mouse.move(first.x, first.y);
      await page.keyboard.press("ArrowDown"); // So that undo has a crop to take back.
      await page.mouse.down();
      if (hasMoved) await page.mouse.move(first.x, first.y - 30, { steps: 3 });
      await end();
      await letGoOverSecond();
      const newest = name === "undo" && !hasMoved ? "Grid layout" : step; // Undo took the arrow key's crop back.
      expect(await undo.getAttribute("title"), `${name}, moved: ${hasMoved}`).toBe(`Undo: ${newest}`);
    }
});

test("a crop drag shows no copy of the photo, however the last carry ended", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 100])));
  await importFinished(page, "4 photos");
  const [first, second] = (await photoMiddles(page, 4)) as [Point, Point];
  const carried = page.locator("#carried-photo");
  const endings: Record<string, () => Promise<void>> = {
    "let go on another photo": () => page.mouse.up(),
    Escape: () => page.keyboard.press("Escape"),
    undo: () => page.keyboard.press("Control+z"),
    "window lost": () => page.evaluate(() => void window.dispatchEvent(new Event("blur"))),
  };
  for (const [ending, end] of Object.entries(endings)) {
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    await page.mouse.move(second.x, second.y, { steps: 4 });
    await expect(carried, ending).toBeVisible();
    await end();
    await page.mouse.up();
    await expect(carried, ending).toBeHidden();
    await page.mouse.dblclick(first.x, first.y);
    await expect(page.locator("#crop-done"), ending).toBeVisible();
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    await page.mouse.move(first.x + 30, first.y, { steps: 4 });
    await nextFrame(page);
    await expect(carried, ending).toBeHidden();
    await page.mouse.up();
    await page.locator("#crop-done").click();
    await page.locator("[data-photo=done]").click();
  }
});

test("fingers on a photo do nothing more once its crop has ended", async ({ page }) => {
  await choose(page, await solidPhotos(page, Array(4).fill([200, 600])));
  await importFinished(page, "4 photos");
  await page.getByRole("radio", { name: "Grid" }).click();
  await page.locator("#collage").focus();
  const undo = page.getByRole("button", { name: "Undo" });
  const { touch, lift } = await fingers(page);
  for (const end of [() => page.keyboard.press("Control+z"), () => page.getByRole("radio", { name: "Rows" }).evaluate((radio) => (radio as HTMLElement).click())]) {
    const { x, y } = middleOf((await startCropping(page)).frame);
    await touch("pointerdown", 1, x, y);
    await touch("pointermove", 1, x, y - 30);
    await touch("pointerdown", 2, x + 40, y - 30);
    await touch("pointermove", 1, x - 40, y - 30);
    await end();
    await nextFrame(page);
    const [step, level, choices] = [await undo.getAttribute("title"), await zoomLevel(page), await page.locator("#crop-whole").boundingBox()];
    await touch("pointermove", 1, x - 90, y + 60);
    await touch("pointermove", 2, x + 200, y + 60);
    await lift(2, x + 200, y + 60);
    await touch("pointermove", 1, x + 200, y);
    await lift(1, x + 200, y);
    await nextFrame(page);
    expect([await undo.getAttribute("title"), await zoomLevel(page), await page.locator("#crop-whole").boundingBox()]).toEqual([step, level, choices]);
  }
});

test("plus and minus zoom the photo wherever the focus is", async ({ page }) => {
  await startWithTallPhotos(page, 2);
  const { whole } = await startCropping(page);
  const level = await zoomLevel(page);
  let width = whole.width;
  for (const control of [page.getByRole("slider", { name: "Photo zoom" }), page.locator("#crop-done"), page.getByRole("radio", { name: "Grid" }), page.locator("#collage")]) {
    await control.focus();
    await page.keyboard.press("+");
    await nextFrame(page);
    expect((await boxOf(page, "#crop-whole")).width / width).toBeCloseTo(1.1, 2);
    width = (await boxOf(page, "#crop-whole")).width;
  }
  await page.getByRole("button", { name: "Reset" }).focus();
  await page.keyboard.press("-");
  await nextFrame(page);
  expect((await boxOf(page, "#crop-whole")).width / width).toBeCloseTo(1 / 1.1, 2);
  expect(await zoomLevel(page)).toBe(level);
});

test("a photo that is cropped stays in view when the window changes, and the usual view fits the new window", async ({ page }) => {
  await startWithTallPhotos(page, 30);
  await startCropping(page);
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 700, height: 500 }]) {
    await page.setViewportSize(size);
    await nextFrame(page);
    const [frame, stage] = [await boxOf(page, "#crop-frame"), await boxOf(page, "#stage")];
    expect(frame.x).toBeGreaterThan(stage.x);
    expect(frame.x + frame.width).toBeLessThan(stage.x + stage.width);
    expect(frame.y).toBeGreaterThan(stage.y);
    expect(frame.y + frame.height).toBeLessThan((await boxOf(page, "#crop-toolbar")).y);
    expect(Math.max(frame.width / stage.width, frame.height / stage.height)).toBeGreaterThan(0.25);
  }
  await page.keyboard.press("Escape");
  await nextFrame(page);
  const level = await zoomLevel(page);
  await page.keyboard.press("0");
  await nextFrame(page);
  expect(await zoomLevel(page)).toBe(level);
});

test("cropping decodes nothing until the drag rests", async ({ page }) => {
  await page.goto("/?stats");
  await choose(page, await solidPhotos(page, [[1200, 3600]]));
  await importFinished(page, "1 photo");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  const { frame } = await startCropping(page);
  await expect.poll(() => sharperCopyCount(page)).toBe(1);
  await page.waitForTimeout(400);
  // `updateSharperCopies` is what asks for pictures, so the drag must not reach it.
  await page.evaluate(() => {
    const { renderer } = window as unknown as { renderer: { updateSharperCopies(): unknown } };
    const update = renderer.updateSharperCopies;
    Object.assign(window, { asked: 0 });
    renderer.updateSharperCopies = () => {
      (window as unknown as { asked: number }).asked++;
      return update();
    };
  });
  const asked = () => page.evaluate(() => (window as unknown as { asked: number }).asked);
  const { x, y } = middleOf(frame);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x, y - i * 8);
    await nextFrame(page);
  }
  expect(await asked()).toBe(0);
  await page.mouse.up();
  await expect.poll(asked).toBeGreaterThan(0);
  // A key moves it with no pointer down, so it has to ask again.
  await page.waitForTimeout(600);
  const before = await asked();
  await page.keyboard.press("+");
  await expect.poll(asked).toBeGreaterThan(before);
});

/** Without its face, the frame shows only the photo's top color. */
/** For the search, a second in which nobody does anything, and drawing. */
const FACE_WAIT_MS = 15_000;
const photoWithLowFace: PhotoSpec = { name: "low face.jpg", width: 1200, height: 3000, topColor: "#d02020", color: "#2050d0", face: [0.5, 0.8, 0.14] };
const corners = ({ x, y, width, height }: Box): Point[] => [{ x: x + 12, y: y + 12 }, { x: x + width - 12, y: y + 12 }, { x: x + 12, y: y + height - 12 }];

test("a photo shows its face, until the person crops it and again after a reset", async ({ page }) => {
  await choose(page, await generatePhotos(page, [photoWithLowFace, { name: "plain.jpg", width: 1200, height: 3000, topColor: TOP, color: BOTTOM }]));
  await importFinished(page, "2 photos");
  await page.getByRole("radio", { name: "Grid" }).click();
  await openSection(page, "Size");
  await page.getByRole("radio", { name: "Banner 2:1" }).click();
  await nextFrame(page); // The ring moves with the layout.
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  const ring = await boxOf(page, "#picked-ring");
  await expectColors(page, corners(ring).map((at) => [at, BOTTOM] as const), FACE_WAIT_MS);
  await expectColors(page, corners({ ...ring, x: ring.x + ring.width * 1.05 }).map((at) => [at, TOP] as const));

  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toHaveAttribute("title", "Undo: Size"); // Finding a face is no undo step.
  const { frame } = await startCropping(page);
  await drag(page, middleOf(frame), { x: frame.x + 50, y: frame.y + frame.height * 6 });
  await drag(page, middleOf(frame), { x: frame.x + 50, y: frame.y + frame.height * 6 });
  await nextFrame(page);
  await expectColors(page, corners(frame).map((at) => [at, TOP] as const));
  await page.getByRole("button", { name: "Reset" }).click();
  await nextFrame(page);
  await expectColors(page, corners(frame).map((at) => [at, BOTTOM] as const));
});

test("a photo in a frame shows its face, on screen and while it is cropped, and so does one that replaces it", async ({ page }) => {
  test.slow();
  await choose(page, await generatePhotos(page, [photoWithLowFace, { name: "plain.jpg", width: 1200, height: 3000, topColor: TOP, color: BOTTOM }]));
  await importFinished(page, "2 photos");
  await page.getByRole("radio", { name: "Grid" }).click();
  await openSection(page, "Size");
  await page.getByRole("radio", { name: "Banner 2:1" }).click();
  await openFrames(page, "Each photo");
  for (const [kind, color] of [["Border", "#1a1a1a"], ["Print", "#ffffff"]] as const) {
    await page.locator("#frame").getByRole("radio", { name: kind, exact: true }).click();
    await (await adjusting(page, "Border")).slider.press("End");
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    const ring = await boxOf(page, "#picked-ring");
    const edge = Math.max(24, Math.min(ring.width, ring.height) * 0.15);
    const inside = { x: ring.x + edge, y: ring.y + edge, width: ring.width - edge * 2, height: ring.height - edge * 2 };
    await expectColors(page, corners(inside).map((at) => [at, BOTTOM] as const), FACE_WAIT_MS);
    await expectColors(page, [[{ x: ring.x + 5, y: ring.y + ring.height / 2 }, color]]);
    await startCropping(page);
    await expectColors(page, corners(inside).map((at) => [at, BOTTOM] as const));
    await page.keyboard.press("Escape");
    const [replacement] = await generatePhotos(page, [{ ...photoWithLowFace, name: `${kind}.jpg`, width: 1000, height: 2800 }]);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Replace with another photo" }).click();
    await (await chooser).setFiles(replacement!);
    await expect(page.locator("#status")).toHaveText("Photo replaced");
    await expectColors(page, corners(inside).map((at) => [at, BOTTOM] as const), FACE_WAIT_MS);
    await page.keyboard.press("Escape");
  }
});

test("a photo doesn't move to its face while it is being cropped", async ({ page }) => {
  const bringFaceFinder = await holdFaceFinder(page);
  const asked = page.context().waitForEvent("request", { predicate: (request) => /quilto_faces.*\.wasm/.test(request.url()), timeout: 20_000 });
  await choose(page, await generatePhotos(page, [photoWithLowFace]));
  await importFinished(page, "1 photo");
  await inPhotoSize(page);
  await asked;
  await page.locator("#collage").focus();
  const { frame, whole } = await startCropping(page);
  await expectColors(page, corners(frame).map((at) => [at, TOP] as const));
  bringFaceFinder();
  await page.waitForTimeout(1500); // Longer than finding a face takes.
  await nextFrame(page);
  expect(await boxOf(page, "#crop-whole")).toEqual(whole);
  await page.keyboard.press("Escape");
  await expectColors(page, corners(frame).map((at) => [at, BOTTOM] as const), FACE_WAIT_MS);
});

for (const [way, key, focus] of [["the slider", "ArrowRight", "#crop-toolbar input"], ["plus", "+", "#collage"], ["an arrow key", "ArrowDown", "#collage"]] as const)
  test(`a crop made with ${way} stays when faces are found later`, async ({ page }) => {
    const bringFaceFinder = await holdFaceFinder(page);
    await choose(page, await generatePhotos(page, [photoWithLowFace, { ...photoWithLowFace, name: "second.jpg" }]));
    await importFinished(page, "2 photos");
    await page.getByRole("radio", { name: "Grid" }).click();
    await openSection(page, "Size");
    await page.getByRole("radio", { name: "Banner 2:1" }).click();
    await page.locator("#collage").focus();
    const { frame, whole } = await startCropping(page);
    await page.locator(focus).focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press(key);
    await nextFrame(page);
    const cropped = await boxOf(page, "#crop-whole");
    expect(cropped).not.toEqual(whole);
    await page.locator("#collage").focus();
    await page.keyboard.press("Escape");
    bringFaceFinder();
    const second = { ...frame, x: frame.x + frame.width * 1.05 };
    await expectColors(page, corners(second).map((at) => [at, BOTTOM] as const), FACE_WAIT_MS);
    await nextFrame(page);
    expect((await startCropping(page)).whole).toEqual(cropped);
  });

test("the slider takes a zoom back without leaving a crop", async ({ page }) => {
  await choose(page, await generatePhotos(page, [photoWithLowFace]));
  await importFinished(page, "1 photo");
  await inPhotoSize(page);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  const ring = await boxOf(page, "#picked-ring");
  await previewsDrawn(page);
  await expectColors(page, corners(ring).map((at) => [at, BOTTOM] as const), FACE_WAIT_MS); // The face is found. While cropping it wouldn't be used.
  const { frame } = await startCropping(page);
  const reset = page.getByRole("button", { name: "Reset" });
  await page.locator("#crop-toolbar input").focus();
  for (const [key, isCropped] of [["ArrowRight", true], ["End", true], ["Home", false]] as const) {
    await page.keyboard.press(key);
    await nextFrame(page);
    expect(await reset.isEnabled()).toBe(isCropped);
  }
  await expectColors(page, corners(frame).map((at) => [at, BOTTOM] as const));
});

/** Counts how often the collage is drawn, and how many photos are drawn with their faces. */
async function countDraws(page: Page): Promise<() => Promise<{ draws: number; withFaces: number }>> {
  await page.evaluate(() => {
    const seen = Object.assign(window, { draws: 0, withFaces: 0 });
    const { renderer } = window as unknown as { renderer: { draw(): void; setCollage(...all: unknown[]): void } };
    const { draw, setCollage } = renderer;
    renderer.draw = () => {
      seen.draws++;
      draw();
    };
    renderer.setCollage = (...all) => {
      seen.withFaces = (all[4] as { faces?: unknown }[]).filter((crop) => crop?.faces).length;
      setCollage(...all);
    };
  });
  return () => page.evaluate(() => {
    const { draws, withFaces } = window as unknown as { draws: number; withFaces: number };
    return { draws, withFaces };
  });
}

/** Photos that wait for the face finder. */
async function startWithFacesToFind(page: Page, count: number) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?stats");
  const bringFaceFinder = await holdFaceFinder(page);
  const [photo] = await generatePhotos(page, [photoWithLowFace]);
  await choose(page, Array.from({ length: count }, (_, i) => ({ ...photo!, name: `${i}.jpg` })));
  await importFinished(page, count === 1 ? "1 photo" : `${count} photos`);
  await showSettings(page); // Nobody sees the previews now, so they aren't drawn.
  await page.waitForTimeout(1500);
  return { bringFaceFinder, seen: await countDraws(page) };
}

test("all faces are used in one step when nobody does anything", async ({ page }) => {
  test.slow();
  const { bringFaceFinder, seen } = await startWithFacesToFind(page, 60);
  bringFaceFinder();
  await expect.poll(async () => (await seen()).withFaces, { timeout: 30_000 }).toBe(60);
  expect((await seen()).draws).toBeLessThan(6);
});

test("faces that are found during a drag wait until a moment after it", async ({ page }) => {
  test.slow();
  const { bringFaceFinder, seen } = await startWithFacesToFind(page, 2);
  const { x, y } = middleOf(await boxOf(page, "#collage"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y);
  const hasCome = page.context().waitForEvent("requestfinished", (request) => /quilto_faces.*\.wasm/.test(request.url()));
  bringFaceFinder();
  await hasCome;
  await page.waitForTimeout(3000); // Longer than finding two faces and a second of quiet take.
  await page.mouse.move(x + 40, y);
  await nextFrame(page);
  expect((await seen()).withFaces).toBe(0);
  await page.mouse.up();
  await expect.poll(async () => (await seen()).withFaces, { timeout: 10_000 }).toBe(2);
});

test("the search for faces waits while a person zooms, scrolls, types or holds a photo, and then finds them all", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    const handedOver: number[] = [];
    Object.assign(window, { handedOver });
    window.Worker = class extends Worker {
      readonly isForFaces: boolean;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.isForFaces = `${url}`.includes("face-worker");
      }
      override postMessage(message: unknown) {
        if (!this.isForFaces) return super.postMessage(message);
        handedOver.push(performance.now());
        setTimeout(() => super.postMessage(message), 200); // So that a fast machine isn't done before the test is.
      }
    };
  });
  const { bringFaceFinder, seen } = await startWithFacesToFind(page, 60);
  const handedOver = () => page.evaluate(() => (window as unknown as { handedOver: number[] }).handedOver.length);
  expect(await handedOver()).toBe(1); // It waits for the finder.

  const { x, y } = middleOf(await boxOf(page, "#collage"));
  /** The page itself sends the events, so that none comes late on a busy machine. */
  const keepSending = (type: "wheel" | "scroll" | "input") => page.evaluate((type) => {
    const send = () => document.querySelector("#collage")!.dispatchEvent(type === "wheel" ? new WheelEvent(type, { deltaY: 1, bubbles: true, cancelable: true }) : new Event(type));
    send();
    const timer = setInterval(send, 50);
    Object.assign(window, { stopSending: () => clearInterval(timer) });
  }, type);
  const stopSending = () => page.evaluate(() => (window as unknown as { stopSending(): void }).stopSending());

  await keepSending("wheel");
  bringFaceFinder();
  await page.waitForTimeout(3000);
  expect(await handedOver()).toBe(1);
  // It goes on without another event, and without a frame, which a tab in the background doesn't get.
  await page.evaluate(() => {
    const { requestAnimationFrame } = window;
    const held: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (callback) => held.push(callback);
    Object.assign(window, { bringFrames: () => {
      window.requestAnimationFrame = requestAnimationFrame;
      held.forEach((callback) => requestAnimationFrame(callback));
    } });
  });
  await page.waitForTimeout(300); // Frames that were asked for before are over.
  await stopSending();
  await expect.poll(handedOver).toBeGreaterThan(1);
  await page.evaluate(() => (window as unknown as { bringFrames(): void }).bringFrames());
  for (const type of ["scroll", "input"] as const) {
    await keepSending(type);
    const before = await handedOver();
    await page.waitForTimeout(1000);
    expect(await handedOver(), type).toBe(before);
    await stopSending();
    await expect.poll(handedOver).toBeGreaterThan(before);
  }
  await page.mouse.move(x, y);
  await page.mouse.down();
  const before = await handedOver();
  await page.waitForTimeout(1500); // A finger that rests is still down.
  expect(await handedOver(), "held").toBe(before);
  expect(before).toBeLessThan(60);
  await page.mouse.up();
  await expect.poll(async () => (await seen()).withFaces, { timeout: 60_000 }).toBe(60);
  expect(await handedOver()).toBe(60);
});

test("moving a photo in Freeform doesn't move others to their faces, but another layout does at once", async ({ page }) => {
  test.slow();
  const { bringFaceFinder, seen } = await startWithFacesToFind(page, 4);
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  const hasCome = page.context().waitForEvent("requestfinished", (request) => /quilto_faces.*\.wasm/.test(request.url()));
  bringFaceFinder();
  await hasCome;
  const withFaces = await page.evaluate(async () => { // The page itself sends the keys, so that none comes late on a busy machine.
    const seen: number[] = [];
    for (let i = 0; i < 20; i++) {
      for (const type of ["keydown", "keyup"])
        document.querySelector("#collage")!.dispatchEvent(new KeyboardEvent(type, { key: i % 2 ? "ArrowLeft" : "ArrowRight", bubbles: true, cancelable: true }));
      await new Promise((resolve) => setTimeout(resolve, 200));
      seen.push((window as unknown as { withFaces: number }).withFaces);
    }
    [...document.querySelectorAll<HTMLElement>("ui-segmented-control-item")].find(({ textContent }) => textContent!.trim() === "Patchwork")!.click();
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    seen.push((window as unknown as { withFaces: number }).withFaces);
    return seen;
  });
  expect(withFaces.slice(0, 20)).toEqual(Array(20).fill(0));
  expect(withFaces[20]).toBeGreaterThan(0); // The one that the finder was on, and more if the frame came late.
  await expect.poll(async () => (await seen()).withFaces, { timeout: 10_000 }).toBe(4);
});

test("plus and minus equally often leave no crop", async ({ page }) => {
  test.slow();
  await choose(page, await solidPhotos(page, [[200, 200]]));
  await importFinished(page, "1 photo");
  await page.locator("#collage").focus();
  await startCropping(page);
  await page.locator("#collage").focus();
  for (let times = 1; times <= 8; times++) {
    for (const key of ["+", "-"]) for (let i = 0; i < times; i++) await page.keyboard.press(key);
    await nextFrame(page);
    expect(await page.getByRole("button", { name: "Reset" }).isDisabled(), `${times} times`).toBe(true);
  }
});

const [TOP, BOTTOM] = ["#d02020", "#2050d0"] as const;

test("cropping shows and moves the part of the photo that its paper frame leaves", async ({ page }) => {
  const sizes = [[600, 1200], [600, 1200], [600, 1200]];
  await choose(page, await solidPhotos(page, sizes));
  await importFinished(page, "3 photos");
  await preset(page, "Snapshots").click();
  await nextFrame(page);
  await page.locator("#collage").focus();
  const { frame, whole } = await startCropping(page);

  const photos = sizes.map(([width, height], i) => ({ id: `${i}`, width: width!, height: height! }));
  const collage = collageFrom({ ...startingChoices, ...lookOf(presetsInOrder.find(({ id }) => id === "snapshots")!, { ids: ["0", "1", "2"], colors: [] }) }, 3);
  const { placements, angles } = placeLayout(photos, collage);
  const [x, y, width, height] = placements as unknown as [number, number, number, number];
  const area = photoArea(width, height, 0, collage.photoStyle!.frame, "rectangle");
  const turn = (angles[0]! * Math.PI) / 180;
  const box = await wholeCanvas(page);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [right, down] = [area.x + area.width / 2 - width / 2, area.y + area.height / 2 - height / 2];
  const middle = { x: box.x + (x + width / 2 + right * cos - down * sin) * box.scale, y: box.y + (y + height / 2 + right * sin + down * cos) * box.scale };
  expect(area.height).toBeLessThan(height * 0.9);
  expect(frame.x + frame.width / 2).toBeCloseTo(middle.x, 0);
  expect(frame.y + frame.height / 2).toBeCloseTo(middle.y, 0);
  expect(frame.width).toBeCloseTo((area.width * cos + area.height * Math.abs(sin)) * box.scale, 0);
  expect(frame.height).toBeCloseTo((area.height * cos + area.width * Math.abs(sin)) * box.scale, 0);
  // All of the photo is exactly as wide as what the frame leaves, and twice as high as wide.
  expect(whole.width).toBeCloseTo((area.width * cos + 2 * area.width * Math.abs(sin)) * box.scale, 0);

  await drag(page, middle, { x: middle.x, y: middle.y + 20 });
  await nextFrame(page);
  const moved = await boxOf(page, "#crop-whole");
  expect(moved.y - whole.y).toBeCloseTo(20 * cos * cos, 0);
  expect(await boxOf(page, "#crop-frame")).toEqual(frame);
});

/** Tall photos, of which every frame shows only the top color at first. */
/** 12 photos in Large photos, where Shuffle changes only their order and corners. */
async function startShufflingOneLarge(page: Page) {
  await choose(page, await solidPhotos(page, Array(12).fill([200, 200])));
  await importFinished(page, "12 photos");
  await page.getByRole("radio", { name: "Large photos" }).click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  const places = await photoMiddles(page, 12, { layout: { kind: "feature", at: "corner" } });
  const shuffled = async () => {
    await page.getByRole("button", { name: "Shuffle" }).click();
    await nextFrame(page);
    return colorsAt(page, places);
  };
  return {
    places,
    /** The colors of the photos after each shuffle, the large one first. */
    async orders(times: number) {
      const seen: string[][] = [];
      for (let i = 0; i < times; i++) seen.push(await shuffled());
      return seen;
    },
    async makeLarge(index: number) {
      await page.mouse.click(places[index]!.x, places[index]!.y);
      await page.getByRole("button", { name: "Make large" }).click();
      await nextFrame(page);
      await page.mouse.click(places[0]!.x, places[0]!.y); // The one that was large before, still at the top left.
      await page.getByRole("button", { name: "Make small" }).click();
      await expect(page.locator("#photo-note")).toBeHidden({ timeout: 15_000 }); // It covers a color.
      return (await colorsAt(page, places))[0]!;
    },
    async expectLargeToChange() {
      const [before] = await colorsAt(page, places);
      await expect.poll(async () => (await shuffled())[0], { timeout: 10_000 }).not.toBe(before); // It can come back by chance.
    },
  };
}

async function startWithTallPhotos(page: Page, count: number, height = 2400): Promise<void> {
  await choose(page, await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `tall ${i}.jpg`, width: 400, height, color: BOTTOM, topColor: TOP }))));
  await importFinished(page, count === 1 ? "1 photo" : `${count} photos`);
  await showSettings(page);
  await page.getByRole("radio", { name: "Grid" }).click();
  await page.locator("#collage").focus();
}

/** Touches by hand, because Chromium's touch input for tests can only lift all fingers at once. */
async function fingers(page: Page) {
  const collage = page.locator("#collage");
  await collage.evaluate((element) => (element.setPointerCapture = () => {}));
  const touch = (type: string, pointerId: number, clientX: number, clientY: number) => collage.dispatchEvent(type, { pointerId, clientX, clientY, pointerType: "touch", bubbles: true });
  const lift = async (id: number, x: number, y: number) => {
    await touch("pointerup", id, x, y);
    await touch("lostpointercapture", id, x, y);
  };
  return { touch, lift };
}

/** Crops the picked photo, or the first one. */
async function startCropping(page: Page): Promise<{ frame: Box; whole: Box }> {
  if (await page.locator("#photo-toolbar").isHidden()) await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Crop" }).click();
  await nextFrame(page);
  return { frame: await boxOf(page, "#crop-frame"), whole: await boxOf(page, "#crop-whole") };
}

async function boxOf(page: Page, selector: string): Promise<Box> {
  await expect(page.locator(selector)).toBeVisible(); // The ring comes with the next frame, for example.
  return (await page.locator(selector).boundingBox())!;
}

const middleOf = ({ x, y, width, height }: Box): Point => ({ x: x + width / 2, y: y + height / 2 });

async function solidPhotos(page: Page, sizes: readonly (readonly number[])[]): Promise<PhotoFile[]> {
  return generatePhotos(page, sizes.map(([width, height], i): PhotoSpec => ({
    name: `photo ${i}.jpg`, width: width!, height: height!, color: colors[i]!,
  })));
}

async function choose(page: Page, files: PhotoFile[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /^(Choose|Add) photos$/ }).first().click();
  await (await chooser).setFiles(files);
}

async function openSection(page: Page, title: string): Promise<void> {
  await showSettings(page);
  await page.locator("aside > details > summary", { hasText: title }).click();
}

/** A narrow screen shows the presets first. */
async function showSettings(page: Page): Promise<void> {
  if (await page.locator("#panel-choice").isVisible()) await page.locator("#panel-choice").getByRole("radio", { name: "Settings" }).click();
}

async function drag(page: Page, from: Point, to: Point, button: "left" | "middle" = "left"): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up({ button });
}

/** Opens square photos, switches to Freeform and tells where their middles are. */
async function startFreeform(page: Page, count: number): Promise<[Point, Point, ...Point[]]> {
  await choose(page, await solidPhotos(page, Array(count).fill([200, 200])));
  await importFinished(page, `${count} photos`);
  await showSettings(page);
  await page.getByRole("radio", { name: "Freeform" }).click();
  await nextFrame(page);
  return (await photoMiddles(page, count)) as [Point, Point, ...Point[]];
}

/** Leaves only the first of four photos, picked, in the middle of the canvas. Returns its middle and size. */
async function startWithOnePhoto(page: Page): Promise<Box> {
  const [first, ...others] = await startFreeform(page, 4);
  const { x, y, width, height } = await wholeCanvas(page);
  await drag(page, first, { x: x + width / 2, y: y + height / 2 });
  for (const other of others) {
    // Near the outer corner, where the first photo isn't on top.
    await page.mouse.click(other.x + (other.x > x + width / 2 ? 60 : -60), other.y + (other.y > y + height / 2 ? 40 : -40));
    await page.keyboard.press("Delete");
  }
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(page.locator("#picked-ring")).toBeVisible();
  const ring = (await page.locator("#picked-ring").boundingBox())!;
  return { x: ring.x + ring.width / 2, y: ring.y + ring.height / 2, width: ring.width, height: ring.height };
}

async function dragHandle(page: Page, name: string, by: Point): Promise<void> {
  const { x, y, width, height } = (await page.locator(`#picked-ring [data-handle=${name}]`).boundingBox())!;
  const from = { x: x + width / 2, y: y + height / 2 };
  await drag(page, from, { x: from.x + by.x, y: from.y + by.y });
  await nextFrame(page);
}

/** Over the settings panel, because the whole window accepts files. */
async function drop(page: Page, paths: string[]): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const data = { items: [], files: paths, dragOperationsMask: 1 };
  const send = (type: "dragEnter" | "dragOver" | "drop") => session.send("Input.dispatchDragEvent", { type, x: 1100, y: 300, data });
  await send("dragEnter");
  await send("dragOver");
  await expect(page.locator("[data-dragging-files]")).toBeAttached(); // The browser forgets a drop that comes before the page has taken the files.
  await send("drop");
}

/** Opens the app again, counting pictures. Files aren't decoded until `letFilesDecode()`; "crash.jpg" crashes its worker. */
async function watchPictures(page: Page, { processorCores = 4, copyTakesMs = 0 } = {}): Promise<void> {
  await page.unrouteAll();
  await page.route(/photo-worker/, async (route) => {
    try {
      const response = await route.fetch({ maxRetries: 3 });
      await route.fulfill({ response, body: `(${countInWorker})();\n${await response.text()}` });
    } catch {} // The test has left the page meanwhile.
  });
  await page.addInitScript(countInPage, { processorCores, copyTakesMs });
  await page.goto("/?stats");
}

function countInWorker(): void {
  const channel = new BroadcastChannel("pictures");
  const count = (name: string, by: number) => channel.postMessage({ name, by });
  const mayDecode = new Promise<void>((resolve) => {
    channel.addEventListener("message", ({ data }) => {
      if (data === "decode") resolve();
    });
  });
  const released = (message: string) => new Promise<void>((resolve) => channel.addEventListener("message", ({ data }) => data === message && resolve()));
  const [mayDecodeSlow, mayDecodeSlower] = [released("decode slow"), released("decode slower")];
  channel.postMessage("may I decode?");
  const create = createImageBitmap;
  globalThis.createImageBitmap = (async (source: ImageBitmapSource, options?: ImageBitmapOptions) => {
    const isFile = source instanceof File;
    if (isFile) {
      count("decoding", 1);
      if (!source.name.startsWith("at once")) await mayDecode;
      if (source.name === "slow.jpg") await mayDecodeSlow;
      if (source.name === "slower.jpg") await mayDecodeSlower;
      if (source.name === "crash.jpg") {
        setTimeout(() => {
          throw new Error("Crashed on purpose");
        });
        await new Promise(() => {});
      }
    }
    try {
      const picture = await create(source, options);
      count("opened", 1);
      return picture;
    } finally {
      if (isFile) count("decoding", -1);
    }
  }) as typeof createImageBitmap;
  const transfer = OffscreenCanvas.prototype.transferToImageBitmap;
  OffscreenCanvas.prototype.transferToImageBitmap = function () {
    count("opened", 1);
    return transfer.call(this);
  };
  const close = ImageBitmap.prototype.close;
  ImageBitmap.prototype.close = function () {
    if (this.width > 0) count("closed", 1);
    close.call(this);
  };
}

function countInPage({ processorCores, copyTakesMs }: { processorCores: number; copyTakesMs: number }): void {
  Object.defineProperty(navigator, "hardwareConcurrency", { value: processorCores });
  window.pictures = { decoding: 0, opened: 0, closed: 0, received: 0, refused: 0, openBackgrounds: 0, copiedInFrames: [] };
  const channel = new BroadcastChannel("pictures");
  let mayDecode = false;
  channel.addEventListener("message", ({ data }) => {
    if (data === "may I decode?") {
      if (mayDecode) channel.postMessage("decode");
    } else if (data.name) window.pictures[data.name as "opened"] += data.by;
  });
  window.letFilesDecode = () => {
    mayDecode = true;
    channel.postMessage("decode");
  };

  const close = ImageBitmap.prototype.close;
  const backgrounds = new WeakSet<ImageBitmap>();
  ImageBitmap.prototype.close = function () {
    if (this.width > 0) window.pictures[backgrounds.has(this) ? "openBackgrounds" : "closed"] += backgrounds.has(this) ? -1 : 1;
    close.call(this);
  };
  window.Worker = class extends Worker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options);
      this.addEventListener("message", ({ data }) => {
        if ("bitmap" in data) window.pictures.received++;
        if (data.answer instanceof ImageBitmap) {
          backgrounds.add(data.answer);
          window.pictures.openBackgrounds++;
        }
        if (data.bitmap === null) window.pictures.refused++;
      });
    }
  };

  let heldFrames: FrameRequestCallback[] | undefined;
  const request = window.requestAnimationFrame.bind(window);
  const draw = (callback: FrameRequestCallback) =>
    request((time) => {
      window.pictures.copiedInFrames.push(0);
      callback(time);
    });
  window.requestAnimationFrame = (callback) => (heldFrames ? heldFrames.push(callback) : draw(callback));
  window.holdFrames = () => (heldFrames = []);
  window.drawHeldFrames = () => {
    const held = heldFrames ?? [];
    heldFrames = undefined;
    held.forEach(draw);
  };
  const read = OffscreenCanvasRenderingContext2D.prototype.getImageData;
  OffscreenCanvasRenderingContext2D.prototype.getImageData = function (...area: Parameters<typeof read>) {
    const { copiedInFrames } = window.pictures;
    if (copiedInFrames.length > 0) copiedInFrames[copiedInFrames.length - 1]!++;
    for (const started = performance.now(); performance.now() - started < copyTakesMs; );
    return read.apply(this, area);
  };
}

function pictures(page: Page): Promise<PictureCounts> {
  return page.evaluate(() => window.pictures);
}

/** Reloads the page and stays if the browser asks. Without a question, waits until it has loaded again. */
async function asksBeforeReload(page: Page): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (asked: boolean) => {
      page.off("dialog", stay).off("load", leave);
      resolve(asked);
    };
    const stay = async (dialog: Dialog) => {
      await dialog.dismiss();
      finish(dialog.type() === "beforeunload");
    };
    const leave = () => finish(false);
    page.on("dialog", stay).on("load", leave);
    // Not `location.reload()`: after one question, Firefox ignores the next ones.
    void page.evaluate(() => void setTimeout(() => location.replace(location.href)));
  });
}

async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** Shows only this message, and `other` with it. Measured right away, because the app's next frame can hide them again. */
async function shownBoxes(page: Page, shown: string, other?: string) {
  return page.evaluate(({ shown, other }) => {
    for (const element of document.querySelectorAll<HTMLElement>(".message")) element.hidden = element.id !== shown && element.id !== other;
    const boxOf = (id: string) => {
      const { x, y, width, height } = document.getElementById(id)!.getBoundingClientRect();
      return { x, y, width, height };
    };
    return { stage: boxOf("stage"), zoom: boxOf("zoom"), message: boxOf(shown), other: other === undefined ? undefined : boxOf(other) };
  }, { shown, other });
}

async function expectFitted(page: Page): Promise<void> {
  const { scale } = await wholeCanvas(page);
  await expect.poll(() => zoomLevel(page)).toBe(Math.round(scale * 100));
  await expectPhotoColors(page, [colors[0]!]);
}

/** Zooms in around a point until the view is `times` as large. */
async function zoomInAt(page: Page, { x, y }: Point, times: number): Promise<void> {
  await page.mouse.move(x, y);
  await page.keyboard.down("Control");
  for (let i = 0; i < Math.log(times) / 0.1; i++) await page.mouse.wheel(0, -10);
  await page.keyboard.up("Control");
  await nextFrame(page);
}

/** Until the end, the count includes files that turn out not to open. On a busy machine that takes longer than other waits. */
async function importFinished(page: Page, count: string): Promise<void> {
  await expect(page.locator("#status")).toContainText("Added", { timeout: 20_000 });
  await expect(page.locator("#photo-count")).toHaveText(count);
}

/** Until no preset in sight has to be drawn again. */
async function previewsDrawn(page: Page): Promise<void> {
  await nextFrame(page);
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
}

/** Also those out of sight, which wait until nobody does anything. */
async function allPreviewsDrawn(page: Page): Promise<void> {
  await nextFrame(page);
  await expect(page.locator("#preset-strip")).not.toHaveAttribute("data-drawing", { timeout: 40_000 }); // Without a graphics card, the surfaces in sight take seconds the first time.
}

/** Waits until, after this change, the app has asked for sharper copies and nothing is missing. */
async function sharpAfter(page: Page, change: () => Promise<unknown>): Promise<void> {
  await page.evaluate(() => performance.clearMarks("photos-sharp"));
  await change();
  await page.waitForFunction(() => performance.getEntriesByName("photos-sharp").length > 0 || null, undefined, { timeout: 10_000 });
}

async function sharperCopyCount(page: Page): Promise<number> {
  return page.evaluate(() => window.rendererStats().sharperCopyCount);
}

async function zoomLevel(page: Page): Promise<number> {
  return parseInt((await page.locator("#zoom-level").textContent())!);
}

/** Where the whole fitted canvas is on the page: above the space kept free for messages. */
async function wholeCanvas(page: Page, choices: Partial<CollageChoices> = {}, roomForSaving = 0) {
  const stage = (await page.locator("#stage").boundingBox())!;
  const [side, below] = stage.width < 600 ? [16, 72] : [28, 88];
  const { canvas } = collageFrom({ ...startingChoices, ...choices }, 1);
  const { scale, offsetX, offsetY } = fitView(canvas, { width: stage.width - side * 2, height: stage.height - side - below - roomForSaving }, 0);
  return { x: stage.x + side + offsetX, y: stage.y + side + offsetY, width: canvas.width * scale, height: canvas.height * scale, scale };
}

/** Shuffle looks for a good order for some milliseconds, which is long enough only on a machine that isn't busy. Here each look at the clock takes a little time instead. */
async function shuffleUnhurried(page: Page): Promise<void> {
  await page.evaluate(() => {
    let time = performance.now();
    performance.now = () => (time += 0.02);
    document.querySelector<HTMLElement>("#shuffle")!.click();
    delete (performance as Partial<Performance>).now; // The browser's own is there again.
  });
}

/** Where the middle of each photo is on the page. */
async function photoMiddles(page: Page, count: number, choices: Partial<CollageChoices> = {}, sizes: readonly (readonly number[])[] = []): Promise<Point[]> {
  const photos = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: sizes[i]?.[0] ?? 1, height: sizes[i]?.[1] ?? 1 }));
  const placements = placePhotos(photos, collageFrom({ ...withSpacesFor(startingChoices, Array(count).fill("")), ...choices }, count));
  const { x, y, scale } = await wholeCanvas(page, choices);
  return photos.map((_, i) => ({
    x: x + (placements[i * 4]! + placements[i * 4 + 2]! / 2) * scale,
    y: y + (placements[i * 4 + 1]! + placements[i * 4 + 3]! / 2) * scale,
  }));
}

/** Expects the fitted canvas to show photos of these colors, in this order. Photos are square unless `sizes` says otherwise. */
async function expectPhotoColors(page: Page, expected: readonly string[], choices: Partial<CollageChoices> = {}, sizes: readonly (readonly number[])[] = []): Promise<void> {
  const middles = await photoMiddles(page, expected.length, choices, sizes);
  await expectColors(page, expected.map((color, i) => [middles[i]!, color]));
}

/** Which photo is at a point once this many square photos are in the collage, or -1. */
async function placesOf(page: Page, count: number): Promise<(at: Point) => number> {
  const { x, y, scale } = await wholeCanvas(page);
  const placements = placePhotos(Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: 200, height: 200 })), collageFrom(withSpacesFor(startingChoices, Array(count).fill("")), count));
  return (at) => Array.from({ length: count }).findIndex((_, i) => {
    const [left, top, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const [across, down] = [(at.x - x) / scale - left, (at.y - y) / scale - top];
    return across > 0 && down > 0 && across < width && down < height;
  });
}

async function expectColors(page: Page, expected: readonly (readonly [Point, string])[], timeout = 4_000): Promise<void> {
  await expect(async () => {
    const seen = await colorsAt(page, expected.map(([point]) => point));
    const wrong = expected
      .map(([point, color], i) => ({ at: point, color, seen: seen[i]!, off: colorDistance(color, [...Buffer.from(seen[i]!.slice(1), "hex")]) }))
      .filter(({ off }) => off > 12);
    expect(wrong).toEqual([]);
  }).toPass({ timeout });
}

/** Reads a screenshot, so it is what a person sees. */
/** For each color: the middle of where it is seen on the canvas, and what part of that it is. */
async function whereColorsAre(page: Page, wanted: readonly string[], choices: Partial<CollageChoices> = {}): Promise<{ part: number; middle: Point }[]> {
  const { x, y, width, height } = await wholeCanvas(page, choices);
  const screenshot = (await page.screenshot({ clip: { x, y, width, height } })).toString("base64");
  const seen = await page.evaluate(async ({ screenshot, wanted }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${screenshot}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return wanted.map((color) => {
      const channels = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
      let [count, x, y] = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) {
        if (channels.some((channel, j) => Math.abs(channel - data[i + j]!) > 12)) continue;
        count++;
        x += (i / 4) % bitmap.width;
        y += Math.floor(i / 4 / bitmap.width);
      }
      return { part: count / (data.length / 4), middle: { x: x / count, y: y / count } };
    });
  }, { screenshot, wanted });
  return seen.map(({ part, middle }) => ({ part, middle: { x: x + middle.x, y: y + middle.y } }));
}

async function colorsAt(page: Page, points: readonly Point[]): Promise<string[]> {
  const screenshot = (await page.screenshot()).toString("base64");
  const seen = await page.evaluate(async ({ screenshot, points }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${screenshot}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    return points.map(({ x, y }) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]);
  }, { screenshot, points });
  return seen.map((color) => `#${Buffer.from(color).toString("hex")}`);
}

function colorDistance(hex: string, seen: readonly number[]): number {
  return Math.max(...[...Buffer.from(hex.slice(1), "hex")].map((channel, i) => Math.abs(channel - seen[i]!)));
}
