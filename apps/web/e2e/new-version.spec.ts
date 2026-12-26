import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { beforeWorker } from "./before-worker.ts";
import { generatePhotos } from "./generated-photos.ts";
import { dropLateAnswers } from "./late-answers.ts";

test.afterEach(dropLateAnswers);

async function addPhotos(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c04030", "#3060c0"].map((color, i) => ({ name: `${i}.jpg`, width: 300, height: 200, color }))));
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await expect(page.locator("#keeping")).toContainText("Kept on this device");
}

/** The file that saves isn't there any more. Before photos are added, because the page holds it from then on. */
const takeAway = (page: Page) => page.context().route(/picture-worker/, (route) => route.fulfill({ status: 404, body: "" }));

/** The page that is open stays the one of before. */
const publishAnother = (page: Page) => page.route("/", async (route) => {
  if (route.request().resourceType() === "document") return route.continue();
  const response = await route.fetch();
  await route.fulfill({ response, body: (await response.text()).replace(/(<script type="module"[^>]* src="[^"]*index-)[\w-]+/, "$1NEWERONE") });
});

const failed = "Nothing was saved. There is a new version of Quilto. Load the page again, then try once more.";

async function save(page: Page): Promise<void> {
  await page.locator("#export").click();
  await page.locator("#save-picture").click();
}

test("when a new version took away a file, the page says so, and is right again after loading it once more", async ({ page }) => {
  test.slow();
  await takeAway(page);
  await addPhotos(page);
  await publishAnother(page);
  const message = page.locator("#new-version");
  await expect(message).toBeHidden();
  await save(page);
  await expect(message.locator("span")).toHaveText(failed);
  await expect(page.locator("#saving-result")).toBeHidden();
  await message.getByRole("button", { name: "Dismiss" }).click();
  await expect(message).toBeHidden();
  await save(page);
  await expect(message.locator("span")).toHaveText(failed);
  await expect(message).toBeVisible();

  await page.unroute("/");
  await page.context().unroute(/picture-worker/);
  // What was just begun comes along: photos that are being added, and words that are being typed.
  const more = await generatePhotos(page, Array.from({ length: 30 }, (_, i) => ({ name: `more-${i}.jpg`, width: 1600, height: 1200, color: `hsl(${i * 12} 60% 50%)` })));
  await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await page.locator("#text-words").pressSequentially("Hello");
  await page.locator("#choose-photos").setInputFiles(more);
  await page.locator("#text-words").press("End");
  await page.locator("#text-words").pressSequentially(" you");
  const loaded = page.waitForEvent("load", { timeout: 40_000 }); // Once all photos are kept.
  await page.locator("#load-again").evaluate((button: HTMLElement) => button.click()); // The progress of the photos can take its place.
  await loaded;
  await expect(page.locator("#photo-count")).toHaveText("32 photos");
  await expect(page.locator("#text-summary")).toHaveText("Hello you");
  await expect(message).toBeHidden();
  const download = page.waitForEvent("download", { timeout: 40_000 });
  await save(page);
  await download;
});

test("a finished picture is saved again without loading the new version, and nothing says that it failed", async ({ page }) => {
  await page.addInitScript(() => delete window.showSaveFilePicker); // Nobody can answer it here.
  await page.context().route(/collage-file-worker/, (route) => route.fulfill({ status: 404, body: "" })); // Before the page holds it.
  await addPhotos(page);
  const saved = page.waitForEvent("download");
  await save(page);
  await saved;
  await takeAway(page);
  await publishAnother(page);
  await page.locator("#export").click();
  await page.locator("#save-collage-file").click();
  const message = page.locator("#new-version");
  await expect(message.locator("span")).toHaveText(failed);
  const again = page.waitForEvent("download");
  await save(page);
  await again;
  await expect(message).toBeHidden();
  await expect(page.locator("#saving-result-text")).toContainText("Your picture is now in Downloads");
});

