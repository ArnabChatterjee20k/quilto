import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { BrowserContext, Locator, Page, Route } from "@playwright/test";
import { holdFaceFinder } from "./face-finder.ts";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoSpec } from "./generated-photos.ts";
import { edge } from "./picked-frame.ts";

const DRAWINGS = /later-frame-drawings/;
const fields: Readonly<Record<string, readonly string[]>> = {
  "Music player": ["Song", "Artist"], "Viewfinder": ["Words below"], "Video player": ["Title"], "Post": ["Name", "Below the name", "Below the photos"], "Code editor": ["Words on the tab"], "Old game": ["Player"],
  "Magazine cover": ["Name of the magazine", "First line", "Second line"], "Newspaper": ["Name of the newspaper", "Date", "Headline"], "Ticket": ["Event", "Row and seat"], "Calendar page": ["Words beside the month"],
  "Postage stamp": ["Place", "Value"], "Trading card": ["Name", "What is special"], "Spiral notebook": ["Words on the page", "Second line"], "Cassette": ["Words on the label"], "Slide": ["Words above"],
};

let pageErrors: Error[];
test.beforeEach(({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
});
test.afterEach(() => expect(pageErrors).toEqual([]));

test("each unusual frame shows, has a field for each of its lines, and is kept with its words", async ({ page }) => {
  test.slow();
  await start(page);
  await openSection(page);
  const pictures = new Set<string>();
  for (const [name, labels] of Object.entries(fields)) {
    await kind(page, name).click();
    for (const label of labels) await page.locator("#collage-frame-words-part").getByLabel(label, { exact: true }).fill(`${label}!`);
    await expect(page.locator("#collage")).toHaveAccessibleName(new RegExp(`On its frame: .*${labels.at(-1)}!`));
    await expect.poll(() => inkOf(page), name).toBeGreaterThan(1000);
    pictures.add(await page.locator("#collage-frame").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL()));
  }
  expect(pictures.size).toBe(Object.keys(fields).length);
  await kept(page);
  await page.reload();
  await expect(page.locator("#collage-frame-summary")).toHaveText("Slide", { timeout: 20_000 });
  await openSection(page);
  await expect(page.getByLabel("Words above", { exact: true })).toHaveValue("Words above!");
});

test("a calendar page begins with this month, and another can be chosen and undone", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2028-02-10T12:00:00"));
  await start(page);
  await openSection(page);
  await kind(page, "Calendar page").click();
  const month = page.getByRole("combobox", { name: "Month" }), year = page.getByRole("textbox", { name: "Year" }), collage = page.locator("#collage");
  await expect(collage).toHaveAccessibleName(/February 2028/);
  await month.selectOption("December");
  await expect(collage).toHaveAccessibleName(/December 2028/);
  await year.fill("2031");
  await page.keyboard.press("Enter");
  await expect(collage).toHaveAccessibleName(/December 2031/);
  await year.fill("20");
  await page.keyboard.press("Enter");
  await expect(year).toHaveValue("2031");
  const undo = page.getByRole("button", { name: "Undo" });
  await undo.click();
  await expect(year).toHaveValue("2028");
  await undo.click();
  await expect(month).toHaveValue("02");
  await undo.click(); // The frame and its month are one step.
  await expect(page.locator("#collage-frame-summary")).toHaveText("None");
});

test("without the drawings it says so, saves the rest, and they come with the connection", async ({ page, context }) => {
  test.slow();
  const drawings = await answerDrawings(context, "fail");
  await start(page);
  await openSection(page);
  const missing = page.locator("#collage-frame-missing");
  await expect(missing).toBeVisible();
  // One that was asked for before the connection was back only fails afterwards.
  drawings.answer = "wait";
  await kind(page, "Ticket").click();
  await expect.poll(() => drawings.waiting.length).toBeGreaterThan(0);
  drawings.answer = "come";
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await page.waitForTimeout(300);
  await drawings.failWaiting();
  await expect(missing).toBeHidden();
  await expect.poll(() => inkOf(page)).toBeGreaterThan(1000);
});

