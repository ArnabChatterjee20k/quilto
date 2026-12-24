import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { photoLooks } from "@quilto/engine";
import { generatePhotos } from "./generated-photos.ts";

test.use({ actionTimeout: 20_000 }); // The first change of colors can take seconds on software graphics (#409).

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c33", "#3a3", "#33c"].map((color, i) => ({ name: `${i}.jpg`, width: 1200, height: 800, color }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 }); // The page can stand still until all previews are drawn (#409).
  await open(page);
});
test.afterEach(() => expect(pageErrors).toEqual([]));

test("a look changes all photos and can be changed further, each in one undo step", async ({ page }) => {
  test.slow();
  const summary = page.locator("#photo-colors-summary");
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(summary).toHaveText("Original");
  await look(page, "Black and white").click();
  await expect(summary).toHaveText("Black and white");
  await expect.poll(() => mostColor(page), { timeout: 15_000 }).toBeLessThan(6);
  await expect(slider(page, "Saturation")).toHaveValue("-100");

  await expect(slider(page, "Warmth")).toBeDisabled(); // It would change nothing.
  await expect(page.locator("#no-warmth")).toHaveText("Black and white photos have no warmth to change.");

  await slider(page, "Fade").focus();
  await page.keyboard.down("ArrowRight");
  for (let i = 0; i < 3; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect(slider(page, "Fade")).toHaveValue("4");
  await expect(summary).toHaveText("Your own");
  await expect(page.locator("#photo-looks").getByRole("radio", { checked: true })).toHaveCount(0);
  await undo.click();
  await expect(look(page, "Black and white")).toBeChecked();
  await undo.click();
  await expect(look(page, "Original")).toBeChecked();
  await expect.poll(() => mostColor(page)).toBeGreaterThan(100);
  await expect(slider(page, "Warmth")).toBeEnabled();
  await expect(page.locator("#no-warmth")).toBeHidden();
});

test("a preset and Shuffle keep the colors of the photos, and so does the next visit", async ({ page }) => {
  test.slow();
  await look(page, "Vivid").click();
  await expect(page.locator("#preset-name")).toHaveText("Gallery"); // It is still that preset.
  await page.locator("#preset-strip").getByRole("radio", { name: "Snapshots" }).click();
  await expect(look(page, "Vivid")).toBeChecked();
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(look(page, "Vivid")).toBeChecked();
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 10_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 }); // The page can stand still until all previews are drawn (#409).
  await open(page);
  await expect(look(page, "Vivid")).toBeChecked();
  await expect(slider(page, "Contrast")).toHaveValue("30");
});

test("a slider that goes both ways is filled from its middle, and Warmth keeps its value while there is no color", async ({ page }) => {
  const filled = (name: string) => page.locator(`#${name} ui-slider-track`).evaluate((track) => {
    const stops = [...getComputedStyle(track).backgroundImage.matchAll(/([\d.]+)%/g)].map(([, percent]) => Number(percent));
    return [Math.min(...stops), Math.max(...stops)];
  });
  expect(await filled("warmth")).toEqual([50, 50]);
  await slider(page, "Warmth").focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await expect.poll(() => filled("warmth")).toEqual([50, 52]);
  await slider(page, "Saturation").focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowLeft");
  await expect.poll(() => filled("saturation")).toEqual([49, 50]);
  await page.keyboard.press("Home");
  await expect(slider(page, "Warmth")).toBeDisabled();
  await expect(slider(page, "Warmth")).toHaveValue("4");
  await page.keyboard.press("ArrowRight");
  await expect(slider(page, "Warmth")).toBeEnabled();
  await expect(slider(page, "Warmth")).toHaveValue("4");
});

test("every look is shown on the person's own photo", async ({ page }) => {
  const middles = () => page.locator("#photo-looks canvas").evaluateAll((canvases) =>
    (canvases as HTMLCanvasElement[]).map((canvas) => [...canvas.getContext("2d")!.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data]));
  // They are drawn just after the section opens. The first photo is red.
  await expect.poll(async () => { const [red, green, blue] = (await middles())[0]!; return red! - Math.max(green!, blue!); }).toBeGreaterThan(100);
  const pictures = await middles();
  expect(pictures).toHaveLength(photoLooks.length + 1);
  expect(new Set(pictures.map(String)).size).toBe(pictures.length);
});

test("opening the section gets the graphics ready for the first change of the colors", async ({ page }) => {
  test.slow();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await open(page); // Closed, and the page starts anew.
  await page.addInitScript(() => {
    const { linkProgram } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.linkProgram = function (program) {
      const { dataset } = document.body;
      if ((this.canvas as HTMLElement).id === "collage") dataset.programs = `${Number(dataset.programs ?? 0) + 1}`;
      linkProgram.call(this, program);
    };
  });
  await page.goto("/?stats");
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  const programs = () => page.evaluate(() => Number(document.body.dataset.programs));
  const before = await programs();
  await open(page);
  await expect.poll(programs).toBe(before + 2); // The previews need the second one, for photos with a shadow or a frame.
  const afterChange = await page.evaluate(async () => {
    const { renderer } = window;
    const { draw } = renderer;
    const drawn = new Promise<string | undefined>((resolve) => {
      renderer.draw = () => {
        draw();
        resolve(document.body.dataset.programs);
      };
    });
    document.querySelectorAll<HTMLElement>("#photo-looks [role=radio]")[2]!.click();
    return drawn;
  });
  expect(Number(afterChange)).toBe(before + 2);
  await expect(page.locator("#photo-colors-summary")).not.toHaveText("Original");
});

const open = (page: Page) => page.locator("aside > details > summary", { hasText: "Photo colors" }).click();
const look = (page: Page, name: string) => page.locator("#photo-looks").getByRole("radio", { name, exact: true });
const slider = (page: Page, name: string) => page.locator("#photo-colors-section").getByRole("slider", { name });

/** The largest difference between a pixel's channels on the collage. */
async function mostColor(page: Page): Promise<number> {
  const screen = (await page.locator("#collage").screenshot()).toString("base64");
  return page.evaluate(async (screen) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${screen}`)).blob());
    // Only the middle: controls lie over the edges.
    const [width, height] = [bitmap.width >> 1, bitmap.height >> 1];
    const context = new OffscreenCanvas(width, height).getContext("2d")!;
    context.drawImage(bitmap, -bitmap.width / 4, -bitmap.height / 4);
    const { data } = context.getImageData(0, 0, width, height);
    let most = 0;
    for (let i = 0; i < data.length; i += 4) most = Math.max(most, Math.max(data[i]!, data[i + 1]!, data[i + 2]!) - Math.min(data[i]!, data[i + 1]!, data[i + 2]!));
    return most;
  }, screen);
}
