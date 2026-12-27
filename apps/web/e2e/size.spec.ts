import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { kept } from "./kept.ts";

test.slow();

const colors = ["#c02020", "#20a040", "#2050d0", "#e0b020", "#8020c0"];

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, colors.map((color, i) => ({ name: `photo-${i}.jpg`, width: i % 2 ? 600 : 900, height: 700, color }))));
  await expect(page.locator("#status")).toHaveText("Added 5 photos", { timeout: 15_000 });
  await showSizes(page);
});

test("a size of one's own can be typed in every unit, turned, undone and found again", async ({ page }) => {
  const summary = page.locator("#size-summary");
  const tile = (name: string) => page.getByRole("radio", { name, exact: true });
  await expect(page.locator("#size-sides input, #size-unit").filter({ visible: true })).toHaveCount(0);
  await chooseOwn(page);
  await expectSides(page, "2400", "1600");
  await tile("Centimeters").click();
  await expectSides(page, "20.32", "13.55");
  await expect(summary).toHaveText("2400 × 1600 px"); // Looking at it in cm changes nothing.
  await type(page, "Width", "40");
  await expect(page.getByRole("textbox", { name: "Height", exact: true })).toBeFocused();
  await type(page, "Height", "30");
  await expect(tile("Your own")).toBeChecked();
  await expect(summary).toHaveText("40 × 30 cm");
  await expectShape(page, 4 / 3);

  await page.getByRole("button", { name: "Turn upright", exact: true }).click();
  await expect(page.getByRole("button", { name: "Turn sideways", exact: true })).toBeVisible();
  await expectSides(page, "30", "40");
  await expectShape(page, 3 / 4);
  await tile("Inches").click();
  await expectSides(page, "11.81", "15.75");
  await expect(summary).toHaveText("30 × 40 cm");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(summary).toHaveText("40 × 30 cm");
  await expectSides(page, "40", "30");

  // A size from the list has no numbers to change, and the own one is still there afterwards.
  await tile("A4").click();
  await expect(page.locator("#size-sides input, #size-unit").filter({ visible: true })).toHaveCount(0);
  await tile("Your own").click();
  await expect(summary).toHaveText("40 × 30 cm");
  await tile("Square").click();
  await expect(page.getByRole("button", { name: "Turn" })).toBeDisabled();
});

test("a usual poster is one press away, and stays picked when it is turned", async ({ page }) => {
  const summary = page.locator("#size-summary");
  const tile = (name: string) => page.getByRole("group", { name: "To print" }).getByRole("radio", { name, exact: true });
  await page.getByRole("radio", { name: "Story 9:16", exact: true }).click();
  await tile("50 × 70 cm").click();
  await expect(summary).toHaveText("50 × 70 cm");
  await expectShape(page, 5 / 7);
  const turn = page.getByRole("button", { name: "Turn" });
  await turn.click();
  await expect(summary).toHaveText("70 × 50 cm");
  await expectShape(page, 7 / 5);
  await expect(tile("70 × 50 cm")).toBeChecked();
  await expect(tile("50 × 70 cm")).toHaveCount(0);
  await turn.click();
  await expect(summary).toHaveText("50 × 70 cm");
  await turn.click();
  await tile("A3").click();
  await expect(summary).toHaveText("A3 landscape");
  await expect(tile("50 × 70 cm")).not.toBeChecked();
  await turn.click();
  await expect(summary).toHaveText("A3 portrait");
  await expect(tile("A3")).toBeChecked();
});

for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test(`at ${viewport.width} px, a print keeps the direction of the collage, and Turn stands beside it`, async ({ page }) => {
    await page.setViewportSize(viewport);
    if (viewport.width < 480) await page.locator("#panel-choice [value=settings]").click();
    const summary = page.locator("#size-summary");
    const prints = page.getByRole("group", { name: "To print" }).getByRole("radio");
    const turn = page.locator("#turn-size");
    await page.getByRole("radio", { name: "Wide 16:9", exact: true }).click();
    for (const [index, name] of [[0, "15 × 10 cm"], [3, "A4 landscape"], [8, "100 × 70 cm"]] as const) {
      await prints.nth(index).click();
      await expect(summary).toHaveText(name);
      await expect(turn).toHaveText("Turn upright");
      const [tile, button] = [(await prints.nth(index).boundingBox())!, (await turn.boundingBox())!];
      expect(button.y - tile.y - tile.height).toBeLessThan(12); // In the same row, or the next.
      if (viewport.width > 480) await turn.scrollIntoViewIfNeeded(); // The section scrolls in itself there, and choosing scrolls nothing.
      await expect(turn).toBeInViewport({ ratio: 0.99 });
      expect(await turn.evaluate(({ scrollWidth, clientWidth, scrollHeight, clientHeight }) => scrollWidth <= clientWidth && scrollHeight <= clientHeight)).toBe(true);
    }
    await turn.focus();
    await page.keyboard.press("Enter");
    await expect(summary).toHaveText("70 × 100 cm");
    await expect(turn).toBeFocused();
    await page.getByRole("radio", { name: "Square", exact: true }).click();
    await expect(turn).toBeDisabled();
    await prints.nth(0).click();
    await expect(summary).toHaveText("10 × 15 cm"); // A square has no direction to keep.
    await page.screenshot({ path: test.info().outputPath("sizes.png") });
  });
}

