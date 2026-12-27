import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { openFrames } from "./frames.ts";
import { generatePhotos } from "./generated-photos.ts";
import { kept } from "./kept.ts";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

test("a frame around the collage has only its own settings, is one step to undo, and is there in the next visit", async ({ page }) => {
  test.slow(); // It goes through all frames.
  await start(page, 6);
  const summary = page.locator("#collage-frame-summary");
  await expect(summary).toHaveText("None");
  await openSection(page);
  const width = page.getByRole("slider", { name: "Width of the collage frame", exact: true });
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
  await expect(summary).toHaveText("Wood");
  const before = 44;
  await expect.poll(() => valueOf(width)).toBe(`${before}`); // The slider follows a moment after the name.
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

test("the person's frame stays with each preset, also as it came, until it is None", async ({ page }) => {
  await start(page, 6);
  await openSection(page);
  await kind(page, "White border").click();
  const summary = page.locator("#collage-frame-summary");
  const names = page.locator("#preset-name");
  for (const n of [3, 5]) {
    const before = await names.textContent();
    await page.locator("#preset-strip").getByRole("radio").nth(n).click();
    await expect(names).not.toHaveText(before!);
    await expect(summary).toHaveText("White border");
  }
  await expect(summary).toHaveText("White border");
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(summary).toHaveText("White border");
  await kind(page, "None").click();
  await page.locator("#preset-strip").getByRole("radio").nth(3).click();
  await expect(summary).toHaveText("None");
});

test("inside of a frame, the small picture of a preset on a blurred photo looks like its collage", async ({ page }) => {
  test.slow();
  await start(page, 4);
  await openSection(page);
  await kind(page, "Browser").click();
  const preset = page.locator("#preset-strip").getByRole("radio", { name: "Daydream" });
  await preset.click();
  await expect(page.locator("#preset-name")).toHaveText("Daydream");
  await expect(page.locator("#collage-frame-summary")).toHaveText("Browser");
  const difference = async () => {
    const collage = await page.locator("#collage").screenshot();
    return preset.locator("canvas").evaluate(async (small: HTMLCanvasElement, bytes) => {
      const { width, height } = small;
      const stage = await createImageBitmap(new Blob([Uint8Array.from(atob(bytes), (letter) => letter.charCodeAt(0))]));
      const context = new OffscreenCanvas(stage.width, stage.height).getContext("2d")!;
      context.drawImage(stage, 0, 0);
      // Where the collage begins and ends on the stage around it.
      const ends = (length: number, colorAt: (i: number) => Uint8ClampedArray) => {
        const isStage = (i: number) => colorAt(i).every((value, channel) => Math.abs(value - colorAt(0)[channel]!) < 4);
        const all = Array.from({ length }, (_, i) => i).filter((i) => !isStage(i));
        return [all[0]!, all.at(-1)! + 1] as const;
      };
      const [left, right] = ends(stage.width, (x) => context.getImageData(x, stage.height >> 1, 1, 1).data);
      const [top, bottom] = ends(stage.height, (y) => context.getImageData(stage.width >> 1, y, 1, 1).data);
      const whole = await createImageBitmap(stage, left, top, right - left, bottom - top, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
      const read = (image: CanvasImageSource) => {
        const context = new OffscreenCanvas(width, height).getContext("2d")!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, width, height).data;
      };
      const [one, other] = [read(small), read(whole)];
      return one.filter((value, i) => Math.abs(value - other[i]!) > 40).length / one.length; // Lines are thinner in it.
    }, collage.toString("base64"));
  };
  await expect.poll(difference, { timeout: 20_000 }).toBeLessThan(0.012); // With the photos placed as without the frame, it was 0.022.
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
  // The same words have other letters in an old game, so that font has to come then.
  const isLoaded = (name: string) => page.evaluate((name) => [...document.fonts].some(({ family, status }) => family.includes(name) && status === "loaded"), name);
  expect(await isLoaded("courier-prime")).toBe(false);
  await kind(page, "Old game").click();
  await expect(page.locator("#collage-frame-title")).toHaveValue("Our summer");
  await expect.poll(() => isLoaded("courier-prime")).toBe(true);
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

test("the padding inside a frame is the look's own until somebody changes it, and Reset brings that back", async ({ page }) => {
  await start(page, 6);
  await openSection(page);
  await kind(page, "White border").click();
  await page.locator("#adjust-section > summary").click();
  const padding = page.getByRole("slider", { name: "Padding", exact: true }), reset = page.getByRole("button", { name: "Reset", exact: true });
  await expect(padding).toBeVisible();
  const before = await valueOf(padding);
  await expect(reset).toBeHidden();
  await padding.press("End");
  await expect(reset).toBeVisible();
  await expect.poll(() => valueOf(padding)).not.toBe(before);
  await reset.click();
  await expect.poll(() => valueOf(padding)).toBe(before);
  await expect(page.locator("#collage-frame-summary")).toHaveText("White border");
});

for (const [name, viewport] of [["phone", { width: 390, height: 844 }], ["phone with the browser's bars", { width: 390, height: 664 }], ["small phone", { width: 360, height: 640 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test("shows the settings of a frame below the row of frames as soon as it is chosen", async ({ page }) => {
      await start(page, 4);
      await page.getByRole("radio", { name: "Settings" }).tap();
      await openSection(page);
      const windowFrame = kind(page, "Mac window");
      await kind(page, "White border").tap();
      await expect(page.locator("#collage-frame-width")).toBeInViewport({ ratio: 1 });
      await windowFrame.tap();
      await expect(page.getByRole("textbox", { name: "Words in the bar" })).toBeInViewport();
      await page.getByRole("button", { name: "Undo" }).tap();
      await expect(kind(page, "White border")).toBeInViewport({ ratio: 1 });
      await page.getByRole("button", { name: "Redo" }).tap();
      await expect(windowFrame).toBeInViewport({ ratio: 1 });
      // Also one from the far end of the row, whose picture comes later.
      const cassette = kind(page, "Cassette");
      await cassette.tap();
      await expect(page.locator("#collage-frame-words-part input").first()).toBeInViewport();
      await page.getByRole("button", { name: "Undo" }).tap();
      await expect(windowFrame).toBeInViewport({ ratio: 1 });
      await expect(cassette).not.toBeInViewport();
      await page.getByRole("button", { name: "Redo" }).tap();
      await expect(cassette).toBeInViewport({ ratio: 1 });
      await page.getByRole("button", { name: "Undo" }).tap();
      await expect(windowFrame).toBeInViewport({ ratio: 1 });
      // Also after the section was closed.
      await page.locator("#collage-frame-kind").evaluate((row) => (row.scrollLeft = 0));
      await page.locator("#frames-section > summary").tap();
      await expect(page.locator("#frames-section")).not.toHaveAttribute("open");
      // Before anything else can happen, so that nothing moves away under a quick tap.
      expect(await page.locator("#frames-section > summary").evaluate(async (summary: HTMLElement) => {
        summary.click();
        await Promise.resolve();
        return document.querySelector("#collage-frame-kind")!.scrollLeft;
      })).toBeGreaterThan(0);
      await expect(windowFrame).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  });
}

async function start(page: Page, count: number): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: i % 3 ? 1200 : 800, height: i % 3 ? 800 : 1200, color: `hsl(${i * 40} 50% 50%)` }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 60_000 }); // The page can stand still until all previews are drawn (#409).
}

const openSection = (page: Page) => openFrames(page, "Whole collage");
const kind = (page: Page, name: string): Locator => page.locator("#collage-frame-kind").getByRole("radio", { name, exact: true });
const valueOf = async (slider: Locator) => (await slider.getAttribute("aria-valuenow")) ?? (await slider.inputValue());


test("the way to the border of photo frames ends where its slider is in sight, also with letters twice as large", async ({ page }) => {
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = "200%")));
  await page.setViewportSize({ width: 320, height: 568 });
  await start(page, 4);
  await openFrames(page, "Each photo");
  await page.locator("#frame").getByRole("radio", { name: "Print" }).click();
  await page.locator("#to-border").click();
  const border = page.getByRole("slider", { name: "Border", exact: true });
  await expect(border).toBeFocused();
  await page.waitForTimeout(500);
  await expect(page.locator("#frame-width-row")).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator("#frame-width-row ui-slider-control")).toBeInViewport({ ratio: 0.99 });
});
