import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { placePhotos, photoInTile } from "@quilto/engine";
import { solid } from "../src/background-choices.ts";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { withFrame } from "../src/photo-style-choices.ts";
import { adjusting } from "./adjusting.ts";
import { nextFrame } from "./picked-frame.ts";
import { generatePhotos } from "./generated-photos.ts";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

test("every change of the shadow and the frame is one undo step, and the closed sections say what is there", async ({ page }) => {
  await start(page, 5);
  const [summary, adjusted] = [page.locator("#photo-style-summary"), page.locator("#adjust-summary")];
  const [undo, redo] = [page.getByRole("button", { name: "Undo" }), page.getByRole("button", { name: "Redo" })];
  const { slider, number } = await adjusting(page, "Border");
  await expect(number).toHaveValue("0");
  await setShadow(page, 35);
  await expect(adjusted).toHaveText("Shadow 35 · Padding 56 · Gap 14");
  await choice(page, "Border").click();
  await expect(summary).toHaveText("Border");
  await expect(adjusted).toHaveText("Border 5 · Shadow 35 · Padding 56 · Gap 14");
  await slider.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect(number).toHaveValue("7");
  await showColors(page);
  await page.locator("#frame-gold button").click();
  await expectColor(page, "gold");

  await undo.click();
  await expectColor(page, "ink");
  await undo.click();
  await expect(number).toHaveValue("5");
  await undo.click();
  await expect(choice(page, "None")).toBeChecked();
  await expect(number).toHaveValue("0");
  await expect(page.locator("#frame-color")).toBeHidden();
  await undo.click();
  await expectShadow(page, 0);
  await expect(adjusted).toHaveText("Padding 56 · Gap 14");
  for (let i = 0; i < 4; i++) await redo.click();
  await showColors(page);
  await expectColor(page, "gold");
  // Another kind and back brings the border with its width and color.
  await choice(page, "Print").click();
  await expect(page.locator("#show-frame-color")).toBeHidden();
  await choice(page, "Border").click();
  await showColors(page);
  await expectColor(page, "gold");
  await expect(number).toHaveValue("7");
});

test("a shadow that came with a frame goes with it, and a chosen one stays", async ({ page }) => {
  await start(page, 3);
  for (const next of ["None", "Border"]) {
    await choice(page, "Paper").click();
    await choice(page, "Print").click();
    await expectShadow(page, 35);
    await choice(page, next).click();
    await expectShadow(page, 0);
  }
  await choice(page, "Print").click();
  await setShadow(page, 60);
  await setShadow(page, 35);
  await choice(page, "None").click();
  await expectShadow(page, 35);
});

test("Undo and Redo keep apart which shadow came with a frame and which was chosen", async ({ page }) => {
  test.slow();
  await start(page, 3);
  const [undo, redo] = [page.getByRole("button", { name: "Undo" }), page.getByRole("button", { name: "Redo" })];
  for (const earlier of ["None", "Border"]) {
    await choice(page, earlier).click();
    await setShadow(page, 35);
    await setShadow(page, 0);
    await choice(page, "Print").click();
    await expectShadow(page, 35);
    for (let i = 0; i < 2; i++) await undo.click();
    await expect(choice(page, earlier)).toBeChecked();
    await expectShadow(page, 35); // The chosen one.
    await choice(page, "Paper").click();
    await choice(page, "None").click();
    await expectShadow(page, 35);
    await setShadow(page, 0);
  }
  await choice(page, "Print").click();
  await undo.click();
  await redo.click();
  await expectShadow(page, 35);
  await choice(page, "None").click();
  await expectShadow(page, 0);
});

test("a number that somebody types stays when the page shows another one meanwhile", async ({ page }) => {
  test.slow();
  await start(page, 3);
  const { number } = await adjusting(page, "Shadow");
  const framed = async (frame: string, shadow: string) => {
    // Without the pointer, which would take the focus out of the field.
    await choice(page, frame).evaluate((item: HTMLElement) => item.click());
    await expect(page.locator("#photo-style-summary")).toHaveText(frame);
    await expect(page.locator("#shadow-row").getByRole("slider")).toHaveValue(shadow);
  };
  await number.fill("6");
  await framed("Print", "35");
  await expect(number).toHaveValue("6");
  await number.press("End");
  await number.pressSequentially("0");
  await number.press("Enter");
  await expectShadow(page, 60);
  await choice(page, "None").click();
  await expectShadow(page, 60);
  // The number from before, and one that is no number.
  await number.fill("0");
  await number.press("Enter");
  for (const [typed, key, then] of [["0", "Enter", 0], ["7", "Escape", 35], ["?", "Enter", 35]] as const) {
    await choice(page, "None").click();
    await expectShadow(page, 0);
    await number.fill(typed);
    await framed("Print", "35");
    await number.press(key);
    await expectShadow(page, then);
  }
});