test("photo prints and cards come first among the prints, with their size in both units, and are found again", async ({ page }) => {
  const summary = page.locator("#size-summary");
  const prints = page.getByRole("group", { name: "To print" }).getByRole("radio");
  await expect(prints).toHaveText(["10 × 15 cm4 × 6 in", "13 × 18 cm5 × 7 in", "A514.8 × 21 cm 5.8 × 8.3 in", "A4", "A3", "30 × 40 cm", "50 × 70 cm", "60 × 80 cm", "70 × 100 cm"]);
  const names = await prints.evaluateAll((tiles) => tiles.map((tile) => tile.scrollWidth <= tile.clientWidth));
  expect(names).toEqual(names.map(() => true));
  await prints.nth(0).click();
  await expect(summary).toHaveText("15 × 10 cm");
  await page.getByRole("button", { name: "Turn upright" }).click();
  await expect(summary).toHaveText("10 × 15 cm");
  await expectShape(page, 1181 / 1772);
  await page.getByRole("button", { name: "Turn sideways" }).click();
  await expect(summary).toHaveText("15 × 10 cm");
  await expectShape(page, 1772 / 1181);
  await expect(prints.nth(0)).toBeChecked();
  await expect(prints.nth(0)).toHaveText("15 × 10 cm6 × 4 in");
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(summary).toHaveText("15 × 10 cm");
  await showSizes(page);
  await expect(prints.nth(0)).toBeChecked();
});

test("both numbers count together, so the collage never becomes a strip in between", async ({ page }) => {
  await chooseOwn(page);
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await page.evaluate(() => {
    const seen = new Set<string>();
    const edge = document.querySelector<HTMLElement>("#collage-edge")!;
    new MutationObserver(() => seen.add((parseFloat(edge.style.width) / parseFloat(edge.style.height)).toFixed(2))).observe(edge, { attributes: true });
    Object.assign(window, { shapesSeen: () => [...seen] });
  });
  const [width, height] = ["Width", "Height"].map((name) => page.getByRole("textbox", { name, exact: true })) as [Locator, Locator];
  await width.click();
  await page.keyboard.type("50");
  await height.click();
  await expect(width).toHaveValue("50");
  await expect(page.locator("#size-summary")).toHaveText("2400 × 1600 px");
  await page.keyboard.type("70");
  await page.locator("#size-section > summary").focus();
  await expect(page.locator("#size-summary")).toHaveText("50 × 70 cm");
  await expectShape(page, 5 / 7);
  const shapes = await page.evaluate(() => (window as unknown as { shapesSeen(): string[] }).shapesSeen());
  expect(shapes.filter((shape) => !["1.50", "0.71"].includes(shape))).toEqual([]);
  await page.getByRole("button", { name: "Undo" }).click(); // One step.
  await expect(page.locator("#size-summary")).toHaveText("2400 × 1600 px");
  await expectSides(page, "20.32", "13.55");

  // Turn and a size from the list don't lose what was typed, or bring it back later.
  await width.fill("50");
  await page.getByRole("button", { name: "Turn" }).click();
  await expectSides(page, "13.55", "50");
  await width.fill("60");
  await height.focus();
  await page.getByRole("radio", { name: "Square" }).click();
  await expect(page.locator("#size-summary")).toHaveText("Square");
  await page.locator("#size-section > summary").focus();
  await expect(page.locator("#size-summary")).toHaveText("Square");
});

test("Ctrl+Z takes back a number that waits for the other side first, and then the size", async ({ page }) => {
  const summary = page.locator("#size-summary");
  const [width, height] = ["Width", "Height"].map((name) => page.getByRole("textbox", { name, exact: true })) as [Locator, Locator];
  await page.getByRole("radio", { name: "Post 4:5" }).click();
  await chooseOwn(page);
  await expectSides(page, "1080", "1350");
  await width.fill("1700");
  await width.press("Enter");
  await expect(height).toBeFocused();
  await page.keyboard.press("Control+z");
  await expectSides(page, "1080", "1350");
  await expect(summary).toHaveText("1080 × 1350 px");
  await expect(height).toBeFocused();

  // With two, the one that was typed last goes first.
  await height.fill("1600");
  await width.click();
  await width.fill("1500");
  await height.click();
  await page.keyboard.press("Control+z");
  await expectSides(page, "1080", "1600");
  await page.keyboard.press("Control+z");
  await expectSides(page, "1080", "1350");
  await expect(summary).toHaveText("1080 × 1350 px");
  // The numbers stay there to go on typing, although the size is one of the list again.
  await page.keyboard.press("Control+z");
  await expect(summary).toHaveText("Post 4:5");
  await expect(height).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(summary).toHaveText("Photo 3:2");
  await expectSides(page, "2400", "1600");
  await page.locator("#size-section > summary").focus(); // Nothing is left that could still count.
  await expect(summary).toHaveText("Photo 3:2");
});