test("choosing a frame asks for the drawings again when an earlier request fails, also without a word about the connection", async ({ page, context }) => {
  test.slow();
  const drawings = await answerDrawings(context, "wait");
  await start(page);
  await openSection(page);
  await expect.poll(() => drawings.waiting.length).toBeGreaterThan(0);
  await kind(page, "Ticket").click();
  await expect(page.locator("#collage-frame-summary")).toHaveText("Ticket");
  await page.waitForTimeout(1000); // Everything that the page draws for it is drawn.
  drawings.answer = "come";
  await drawings.failWaiting();
  await expect.poll(() => inkOf(page)).toBeGreaterThan(1000);
  await expect(page.locator("#collage-frame-missing")).toBeHidden();
});

test("a save right after a reload has the frame, even while its drawings are on their way to the page", async ({ page, context }) => {
  test.slow();
  await page.addInitScript(() => delete window.showSaveFilePicker);
  await start(page);
  await openSection(page);
  await kind(page, "Ticket").click();
  await kept(page);
  await context.route(DRAWINGS, () => undefined);
  await page.reload();
  await expect(page.locator("#collage-frame-summary")).toHaveText("Ticket", { timeout: 20_000 });
  await page.locator("#export").click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  expect(await countNear(page, await readFile(await download.path()), [247, 215, 140])).toBeGreaterThan(20_000);
});

test("a mark over the photos goes away once a face is found there", async ({ page }) => {
  test.slow();
  const bringFaceFinder = await holdFaceFinder(page);
  await start(page, [{ name: "mia.jpg", color: "#a0c0e0", width: 1200, height: 800, face: [0.12, 0.22, 0.11] }]);
  await page.locator("#preset-strip").getByRole("radio", { name: "Classic", exact: true }).click(); // Up to the edge.
  await openSection(page);
  await kind(page, "Viewfinder").click();
  await expect.poll(() => marksOf(page)).toEqual([true, true, true, true]);
  bringFaceFinder();
  await expect.poll(() => marksOf(page), { timeout: 30_000 }).toEqual([false, true, true, true]);
  // The saved picture has no mark on the face either.
  await page.locator("#export").click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  expect(await cornersWithMarks(page, await readFile(await download.path()))).toEqual([false, true, true, true]);
});

test("frames that are nothing without words start with their own, which are saved as they are seen, and stay away when they were taken away", async ({ page }) => {
  test.slow();
  await start(page);
  // The title of the collage isn't on the frame a second time.
  await page.locator("aside > details > summary", { hasText: "Text" }).click();
  await page.locator("#add-title").click();
  await page.keyboard.type("Lisbon");
  await page.keyboard.press("Escape");
  await openSection(page);
  for (const [name, field, words] of [["Newspaper", "Name of the newspaper", "Good News"], ["Trading card", "Name", "Favorites"], ["Spiral notebook", "Words on the page", "Notes"], ["Magazine cover", "Name of the magazine", "MEMORIES"]] as const) {
    await kind(page, name).click();
    await expect(page.getByLabel(field, { exact: true })).toHaveValue(words);
    await expect(page.locator("#collage")).toHaveAccessibleName(new RegExp(`On its frame: ${words}$`));
  }
  const red = async () => {
    await page.locator("#export").click();
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: "Save image" }).click()]);
    const count = await countNear(page, await readFile(await download.path()), [200, 53, 31]);
    await page.keyboard.press("Escape");
    return count;
  };
  expect(await red()).toBeGreaterThan(5_000);
  // Choosing a frame and its words are one step.
  await page.locator("#undo").click();
  await expect(page.getByLabel("Words on the page")).toHaveValue("Notes");
  await page.locator("#redo").click();
  const title = page.getByLabel("Name of the magazine");
  await title.fill("");
  await page.keyboard.press("Enter");
  await expect(page.locator("#collage")).not.toHaveAccessibleName(/On its frame/);
  await kind(page, "Ticket").click();
  await expect(page.getByLabel("Event")).toHaveValue("");
  await kind(page, "Magazine cover").click();
  await expect(title).toHaveValue("");
  expect(await red()).toBe(0);
  // What the person wrote goes along.
  await title.fill("Mia");
  await page.keyboard.press("Enter");
  await kind(page, "Newspaper").click();
  await expect(page.getByLabel("Name of the newspaper")).toHaveValue("Mia");
});