test("each number typed is a step of its own, also when the page is too busy to draw between them", async ({ page }) => {
  test.slow();
  await start(page, 3);
  await setShadow(page, 20);
  await expectShadow(page, 20);
  await nextFrame(page);
  const waiting = await page.evaluateHandle(() => {
    const draw = window.requestAnimationFrame;
    const held: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (callback) => held.push(callback);
    return { goOn: () => (window.requestAnimationFrame = draw, held.splice(0).forEach((callback) => draw(callback))) };
  });
  await setShadow(page, 35);
  await setShadow(page, 20);
  await waiting.evaluate(({ goOn }) => goOn());
  await nextFrame(page);
  await expectShadow(page, 20);
  const undo = page.getByRole("button", { name: "Undo" });
  for (const before of [35, 20, 0]) {
    await undo.click();
    await expectShadow(page, before);
  }
});

test("a print on white paper brings a shadow in the same undo step, or it would not show", async ({ page }) => {
  await start(page, 3);
  await choice(page, "Print").click();
  await expectShadow(page, 35);
  await expect(page.locator("#photo-style-summary")).toHaveText("Print");
  await setShadow(page, 0); // It can go.
  await expect(page.locator("#photo-style-summary")).toHaveText("Print");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#photo-style-summary")).toHaveText("None");
  await expectShadow(page, 0);
});

test("a white border on white says what makes it show, until something does", async ({ page }) => {
  await start(page, 3);
  const note = page.locator("#frame-note");
  await choice(page, "Border").click();
  await expect(note).toBeHidden(); // It starts in a color that shows.
  await showColors(page);
  await page.locator("#frame-white button").click();
  await expect(note).toHaveText("This photo frame hardly shows on this background. Another color or a shadow lifts it.");
  await setShadow(page, 35);
  await expect(note).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(note).toBeVisible();
  await page.locator("#frame-gold button").click();
  await expect(note).toBeHidden();
});

test("a dark background gets a white border and a word about its shadows", async ({ page }) => {
  await start(page, 3);
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
  await page.locator("#background-color").getByLabel("Black").first().click();
  await page.locator("aside > details > summary", { hasText: "Photo frame" }).click();
  await expect(page.locator("#shadow-note")).toBeHidden();
  await setShadow(page, 60);
  await expect(page.locator("#shadow-note")).toBeVisible();
  await choice(page, "Border").click();
  await showColors(page);
  await expectColor(page, "white");
});

test("a preset and Shuffle set the shadow and the frame too, also with both Keep boxes on", async ({ page }) => {
  await start(page, 4);
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  await choice(page, "Border").click();
  await showColors(page);
  await page.locator("#frame-rose button").click();
  const roseBorder = page.locator("#frame-rose button[data-selected]:visible"); // No preset has one.
  await expect(roseBorder).toHaveCount(1);
  for (const change of [() => page.locator("#preset-strip").getByRole("radio", { name: "Snapshots" }).click(), () => page.getByRole("button", { name: "Shuffle" }).click()]) {
    await change();
    await expect(roseBorder).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await showColors(page); // They close when the frame has no color.
    await expect(roseBorder).toHaveCount(1);
  }
  await page.locator("#preset-strip").getByRole("radio", { name: "Snapshots" }).click();
  await expect(choice(page, "Paper")).toBeChecked(); // The controls show what the preset has.
});