test("after several Ctrl+Z and Escape, both fields still say the size of the collage", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "Only there can a test be allowed to use the clipboard.");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const width = page.getByRole("textbox", { name: "Width", exact: true });
  await page.getByRole("radio", { name: "Post 4:5", exact: true }).click(); // A print keeps this direction.
  await page.getByRole("radio", { name: "A4", exact: true }).click();
  await chooseOwn(page);
  await width.click();
  for (const number of ["40", "30"]) {
    await page.keyboard.type(number);
    await page.keyboard.press("Enter");
  }
  await expect(page.locator("#size-summary")).toHaveText("40 × 30 cm");
  await page.keyboard.press("Control+z");
  await expectSides(page, "21", "29.7");

  await width.click();
  await page.keyboard.type("30");
  await page.keyboard.press("Enter");
  await page.keyboard.type("45");
  await page.keyboard.press("Control+z");
  await expectSides(page, "30", "29.7");
  await page.keyboard.press("Control+z");
  await expectSides(page, "21", "29.7");
  await width.click();
  await page.keyboard.press("Escape");
  await expectSides(page, "21", "29.7");
  await page.evaluate(() => navigator.clipboard.writeText("60\t40"));
  await page.keyboard.press("Control+v");
  await expect(page.locator("#size-summary")).toHaveText("60 × 40 cm");
  await expectSides(page, "60", "40");
});

test("two cells from a table fill both sides, and never become one number", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "Only there can a test be allowed to use the clipboard.");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const summary = page.locator("#size-summary");
  const [width, height] = ["Width", "Height"].map((name) => page.getByRole("textbox", { name, exact: true })) as [Locator, Locator];
  const pasteIn = async (field: Locator, text: string) => {
    await field.click();
    await page.keyboard.press("Control+a");
    await page.evaluate((text) => navigator.clipboard.writeText(text), text);
    await page.keyboard.press("Control+v");
  };
  await chooseOwn(page);
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await pasteIn(width, "21\t29,7\r\n");
  await expect(summary).toHaveText("21 × 29.7 cm");
  await expectSides(page, "21", "29.7");
  await page.getByRole("button", { name: "Undo" }).click(); // One step.
  await expect(summary).toHaveText("2400 × 1600 px");
  await pasteIn(width, "300 mm\n8 1/2 in"); // One cell above the other.
  await expect(summary).toHaveText("30 × 21.59 cm");

  await page.getByRole("radio", { name: "Pixels" }).click();
  await pasteIn(width, "1,080\t1,350"); // As an English table shows them.
  await expect(summary).toHaveText("1080 × 1350 px");
  await width.fill("1,200");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(summary).toHaveText("1200 × 1350 px");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("radio", { name: "Centimeters" }).click();

  for (const [field, text] of [[width, "30\t400\t5"], [width, "210\tkg"], [height, "210\t297"], [height, "210\n297"]] as const) {
    await pasteIn(field, text);
    await page.locator("#size-section > summary").focus();
    await expectSides(page, "30", "21.59");
    await expect(summary).toHaveText("30 × 21.59 cm");
  }
});

test("a size of one's own starts from the one before, in its unit", async ({ page }) => {
  const tile = (name: string) => page.getByRole("radio", { name, exact: true });
  await page.getByRole("radio", { name: "Post 4:5", exact: true }).click(); // A print keeps this direction.
  await tile("A4").click();
  await tile("Your own").click();
  await expectSides(page, "21", "29.7");
  await expect(tile("Centimeters")).toBeChecked();
  await type(page, "Width", "40");
  await type(page, "Height", "30");
  await expect(page.locator("#size-summary")).toHaveText("40 × 30 cm");
});