test("a first name with a surname is whole in every size, on the magazine, beside the month and on the stamp", async ({ page }) => {
  test.slow();
  await noteDrawnWords(page);
  await start(page);
  await openSection(page);
  for (const [name, field, words] of [["Magazine cover", "Name of the magazine", "Granny Margarete turns ninety"], ["Calendar page", "Words beside the month", "Granny Margarete"], ["Postage stamp", "Value", "1 000 000"]] as const) {
    await kind(page, name).click();
    await page.getByLabel(field, { exact: true }).fill(words);
    await page.keyboard.press("Enter");
    await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
    for (const size of ["Square", "Post 4:5", "Story 9:16", "Photo 3:2", "Banner 2:1"]) {
      await page.evaluate(() => ((window as unknown as { drawnWords: string[] }).drawnWords.length = 0));
      await page.locator("#size").getByRole("radio", { name: size }).click();
      await expect.poll(async () => (await drawnWords(page)).slice(-40).join(" "), { message: `${name} ${size}` }).toContain(words);
      expect((await drawnWords(page)).some((line) => line.endsWith("…") && words.startsWith(line.slice(0, 4))), `${name} ${size}`).toBe(false);
    }
    await openSection(page);
  }
});

test("the calendar page has every month with its year in a story, also beside words", async ({ page }) => {
  await noteDrawnWords(page);
  await start(page);
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await openSection(page);
  await kind(page, "Calendar page").click();
  const month = page.locator("#collage-frame-month");
  const written = () => page.evaluate(() => (window as unknown as { drawnWords: string[] }).drawnWords.findLast((words) => /[A-Z]/.test(words) && !words.includes("Lisbon")));
  for (const beside of [false, true]) {
    if (beside) await page.getByLabel("Words beside the month").fill("In Lisbon");
    for (const [number, name] of [["05", "May"], ["09", "September"], ["12", "December"]] as const) {
      await month.selectOption(number);
      const wanted = new RegExp(`^(${name}|${name.slice(0, 3)}) \\d{4}$`);
      await expect.poll(written).toMatch(beside ? wanted : new RegExp(`^${name} \\d{4}$`));
    }
  }
});

