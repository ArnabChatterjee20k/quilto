import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { adjusting } from "./adjusting.ts";
import { generatePhotos } from "./generated-photos.ts";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

test("a number beside a slider can be typed, stays within the room there is, and is one undo step", async ({ page }) => {
  await start(page, 6);
  const summary = page.locator("#adjust-summary");
  await openAdjust(page);
  await expect(page.locator("aside > details[open]")).toHaveCount(1);
  const [padding, border] = [page.getByLabel("Padding as a number"), page.getByLabel("Border as a number")];
  await padding.fill("40");
  await padding.press("Enter");
  await expect(summary).toHaveText("Padding 40 · Gap 14");
  await border.fill("4");
  await border.press("Enter");
  await expect(summary).toHaveText("Padding 40 · Border 4 · Gap 14"); // The gap is the preset's, so it can be cut off.
  await expect(page.getByRole("slider", { name: "Padding" })).toHaveJSProperty("value", "40");
  await padding.fill("9999");
  await padding.press("Enter");
  await expect(padding).toHaveValue("140");
  await padding.fill("");
  await padding.press("Enter");
  await expect(padding).toHaveValue("140");
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toHaveAttribute("title", "Undo: Padding");
  await undo.click();
  await expect(padding).toHaveValue("40");
  await expect(undo).toHaveAttribute("title", "Undo: Border");
  await undo.click();
  await undo.click();
  await expect(summary).toHaveText("Padding 56 · Gap 14");
  await expect(undo).toHaveAttribute("title", "Undo: Add 6 photos");
});

test("Reset and a tap on a name bring back what the preset had, also after a reload", async ({ page }) => {
  await start(page, 6);
  await page.locator("#preset-strip").getByRole("radio", { name: "Snapshots" }).click();
  const [summary, frame, reset] = [page.locator("#adjust-summary"), page.locator("#photo-style-summary"), page.getByRole("button", { name: "Reset", exact: true })];
  const names = ["Padding", "Border", "Corners", "Shadow"] as const; // Its photos overlap, so there is no gap.
  await adjusting(page, "Padding");
  await expect(frame).toHaveText("Paper");
  await expect(reset).toBeHidden();
  const before = (await summary.textContent())!;
  for (const name of names) {
    const { number, back } = await adjusting(page, name);
    await expect(back).toHaveAttribute("aria-disabled", "true");
    await number.fill("3");
    await number.press("Enter");
    await expect(back).toHaveAttribute("aria-disabled", "false");
    await expect(reset).toBeVisible();
  }
  const changed = (await summary.textContent())!;
  expect(changed).not.toBe(before);
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("6 photos", { timeout: 20_000 });
  await adjusting(page, "Padding");
  const undo = page.getByRole("button", { name: "Undo" });
  await reset.click();
  await expect(summary).toHaveText(before);
  await expect(frame).toHaveText("Paper");
  await expect(reset).toBeHidden();
  await expect(page.locator("#adjust-section > summary")).toBeFocused();
  await expect(undo).toHaveAttribute("title", "Undo: Reset");
  await undo.click();
  await expect(summary).toHaveText(changed);
  for (const name of names) await (await adjusting(page, name)).back.click();
  await expect(summary).toHaveText(before);
  await expect(reset).toBeHidden();
});

test("after Reset or a tap on a name, the spaces follow the number of photos again", async ({ page }) => {
  await start(page, 6);
  await page.locator("#preset-strip").getByRole("radio", { name: "Exhibition" }).click();
  const [padding, gap] = [await adjusting(page, "Padding"), await adjusting(page, "Gap")];
  await expect(padding.number).not.toHaveValue("56"); // The one of a new collage, until the preset is shown.
  const [first, change] = [await padding.number.inputValue(), async () => {
    await gap.number.fill("3");
    await gap.number.press("Enter");
  }];
  await change();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 54 }, (_, i) => ({ name: `more ${i}.jpg`, width: 90, height: 60, color: `hsl(${i * 7} 50% 40%)` }))));
  await expect(page.locator("#photo-count")).toHaveText("60 photos", { timeout: 20_000 });
  await expect.poll(async () => Number(await padding.number.inputValue())).toBeLessThan(Number(first));
  await expect(page.getByRole("button", { name: "Reset", exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(padding.number).toHaveValue(first);
  await page.getByRole("button", { name: "Undo" }).click(); // Before Reset, with a gap of the person's own.
  await gap.back.click();
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 54 }, (_, i) => ({ name: `other ${i}.jpg`, width: 60, height: 90, color: `hsl(${i * 7} 50% 60%)` }))));
  await expect(page.locator("#photo-count")).toHaveText("60 photos", { timeout: 20_000 });
  await expect.poll(async () => Number(await padding.number.inputValue())).toBeLessThan(Number(first));
});