test("without a new version, a file that can't be read is only a problem of this try", async ({ page }) => {
  await takeAway(page);
  await addPhotos(page);
  await save(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. A part of Quilto couldn’t be loaded. Check your connection, then try again.");
  await expect(page.locator("#new-version")).toBeHidden();
});

test("after Back to a page of an earlier version, the collage is only one press away", async ({ page }) => {
  await addPhotos(page);
  await publishAnother(page);
  await page.context().route(/keeping-worker/, (route) => route.fulfill({ status: 404, body: "" }));
  await page.reload();
  const message = page.locator("#new-version");
  await expect(message).toBeVisible();
  await expect(page.locator("#kept-note")).toBeHidden();
  await page.screenshot({ path: test.info().outputPath("new-version.png") });
  await page.context().unroute(/keeping-worker/);
  await message.getByRole("button", { name: "Load again" }).click();
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await expect(message).toBeHidden();
});

for (const [width, height] of [[390, 844], [320, 568]] as const) test(`at ${width} x ${height}, no message about a failed export lies over another`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await takeAway(page);
  await addPhotos(page);
  await page.locator("#without-room").evaluate((message: HTMLElement) => {
    message.querySelector("span")!.textContent = "This device has no graphics memory left, so 12 photos show as grey tiles. They stay in the collage and in what you export.";
    message.hidden = false;
  });
  await expect(page.locator("#without-room")).toBeVisible();
  await save(page);
  await expect(page.locator("#saving-result")).toBeVisible();
  await expectApart(page, 2);
  await page.screenshot({ path: test.info().outputPath("failed.png") });
  await publishAnother(page);
  await save(page);
  await expect(page.locator("#new-version span")).toHaveText(failed);
  await expect(page.locator("#new-version").getByRole("button", { name: "Load again" })).toBeVisible();
  await expectApart(page, 1);
  await page.screenshot({ path: test.info().outputPath("new-version.png") });
});

async function expectApart(page: Page, count: number): Promise<void> {
  const boxes = await page.locator("#stage > .message").evaluateAll((messages) => messages.map((message) => message.getBoundingClientRect()).filter(({ height }) => height > 0).map(({ top, bottom }) => ({ top, bottom })).sort((a, b) => a.top - b.top));
  expect(boxes).toHaveLength(count);
  expect(boxes[0]!.top).toBeGreaterThan(0);
  if (count > 1) expect(boxes[0]!.bottom).toBeLessThanOrEqual(boxes[1]!.top);
}

test("once the start page is there, photos can be added without a connection", async ({ page }) => {
  const loaded = page.waitForEvent("requestfinished", (request) => request.url().includes("photo-worker"));
  await page.goto("/");
  await loaded;
  const photos = await generatePhotos(page, Array.from({ length: 12 }, (_, i) => ({ name: `${i}.jpg`, width: 300, height: 200, color: "#3060c0" })));
  await page.context().route("**/*", (route) => route.abort());
  await page.locator("#choose-photos").setInputFiles(photos);
  await expect(page.locator("#photo-count")).toHaveText("12 photos");
  await expect(page.locator("#import-progress")).toBeHidden();
  await expect(page.locator("#stage > .message:visible")).toHaveCount(0);
});

test("photos are never blamed for a part of the page that can't be loaded", async ({ page }) => {
  await page.context().route(/photo-worker/, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto("/");
  const photos = await generatePhotos(page, ["#c04030", "#3060c0"].map((color, i) => ({ name: `${i}.jpg`, width: 300, height: 200, color })));
  await page.locator("#choose-photos").setInputFiles(photos);
  await expect(page.locator("#skipped-summary")).toHaveText("2 photos weren’t added. A part of Quilto couldn’t be loaded. Check your connection, then choose them again.");
  await expect(page.locator("#skipped-list")).toBeHidden();
  await page.locator("#choose-photos").setInputFiles([...photos, { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("no photo") }]);
  await expect(page.locator("#skipped-summary")).toHaveText("2 photos weren’t added. A part of Quilto couldn’t be loaded. Check your connection, then choose them again. 1 file isn’t a photo.");
  await page.locator("#skipped-list").getByText("Show names").click();
  await expect(page.locator("#skipped li")).toHaveText(["notes.txt"]);
  for (const [width, height] of [[1280, 800], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: test.info().outputPath(`left-out-${width}.png`) });
  }
  await publishAnother(page);
  await page.locator("#choose-photos").setInputFiles(photos.slice(0, 1));
  await expect(page.locator("#new-version span")).toHaveText("1 photo wasn’t added. There is a new version of Quilto. Load the page again, then try once more.");
  await expect(page.locator("#new-version")).toBeVisible();
  await expect(page.locator("#skipped")).toBeHidden();
  await page.context().unroute(/photo-worker/);
  await page.locator("#choose-photos").setInputFiles(photos);
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await expect(page.locator("#new-version")).toBeHidden();
});