for (const isPhone of [false, true])
  test.describe(isPhone ? "on a phone" : "with a mouse", () => {
    if (isPhone) test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("the words on a frame open their field, and a button on it picks nothing", async ({ page }) => {
      await start(page);
      if (isPhone) await page.locator("#panel-choice [value=settings]").click();
      await openSection(page);
      await kind(page, "Music player").click();
      const song = page.getByLabel("Song", { exact: true });
      await song.fill("Our summer by the sea");
      await page.keyboard.press("Enter");
      if (isPhone) await page.locator("#panel-choice [value=presets]").click();
      else await page.locator("#collage-frame-section > summary").click();
      const at = await placeOfWords(page);
      await (isPhone ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
      await expect(song).toBeFocused();
      await expect(page.locator("#photo-toolbar")).toBeHidden();
      await page.keyboard.press("Enter");
      const { x, y, width, height } = await edge(page);
      const button = { x: x + width / 2, y: y + height * 0.93 };
      await (isPhone ? page.touchscreen.tap(button.x, button.y) : page.mouse.click(button.x, button.y));
      await expect(song).not.toBeFocused();
      await expect(page.locator("#photo-toolbar")).toBeHidden();
    });
  });

for (const width of [320, 390, 1280])
  test(`at ${width} px, the frames of photos and those of the collage say what they go around, and lead to each other`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await start(page);
    const isPhone = width < 480, toCollage = page.locator("#to-collage-frame"), toPhotos = page.locator("#to-photo-frames");
    if (isPhone) {
      await page.locator("#panel-choice").getByRole("radio", { name: "Filters" }).click();
      await page.locator("#filter-parts").getByRole("radio", { name: "Photo frames" }).click();
      const [name, box] = await page.locator("#filter-parts [value=frames]").evaluate((item) => {
        const words = document.createRange();
        words.selectNodeContents(item);
        return [words.getBoundingClientRect().toJSON(), item.getBoundingClientRect().toJSON()] as DOMRect[];
      });
      expect(name!.left).toBeGreaterThanOrEqual(box!.left);
      expect(name!.right).toBeLessThanOrEqual(box!.right);
    } else await page.locator("aside > details > summary", { hasText: "Photo frames" }).click();
    await expect(toCollage).toHaveText(isPhone ? "Around the whole collage: Settings, Collage frame" : "Around the whole collage: Collage frame", { useInnerText: true });
    await expect(toCollage).toBeInViewport({ ratio: 0.99 });
    await toCollage.click();
    await expect(kind(page, "None")).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator("#collage-frame-section > summary")).toBeFocused();
    await expect(page.locator("#photo-style-section")).not.toHaveAttribute("open");

    await expect(toPhotos).toHaveText(isPhone ? "Around each photo: Filters, Photo frames" : "Around each photo: Photo frames", { useInnerText: true });
    await toPhotos.click();
    await expect(page.locator("#frame").getByRole("radio", { name: "Print" })).toBeInViewport({ ratio: 0.99 });
    if (isPhone) await expect(page.locator("#filter-parts").getByRole("radio", { name: "Photo frames" })).toBeChecked();
    expect(await page.evaluate(() => document.activeElement !== document.body && document.querySelector("#photo-style-section")!.contains(document.activeElement))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

async function start(page: Page, photos: readonly PhotoSpec[] = Array.from({ length: 4 }, (_, i) => ({ name: `${i}.jpg`, width: 1200, height: 900, color: `hsl(${i * 40 + 190} 50% 45%)` }))): Promise<void> {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
}

const openSection = (page: Page) => page.locator("#collage-frame-section > summary").click();
const kind = (page: Page, name: string): Locator => page.locator("#collage-frame-kind").getByRole("radio", { name, exact: true });

async function kept(page: Page): Promise<void> {
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
}

/** How many pixels of the frame are drawn. */
const inkOf = (page: Page) => page.locator("#collage-frame").evaluate((canvas: HTMLCanvasElement) => {
  if (canvas.hidden || canvas.width === 0) return 0;
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  let count = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) count++;
  return count;
});

/** Whether something is drawn over each quarter of the photos: above left, above right, below left and below right. */
const marksOf = (page: Page) => page.locator("#collage-frame").evaluate((canvas: HTMLCanvasElement) => {
  const { width, height } = canvas;
  if (canvas.hidden || width === 0) return [];
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
  const isDrawn = (x: number, y: number) => data[(y * width + x) * 4 + 3]! > 0;
  const middle = { x: width >> 1, y: height >> 1 };
  let [left, right, top, bottom] = [middle.x, middle.x, middle.y, middle.y];
  while (left > 0 && !isDrawn(left - 1, middle.y)) left--;
  while (right < width && !isDrawn(right, middle.y)) right++;
  while (top > 0 && !isDrawn(middle.x, top - 1)) top--;
  while (bottom < height && !isDrawn(middle.x, bottom)) bottom++;
  // The round corners of the frame reach a little over the photos.
  const corner = Math.round((right - left) * 0.01);
  return [[left, top], [middle.x, top], [left, middle.y], [middle.x, middle.y]].map(([fromX, fromY]) => {
    for (let y = Math.max(fromY!, top + corner); y < Math.min(fromY! + (bottom - top) / 2, bottom - corner); y++)
      for (let x = Math.max(fromX!, left + corner); x < Math.min(fromX! + (right - left) / 2, right - corner); x++) if (isDrawn(x, y)) return true;
    return false;
  });
});

/** The page also asks for the drawings on its own when it is at rest, so what they are answered with changes in one place, without a moment in between. */
async function answerDrawings(context: BrowserContext, answer: "fail" | "wait" | "come") {
  const drawings = {
    answer, waiting: [] as Route[],
    failWaiting: () => Promise.all(drawings.waiting.splice(0).map((route) => route.abort())),
  };
  await context.route(DRAWINGS, (route) => {
    if (drawings.answer === "wait") drawings.waiting.push(route);
    else return drawings.answer === "fail" ? route.abort() : route.continue();
  });
  return drawings;
}

/** Notes all words that the page draws on the frame. */
const noteDrawnWords = (page: Page) => page.addInitScript(() => {
  const drawn = ((window as unknown as { drawnWords: string[] }).drawnWords = []) as string[];
  const { fillText } = CanvasRenderingContext2D.prototype;
  CanvasRenderingContext2D.prototype.fillText = function (...given) {
    if (this.canvas instanceof HTMLCanvasElement && this.canvas.id === "collage-frame") drawn.push(given[0]);
    return fillText.apply(this, given);
  };
});
const drawnWords = (page: Page) => page.evaluate(() => (window as unknown as { drawnWords: string[] }).drawnWords);

/** Where the pointer says that words can be typed. */
async function placeOfWords(page: Page): Promise<{ x: number; y: number }> {
  const { x, y, width, height } = await edge(page);
  for (let down = 0.98; down > 0; down -= 0.01) for (const across of [0.2, 0.35, 0.5]) {
    const at = { x: x + width * across, y: y + height * down };
    await page.mouse.move(at.x, at.y);
    if (await page.locator("#collage").evaluate((canvas) => getComputedStyle(canvas).cursor) === "text") return at;
  }
  throw new Error("There are no words on the frame");
}

/** The same as `marksOf`, for the viewfinder in a saved picture: whether a white line begins at each corner of a photo in one color. */
const cornersWithMarks = (page: Page, picture: Buffer) => page.evaluate(async (picture) => {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))]));
  const { width, height } = bitmap;
  const context = new OffscreenCanvas(width, height).getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  const { data } = context.getImageData(0, 0, width, height);
  const isNear = (x: number, y: number, color: ArrayLike<number>) => [0, 1, 2].every((channel) => Math.abs(data[(y * width + x) * 4 + channel]! - color[channel]!) < 30);
  const [startX, startY] = [width * 0.75, height * 0.75].map(Math.round) as [number, number], photo = context.getImageData(startX, startY, 1, 1).data;
  let [left, right, top, bottom] = [startX, startX, startY, startY];
  while (left > 0 && isNear(left - 1, startY, photo)) left--;
  while (right < width - 1 && isNear(right + 1, startY, photo)) right++;
  while (top > 0 && isNear(startX, top - 1, photo)) top--;
  while (bottom < height - 1 && isNear(startX, bottom + 1, photo)) bottom++;
  const reach = Math.round(Math.min(width, height) * 0.1), length = reach * 0.4;
  return [[left, top], [right - reach, top], [left, bottom - reach], [right - reach, bottom - reach]].map(([fromX, fromY]) => {
    for (let y = fromY!; y < fromY! + reach; y++) for (let x = fromX!, run = 0; x < fromX! + reach; x++) if ((run = isNear(x, y, [255, 255, 255]) ? run + 1 : 0) > length) return true;
    return false;
  });
}, picture.toString("base64"));

