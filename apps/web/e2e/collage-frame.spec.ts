import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const { QUILTO_PICTURES } = process.env;
let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

test("a frame around the collage has only its own settings, is one step to undo, and is there in the next visit", async ({ page }) => {
  await start(page, 6);
  const summary = page.locator("#collage-frame-summary");
  await expect(summary).toHaveText("None");
  await openSection(page);
  const width = page.getByRole("slider", { name: "Width of the frame", exact: true });
  const words = page.locator("#collage-frame-title");
  await expect(width).toBeHidden();
  for (const name of ["Thin line", "White border", "Soft glass", "Print", "Mac window", "Windows window", "Browser", "Old computer", "Double line", "Wood"]) {
    await kind(page, name).click();
    await expect(summary).toHaveText(name);
    await expect(width).toBeVisible();
    await expect(words).toBeVisible({ visible: /Print|window|Browser|computer/.test(name) });
    await expect(page.locator("#collage-frame-tone")).toBeVisible({ visible: /window|Browser/.test(name) });
    await expect(page.locator("#collage-frame")).toBeVisible();
  }
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(summary).toHaveText("Double line");
  await page.getByRole("button", { name: "Redo" }).click();
  const before = Number(await valueOf(width));
  await width.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect.poll(() => valueOf(width)).toBe(`${before + 4}`);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => valueOf(width)).toBe(`${before}`);
  await page.getByRole("button", { name: "Redo" }).click();

  await kept(page);
  await page.reload();
  await expect(summary).toHaveText("Wood", { timeout: 20_000 });
  await openSection(page);
  await expect.poll(() => valueOf(width)).toBe(`${before + 4}`);
  await kind(page, "None").click();
  await expect(page.locator("#collage-frame")).toBeHidden();
  await kind(page, "Wood").click();
  await expect.poll(() => valueOf(width)).toBe(`${before + 4}`); // As it was.
});

test("words on a print are read out, are one step to undo, and come back with it", async ({ page }) => {
  await start(page, 4);
  await openSection(page);
  await kind(page, "Print").click();
  const words = page.getByRole("textbox", { name: "Words on the frame" });
  const collage = page.locator("#collage");
  await words.click();
  await page.keyboard.type("Summer in Lisbon ");
  await expect(collage).toHaveAccessibleName(/On its frame: Summer in Lisbon$/);
  await page.keyboard.press("Enter");
  await expect(words).toHaveValue("Summer in Lisbon");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(words).toHaveValue("");
  await expect(collage).not.toHaveAccessibleName(/On its frame/);
  await page.getByRole("button", { name: "Redo" }).click();
  await kind(page, "None").click();
  await expect(collage).not.toHaveAccessibleName(/On its frame/);
  await kind(page, "Print").click();
  await expect(words).toHaveValue("Summer in Lisbon");
  await expect(words).toHaveAttribute("maxlength", "80");
});

test("a preset takes the frame away, but not while the background is kept", async ({ page }) => {
  await start(page, 6);
  await openSection(page);
  await kind(page, "White border").click();
  const summary = page.locator("#collage-frame-summary");
  await page.locator("#preset-strip").getByRole("radio").nth(3).click();
  await expect(summary).toHaveText("None");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(summary).toHaveText("White border");
  await page.getByRole("checkbox", { name: "Keep background" }).click();
  await page.locator("#preset-strip").getByRole("radio").nth(5).click();
  await expect(summary).toHaveText("White border");
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(summary).toHaveText("White border");
});

test("window bars have one switch for light and dark, and keep their words", async ({ page }) => {
  await start(page, 4);
  await openSection(page);
  await kind(page, "Browser").click();
  await page.getByRole("textbox", { name: "Words on the tab" }).fill("Our summer");
  await page.getByRole("textbox", { name: "Words in the address field" }).fill("lisbon");
  await expect(page.locator("#collage")).toHaveAccessibleName(/On its frame: Our summer, lisbon$/);
  await page.locator("#collage-frame-tone").getByRole("radio", { name: "Dark" }).click();
  await kind(page, "Mac window").click();
  await expect(page.getByRole("textbox", { name: "Words in the bar" })).toHaveValue("Our summer");
  await expect(page.locator("#collage-frame-tone").getByRole("radio", { name: "Light" })).toBeChecked();
  await kind(page, "Browser").click();
  await expect(page.locator("#collage-frame-tone").getByRole("radio", { name: "Dark" })).toBeChecked();
});

test("thin lines are dark or light, whichever can be seen, until a color is chosen", async ({ page }) => {
  await start(page, 4);
  await openSection(page);
  await kind(page, "Thin line").click();
  const color = page.locator("#collage-frame-color");
  const chosen = () => color.evaluate((picker) => (picker as unknown as { value: string }).value.slice(0, 7).toLowerCase());
  const first = await chosen();
  await page.locator("#collage-frame-gold button").click();
  await expect.poll(chosen).toBe("#d6b271");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(chosen).toBe(first);
});

/** For people to look at: `QUILTO_PICTURES` is a folder. */
test("pictures of the frames on a phone", async ({ page }) => {
  test.skip(!QUILTO_PICTURES, "only for looking");
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page, 9);
  await page.locator("#preset-strip").getByRole("radio").nth(3).click();
  await page.locator("#panel-choice").getByText("Settings", { exact: true }).click();
  await openSection(page);
  for (const size of ["Photo 3:2", "Story 9:16"]) {
    await page.locator("#size-section > summary").click();
    await page.locator(`#size [value="${size}"]`).click();
    await openSection(page);
    await page.waitForTimeout(500);
    await page.locator("#collage-frame-kind").screenshot({ path: `${QUILTO_PICTURES}/tiles.png` });
    for (const name of ["Mac window", "Windows window", "Browser", "Old computer", "Print", "Thin line", "Soft glass", "Wood"]) for (const tone of ["Light", "Dark"]) {
      if (tone === "Dark" && !/window|Browser/.test(name)) continue;
      await kind(page, name).click();
      const title = page.locator("#collage-frame-title");
      if (await title.isVisible()) await title.fill("Summer 2026");
      if (name === "Browser") await page.locator("#collage-frame-address").fill("summer-in-lisbon");
      if (/window|Browser/.test(name)) await page.locator("#collage-frame-tone").getByRole("radio", { name: tone }).click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${QUILTO_PICTURES}/${size.slice(-4).trim().replace(":", "x")}-${name.replace(" ", "-")}-${tone}.png` });
    }
  }
});

async function start(page: Page, count: number): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: i % 3 ? 1200 : 800, height: i % 3 ? 800 : 1200, color: `hsl(${i * 40} 50% 50%)` }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 }); // The page can stand still until all previews are drawn (#409).
}

const openSection = (page: Page) => page.locator("#collage-frame-section > summary").click();
const kind = (page: Page, name: string): Locator => page.locator("#collage-frame-kind").getByRole("radio", { name, exact: true });
const valueOf = async (slider: Locator) => (await slider.getAttribute("aria-valuenow")) ?? (await slider.inputValue());

async function kept(page: Page): Promise<void> {
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
}