test("cropping in a frame works on the photo in it, not on the paper", async ({ page }) => {
  const sizes = [[800, 1600], [1600, 800]] as const;
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, sizes.map(([width, height], i) => ({ name: `${i}.jpg`, width, height, topColor: "#d02020", color: "#2050d0" }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await page.locator("aside > details > summary", { hasText: "Photo frame" }).click();
  await choice(page, "Paper").click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#picked-ring")).toBeVisible();
  await page.getByRole("button", { name: "Crop" }).click();
  const frame = page.locator("#crop-frame");
  await expect(frame).toBeVisible();

  const choices: CollageChoices = { ...startingChoices, photoStyle: withFrame({}, "paper", solid("#ffffff")) };
  const collage = collageFrom(choices, 2);
  const tile = placePhotos(sizes.map(([width, height], i) => ({ id: `${i}`, width, height })), collage).subarray(0, 4);
  const [x, y, width, height] = photoInTile(tile, 0, collage.cornerRadius, collage.photoStyle!.frame, "rectangle");
  const box = (await frame.boundingBox())!;
  expect(Math.abs(box.height - (height * box.width) / width)).toBeLessThan(1.5);
  const [above, below] = [y - tile[1]!, tile[1]! + tile[3]! - y - height];
  expect(x - tile[0]!).toBeGreaterThan(1);
  expect(below).toBeGreaterThan(above * 1.5); // Paper.

  // Dragging moves the photo by just as much as the pointer.
  const whole = async () => (await page.locator("#crop-whole").boundingBox())!;
  const before = await whole();
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  expect(before.width).toBeGreaterThan(box.width + 40); // The room is at the sides.
  await page.mouse.move(middle.x - 20, middle.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await whole()).x - before.x + 20)).toBeLessThan(1.5);
  // Never past the end of the photo.
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x + 300, middle.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await whole()).x - box.x)).toBeLessThan(1.5);
});

async function start(page: Page, count: number): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: 1200, height: 800, color: `hsl(${i * 70} 50% 50%)` }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 45_000 }); // The page can stand still until all previews are drawn (#409).
  await page.locator("aside > details > summary", { hasText: "Photo frame" }).click();
}

function choice(page: Page, frame: string): Locator {
  return page.locator("#frame").getByRole("radio", { name: frame, exact: true });
}

async function setShadow(page: Page, percent: number): Promise<void> {
  const { number } = await adjusting(page, "Shadow");
  await number.fill(`${percent}`);
  await number.press("Enter");
}

async function expectShadow(page: Page, percent: number): Promise<void> {
  await expect((await adjusting(page, "Shadow")).number).toHaveValue(`${percent}`);
}

async function showColors(page: Page): Promise<void> {
  await adjusting(page, "Border");
  const button = page.locator("#show-frame-color");
  if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
  await expect(page.locator("#frame-color")).toBeVisible();
}

/** The chosen color has an outline that can be seen, and no other one has. */
async function expectColor(page: Page, name: string): Promise<void> {
  await expect(page.locator(`#frame-${name} button`)).toHaveCSS("outline-style", "solid");
  await expect(page.locator("#frame-color").getByRole("option", { selected: true })).toHaveCount(1);
}

test("every new frame can be chosen, comes back in the next visit, and says what it leaves out around circles", async ({ page }) => {
  await start(page, 5);
  const summary = page.locator("#photo-style-summary");
  await adjusting(page, "Border");
  for (const [name, hasColor] of [["Double", true], ["Framed", true], ["Film", false], ["Stamp", false], ["Tape", true], ["Magnet", true], ["Torn", false]] as const) {
    await choice(page, name).click();
    await expect(summary).toContainText(new RegExp(name, "i"));
    await expect(page.locator("#frame-note")).toBeHidden();
    await expect(page.locator("#show-frame-color")).toBeVisible({ visible: hasColor });
  }
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(summary).toContainText(/torn/i, { timeout: 20_000 });
  const [circles, tape] = [page.getByRole("radio", { name: "Circles", exact: true }), choice(page, "Tape")];
  if (!(await circles.isVisible())) await page.locator("aside > details > summary", { hasText: "Layout" }).click();
  await circles.click();
  if (!(await tape.isVisible())) await page.locator("aside > details > summary", { hasText: "Photo frame" }).click();
  await tape.click();
  await expect(page.locator("#frame-note")).toHaveText("Circles have this photo frame without tape. Photos with straight sides have it.");
  await choice(page, "Film").click();
  await expect(page.locator("#frame-note")).toHaveText("Circles have this photo frame without holes. Photos with straight sides have them.");
});

test("magnets have several colors until one is chosen for all, and can have several again", async ({ page }) => {
  await start(page, 5);
  await adjusting(page, "Border");
  await choice(page, "Magnet").click();
  const [open, mixed] = [page.getByRole("button", { name: "Color of the magnets" }), page.getByRole("button", { name: "Magnets in several colors" })];
  await open.click();
  await expect(mixed).toBeHidden();
  await page.locator("#frame-navy button").click();
  await expect(open.locator("i")).toHaveCSS("background-color", "rgb(38, 59, 94)");
  await mixed.click();
  await expect(mixed).toBeHidden();
  await expect(open).toBeFocused();
  await expect(open.locator("i")).toHaveCSS("background-image", /conic-gradient/);
  await page.keyboard.press("Control+z");
  await expect(open.locator("i")).toHaveCSS("background-color", "rgb(38, 59, 94)");
  await expect(mixed).toBeVisible();
});