const countNear = (page: Page, picture: Buffer, color: readonly number[], reach = 4) => page.evaluate(async ([picture, color, reach]) => {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))]));
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
  context.drawImage(bitmap, 0, 0);
  const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) if (color.every((channel, c) => Math.abs(data[i + c]! - channel) < reach)) count++;
  return count;
}, [picture.toString("base64"), color, reach] as const);

test("rv late frame", async ({ page, context }) => {
  const say = async (text: string) => { (await import("node:fs")).appendFileSync(process.env.RV_OUT!, text + "\n"); };
  const hashes = () => page.locator("#preset-strip").evaluate((strip) => [...strip.querySelectorAll("canvas")].map((canvas) => { const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height); let hash = 0; for (let i = 0; i < data.length; i++) hash = (hash * 31 + data[i]!) | 0; return hash; }));
  const strip = page.locator("#preset-strip"), drawn = async () => { await page.waitForTimeout(200); await expect(strip).not.toHaveAttribute("data-drawing", { timeout: 200_000 }); };
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await context.route(DRAWINGS, async (route) => { await held; await route.continue(); });
  await start(page);
  await page.locator("#keep-background").click();
  await openSection(page);
  await kind(page, "Slide").click();
  await page.waitForTimeout(500);
  if (process.env.RV_WHEN === "all") await drawn(); else await expect(strip).toHaveAttribute("aria-busy", "false", { timeout: 200_000 });
  release();
  await page.waitForTimeout(3000);
  await drawn();
  const late = await hashes();
  await page.locator("#undo").click(); await drawn();
  await page.locator("#redo").click(); await drawn();
  const right = await hashes();
  await say(`late frame (${process.env.RV_WHEN}): ${late.filter((one, i) => one !== right[i]).length} of ${right.length} previews were without the frame`);
  await strip.screenshot({ path: process.env.RV_OUT + ".png" });
});