/** Every message that shows, from now on, without its buttons. */
async function watchMessages(page: Page): Promise<() => Promise<string[][]>> {
  await page.evaluate(() => {
    const seen: string[][] = [];
    const look = () => {
      const now = [...document.querySelectorAll<HTMLElement>("#stage > :is(.message:not([role=toolbar]), #mosaic-failed)")].filter((message) => message.checkVisibility()).map((message) => message.id);
      if (now.join() !== seen.at(-1)?.join()) seen.push(now);
      requestAnimationFrame(look);
    };
    look();
    const moments: string[] = [];
    // After each piece of the app's work that changes a message, before it is drawn.
    new MutationObserver(() => {
      const now = [...document.querySelectorAll<HTMLElement>("#stage > :is(.message:not([role=toolbar]), #mosaic-failed)")].filter((message) => message.checkVisibility()).map((message) => message.id).join("+") || "none";
      if (now !== moments.at(-1)) moments.push(now);
    }).observe(document.querySelector("#stage")!, { subtree: true, attributes: true, childList: true });
    Object.assign(window, { seenMessages: seen, moments });
  });
  return () => page.evaluate(() => (window as unknown as { seenMessages: string[][] }).seenMessages);
}

for (const fails of ["once", "each time"] as const) test(`while another version is there, a picture whose worker stops ${fails} has one message at a time`, async ({ page }) => {
  await addPhotos(page);
  await publishAnother(page);
  let started = 0;
  await page.route("**/may-it-crash", (route) => route.fulfill({ body: started++ > 0 && fails === "once" ? "no" : "yes" }));
  await beforeWorker(page, "picture-worker", `{
    const asked = fetch(self.origin + "/may-it-crash").then((answer) => answer.text());
    const open = FileSystemFileHandle.prototype.createSyncAccessHandle;
    FileSystemFileHandle.prototype.createSyncAccessHandle = async function () {
      if (await asked === "yes") setTimeout(() => { throw new Error("crash"); }, 20);
      return open.call(this);
    };
  }`);
  const seenMessages = await watchMessages(page);
  await save(page);
  if (fails === "once") {
    await expect(page.locator("#saving-result-text")).toHaveText("Your picture is now in Downloads");
    await expect(page.locator("#new-version")).toBeHidden();
  } else {
    await expect(page.locator("#new-version span")).toHaveText(failed);
    await expect(page.locator("#saving-result")).toBeHidden();
  }
  expect(started).toBeGreaterThan(1);
  const [now, isInPage, moments] = await page.evaluate(() => { const { seenMessages, moments } = window as unknown as { seenMessages: string[][]; moments: string[] }; return [JSON.stringify(seenMessages), document.querySelector<HTMLElement>("#new-version")!.checkVisibility(), moments.join(" > ")] as const; });
  await page.waitForTimeout(500);
  const later = JSON.stringify(await seenMessages());
  console.log("SHOWN", now === later ? "same" : `EARLY ${now} later ${later}`, "in the page:", isInPage, "changes:", moments);
  expect(await seenMessages()).toEqual([[], ["saving"], ...(fails === "once" ? [["saving-result"]] : [[], ["new-version"]])].filter((shown, i) => i < 2 || shown.length > 0));
});