test("sides stay within the limits, and it says what they changed", async ({ page }) => {
  const hint = page.locator("#size-hint");
  await chooseOwn(page);
  await typeOnly(page, "Width", "90000");
  await expectSides(page, "10000", "2500");
  await expect(hint).toHaveText("A side can have 100 to 10000 px. A side can be 4 times as long as the other, not more. So the height is 2500 px now.");
  await type(page, "Height", "300");
  await expectSides(page, "1200", "300");
  await expect(hint).toHaveText("A side can be 4 times as long as the other, not more. So the width is 1200 px now.");
  // It is about the last change, not about the next one.
  await page.locator("#preset-strip").getByRole("radio").nth(1).click();
  await expect(hint).toBeEmpty();
  await type(page, "Height", "wide");
  await expectSides(page, "1200", "300");
  await type(page, "Height", "900");
  await expect(hint).toBeEmpty();
  await expectSides(page, "1200", "900");
  await type(page, "Width", "90000");
  await type(page, "Height", "8000");
  await expectSides(page, "10000", "8000");
  await expect(hint).toHaveText("A side can have 100 to 10000 px. So the width is 10000 px now.");

  // Every preset still draws in the narrowest shapes.
  for (const [width, height, shape] of [["4000", "1000", 4], ["1000", "4000", 1 / 4]] as const) {
    await type(page, "Width", width);
    await type(page, "Height", height);
    await expectShape(page, shape);
    await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
    const strip = await page.locator("#preset-strip canvas:visible").evaluateAll((canvases) => canvases.map((canvas) => canvas.getBoundingClientRect()).map(({ width, height }) => [width, height] as const));
    for (const [width, height] of strip) {
      expect(width).toBeLessThanOrEqual(height * 2 + 0.5);
      expect(width).toBeGreaterThan(height * 0.2);
    }
  }
});