test("a border at 0 is none, and the slider sets the width of the photo frame that is chosen", async ({ page }) => {
  await start(page, 4);
  await page.locator("aside > details > summary", { hasText: "Photo frame" }).click();
  const [paper, frame] = [page.locator("#frame").getByRole("radio", { name: "Paper" }), page.locator("#photo-style-summary")];
  await paper.click();
  const { slider, track, number } = await adjusting(page, "Border");
  await expect(number).toHaveValue("8");
  const { number: shadow } = await adjusting(page, "Shadow");
  await expect(shadow).toHaveValue("35");
  await number.fill("0");
  await number.press("Enter");
  await expect(shadow).toHaveValue("0"); // It came with the paper.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(shadow).toHaveValue("35");
  await slider.press("ArrowRight");
  await expect(number).toHaveValue("8.5");
  await expect(paper).toBeChecked();
  // To nothing and back in one drag: the paper is still there.
  await track.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await track.boundingBox())!;
  await page.mouse.move(x + width * 0.3, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x - 20, y + height / 2, { steps: 4 });
  await expect(number).toHaveValue("0");
  await expect(frame).toHaveText("None");
  await page.mouse.move(x + width * 0.5, y + height / 2, { steps: 4 });
  await expect(frame).toHaveText("Paper");
  await page.mouse.move(x - 20, y + height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(frame).toHaveText("None");
  await slider.press("ArrowRight");
  await expect(frame).toHaveText("Border");
});

test("each layout shows only the sliders that do something there, and Reset is there for those", async ({ page }) => {
  await start(page, 4);
  const names = page.locator(".adjusted:visible .back"), reset = page.getByRole("button", { name: "Reset", exact: true });
  const { number: gap } = await adjusting(page, "Gap");
  await expect(names).toHaveText(["Padding", "Gap", "Border", "Corners", "Shadow"]);
  await gap.fill("20");
  await gap.press("Enter");
  await expect(reset).toBeVisible();
  for (const [layout, shown] of [
    ["Scatter", ["Padding", "Border", "Corners", "Shadow"]], ["Circles", ["Padding", "Gap", "Border", "Shadow"]],
    ["Shape", ["Padding", "Gap", "Border", "Corners"]], ["Photomosaic", ["Padding", "Gap", "Corners"]], ["Freeform", ["Border", "Corners", "Shadow"]],
  ] as const) {
    await page.getByRole("radio", { name: "Rows", exact: true }).click();
    await page.getByRole("radio", { name: layout, exact: true }).click();
    await expect(names, layout).toHaveText(shown);
    await expect(reset, layout).toBeVisible({ visible: layout === "Circles" || layout === "Shape" });
  }
});