for (const [width, height] of [[1280, 800], [320, 568]] as const) test(`at ${width} x ${height}, a photomosaic that needs a new version doesn't ask to try again`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await page.context().route(/photomosaic-worker/, (route) => route.fulfill({ status: 404, body: "" }));
  await addPhotos(page);
  await publishAnother(page);
  const panels = page.locator("#panel-choice");
  if (await panels.isVisible()) await panels.locator("[value=settings]").click();
  await page.locator('#layout [value="photomosaic"]').click();
  await expect(page.locator("#new-version span")).toHaveText("The photomosaic couldn’t be made. There is a new version of Quilto. Load the page again, then try once more.");
  await expect(page.locator("#new-version").getByRole("button", { name: "Load again" })).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#mosaic-failed")).toBeHidden();
  await page.screenshot({ path: test.info().outputPath("photomosaic.png") });
  // It isn't forgotten, and says the same when it is tried again.
  await page.locator("#new-version").getByRole("button", { name: "Dismiss" }).click();
  await page.locator("#mosaic-failed").getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#new-version")).toBeVisible();
  await expect(page.locator("#mosaic-failed")).toBeHidden();
});

test("on a small phone with large text, the message about the photomosaic waits while others need its room", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.context().route(/photomosaic-worker/, (route) => route.fulfill({ status: 404, body: "" }));
  await takeAway(page);
  await addPhotos(page);
  await page.locator("#panel-choice [value=settings]").click();
  await page.locator('#layout [value="photomosaic"]').click();
  const mosaicFailed = page.locator("#mosaic-failed");
  await expect(mosaicFailed).toBeVisible();
  await page.locator("#choose-photos").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await expect(page.locator("#skipped")).toBeVisible();
  await expect(mosaicFailed).toBeVisible();
  await save(page);
  await expect(page.locator("#saving-result")).toBeVisible();
  // As with a smallest text size of 20 px in the browser.
  await page.addStyleTag({ content: "#stage > :is(.message, #mosaic-failed) * { font-size: 20px !important; line-height: 28px !important; }" });
  await expect(mosaicFailed).toBeHidden();
  await expect(page.locator("#skipped")).toBeVisible();
  await page.locator("#saving-result").getByRole("button", { name: "Dismiss" }).click();
  await expect(mosaicFailed.getByRole("button", { name: "Try again" })).toBeVisible();
  const [above, below] = [(await mosaicFailed.boundingBox())!, (await page.locator("#skipped").boundingBox())!];
  expect(above.y + above.height).toBeLessThanOrEqual(below.y);
});

test("a missing file of the worker is told at once, without trying other sizes", async ({ page }) => {
  await page.context().route(/quilto_imaging/, (route) => route.fulfill({ status: 404, body: "" }));
  await addPhotos(page);
  let started = 0;
  page.on("worker", (worker) => void (started += Number(worker.url().startsWith("blob:"))));
  await save(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Nothing was saved. A part of Quilto couldn’t be loaded. Check your connection, then try again.");
  expect(started).toBe(0);
  await publishAnother(page);
  await save(page);
  await expect(page.locator("#new-version span")).toHaveText(failed);
  await expect(page.locator("#saving-result")).toBeHidden();
  expect(started).toBe(0);
});

test("an open page of an older version still saves and makes a photomosaic", async ({ page }) => {
  test.slow();
  await addPhotos(page);
  await page.waitForFunction(() => performance.getEntriesByType("resource").some(({ name }) => name.includes("adjusting-worker")));
  await page.context().route("**/assets/**", (route) => route.fulfill({ status: 404, body: "" }));
  await publishAnother(page);
  const download = page.waitForEvent("download", { timeout: 30_000 });
  await save(page);
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
  await page.locator('#layout [value="photomosaic"]').click();
  await expect(page.locator("#status")).toHaveText("The photomosaic is ready");
  await expect(page.locator("#new-version")).toBeHidden();
});