test("a number that is typed before the page shows the size that was just chosen counts", async ({ page }) => {
  await page.getByRole("radio", { name: "Post 4:5", exact: true }).click(); // A print keeps this direction.
  await page.getByRole("radio", { name: "A4" }).click();
  await expect(page.locator("#size-summary")).toHaveText("A4 portrait");
  // Everything happens before the next frame.
  await page.evaluate(() => {
    const [width, height] = ["width", "height"].map((side) => document.querySelector<HTMLInputElement>(`#size-${side} input`)!) as [HTMLInputElement, HTMLInputElement];
    const typeIn = (input: HTMLInputElement, text: string) => {
      input.focus();
      input.select();
      document.execCommand("insertText", false, text);
    };
    document.querySelector<HTMLElement>("#own-size ui-segmented-control-item")!.click();
    typeIn(width, "40");
    height.focus();
    height.select();
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expectSides(page, "40", "29.7"); // It still waits for the other one.
  await page.keyboard.type("30");
  await page.keyboard.press("Enter");
  await expect(page.locator("#size-summary")).toHaveText("40 × 30 cm");
});

test("a number that waits never gets into another size, also not before the page shows that one", async ({ page }) => {
  await page.getByRole("radio", { name: "Square" }).click();
  await page.getByRole("radio", { name: "A4" }).click();
  await chooseOwn(page);
  await expectSides(page, "21", "29.7");
  for (const [how, summary, width, height] of [["undo", "A4 portrait", "21", "29.7"], ["undo", "Square", "2160", "2160"], ["redo", "A4 portrait", "21", "29.7"], ["turn", "A4 landscape", "29.7", "21"]] as const) {
    await page.getByRole("textbox", { name: "Width", exact: true }).fill("40");
    await page.keyboard.press("Enter");
    await page.evaluate((how) => {
      document.querySelector<HTMLElement>(how === "turn" ? "#turn-size" : `#${how}`)!.click(); // The focus stays in the field.
      document.querySelector<HTMLElement>("#size-section > summary")!.focus();
      return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, how);
    await expect(page.locator("#size-summary")).toHaveText(summary);
    await expectSides(page, width, height);
  }
});

test("a side that was typed and taken back before the page draws doesn't stay in its field", async ({ page }) => {
  await page.getByRole("radio", { name: "Post 4:5" }).click();
  await chooseOwn(page);
  await expectSides(page, "1080", "1350");
  await page.getByRole("textbox", { name: "Height", exact: true }).fill("1106");
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("#size-section > summary")!.focus();
    document.querySelector<HTMLElement>("#undo")!.click();
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await expect(page.locator("#size-summary")).toHaveText("1080 × 1350 px");
  await expectSides(page, "1080", "1350");
});

test("a newly chosen size doesn't write over text that is half typed", async ({ page }) => {
  await chooseOwn(page);
  await expectSides(page, "2400", "1600");
  await page.getByRole("radio", { name: "Square" }).click();
  const chooseAndType = (value: string, text: string) => page.evaluate(([value, text]) => {
    const input = document.querySelector<HTMLInputElement>("#size-width input")!;
    document.querySelector<HTMLElement>(`ui-segmented-control-item[value="${value}"]`)!.click();
    input.focus();
    input.select();
    document.execCommand("insertText", false, text);
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, [value, text] as const);
  await chooseAndType("own", "15");
  await expectSides(page, "15", "1600");
  await page.keyboard.type("00");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#size-summary")).toHaveText("1500 × 1600 px");
  // Escape brings back the number of the new size, not the one before.
  await page.getByRole("radio", { name: "Square" }).click();
  await chooseAndType("own", "7");
  await expectSides(page, "7", "1600");
  await page.keyboard.press("Escape");
  await expectSides(page, "1500", "1600");
});

test("a number that is typed while the page is still drawing the one before counts", async ({ page }) => {
  await chooseOwn(page);
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await expectSides(page, "20.32", "13.55");
  const [width, height] = ["Width", "Height"].map((name) => page.getByRole("textbox", { name, exact: true })) as [Locator, Locator];
  // Frames come only when the test asks for one.
  await page.evaluate(() => {
    const waiting: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (callback) => waiting.push(callback);
    Object.assign(window, { drawFrame: () => waiting.splice(0).forEach((callback) => callback(performance.now())) });
  });
  const drawFrame = () => page.evaluate(() => (window as unknown as { drawFrame(): void }).drawFrame());
  const selected = () => page.evaluate(() => getSelection()!.toString());
  await width.click();
  await page.keyboard.type("40");
  await page.keyboard.press("Tab");
  await expect(height).toBeFocused();
  await drawFrame();
  expect(await selected()).toBe("13.55"); // So that typing replaces it.
  await page.keyboard.type("30");
  await page.keyboard.press("Tab");
  await expectSides(page, "40", "30");

  // Backwards, and the first letter comes before the next frame.
  await page.keyboard.press("Shift+Tab");
  await drawFrame();
  await page.keyboard.type("5");
  await page.keyboard.press("Shift+Tab");
  await expect(width).toBeFocused();
  expect(await selected()).toBe("40");
  await page.keyboard.type("1");
  await drawFrame();
  await page.keyboard.type("6");
  await expect(width).toHaveValue("16");
  await page.keyboard.press("Enter");
  await drawFrame();
  await expectSides(page, "16", "5");
  await expect(page.locator("#size-summary")).toHaveText("16 × 5 cm");
});

test("a comma means thousands in pixels only, whatever unit is chosen after typing", async ({ page }) => {
  await page.getByRole("radio", { name: "Square" }).click();
  await chooseOwn(page);
  const width = page.getByRole("textbox", { name: "Width", exact: true });
  await page.getByRole("radio", { name: "Pixels" }).click();
  await width.fill("1,200");
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await expect(width).toHaveValue("10.16");
  await width.fill("20,320");
  await page.getByRole("radio", { name: "Pixels" }).click();
  await expect(width).toHaveValue("2400");
});

test("numbers that were just typed get the unit that is chosen after them, and a size that was there is converted", async ({ page }) => {
  const [summary, hint, undo] = [page.locator("#size-summary"), page.locator("#size-hint"), page.getByRole("button", { name: "Undo" })];
  const unit = (name: string) => page.getByRole("radio", { name, exact: true }).click();
  await chooseOwn(page);
  await page.getByRole("textbox", { name: "Width", exact: true }).click();
  await page.keyboard.type("45");
  await page.keyboard.press("Enter");
  await page.keyboard.type("30");
  await page.keyboard.press("Enter");
  await expect(hint).toHaveText("A side can have 100 to 10000 px. So the width is 100 and the height 100 px now. For 45 × 30 cm, choose cm.");
  await unit("Centimeters");
  await expect(summary).toHaveText("45 × 30 cm");
  await expectSides(page, "45", "30");
  await expect(hint).toBeEmpty();
  await unit("Inches"); // Neither was meant.
  await expect(summary).toHaveText("45 × 30 in");
  for (const before of ["45 × 30 cm", "100 × 100 px", "2400 × 1600 px"]) {
    await undo.click();
    await expect(summary).toHaveText(before);
  }

  // The number is still in the field, and only this one was typed.
  await page.getByRole("textbox", { name: "Width", exact: true }).fill("45");
  await unit("Centimeters");
  await expect(summary).toHaveText("45 × 13.55 cm");
  // Something else was done since.
  await page.getByRole("button", { name: "Turn" }).click();
  await unit("Inches");
  await expect(summary).toHaveText("13.55 × 45 cm");
  await expectSides(page, "5.33", "17.72");
});

for (const [size, width, height] of [["45 × 30 cm", "45", "30"], ["A4", "21", "29.7"]] as const)
  test(`the numbers of ${size}, typed in px and then given cm, are the size of the collage again`, async ({ page }) => {
    const [summary, undo] = [page.locator("#size-summary"), page.getByRole("button", { name: "Undo" })];
    const field = (name: string) => page.getByRole("textbox", { name, exact: true });
    const shape = async () => {
      const { width, height } = (await page.locator("#own-shape").evaluate(({ style }) => ({ width: parseFloat(style.width), height: parseFloat(style.height) })));
      return width / height;
    };
    if (size === "A4") for (const name of ["Post 4:5", "A4"]) await page.getByRole("radio", { name, exact: true }).click(); // A print keeps the direction.
    await chooseOwn(page);
    if (size !== "A4") {
      await page.getByRole("radio", { name: "Centimeters" }).click();
      await type(page, "Width", width);
      await type(page, "Height", height);
    }
    const before = `${width} × ${height} cm`;
    await expect(summary).toHaveText(before); // Shown with the next frame. An undo step of its own for A4, too.
    for (const typesBoth of [true, false]) {
      await page.getByRole("radio", { name: "Pixels" }).click();
      await field("Width").fill(width);
      if (typesBoth) await field("Height").fill(height);
      await page.getByRole("radio", { name: "Centimeters" }).click();
      await expect(summary).toHaveText(`${width} × ${height} cm`);
      await expectSides(page, width, height);
      expect(await shape()).toBeCloseTo(Number(width) / Number(height), 2);
      await page.getByRole("button", { name: "Export", exact: true }).click();
      await expect(page.locator("#export-scale")).toContainText(size === "A4" ? "2480 × 3508" : "5315 × 3543");
      await page.keyboard.press("Escape");
      await undo.click();
      await expect(summary).toContainText("px");
      await undo.click();
      await expect(summary).toHaveText(before);
    }
  });

test("looking at a size in another unit doesn't change it", async ({ page }) => {
  const [summary, hint] = [page.locator("#size-summary"), page.locator("#size-hint")];
  const unit = (name: string) => page.getByRole("radio", { name, exact: true }).click();
  await chooseOwn(page);
  await unit("Centimeters");
  await type(page, "Width", "300");
  await type(page, "Height", "200");
  await page.getByRole("button", { name: "Turn" }).click(); // So it is a size in use, not numbers for the next unit.
  await page.getByRole("button", { name: "Turn" }).click();
  await unit("Pixels");
  await expectSides(page, "12165", "8110"); // More than can be typed.
  await page.getByRole("textbox", { name: "Width", exact: true }).press("ArrowUp");
  await expectSides(page, "10000", "8110");
  await expect(page.locator("#size-hint")).toHaveText(/^A side can have \d+ to 10000 px\.$/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expectSides(page, "12165", "8110");
  await page.getByRole("textbox", { name: "Width", exact: true }).press("Enter");
  await expect(summary).toHaveText("300 × 200 cm");
  await unit("Inches");
  await expectSides(page, "118.11", "78.74");
  await unit("Centimeters");
  await expectSides(page, "300", "200");
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Turn collage");

  await unit("Pixels");
  await page.getByRole("button", { name: "Turn" }).click();
  await expectSides(page, "8110", "12165");
  await expect(summary).toHaveText("200 × 300 cm");
  await typeOnly(page, "Width", "8000");
  await expect(hint).toHaveText("A side can have 100 to 10000 px. So the height is 10000 px now.");
  await expect(summary).toHaveText("8000 × 10000 px");
});

test("holding an arrow key in a side is one undo step", async ({ page }) => {
  await chooseOwn(page);
  await page.getByRole("textbox", { name: "Width", exact: true }).focus();
  for (let i = 0; i < 5; i++) await page.keyboard.down("ArrowUp");
  await page.keyboard.up("ArrowUp");
  await expectSides(page, "2405", "1600");
  await page.getByRole("button", { name: "Undo" }).click();
  await expectSides(page, "2400", "1600");
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await page.getByRole("textbox", { name: "Width", exact: true }).press("ArrowUp");
  await expectSides(page, "21", "13.55");
  await typeOnly(page, "Width", "21.5");
  await expectSides(page, "21.5", "13.55");
});

test("a size of one's own is back after a reload", async ({ page }) => {
  await chooseOwn(page);
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await type(page, "Width", "50");
  await type(page, "Height", "70");
  await kept(page);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("5 photos", { timeout: 15_000 });
  await expect(page.locator("#size-summary")).toHaveText("50 × 70 cm");
  await showSizes(page);
  await expectSides(page, "50", "70");
  await expect(page.getByRole("radio", { name: "Centimeters" })).toBeChecked();
});

test("a step that changes both sides says so", async ({ page }) => {
  await chooseOwn(page);
  await type(page, "Width", "150");
  await type(page, "Height", "230");
  await page.locator("#turn-size").click(); // So it is a size in use, not numbers for the next unit.
  await page.locator("#turn-size").click();
  await page.getByRole("radio", { name: "Centimeters" }).click();
  await page.getByRole("textbox", { name: "Width", exact: true }).press("ArrowUp");
  await expect(page.locator("#size-hint")).toHaveText(/ So the width is [\d.]+ and the height [\d.]+ cm now\.$/);
});

for (const height of [700, 800]) {
  test(`in a window ${height} pixels high, the reason is in sight, and the first click on Turn counts`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height });
    await chooseOwn(page);
    await page.getByRole("radio", { name: "Centimeters" }).click();
    await type(page, "Width", "300");
    await type(page, "Height", "200");
    await page.locator("#turn-size").click();
    await page.locator("#turn-size").click();
    await page.getByRole("radio", { name: "Pixels" }).click();
    const [width, hint] = [page.getByRole("textbox", { name: "Width", exact: true }), page.locator("#size-hint")];
    const press = async (target: Locator) => {
      const { x, y, width, height } = (await target.boundingBox())!;
      await page.mouse.click(x + width / 2, y + height / 2, { delay: 60 });
    };
    await expect(width).toHaveValue("12165");
    await width.press("ArrowUp");
    await expect(width).toHaveValue("10000");
    await expect(hint).toBeInViewport({ ratio: 1 });
    await press(page.locator("#turn-size"));
    await expectSides(page, "8110", "10000");

    // Also after scrolling back, when showing the reason again would move the button away.
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("radio", { name: "Pixels" }).click();
    await expect(width).toHaveValue("12165");
    await width.press("ArrowUp");
    await expect(hint).toBeInViewport({ ratio: 1 });
    await page.locator("#size-section").evaluate((settings) => {
      const bottomOf = (element: Element) => element.getBoundingClientRect().bottom;
      settings.scrollBy(0, bottomOf(document.querySelector("#size-hint")!) - bottomOf(settings) - 10); // Just out of sight, wherever it was.
    });
    await expect(hint).not.toBeInViewport({ ratio: 1 });
    await press(page.locator("#turn-size"));
    await expectSides(page, "8110", "10000");
  });
}

test.describe("on a small phone", () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true });

  test("the sides, units and Turn fit, and a typed comma counts", async ({ page }) => {
    await chooseOwn(page);
    await page.getByRole("radio", { name: "Centimeters" }).click();
    await type(page, "Width", "20,5");
    await expect(page.getByRole("textbox", { name: "Width", exact: true })).toHaveValue("20.5");
    for (const control of [page.locator("#size-width"), page.locator("#size-height"), page.locator("#turn-size"), ...(await page.locator("#size-unit ui-segmented-control-item").all())]) {
      const { x, width, height } = (await control.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(320);
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});

test("the size is a button next to the number of photos, which opens the shapes", async ({ page }) => {
  const button = page.locator("#show-size");
  await expect(button).toHaveText("Photo 3:2");
  await openLayout(page);
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#size-section > summary")).toBeFocused();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await expect(button).toHaveText("Story 9:16");
  await expect(button).toHaveAccessibleName("Size: Story 9:16");
  const [shapes, sides] = [(await page.locator("#size").boundingBox())!, (await page.locator("#size-sides").boundingBox())!];
  expect(shapes.y + shapes.height).toBeLessThanOrEqual(sides.y);
});

for (const width of [390, 320])
  test(`on a phone ${width} pixels wide, Story is two taps away, and Size is the first of the settings`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    const button = page.locator("#show-size");
    await page.getByRole("radio", { name: "Presets" }).click();
    await button.click();
    const story = page.getByRole("radio", { name: "Story 9:16" });
    await expect(story).toBeInViewport({ ratio: 1 });
    await story.click();
    await expect(button).toHaveText("Story 9:16");
    await page.getByRole("radio", { name: "A4", exact: true }).click();
    await page.getByRole("button", { name: "Turn" }).click();
    await expect(button).toHaveText("A4 landscape"); // One of the longest names.
    const [place, zoom] = [(await button.boundingBox())!, (await page.locator("#zoom").boundingBox())!];
    expect(place.height).toBeGreaterThanOrEqual(44);
    expect(place.x + place.width).toBeLessThan(zoom.x);
    expect(await button.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)).toBe(0);
    await openLayout(page);
    const [size, layout] = [(await page.locator("#size-section").boundingBox())!, (await page.locator("aside > details", { hasText: "Layout" }).first().boundingBox())!];
    expect(size.y).toBeLessThan(layout.y);
    await button.click();
    await page.getByRole("radio", { name: "Your own" }).click();
    await expect(page.locator("#size-sides")).toBeInViewport({ ratio: 1 });
  });

for (const [width, height] of [[390, 844], [844, 390]] as const)
  test(`on a phone of ${width} × ${height}, the unit is in sight before a number is typed, and why a number doesn't fit after it`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.locator("#show-size").click();
    await page.getByRole("radio", { name: "Your own" }).click();
    const [unit, sides, hint] = ["#size-unit", "#size-sides", "#size-hint"].map((id) => page.locator(id)) as [Locator, Locator, Locator];
    await expect(unit).toBeInViewport({ ratio: 1 });
    await expect(sides).toBeInViewport({ ratio: 1 });
    await page.getByRole("textbox", { name: "Width" }).click();
    await page.keyboard.type("45");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "Width" })).toHaveValue("45"); // It waits for the height.
    await page.keyboard.type("30");
    await page.keyboard.press("Enter");
    await expect(hint).toHaveText("A side can have 100 to 10000 px. So the width is 100 and the height 100 px now. For 45 × 30 cm, choose cm.");
    for (const part of [unit, sides, hint]) await expect(part).toBeInViewport({ ratio: 1 });
    const [above, below] = [(await sides.boundingBox())!, (await hint.boundingBox())!];
    expect(below.y - above.y - above.height).toBeLessThan(24);
    await page.getByRole("textbox", { name: "Width" }).fill("9000");
    await page.keyboard.press("Enter");
    await page.keyboard.type("10000");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Turn sideways" })).toBeVisible(); // The longer of its two names.
    expect(await page.getByRole("textbox", { name: "Height" }).evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)).toBe(0);
  });