test("everything in the settings that opens has an arrow in its row, which points up while it is open", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await start(page, 4);
  await adjusting(page, "Border");
  await page.getByLabel("Border as a number").fill("5");
  await page.getByLabel("Border as a number").press("Enter");
  const arrowOf = (opener: Element) => {
    const { transform, width, borderRightWidth, transitionDuration } = getComputedStyle(opener, "::after");
    return { points: parseFloat(width) > 5 && borderRightWidth === "2px" ? (new DOMMatrix(transform).b > 0 ? "down" : "up") : "nowhere", turns: transitionDuration.split(",").every((time) => parseFloat(time) === 0) ? "at once" : "slowly" };
  };
  const sections = page.locator("aside > details:visible");
  expect(await sections.count()).toBeGreaterThan(7);
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 700 });
    if (width === 320) await showSettings(page);
    for (const section of await sections.all()) {
      const line = section.locator("> summary");
      if (!(await line.isVisible())) continue; // Tabs open these on a phone.
      for (const isOpen of [true, false]) {
        await section.evaluate((details: HTMLDetailsElement, isOpen) => (details.open = isOpen), isOpen);
        expect(await line.evaluate(arrowOf)).toEqual({ points: isOpen ? "up" : "down", turns: "at once" });
      }
      // What is chosen ends before the arrow.
      expect(await line.evaluate((summary) => summary.getBoundingClientRect().right - summary.querySelector(".summary")!.getBoundingClientRect().right)).toBeGreaterThan(25);
    }
  }
  await adjusting(page, "Border");
  const color = page.locator("#show-frame-color");
  expect((await color.locator("i").evaluate(arrowOf)).points).toBe("down");
  await color.click();
  expect((await color.locator("i").evaluate(arrowOf)).points).toBe("up");
  expect((await page.locator("#show-size").evaluate(arrowOf)).points).toBe("down");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("Adjust is in sight when the settings open, and all its sliders, Reset and the collage when it is open", async ({ page }) => {
    await start(page, 9);
    await showSettings(page);
    const line = page.locator("#adjust-section > summary");
    await expect(line).toBeInViewport({ ratio: 1 });
    await openAdjust(page);
    await page.getByLabel("Padding as a number").fill("40");
    await page.getByLabel("Padding as a number").press("Enter");
    for (const name of ["Padding", "Gap", "Border", "Corners", "Shadow"]) await expect(page.getByLabel(`${name} as a number`)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Reset", exact: true })).toBeInViewport({ ratio: 0.8 });
    const [collage, panel] = [(await page.locator("#collage").boundingBox())!, (await page.locator("aside").boundingBox())!];
    expect(panel.y - collage.y).toBeGreaterThan(300);
    // What is seen first also gets the focus first.
    await page.locator("#size-section > summary").focus();
    await page.keyboard.press("Tab");
    await expect(line).toBeFocused();
  });

  test("a finger moves the sliders in a window of 320 px, where every number can be typed", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await start(page, 4);
    await showSettings(page);
    await openAdjust(page);
    for (const name of ["Padding", "Gap", "Border", "Corners", "Shadow"] as const) {
      const { track, number } = await adjusting(page, name);
      await track.scrollIntoViewIfNeeded();
      const { x, y, width, height } = (await track.boundingBox())!;
      expect(width).toBeGreaterThan(80);
      expect(height).toBeGreaterThanOrEqual(40);
      const before = await number.inputValue();
      await page.touchscreen.tap(x + width * 0.7, y + height / 2);
      await expect(number).not.toHaveValue(before);
      await number.tap();
      await number.fill("7");
      await number.press("Enter");
      await expect(number).toHaveValue("7");
    }
    await expect(page.locator("#adjust-summary")).toHaveText("Padding 7 · Gap 7 · Border 7 · Corners 7 · Shadow 7");
  });
});

async function showSettings(page: Page): Promise<void> {
  await page.locator("#panel-choice").getByRole("radio", { name: "Settings" }).click();
}

async function openAdjust(page: Page): Promise<void> {
  await page.locator("#adjust-section > summary").click();
}

async function start(page: Page, count: number): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color: `hsl(${i * 70} 50% 50%)` }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
}

test("Border gets thick with many photos and is kept, and at the number of a preset it is again as that has it", async ({ page }) => {
  test.slow();
  await start(page, 40);
  const { slider, number } = await adjusting(page, "Border");
  await slider.press("End");
  await expect(number).toHaveValue("24");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#picked-ring")).toBeVisible();
  const photo = (await page.locator("#picked-ring").boundingBox())!;
  /** Straight below the middle of its upper edge, as a part of its short side. */
  const isDark = async (part: number) => {
    const shot = await page.screenshot({ clip: { x: photo.x + photo.width / 2, y: photo.y + Math.min(photo.width, photo.height) * part, width: 1, height: 1 } });
    return page.evaluate(async (image) => {
      const context = new OffscreenCanvas(1, 1).getContext("2d")!;
      context.drawImage(await createImageBitmap(await (await fetch(image)).blob()), 0, 0);
      return Math.max(...context.getImageData(0, 0, 1, 1).data.slice(0, 3)) < 60;
    }, `data:image/png;base64,${shot.toString("base64")}`);
  };
  await expect.poll(() => isDark(0.09)).toBe(true);
  await expect.poll(() => isDark(0.16)).toBe(false);
  await page.keyboard.press("Escape");

  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("40 photos", { timeout: 20_000 });
  await expect((await adjusting(page, "Border")).number).toHaveValue("24");

  // The line and the field say the same, and going back to the preset's number is no change.
  await page.locator("#preset-strip").getByRole("radio", { name: "Love", exact: true }).click();
  const summary = page.locator("#adjust-summary"), reset = page.getByRole("button", { name: "Reset", exact: true });
  await expect(summary).not.toContainText("Border 24 ·"); // The preset has come.
  const first = Number(await number.inputValue());
  await expect(summary).toContainText(`Border ${first} ·`);
  await expect(reset).toBeHidden();
  await slider.press("ArrowRight");
  await expect(number).toHaveValue(`${first + 0.5}`);
  await expect(reset).toBeVisible();
  await slider.press("ArrowLeft");
  await expect(number).toHaveValue(`${first}`);
  await expect(reset).toBeHidden();
});
