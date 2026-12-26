import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos, taken } from "./generated-photos.ts";
import { openKeyboard } from "./phone-keyboard.ts";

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
  await expect(page.locator("#shape-note")).toContainText("Up to 4 letters");
  await page.keyboard.type("á9");
  await expect(field).toHaveValue("MI♥Á");
  await expect(page.locator("#shape-few")).toContainText("so 20 or more");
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
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(summary).toContainText("Shape", { timeout: 20_000 });
  await section(page, "Layout");
  await expect(field).toHaveValue("MI♥Á");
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
  await section(page, "Photo style");
  await expect(page.locator("#shadow")).toBeHidden();
  await expect(page.locator("#shadow-note")).toContainText("no shadows");
  await page.locator("#frame").getByRole("radio", { name: "Film", exact: true }).click();
  await expect(page.locator("#frame-note")).toHaveText("This frame needs photos with four corners. In a shape it is plain, without holes.");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await section(page, "Text");
  await expect(page.locator("#caption-hidden")).toContainText("no captions");
});

test("This way goes from the oldest photo to the newest, as a part of choosing it", async ({ page }) => {
  // Red ones are the oldest and blue ones the newest, but they come in another order.
  const photos = await generatePhotos(page, Array.from({ length: 20 }, (_, i) => ({ name: `${i}.jpg`, width: 300, height: 300, color: i % 2 ? "#e02020" : "#2040e0" })));
  await page.locator("#choose-photos").setInputFiles(photos.map((photo, i) => taken(photo, `${i % 2 ? 2019 : 2024}:05:${String(i + 1).padStart(2, "0")} 12:00:00`)));
  await expect(page.locator("#status")).toContainText("Added 20 photos", { timeout: 20_000 });
  await page.locator("#preset-strip").getByRole("radio", { name: "This way" }).click();
  /** Of red and blue pixels, how much is red in the left and in the right third. */
  const red = () => page.locator("#collage").screenshot().then((shot) => page.evaluate(async (base64) => {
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
  await expect.poll(async () => { const [left, right] = await red(); return left! > 0.95 && right! < 0.05; }).toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#preset-strip").getByRole("radio", { name: "Gallery" })).toBeChecked();
  await section(page, "Layout");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(form(page, "Arrow")).toBeChecked();
  await expect.poll(async () => (await red())[0]! > 0.95).toBe(true);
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

test("the button beside the presets takes the field in the settings when that is in sight", async ({ page }) => {
  await start(page, 12);
  await section(page, "Layout");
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
    await expect(page.locator("#own-letters #shape-note")).toHaveText("Numbers, letters, & and ♥");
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
    await page.getByRole("checkbox", { name: "Keep background" }).tap();
    await preset.tap();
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
    await expect(note).toHaveText("Numbers, letters, & and ♥");
    await page.keyboard.type("ế");
    await expect(field).toHaveValue("ÉE");
    await expect(note).toHaveText("Ế becomes E: it can’t have this accent yet.");
    await page.keyboard.type("v");
    await expect(field).toHaveValue("ÉEV");
    await expect(note).toContainText("this accent"); // Somebody who types fast can still read it.
    await page.keyboard.press("Enter");
    await page.locator("#change-letters").tap();
    await expect(note).toHaveText("Numbers, letters, & and ♥");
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
