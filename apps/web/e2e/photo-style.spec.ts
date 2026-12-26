import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { placePhotos, photoInTile } from "@quilto/engine";
import { solid } from "../src/background-choices.ts";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { withFrame } from "../src/photo-style-choices.ts";
import { generatePhotos } from "./generated-photos.ts";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

test("every change of the shadow and the frame is one undo step, and the closed section says what is there", async ({ page }) => {
  await start(page, 5);
  const summary = page.locator("#photo-style-summary");
  const [undo, redo] = [page.getByRole("button", { name: "Undo" }), page.getByRole("button", { name: "Redo" })];
  await expect(page.getByRole("slider", { name: "Frame width" })).toBeHidden();
  await choice(page, "Shadow", "Soft").click();
  await expect(summary).toHaveText("Soft shadow");
  await choice(page, "Frame", "Border").click();
  await expect(summary).toHaveText("Shadow · border");
  const width = page.getByRole("slider", { name: "Frame width" });
  const before = Number(await width.getAttribute("aria-valuenow") ?? await width.inputValue());
  await width.focus();
  await page.keyboard.down("ArrowRight");
  for (let i = 0; i < 3; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  const widthNow = async () => Number(await width.getAttribute("aria-valuenow") ?? await width.inputValue());
  await expect.poll(widthNow).toBe(before + 2);
  await page.locator("#frame-gold button").click();
  await expectColor(page, "gold");

  await undo.click();
  await expectColor(page, "ink");
  await undo.click();
  await expect.poll(widthNow).toBe(before);
  await undo.click();
  await expect(choice(page, "Frame", "None")).toBeChecked();
  await expect(width).toBeHidden();
  await expect(summary).toHaveText("Soft shadow");
  await undo.click();
  await expect(choice(page, "Shadow", "None")).toBeChecked();
  await expect(summary).toHaveText("Round corners 0");
  for (let i = 0; i < 4; i++) await redo.click();
  await expectColor(page, "gold");
  await expect(summary).toHaveText("Shadow · border");
  // Another kind and back brings the border with its width and color.
  await choice(page, "Frame", "Print").click();
  await expect(page.locator("#frame-color")).toBeHidden();
  await choice(page, "Frame", "Border").click();
  await expectColor(page, "gold");
  await expect.poll(widthNow).toBe(before + 2);
});

test("a shadow that came with a frame goes with it, and a chosen one stays", async ({ page }) => {
  await start(page, 3);
  for (const next of ["None", "Border"]) {
    await choice(page, "Frame", "Paper").click();
    await choice(page, "Frame", "Print").click();
    await expect(choice(page, "Shadow", "Soft")).toBeChecked();
    await choice(page, "Frame", next).click();
    await expect(choice(page, "Shadow", "None")).toBeChecked();
  }
  await choice(page, "Frame", "Print").click();
  await choice(page, "Shadow", "Strong").click();
  await choice(page, "Shadow", "Soft").click();
  await choice(page, "Frame", "None").click();
  await expect(choice(page, "Shadow", "Soft")).toBeChecked();
});

test("Undo and Redo keep apart which shadow came with a frame and which was chosen", async ({ page }) => {
  test.slow();
  await start(page, 3);
  const [undo, redo] = [page.getByRole("button", { name: "Undo" }), page.getByRole("button", { name: "Redo" })];
  for (const earlier of ["None", "Border"]) {
    await choice(page, "Frame", earlier).click();
    await choice(page, "Shadow", "Soft").click();
    await choice(page, "Shadow", "None").click();
    await choice(page, "Frame", "Print").click();
    await expect(choice(page, "Shadow", "Soft")).toBeChecked();
    for (let i = 0; i < 2; i++) await undo.click();
    await expect(choice(page, "Frame", earlier)).toBeChecked();
    await expect(choice(page, "Shadow", "Soft")).toBeChecked(); // The chosen one.
    await choice(page, "Frame", "Paper").click();
    await choice(page, "Frame", "None").click();
    await expect(choice(page, "Shadow", "Soft")).toBeChecked();
    await choice(page, "Shadow", "None").click();
  }
  await choice(page, "Frame", "Print").click();
  await undo.click();
  await redo.click();
  await expect(choice(page, "Shadow", "Soft")).toBeChecked();
  await choice(page, "Frame", "None").click();
  await expect(choice(page, "Shadow", "None")).toBeChecked();
});

test("a print on white paper brings a shadow in the same undo step, or it would not show", async ({ page }) => {
  await start(page, 3);
  await choice(page, "Frame", "Print").click();
  await expect(choice(page, "Shadow", "Soft")).toBeChecked();
  await expect(page.locator("#photo-style-summary")).toHaveText("Shadow · print");
  await choice(page, "Shadow", "None").click(); // It can go.
  await expect(page.locator("#photo-style-summary")).toHaveText("Print");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#photo-style-summary")).toHaveText("Round corners 0");
});

test("a white border on white says what makes it show, until something does", async ({ page }) => {
  await start(page, 3);
  const note = page.locator("#frame-note");
  await choice(page, "Frame", "Border").click();
  await expect(note).toBeHidden(); // It starts in a color that shows.
  await page.locator("#frame-white button").click();
  await expect(note).toHaveText("This frame hardly shows on this background. Another color or a shadow lifts it.");
  await choice(page, "Shadow", "Soft").click();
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
  await page.locator("aside > details > summary", { hasText: "Photo style" }).click();
  await expect(page.locator("#shadow-note")).toBeHidden();
  await choice(page, "Shadow", "Strong").click();
  await expect(page.locator("#shadow-note")).toBeVisible();
  await choice(page, "Frame", "Border").click();
  await expectColor(page, "white");
});

test("a preset and Shuffle set the shadow and the frame too, also with both Keep boxes on", async ({ page }) => {
  await start(page, 4);
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  await choice(page, "Frame", "Border").click();
  await page.locator("#frame-rose button").click();
  const roseBorder = page.locator("#frame-rose button[data-selected]:visible"); // No preset has one.
  await expect(roseBorder).toHaveCount(1);
  for (const change of [() => page.locator("#preset-strip").getByRole("radio", { name: "Snapshots" }).click(), () => page.getByRole("button", { name: "Shuffle" }).click()]) {
    await change();
    await expect(roseBorder).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(roseBorder).toHaveCount(1);
  }
  await page.locator("#preset-strip").getByRole("radio", { name: "Snapshots" }).click();
  await expect(choice(page, "Frame", "Paper")).toBeChecked(); // The controls show what the preset has.
});

test("cropping in a frame works on the photo in it, not on the paper", async ({ page }) => {
  const sizes = [[800, 1600], [1600, 800]] as const;
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, sizes.map(([width, height], i) => ({ name: `${i}.jpg`, width, height, topColor: "#d02020", color: "#2050d0" }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await page.locator("aside > details > summary", { hasText: "Photo style" }).click();
  await choice(page, "Frame", "Paper").click();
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
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 }); // The page can stand still until all previews are drawn (#409).
  await page.locator("aside > details > summary", { hasText: "Photo style" }).click();
}

function choice(page: Page, group: "Shadow" | "Frame", name: string): Locator {
  return page.locator(group === "Shadow" ? "#shadow" : "#frame").getByRole("radio", { name, exact: true });
}

/** The chosen color has an outline that can be seen, and no other one has. */
async function expectColor(page: Page, name: string): Promise<void> {
  await expect(page.locator(`#frame-${name} button`)).toHaveCSS("outline-style", "solid");
  await expect(page.locator("#frame-color").getByRole("option", { selected: true })).toHaveCount(1);
}

test("every new frame can be chosen, comes back in the next visit, and says what it leaves out around circles", async ({ page }) => {
  await start(page, 5);
  const summary = page.locator("#photo-style-summary");
  for (const [name, hasColor] of [["Double", true], ["Framed", true], ["Film", false], ["Stamp", false], ["Tape", true], ["Torn", false]] as const) {
    await choice(page, "Frame", name).click();
    await expect(summary).toContainText(new RegExp(name, "i"));
    await expect(page.locator("#frame-note")).toBeHidden();
    await expect(page.locator("#frame-color")).toBeVisible({ visible: hasColor });
  }
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(summary).toContainText(/torn/i, { timeout: 20_000 });
  const [circles, tape] = [page.getByRole("radio", { name: "Circles", exact: true }), choice(page, "Frame", "Tape")];
  if (!(await circles.isVisible())) await page.locator("aside > details > summary", { hasText: "Layout" }).click();
  await circles.click();
  if (!(await tape.isVisible())) await page.locator("aside > details > summary", { hasText: "Photo style" }).click();
  await tape.click();
  await expect(page.locator("#frame-note")).toHaveText("Circles have this frame without tape. Photos with straight sides have it.");
  await choice(page, "Frame", "Film").click();
  await expect(page.locator("#frame-note")).toHaveText("Circles have this frame without holes. Photos with straight sides have them.");
});
