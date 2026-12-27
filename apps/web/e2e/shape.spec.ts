import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { adjusting } from "./adjusting.ts";
import { openFrames } from "./frames.ts";
import { generatePhotos, taken } from "./generated-photos.ts";
import { openKeyboard } from "./phone-keyboard.ts";
import { kept } from "./kept.ts";
import { showGroupOf } from "./preset-group.ts";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

test("photos form a heart, a star, a circle or what the person writes, which is one undo step and comes back in the next visit", async ({ page }) => {
  await start(page, 12);
  const [field, summary] = [page.getByLabel("Your number or letters"), page.locator("#layout-summary")];
  await section(page, "Layout");
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await expect(summary).toContainText("Shape");
  await expect(form(page, "Heart")).toBeChecked();
  await expect(field).toBeHidden();
  await expect(page.locator("#shape-few")).toBeHidden();
  await form(page, "Star").click();
  await form(page, "Circle").click();
  await expect(form(page, "Circle")).toBeChecked();
  await expect(field).toBeHidden();
  await form(page, "Number or letters").click();
  await expect(field).toHaveValue("");
  await expect(page.locator("#shape-note")).toContainText("“50” is an example.");
  await expect(page.locator("#shape-few")).toBeHidden();
  await field.click();
  await page.keyboard.type("mi");
  await page.getByRole("button", { name: "Add a heart" }).click();
  await page.keyboard.type("日");
  await expect(field).toHaveValue("MI♥");
  await expect(page.locator("#shape-note")).toHaveText("“日” can’t be drawn yet. Numbers, letters, Hindi, Bengali, & and ♥ can.");
  await page.keyboard.type("á9");
  await expect(field).toHaveValue("MI♥Á");
  await expect(page.locator("#shape-few")).toHaveText("“MI♥Á” looks best with 20 photos or more.");
  await page.keyboard.press("Enter");
  await expect(page.locator("#shape-note")).toBeHidden();
  const undo = page.getByRole("button", { name: "Undo" });
  await undo.click();
  await expect(field).toHaveValue("");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(field).toHaveValue("MI♥Á");
  // Another layout and back.
  await page.getByRole("radio", { name: "Grid", exact: true }).click();
  await expect(field).toBeHidden();
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await expect(field).toHaveValue("MI♥Á");
  await kept(page);
  await page.reload();
  await expect(summary).toContainText("Shape", { timeout: 20_000 });
  await section(page, "Layout");
  await expect(field).toHaveValue("MI♥Á");
});

/** The address of each font for letters that was asked for. */
function letterFontsOf(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => { if (/devanagari|bengali/.test(request.url()) && request.url().includes("woff2")) asked.push(/devanagari|bengali/.exec(request.url())![0]); });
  return asked;
}