test("on a phone, the unit that is pressed after typing doesn't move away under the finger", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "0.jpg", width: 600, height: 400, color: "#c33" }]));
  await page.locator("#show-size").tap();
  await page.getByRole("radio", { name: "Your own" }).tap();
  for (const [name, number] of [["Width", "45"], ["Height", "30"]] as const) {
    await page.getByRole("textbox", { name, exact: true }).tap();
    await page.keyboard.type(number);
  }
  const { x, y, width, height } = (await page.locator("#size-unit").getByText("cm").boundingBox())!;
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await expect(page.locator("#size-summary")).toHaveText("45 × 30 cm");
  await page.close();
});

test("on a phone, the Tab key gets to every section of the settings in the order in which they are seen", async ({ page }) => {
  const headings = page.locator("aside > details > summary:visible"); // Text has a tab of its own there.
  const usual = await headings.allTextContents();
  await page.setViewportSize({ width: 390, height: 780 });
  await page.getByRole("radio", { name: "Settings" }).click();
  for (const summary of await page.locator("aside > details[open] > summary").all()) await summary.click();
  const seen = await headings.allTextContents();
  expect(seen[0]).toContain("Size");
  const tops = await headings.evaluateAll((all) => all.map((heading) => heading.getBoundingClientRect().top));
  expect(tops).toEqual(tops.toSorted((a, b) => a - b));
  await headings.first().focus();
  for (const text of seen) {
    await expect(page.locator(":focus")).toHaveText(text);
    if (text !== seen.at(-1)) await page.keyboard.press("Tab");
  }
  // From the last one back, because the controls of an open section come after its heading.
  for (const text of seen.toReversed()) {
    await expect(page.locator(":focus")).toHaveText(text);
    await page.keyboard.press("Enter");
    await expect(page.locator("aside > details[open] > summary")).toHaveText(text);
    if (text !== seen[0]) await page.keyboard.press("Shift+Tab");
  }
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(headings).toHaveText(usual);
  await expect(headings.filter({ hasText: "Size" })).toBeFocused();
});

