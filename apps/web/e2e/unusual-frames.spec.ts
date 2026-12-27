import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { BrowserContext, Locator, Page, Route } from "@playwright/test";
import { holdFaceFinder } from "./face-finder.ts";
import { openFrames } from "./frames.ts";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoSpec } from "./generated-photos.ts";
import { edge } from "./picked-frame.ts";
import { kept } from "./kept.ts";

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

test("words on the frame are kept while they are typed, not only once the field is left", async ({ page }) => {
  test.slow();
  await start(page);
  await openSection(page);
  await kind(page, "Slide").click();
  const field = page.getByLabel("Words above", { exact: true });
  await field.pressSequentially("Lake");
  await expect(field).toBeFocused();
  await kept(page);
  await expect(field).toBeFocused();
  await field.pressSequentially("side");
  await page.keyboard.press("Enter");
  await page.locator("#undo").click();
  await expect(field).toHaveValue(""); // It is still one step.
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
  await page.locator("#preset-groups").getByRole("radio", { name: "All", exact: true }).click();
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
      await expect.poll(written).toMatch(new RegExp(`^${name} \\d{4}$`));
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
      else await page.locator("#frames-section > summary").click();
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
  test(`at ${width} px, all frames are in one section, which says what is chosen and opens where it is`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await start(page);
    const section = page.locator("#frames-section"), said = page.locator("#frames-summary"), summary = section.locator("> summary");
    const ofPhotos = page.locator("#frame").getByRole("radio"), side = (name: string) => page.locator("#frames-of").getByRole("radio", { name });
    if (width < 480) {
      // Where they were before.
      await page.locator("#panel-choice").getByRole("radio", { name: "Filters" }).click();
      await page.getByRole("button", { name: "Frames are in Settings" }).click();
      await expect(page.locator("#panel-choice").getByRole("radio", { name: "Settings" })).toBeChecked();
      await expect(summary).toBeInViewport({ ratio: 0.99 });
    } else {
      await expect(page.locator("#to-frames")).toBeHidden();
      await summary.click();
    }
    await expect(said).toHaveText("None", { useInnerText: true });
    await expect(ofPhotos).toHaveText(["None", "Border", "Print", "Paper", "Double", "Framed", "Film", "Stamp", "Tape", "Magnet", "Torn"]);
    await expect(ofPhotos.first()).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator("#to-border")).toBeHidden();
    await ofPhotos.filter({ hasText: "Print" }).click();
    await expect(said).toHaveText("Print", { useInnerText: true });

    await side("Whole collage").click();
    await expect(ofPhotos.first()).toBeHidden();
    await expect(kind(page, "None")).toBeInViewport({ ratio: 0.99 });
    await kind(page, "Wood").click();
    await expect(said).toHaveText("Print · Wood", { useInnerText: true });
    await side("Each photo").click();
    await ofPhotos.filter({ hasText: "None" }).click();
    await expect(said).toHaveText("Wood around it", { useInnerText: true });

    // Closed and open again, also after a reload, it shows the only frame there is.
    await summary.click();
    await summary.click();
    await expect(side("Whole collage")).toBeChecked();
    await expect(kind(page, "Wood")).toBeInViewport({ ratio: 0.9 });
    await kept(page);
    await page.reload();
    if (width < 480) await page.locator("#panel-choice").getByRole("radio", { name: "Settings" }).click();
    await expect(said).toHaveText("Wood around it", { useInnerText: true, timeout: 20_000 });
    if (!(await section.evaluate((details: HTMLDetailsElement) => details.open))) await summary.click();
    await expect(kind(page, "Wood")).toBeInViewport({ ratio: 0.9 });

    // The width of a border is in Adjust.
    await side("Each photo").click();
    await ofPhotos.filter({ hasText: "Border" }).click();
    await page.getByRole("button", { name: "Width and color: Adjust, Border" }).click();
    await expect(page.locator("#frame-width ui-slider-track")).toBeInViewport({ ratio: 0.99 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    // Also in what is read out. Each place has a name of its own, and "frame" alone could be both.
    const labels = await page.locator("#photo-style-section, #collage-frame-section").evaluateAll((sections) => sections.map((section) => [...section.querySelectorAll("[aria-label]")].map(({ ariaLabel }) => ariaLabel!).filter((name) => /frame/i.test(name))));
    expect(labels[1]).toContain("Collage frame");
    expect(labels[1]!.filter((name) => !/collage frame/i.test(name))).toEqual([]);
    expect(labels[0]!.filter((name) => !/photo frame/i.test(name))).toEqual([]);
  });

async function start(page: Page, photos: readonly PhotoSpec[] = Array.from({ length: 4 }, (_, i) => ({ name: `${i}.jpg`, width: 1200, height: 900, color: `hsl(${i * 40 + 190} 50% 45%)` }))): Promise<void> {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 60_000 });
}

const openSection = (page: Page) => openFrames(page, "Whole collage");
const kind = (page: Page, name: string): Locator => page.locator("#collage-frame-kind").getByRole("radio", { name, exact: true });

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