test("Hindi and Bengali letters are whole when they are typed, composed by a phone's keyboard or pasted, and only then their font is read", async ({ page, browserName }) => {
  const asked = letterFontsOf(page);
  await start(page, 30);
  await section(page, "Layout");
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await form(page, "Number or letters").click();
  const [field, note, change] = [page.getByLabel("Your number or letters"), page.locator("#shape-note"), page.locator("#change-letters")];
  const canvas = page.locator("#collage");
  await field.click();
  await page.keyboard.type("AB");
  await expect(change).toHaveText("Change AB");
  expect(asked).toEqual([]);
  await field.fill("");

  // A conjunct, a mark above and one below, key by key. Each step can be drawn.
  for (const key of ["क", "्", "ष", "ँ", "ु"]) await page.keyboard.type(key);
  await expect(field).toHaveValue("क्षँु");
  await expect(change).toHaveText("Change क्षँु", { timeout: 20_000 });
  expect(asked).toEqual(["devanagari"]);
  const hindi = await canvas.screenshot();

  // Pasted, with letters that are written in two ways: they become the same.
  await field.evaluate((input: HTMLInputElement) => {
    input.select();
    document.execCommand("insertText", false, "শ্রী ব\u09be\u09af\u09bc\u09c1 কু");
  });
  await expect(field).toHaveValue("শ্রীবায়ুকু");
  await expect(change).toHaveText("Change শ্রীবায়ুকু", { timeout: 20_000 });
  await expect(note).toBeHidden();
  await expect(page.locator("#add-heart")).toBeDisabled(); // These are four.
  expect(asked).toEqual(["devanagari", "bengali"]);
  expect(hindi.equals(await canvas.screenshot())).toBe(false);
  await page.keyboard.type("ক");
  await expect(field).toHaveValue("শ্রীবায়ুকু");
  await expect(note).toContainText("Up to 4 letters");

  if (browserName === "chromium") {
    // As a phone's keyboard writes: a word that changes until it is taken.
    await field.fill("");
    const keyboard = await page.context().newCDPSession(page);
    for (const text of ["ম", "মা", "মাঁ"]) await keyboard.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await keyboard.send("Input.insertText", { text: "মাঁ" });
    await expect(field).toHaveValue("মাঁ");
    await expect(change).toHaveText("Change মাঁ", { timeout: 20_000 });
    await page.keyboard.type("5");
    await page.getByRole("button", { name: "Add a heart" }).click();
    await expect(change).toHaveText("Change মাঁ5♥", { timeout: 20_000 });
  }
});

test("letters from a font come back after a reload and with Undo, without their font", async ({ page }) => {
  await start(page, 30);
  await section(page, "Layout");
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await form(page, "Number or letters").click();
  const [field, change, canvas] = [page.getByLabel("Your number or letters"), page.locator("#change-letters"), page.locator("#collage")];
  const undo = page.getByRole("button", { name: "Undo" });
  await field.fill("प्रे");
  await expect(change).toHaveText("Change प्रे", { timeout: 20_000 });
  await field.press("Enter");
  await undo.click();
  await expect(field).toHaveValue("");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(field).toHaveValue("प्रे");
  await form(page, "Heart").click();
  await form(page, "Number or letters").click();
  await expect(field).toHaveValue("प्रे");
  await field.blur();
  await kept(page);
  const before = await canvas.screenshot();
  const asked = letterFontsOf(page);
  await page.reload();
  await section(page, "Layout");
  await expect(field).toHaveValue("प्रे");
  await expect.poll(async () => before.equals(await canvas.screenshot()), { timeout: 15_000 }).toBe(true);
  expect(asked).toEqual([]);
});

test("without a connection the field says that the letters can't be loaded, and takes them once it is back", async ({ page }) => {
  let isOffline = true, letIn = () => {};
  await page.route(/devanagari.*woff2/, async (route) => {
    if (isOffline) return route.abort();
    await new Promise<void>((resolve) => { letIn = resolve; });
    await route.continue();
  });
  await start(page, 12);
  await section(page, "Layout");
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await form(page, "Number or letters").click();
  const [field, note] = [page.getByLabel("Your number or letters"), page.locator("#shape-note")];
  await field.fill("A");
  await field.fill("माँ");
  await expect(note).toHaveText("These letters couldn’t be loaded. Check the connection, and write them again.", { timeout: 20_000 });
  await expect(field).toHaveValue("A");
  isOffline = false;
  await field.fill("माँ");
  await expect(note).toHaveText("Getting these letters ready …");
  await expect(field).toHaveValue("माँ");
  letIn();
  await expect(page.locator("#change-letters")).toHaveText("Change माँ", { timeout: 20_000 });
  await expect(note).toBeHidden();
});