/** Only then are there numbers to change. */
async function chooseOwn(page: Page): Promise<void> {
  await page.getByRole("radio", { name: "Your own", exact: true }).click();
}

async function openLayout(page: Page): Promise<void> {
  await page.locator("aside > details > summary", { hasText: "Layout" }).click();
  await expect(page.locator("#layout")).toBeVisible();
}

async function showSizes(page: Page): Promise<void> {
  const settings = page.getByRole("radio", { name: "Settings" });
  if (await settings.isVisible()) await settings.click();
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
}

/** The other side stays as it is. */
async function typeOnly(page: Page, name: "Width" | "Height", text: string): Promise<void> {
  await type(page, name, text);
  if (name === "Width") await page.keyboard.press("Enter");
}

/** Enter goes on to the height, and takes both there. */
async function type(page: Page, name: "Width" | "Height", text: string): Promise<void> {
  await page.getByRole("textbox", { name, exact: true }).fill(text);
  await page.keyboard.press("Enter");
}

async function expectSides(page: Page, width: string, height: string): Promise<void> {
  await expect(page.getByRole("textbox", { name: "Width", exact: true })).toHaveValue(width);
  await expect(page.getByRole("textbox", { name: "Height", exact: true })).toHaveValue(height);
}

/** The shape of the collage on the screen. */
async function expectShape(page: Page, shape: number): Promise<void> {
  await expect.poll(() => page.locator("#collage-edge").evaluate(({ style }) => parseFloat(style.width) / parseFloat(style.height))).toBeCloseTo(shape, 2);
}