test("a shape offers a square when much stays empty, and says what it can't have", async ({ page }) => {
  await start(page, 8);
  await section(page, "Size");
  await page.locator("#size").getByRole("radio", { name: /9:16/ }).click();
  await section(page, "Layout");
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await page.getByRole("button", { name: "Use a square" }).click();
  await expect(page.locator("#shape-offer")).toBeHidden();
  await expect(page.locator("#show-size")).toContainText("Square");
  await expect((await adjusting(page, "Shadow")).slider).toBeHidden();
  await expect(page.locator("#shadow-note")).toContainText("no shadows");
  await openFrames(page, "Each photo");
  await page.locator("#frame").getByRole("radio", { name: "Film", exact: true }).click();
  await expect(page.locator("#frame-note")).toHaveText("This photo frame needs photos with four corners. In a shape it is plain, without holes.");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await section(page, "Text");
  await expect(page.locator("#caption-hidden")).toContainText("no captions");
});

/** Of red and blue pixels, how much is red in the left and in the right third. */
const red = (page: Page) => page.locator("#collage").screenshot().then((shot) => page.evaluate(async (base64) => {
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
  context.drawImage(image, 0, 0);
  return [0, 2].map((third) => {
    const { data } = context.getImageData(Math.floor((third * image.width) / 3), 0, Math.floor(image.width / 3), image.height);
    let [reds, blues] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! > 180 && data[i + 2]! < 80) reds++;
      if (data[i]! < 80 && data[i + 2]! > 180) blues++;
    }
    return reds / (reds + blues);
  });
}, shot.toString("base64")));
const isInOrder = async (page: Page) => { const [left, right] = await red(page); return left! > 0.95 && right! < 0.05; };

test("This way goes from the oldest photo to the newest, as a part of choosing it", async ({ page }) => {
  // Red ones are the oldest and blue ones the newest, but they come in another order.
  const photos = await generatePhotos(page, Array.from({ length: 20 }, (_, i) => ({ name: `${i}.jpg`, width: 300, height: 300, color: i % 2 ? "#e02020" : "#2040e0" })));
  await page.locator("#choose-photos").setInputFiles(photos.map((photo, i) => taken(photo, `${i % 2 ? 2019 : 2024}:05:${String(i + 1).padStart(2, "0")} 12:00:00`)));
  await expect(page.locator("#photo-count")).toHaveText("20 photos", { timeout: 20_000 }); // Before all are open.
  await page.locator("#preset-strip").getByRole("radio", { name: "This way" }).click();
  await expect.poll(() => isInOrder(page), { timeout: 20_000 }).toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#preset-strip").getByRole("radio", { name: "Gallery" })).toBeChecked();
  await section(page, "Layout");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(form(page, "Arrow")).toBeChecked();
  await expect.poll(async () => (await red(page))[0]! > 0.95).toBe(true);
});

test("By date sorts photos that come later, and goes off when somebody swaps two", async ({ page }) => {
  const make = async (from: number, count: number) => (await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${from + i}.jpg`, width: 300, height: 300, color: i % 2 ? "#e02020" : "#2040e0" }))))
    .map((photo, i) => taken(photo, `${i % 2 ? 2019 : 2024}:05:${String(from + i + 1).padStart(2, "0")} 12:00:00`));
  await page.locator("#choose-photos").setInputFiles(await make(0, 12));
  await expect(page.locator("#status")).toContainText("Added 12 photos", { timeout: 20_000 });
  await section(page, "Layout");
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await form(page, "Arrow").click();
  const byDate = page.getByRole("checkbox", { name: "By date" });
  await expect(byDate).not.toBeChecked();
  expect(await isInOrder(page)).toBe(false);
  await byDate.click();
  await expect.poll(() => isInOrder(page)).toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(byDate).not.toBeChecked();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(() => isInOrder(page)).toBe(true);

  await page.locator("#choose-photos").setInputFiles(await make(12, 8));
  await expect(page.locator("#photo-count")).toHaveText("20 photos", { timeout: 20_000 });
  await expect.poll(() => isInOrder(page), { timeout: 20_000 }).toBe(true);

  await form(page, "Star").click();
  await expect(byDate).toBeHidden();
  await form(page, "Arrow").click();
  await expect(byDate).toBeChecked();
  await expect.poll(() => isInOrder(page)).toBe(true);

  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  await page.mouse.click(x + width * 0.2, y + height / 2 + 20);
  await page.locator("#photo-toolbar").getByRole("button", { name: /Swap/ }).click();
  await page.mouse.click(x + width * 0.75, y + height / 2 + 20);
  await expect(page.getByText("Order by date is off", { exact: true })).toBeVisible();
  await expect(byDate).not.toBeChecked();
  await page.keyboard.press("Escape");
  await byDate.click();
  await expect.poll(() => isInOrder(page)).toBe(true);
});

test("By date says so when no photo has a date", async ({ page }) => {
  await start(page, 12);
  await page.locator("#preset-strip").getByRole("radio", { name: "This way" }).click();
  await section(page, "Layout");
  await expect(page.getByText("These photos don’t say when they were taken")).toBeVisible();
  await page.getByRole("checkbox", { name: "By date" }).click();
  await expect(page.getByText("These photos don’t say when they were taken")).toBeHidden();
});

test("outside of the shape nothing is there to pick", async ({ page }) => {
  await start(page, 12);
  await section(page, "Layout");
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  const toolbar = page.locator("#photo-toolbar");
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(toolbar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(toolbar).toBeHidden();
  // Between the heart's lower side and the canvas's corner.
  await page.mouse.click(x + width * 0.36, y + height * 0.72);
  await page.waitForTimeout(100);
  await expect(toolbar).toBeHidden();
});

const form = (page: Page, name: string) => page.locator("#shape-form").getByRole("radio", { name });

async function section(page: Page, name: string): Promise<void> {
  const part = page.locator("aside > details", { has: page.locator("summary", { hasText: name }) }).first();
  if (!(await part.evaluate((details: HTMLDetailsElement) => details.open))) await part.locator("summary").first().click();
}

async function start(page: Page, count: number): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: 300, height: [200, 400, 300][i % 3]!, color: `hsl(${i * 29} 60% 45%)` }))));
  await expect(page.locator("#status")).toContainText(`Added ${count} photos`, { timeout: 20_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
}

test("Make large never takes a number, letters or a shape away, and says how the photo gets a larger place", async ({ page }) => {
  test.slow();
  await start(page, 24);
  const [undo, note, large] = [page.locator("#undo"), page.locator("#photo-note"), page.getByRole("button", { name: "Make large" })];
  const pickAPhoto = async (at: number) => {
    const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
    await page.mouse.click(x + width * at, y + height / 2);
    await expect(large).toBeVisible();
  };
  const expectRefused = async (what: string) => {
    const before = await undo.getAttribute("title");
    await expect(large).toHaveAttribute("aria-disabled", "true");
    await large.click({ force: true });
    await expect(note).toHaveText(`A large photo would take your ${what} away. With Swap, it can go to a larger place.`);
    await expect(note).toBeVisible();
    await expect(page.locator("#layout [data-checked]")).toHaveAttribute("value", "shape");
    await expect(undo).toHaveAttribute("title", before!);
  };
  await section(page, "Layout");
  await page.locator("#layout [value=shape]").click();
  await form(page, "Heart").click();
  await pickAPhoto(0.5);
  await expectRefused("heart");
  await form(page, "Number or letters").click();
  await page.locator("#shape-words").fill("111");
  await page.keyboard.press("Enter");
  await pickAPhoto(0.5);
  await expectRefused("number");
  await page.locator("#shape-words").fill("III");
  await page.keyboard.press("Enter");
  await pickAPhoto(0.5);
  await expectRefused("letters");
  // Elsewhere it is there as before.
  await page.locator("#layout [value=grid]").click();
  await pickAPhoto(0.4);
  await expect(large).not.toHaveAttribute("aria-disabled", "true");
});

for (const [name, viewport] of [["a computer", { width: 1280, height: 800 }], ["a phone", { width: 390, height: 844 }]] as const) test(`on ${name}, how many photos look best is said once the note about people is gone, never on top of it`, async ({ page }) => {
  test.slow();
  await page.setViewportSize(viewport);
  // These drawn photos look alike, and what is said about that goes first.
  await page.addStyleTag({ content: "#sorting-note { display: none; }" });
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 5 }, (_, i) => ({ name: `${i}.jpg`, width: 600, height: 800, color: "#a0c0e0", face: [0.5, 0.45, 0.5] as const }))));
  await expect(page.locator("#photo-count")).toHaveText("5 photos");
  const [people, hint] = [page.locator("#everybody-note"), page.locator("#nothing-new-note")];
  await page.evaluate(() => {
    const [people, hint] = ["everybody-note", "nothing-new-note"].map((id) => document.getElementById(id)!);
    const look = () => {
      if (people!.checkVisibility() && hint!.checkVisibility()) document.body.dataset.bothSeen = "";
      requestAnimationFrame(look);
    };
    look();
  });
  const preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
  await preset("Bright star").click();
  await expect(people).toBeVisible({ timeout: 60_000 }); // Finding faces takes seconds.
  // On a slow computer the hint was said and gone before that, so once more with the faces known.
  await preset("Gallery").click();
  await preset("Bright star").click();
  await expect(people).toBeVisible();
  await expect(hint).toBeHidden();
  await people.getByRole("button", { name: "Dismiss" }).click();
  await expect(hint).toHaveText("A star looks best with 10 photos or more.");
  await expect(hint).toBeVisible();
  await expect(page.locator("#status")).toHaveText("A star looks best with 10 photos or more.");
  await expect(page.locator("body")).not.toHaveAttribute("data-both-seen");
});

test("the button beside the presets takes the field in the settings when that is in sight", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1300 });
  await start(page, 12);
  await section(page, "Layout");
  await page.locator("#preset-groups").getByRole("radio", { name: "All", exact: true }).click();
  await page.locator("#preset-strip").getByRole("radio", { name: "Big number" }).click();
  await page.locator("#change-letters").click();
  await expect(page.locator("aside #shape-words")).toBeFocused();
  await page.keyboard.type("70");
  await expect(page.locator("#change-letters")).toHaveText("Change 70");
  await section(page, "Size"); // The field goes with its section.
  await page.locator("#change-letters").click();
  await expect(page.locator("#own-letters #shape-words")).toBeFocused();
  await page.keyboard.type("71");
  await page.locator("#collage").focus();
  await expect(page.locator("#change-letters")).toHaveText("Change 71");
  await expect(page.locator("#own-letters #shape-words")).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("a button beside the presets changes the number of a preset on the spot, also under a keyboard", async ({ page }) => {
    await start(page, 12);
    const [change, field] = [page.locator("#change-letters"), page.getByLabel("Your number or letters")];
    await expect(change).toBeHidden();
    await page.locator("#preset-strip").getByRole("radio", { name: "Big number" }).tap();
    await expect(change).toHaveText("Your number or letters");
    const preview = () => page.locator("#preset-strip").getByRole("radio", { name: "Big number" }).locator("canvas").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
    await page.waitForTimeout(600);
    const before = await preview();
    await change.tap();
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport({ ratio: 1 });
    await openKeyboard(page, 300);
    await expect(page.locator("#preset-strip")).toBeHidden();
    await expect(field).toBeInViewport({ ratio: 1 });
    expect((await field.boundingBox())!.y).toBeLessThan(544 - 40);
    expect((await page.locator("#stage").boundingBox())!.height).toBeGreaterThan(300);
    await page.keyboard.type("70");
    await page.keyboard.press("Enter");
    await openKeyboard(page, 0);
    await expect(change).toHaveText("Change 70");
    await expect(page.locator("#preset-strip")).toBeVisible();
    await expect(page.locator("#preset-name")).toHaveText("Big number");
    await expect.poll(preview).not.toBe(before);
    // The number that is there is chosen, so typing replaces it.
    await change.tap();
    await page.keyboard.type("8");
    await expect(field).toHaveValue("8");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Undo" }).tap();
    await expect(change).toHaveText("Change 70");
    await page.locator("#preset-strip").getByRole("radio", { name: "Sweetheart" }).tap();
    await expect(change).toBeHidden();
  });

  test("with few photos, choosing a number, letters or a star says how many look best, and a heart or enough photos say nothing", async ({ page }) => {
    await start(page, 5);
    const preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
    const note = page.locator("#nothing-new-note");
    for (const [name, says] of [["Monogram", "“M” looks best with 10 photos or more."], ["Pastel name", "“LUNA” looks best with 20 photos or more."], ["Bright star", "A star looks best with 10 photos or more."]] as const) {
      await showGroupOf(page, name);
      await preset(name).tap();
      await expect(note).toHaveText(says);
      await expect(note).toBeInViewport({ ratio: 1 });
      await expect(page.locator("#status")).toHaveText(says);
    }
    await preset("Sweetheart").tap();
    await expect(note).toBeHidden();
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 5 }, (_, i) => ({ name: `more-${i}.jpg`, width: 640, height: 480, color: `hsl(${i * 60} 50% 40%)` }))));
    await expect(page.locator("#photo-count")).toHaveText("10 photos");
    await preset("Monogram").tap();
    await expect(preset("Monogram")).toBeChecked();
    await expect(note).toBeHidden();
  });

  test("a tap on the chosen preset opens the field too, and what was written stays from Big number to Big letter", async ({ page }) => {
    await start(page, 12);
    const preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name });
    const [change, field] = [page.locator("#change-letters"), page.getByLabel("Your number or letters")];
    await preset("Big letter").tap();
    await expect(preset("Big letter")).toBeChecked();
    await preset("Big letter").tap(); // The second of two quick taps.
    await expect(field).toBeHidden();
    await expect(change).toHaveText("Your number or letters");
    await page.waitForTimeout(1100);
    await preset("Big letter").tap();
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("placeholder", "A");
    await expect(page.locator("#own-letters #shape-note")).toHaveText("Numbers, letters, Hindi, Bengali, & and ♥");
    await page.keyboard.type("mia");
    await page.keyboard.press("Enter");
    await expect(change).toHaveText("Change MIA");
    await preset("Big number").tap();
    await expect(preset("Big number")).toBeChecked();
    await expect(change).toHaveText("Change MIA");
    await expect(field).toBeHidden();
    await page.waitForTimeout(1100);
    await preset("Big number").press("Space");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("MIA");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled();
    await page.getByRole("button", { name: "Undo" }).tap(); // Opening the field is no step.
    await expect(preset("Big letter")).toBeChecked();
    await preset("Sweetheart").tap();
    await page.waitForTimeout(1100);
    await preset("Sweetheart").tap();
    await expect(field).toBeHidden();
  });

  test("a tap on the chosen preset first brings its background, when that was kept out until then", async ({ page }) => {
    await start(page, 12);
    const preset = page.locator("#preset-strip").getByRole("radio", { name: "Big letter" });
    const field = page.getByLabel("Your number or letters");
    await page.locator("#keep").tap();
    await page.getByRole("checkbox", { name: "Keep background" }).tap();
    await preset.tap();
    await page.locator("#keep").tap();
    await page.getByRole("checkbox", { name: "Keep background" }).tap();
    await page.waitForTimeout(1100);
    const picture = () => page.locator("#collage").screenshot();
    const before = await picture();
    await preset.tap();
    await expect(field).toBeHidden();
    await expect.poll(async () => (await picture()).equals(before)).toBe(false);
    await page.waitForTimeout(1100);
    await preset.tap();
    await expect(field).toBeVisible();
  });

  test("a preset or Undo that comes while the letters are being written puts the field away, or leaves it open", async ({ page }) => {
    await start(page, 12);
    const field = page.getByLabel("Your number or letters");
    /** A click that leaves the field in use, as a screen reader or a script makes it. */
    const press = (name: string) => page.locator("#preset-strip").getByRole("radio", { name }).evaluate((radio: HTMLElement) => radio.click());
    const isBeside = () => page.locator("#own-letters #shape-words").count();
    await press("Big letter");
    await page.waitForTimeout(1100);
    await press("Big letter");
    await expect(field).toBeFocused();
    await page.keyboard.type("M");
    await page.waitForTimeout(1100);
    await press("Big letter"); // Once more, and it is open already.
    await expect(field).toBeFocused();
    expect(await isBeside()).toBe(1);
    await press("Sweetheart");
    await expect(field).toBeHidden();
    expect(await isBeside()).toBe(0);
    await press("Big letter");
    await page.waitForTimeout(1100);
    await press("Big letter");
    await expect(field).toHaveValue("M");
    await page.getByRole("button", { name: "Undo" }).evaluate((button: HTMLElement) => button.click());
    await expect(field).toBeHidden();
    expect(await isBeside()).toBe(0);
  });

  test("an accent stays, and the field says at once when it can't be drawn", async ({ page }) => {
    await start(page, 12);
    await page.locator("#preset-strip").getByRole("radio", { name: "Big letter" }).tap();
    await page.locator("#change-letters").tap();
    const [field, note] = [page.getByLabel("Your number or letters"), page.locator("#own-letters #shape-note")];
    await page.keyboard.type("é");
    await expect(field).toHaveValue("É");
    await expect(note).toHaveText("Numbers, letters, Hindi, Bengali, & and ♥");
    await page.keyboard.type("ế");
    await expect(field).toHaveValue("ÉE");
    await expect(note).toHaveText("Ế becomes E: it can’t have this accent yet.");
    await page.keyboard.type("v");
    await expect(field).toHaveValue("ÉEV");
    await expect(note).toContainText("this accent"); // Somebody who types fast can still read it.
    await page.keyboard.press("Enter");
    await page.locator("#change-letters").tap();
    await expect(note).toHaveText("Numbers, letters, Hindi, Bengali, & and ♥");
  });

  test("a double tap on the button writes nothing, and Enter goes back to it", async ({ page }) => {
    await start(page, 12);
    await page.locator("#preset-strip").getByRole("radio", { name: "Big number" }).tap();
    const [change, field] = [page.locator("#change-letters"), page.getByLabel("Your number or letters")];
    await change.dblclick();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");
    await page.keyboard.type("70");
    await expect(field).toHaveValue("70");
    await page.keyboard.press("Enter");
    await expect(change).toBeFocused();
    // What is there stays chosen.
    await change.dblclick();
    await page.keyboard.type("8");
    await expect(field).toHaveValue("8");
    await page.keyboard.press("Escape");
    await expect(change).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(field).toBeFocused();
  });

  test("the field comes into sight when somebody chooses letters, and stays above a keyboard", async ({ page }) => {
    await start(page, 12);
    await page.getByRole("radio", { name: "Settings" }).tap();
    await section(page, "Layout");
    await page.getByRole("radio", { name: "Shape", exact: true }).tap();
    await form(page, "Number or letters").tap();
    const field = page.getByLabel("Your number or letters");
    await expect(field).toBeInViewport({ ratio: 1 });
    await field.tap();
    await openKeyboard(page, 300);
    await expect(page.locator("#layout")).toBeHidden();
    await expect(field).toBeFocused();
    expect((await field.boundingBox())!.y).toBeLessThan(544 - 40);
    expect((await page.locator("#stage").boundingBox())!.height).toBeGreaterThan(300);
  });
});
