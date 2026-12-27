import { rm, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { fitView, gradientExtent, gradientRamp } from "@quilto/engine";
import type { Background, GradientBackground } from "@quilto/engine";
import type { Renderer } from "@quilto/renderer";
import { gradientChoices, patternChoices, patternGroups, suggestedChoices, surfaceChoices } from "../src/background-choices.ts";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoFile } from "./generated-photos.ts";
import { dropLateAnswers } from "./late-answers.ts";
import { showGroupOf } from "./preset-group.ts";
import { removeAllPhotos } from "./removing-photos.ts";

/** Canvas points in the margin, where only the background shows, as parts of its width and height. */
const MARGIN_POINTS = [[0.02, 0.03], [0.5, 0.03], [0.98, 0.03], [0.02, 0.5], [0.98, 0.5], [0.02, 0.97], [0.5, 0.97], [0.98, 0.97]] as const;
const { canvas } = collageFrom(startingChoices, 1);

let pageErrors: Error[];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(dropLateAnswers);

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test("suggested backgrounds are drawn as their swatches show them, and undo step by step", async ({ page }) => {
  await start(page, ["#d02020", "#2050d0"]);
  const [linen, fog] = suggestedChoices as [typeof suggestedChoices[number], typeof suggestedChoices[number]];
  for (const { name, background } of [linen, fog]) {
    await choose(page, name);
    await expect(summary(page)).toHaveText(name);
    await expectMargin(page, gradientColors(background as GradientBackground));
    await expect(page.getByRole("radio", { name: "Gradient", exact: true })).toBeChecked();
  }
  // The swatch is a small square canvas with the same gradient.
  const middle = await swatchPixel(page, fog.name);
  const ramp = gradientRamp((fog.background as GradientBackground).stops);
  expectNear(middle, [...ramp.slice(128 * 4, 128 * 4 + 3)].map((value) => value * 255), 4);

  await page.keyboard.press("Control+z");
  await expect(summary(page)).toHaveText(linen.name);
  await expectMargin(page, gradientColors(linen.background as GradientBackground));
  await page.keyboard.press("Control+z");
  await expect(summary(page)).toHaveText("White");
  await expect(page.getByRole("radio", { name: "Color", exact: true })).toBeChecked();
  await expectMargin(page, MARGIN_POINTS.map(() => [255, 255, 255]));
});

test("dragging the angle turns the gradient, as one undo step", async ({ page }) => {
  await start(page, ["#d02020"]);
  await openTab(page, "Gradient");
  await choose(page, "Lagoon");
  const lagoon = gradientChoices.flatMap(([, choices]) => choices).find(({ name }) => name === "Lagoon")!.background as GradientBackground;
  await page.locator("#background-adjustments > summary").click();
  const track = (await page.locator("#background-angle ui-slider-control").boundingBox())!;
  await page.mouse.move(track.x + track.width * 0.4, track.y + track.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.8, track.y + track.height / 2, { steps: 12 });
  await page.mouse.up();
  const angle = parseInt((await page.locator("#background-angle ui-slider-value").textContent())!);
  expect(angle).toBeGreaterThan(250);
  await expectMargin(page, gradientColors({ ...lagoon, angle } as GradientBackground));
  await expect(summary(page)).toHaveText("Lagoon");
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Background angle");
  await page.getByRole("button", { name: "Undo" }).click();
  await expectMargin(page, gradientColors(lagoon));
  await expect(page.locator("#background-angle ui-slider-value")).toHaveText("150°");
});

test("a glow takes the person's colors and angle, keeps them after a reload, and goes back step by step", async ({ page }) => {
  await start(page, ["#d02020"]);
  await openTab(page, "Glow");
  await choose(page, "Two corners");
  await expect(summary(page)).toHaveText("Two corners");
  const corners = async () => {
    const seen = await marginPixels(page, [[0.01, 0.01], [0.99, 0.01], [0.99, 0.99]]);
    const isNavy = (pixel: readonly number[]) => [0x26, 0x3b, 0x5e].every((value, i) => Math.abs(pixel[i]! - value) < 12);
    return seen.map((pixel) => (isNavy(pixel) ? "navy" : pixel[2]! > 225 ? "white" : "other")).join(" ");
  };
  await expect.poll(corners).toBe("other white other");
  await page.getByRole("radio", { name: "Second color" }).click();
  await page.getByRole("option", { name: "Navy" }).click();
  await expect.poll(corners).toBe("other white navy");
  await expect(summary(page)).toHaveText("Two corners");
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toHaveAttribute("title", "Undo: Second color");
  // A drag is one step, and names the color too.
  await page.locator("#background-color summary").click();
  const hue = page.locator("#background-color ui-color-picker-slider");
  await hue.scrollIntoViewIfNeeded();
  const hues = (await hue.boundingBox())!;
  await page.mouse.move(hues.x + hues.width * 0.6, hues.y + hues.height / 2);
  await page.mouse.down();
  await page.mouse.move(hues.x + hues.width * 0.05, hues.y + hues.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(corners).toBe("other white other");
  await expect(undo).toHaveAttribute("title", "Undo: Second color");
  await undo.click();
  await expect.poll(corners).toBe("other white navy");
  await page.locator("#background-adjustments > summary").click();
  const track = (await page.locator("#background-angle ui-slider-control").boundingBox())!;
  await page.mouse.click(track.x + track.width / 2, track.y + track.height / 2);
  await expect.poll(corners).toBe("navy white other");
  await undo.click();
  await expect.poll(corners).toBe("other white navy");
  await undo.click();
  await expect.poll(corners).toBe("other white other");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(corners).toBe("other white navy");
  await page.waitForTimeout(1500); // Until it is kept.
  await page.reload();
  await expect(summary(page)).toHaveText("Two corners", { timeout: 20_000 });
  await expect.poll(corners, { timeout: 15_000 }).toBe("other white navy");
});

test("everything can be chosen with the keyboard, and one Tab passes a whole group", async ({ page, browserName }) => {
  await start(page, ["#d02020"]);
  await page.locator("#background-tab [value=color]").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Gradient", exact: true })).toBeChecked();
  await expect(summary(page)).toHaveText("White");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(summary(page)).toHaveText("Linen");
  await page.keyboard.press("ArrowRight");
  await expect(summary(page)).toHaveText("Paper");
  const paper = page.getByRole("radio", { name: "Paper", exact: true });
  await expect(paper).toBeFocused();
  await page.keyboard.press("Tab");
  const onTop = page.locator("#pattern-on-top");
  await expect(onTop.locator("> summary")).toBeFocused();
  // Its groups are one stop, and the patterns of a group, too.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.locator("#pattern-group").getByRole("radio", { checked: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(onTop.getByRole("radio", { name: "None" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#background-adjustments > summary")).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter"); // Closes it again.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter"); // Opens Fine-tune.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("slider", { name: "Angle" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#background-angle ui-slider-value")).toHaveText("181°");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+Tab");
  await expect(paper).toBeFocused();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(summary(page)).toHaveText("Linen");
  // A choice below the sliders that stay at the bottom comes into view.
  const last = page.locator("aside").getByRole("radio", { name: gradientChoices.at(-1)![1].at(-1)!.name });
  await page.keyboard.press("ArrowLeft");
  if (browserName === "webkit") await last.focus(); // There, the arrow keys stop at the first choice.
  else await page.keyboard.press("ArrowLeft");
  await expect(last).toBeFocused();
  const [choice, sliders] = [(await last.boundingBox())!, (await page.locator("#background-adjustments").boundingBox())!];
  expect(choice.y + choice.height).toBeLessThanOrEqual(sliders.y);
});

test("the arrow keys pass the None tab without choosing it, and Enter, Space, a click or its swatch choose it", async ({ page }) => {
  await start(page, ["#d02020"]);
  await choose(page, "Apricot");
  const tab = (name: string) => page.locator("#background-tab").getByRole("radio", { name, exact: true });
  const undo = page.getByRole("button", { name: "Undo" });
  await tab("Color").click();
  // Both ways around, and nothing changes on the way.
  for (const [key, next] of [["ArrowLeft", "None"], ["ArrowLeft", "Other image"], ["ArrowRight", "None"], ["ArrowRight", "Color"], ["ArrowLeft", "None"]] as const) {
    await page.keyboard.press(key);
    await expect(tab(next)).toBeFocused();
    await expect(tab(next)).toBeChecked();
    await expect(summary(page)).toHaveText("Apricot");
  }
  const swatch = page.getByRole("radio", { name: "Transparent" });
  await expect(swatch).not.toBeChecked();
  const waysToChoose = [() => page.keyboard.press("Enter"), () => page.keyboard.press("Space"), () => tab("None").click(), () => page.locator("#background-choices label").click()];
  for (const chooseNone of waysToChoose) {
    await chooseNone();
    await expect(summary(page)).toHaveText("Transparent");
    await expect(swatch).toBeChecked();
    await expect(tab("None")).toBeChecked();
    // Once more adds no step.
    await tab("None").click();
    await undo.click();
    await expect(summary(page)).toHaveText("Apricot");
    await expect(tab("Gradient")).toBeChecked();
    await tab("Color").focus();
    await tab("Color").click();
    await page.keyboard.press("ArrowLeft");
    await expect(tab("None")).toBeFocused();
  }
});

test("a held key in the suggested backgrounds is one undo step", async ({ page }) => {
  await start(page, ["#d02020"]);
  await page.locator("#suggested-backgrounds input").first().focus();
  await page.keyboard.press("Space");
  for (let i = 0; i < 3; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect(summary(page)).toHaveText(suggestedChoices[3]!.name);
  await page.keyboard.press("Control+z");
  await expect(summary(page)).toHaveText(suggestedChoices[0]!.name);
});

test("a color that the picker already has replaces another kind of background", async ({ page }) => {
  await start(page, ["#d02020"]);
  await choose(page, "Charcoal");
  await openTab(page, "Color");
  await expect(summary(page)).toHaveText("Charcoal");
  await page.getByRole("option", { name: "White" }).click();
  await expect(summary(page)).toHaveText("White");
  await expectMargin(page, MARGIN_POINTS.map(() => [255, 255, 255]));
});

test("patterns take the person's colors and size", async ({ page }) => {
  await start(page, ["#d02020"]);
  await openTab(page, "Pattern");
  const picnic = patternChoices.find(({ name }) => name === "Picnic")!;
  await choose(page, picnic.name);
  await expect(summary(page)).toHaveText("Picnic");
  await page.getByRole("option", { name: "Navy" }).click();
  await page.getByRole("radio", { name: "Color behind" }).click();
  await page.getByRole("option", { name: "Sky" }).click();
  await expect(summary(page)).toHaveText("Checks");
  const seen = async () => {
    const pixels = await marginPixels(page, Array.from({ length: 200 }, (_, i) => [0.1 + i * 0.004, 0.04] as const));
    const isNear = (pixel: readonly number[], color: readonly number[]) => pixel.every((value, i) => Math.abs(value - color[i]!) <= 6);
    return { navy: pixels.filter((pixel) => isNear(pixel, [0x26, 0x3b, 0x5e])).length, sky: pixels.filter((pixel) => isNear(pixel, [0xa9, 0xcf, 0xe6])).length };
  };
  await expect.poll(async () => Math.min(...Object.values(await seen()))).toBeGreaterThan(70);
  await page.locator("#background-adjustments > summary").click();
  await page.getByRole("slider", { name: "Size" }).press("Home");
  await expect.poll(async () => (await seen()).navy).toBeLessThan(20);
});

test("a surface lies behind the photos, in the person's color and size, step by step and after a reload", async ({ page }) => {
  test.slow(); // Without a graphics card, a surface takes seconds until it is good.
  await start(page, ["#d02020"]);
  await openTab(page, "Surface");
  await expect(page.locator("#background-choices label")).toHaveCount(surfaceChoices.length);
  const along = Array.from({ length: 300 }, (_, i) => [0.05 + i * 0.003, 0.04] as const);
  /** Mean color, and how much neighbors differ. */
  const seen = async () => {
    const pixels = await marginPixels(page, along);
    const mean = [0, 1, 2].map((channel) => pixels.reduce((sum, pixel) => sum + pixel[channel]!, 0) / pixels.length);
    return { mean, uneven: pixels.slice(1).reduce((sum, [red], i) => sum + Math.abs(red! - pixels[i]![0]!), 0) / pixels.length };
  };
  const isNear = async (color: readonly number[]) => (await seen()).mean.every((value, i) => Math.abs(value - color[i]!) < 30);
  await choose(page, "Light oak");
  await expect(summary(page)).toHaveText("Light oak");
  await expect.poll(() => isNear([209, 170, 123])).toBe(true);
  await expect.poll(async () => (await seen()).uneven, { message: "how uneven the wood is", timeout: 60_000 }).toBeGreaterThan(1.5); // Without a graphics card, and beside others that need the processor.

  await page.getByRole("option", { name: "Navy" }).click();
  await expect.poll(() => isNear([0x26, 0x3b, 0x5e])).toBe(true);
  await expect(summary(page)).toHaveText("Light oak");
  await page.locator("#background-adjustments > summary").click();
  const size = page.getByRole("slider", { name: "Size" });
  await expect(size).toHaveAttribute("aria-valuetext", "100%");
  const before = await marginPixels(page, along);
  await size.press("End");
  await expect.poll(async () => (await marginPixels(page, along)).filter((pixel, i) => Math.abs(pixel[2]! - before[i]![2]!) > 3).length, { message: "pixels that change with the size", timeout: 60_000 }).toBeGreaterThan(60); // At first it is drawn roughly.
  await expect(page.locator("#background-surface-size ui-slider-value")).toHaveText("300%");

  for (const [undone, color] of [["Surface size", [0x26, 0x3b, 0x5e]], ["Background", [209, 170, 123]], ["Background", [255, 255, 255]]] as const) {
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", `Undo: ${undone}`);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => isNear(color), `after undoing ${undone}`).toBe(true);
  }
  await openTab(page, "Surface"); // Undoing went back to a plain color.
  await choose(page, "Red velvet");
  await expect.poll(() => isNear([125, 32, 57])).toBe(true);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(summary(page)).toHaveText("Red velvet");
  await expect.poll(() => isNear([125, 32, 57])).toBe(true);
});

test("the collage stays on screen while previews of surfaces are prepared and somebody scrolls to them", async ({ page }) => {
  test.setTimeout(150_000); // Without a graphics card, each surface takes seconds.
  await start(page, ["#d02020"]);
  const strip = page.locator("#preset-strip"), box = (await page.locator("#collage").boundingBox())!;
  const clip = { x: Math.round(box.x + box.width / 2) - 4, y: Math.round(box.y + box.height / 2) - 4, width: 8, height: 8 };
  /** Without the photo in the middle there is only the page. */
  const isThere = async () => {
    const screenshot = (await page.screenshot({ clip })).toString("base64");
    const [red, green] = await page.evaluate(async (screenshot) => {
      const context = new OffscreenCanvas(1, 1).getContext("2d")!;
      context.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${screenshot}`)).blob()), 0, 0);
      return [...context.getImageData(0, 0, 1, 1).data];
    }, screenshot);
    return red! > 150 && green! < 90;
  };
  const isBusy = () => strip.evaluate((strip) => strip.ariaBusy !== "false");
  await expect.poll(isThere).toBe(true);
  await showGroupOf(page, "Dark walnut"); // All three are there.
  for (const name of ["Wooden desk", "Dark walnut", "Bare concrete"]) {
    const preview = strip.getByRole("radio", { name, exact: true });
    await preview.evaluate((preview) => preview.scrollIntoView({ inline: "center", block: "nearest" }));
    let isFinished = false, looks = 0;
    while (!isFinished || looks < 8) {
      isFinished = !await isBusy();
      expect(await isThere(), `look ${++looks} after scrolling to ${name}`).toBe(true);
    }
    // The wood or concrete itself isn't one color.
    expect(await preview.locator("canvas").evaluate((canvas: HTMLCanvasElement) => new Set(canvas.getContext("2d")!.getImageData(0, 2, canvas.width, 1).data).size), name).toBeGreaterThan(12);
  }
});

test("a surface is back as soon as the graphics are, on the page and in the worker that draws it, and so is another one", async ({ page }) => {
  test.slow(); // Without a graphics card, a surface takes seconds until it is good.
  await page.route(/surface-worker/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `{
      const { getContext } = OffscreenCanvas.prototype;
      OffscreenCanvas.prototype.getContext = function (...asked) {
        return (self.lastContext = getContext.apply(this, asked));
      };
      const answer = postMessage;
      self.postMessage = (message, options) => {
        self.lastWidth = message.sheet?.width;
        answer.call(self, message, options);
      };
    }
    ${await response.text()}` });
  });
  await start(page, ["#d02020"]);
  await page.getByRole("radiogroup", { name: "Kind of presets" }).getByRole("radio", { name: "Calm" }).click(); // None of them lies on a surface.
  await openTab(page, "Surface");
  const uneven = async () => {
    const pixels = await marginPixels(page, Array.from({ length: 300 }, (_, i) => [0.05 + i * 0.003, 0.04] as const));
    return pixels.slice(1).reduce((sum, [red], i) => sum + Math.abs(red! - pixels[i]![0]!), 0) / pixels.length;
  };
  await choose(page, "Light oak");
  await expect.poll(uneven, { message: "how uneven the wood is", timeout: 60_000 }).toBeGreaterThan(1.5);
  await page.waitForFunction(() => document.querySelector("#preset-strip")!.ariaBusy === "false", undefined, { timeout: 90_000 }); // So nothing is asked for in between.
  const drawsSurfaces = await Promise.all(page.workers().map((worker) => worker.evaluate(() => "lastContext" in self)));
  const worker = page.workers()[drawsSurfaces.indexOf(true)]!;
  // The rough one is not kept.
  await expect.poll(() => worker.evaluate(() => (self as unknown as { lastWidth: number }).lastWidth), { message: "the width of what was drawn last", timeout: 60_000 }).toBeGreaterThan(1000);
  await worker.evaluate(() => (self as unknown as { lastContext: WebGL2RenderingContext }).lastContext.getExtension("WEBGL_lose_context")!.loseContext());
  await page.evaluate(async () => {
    const lost = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    lost.loseContext();
    await new Promise((resolve) => setTimeout(resolve, 50));
    lost.restoreContext();
  });
  await expect.poll(uneven, { message: "how uneven it is after the graphics started anew", timeout: 15_000 }).toBeGreaterThan(1.5);
  // Nothing had to be drawn for that, so there the graphics are still the lost ones.
  await choose(page, "Knitted wool");
  await expect.poll(uneven, { message: "how uneven the wool is", timeout: 60_000 }).toBeGreaterThan(1.5);
});

test("your own color shows the color of the part that was just chosen", async ({ page }) => {
  await start(page, ["#d02020"]);
  await openTab(page, "Pattern");
  const picnic = patternChoices.find(({ name }) => name === "Picnic")!;
  await choose(page, picnic.name);
  await page.getByRole("option", { name: "Navy" }).click();
  await page.getByRole("radio", { name: "Color behind" }).click();
  await page.getByRole("option", { name: "Sky" }).click();
  await page.locator("#background-color summary").click();
  const code = page.getByRole("textbox", { name: "Color code", exact: true });
  for (const [part, color] of [["Pattern color", /^#263b5e/i], ["Color behind", /^#a9cfe6/i], ["Pattern color", /^#263b5e/i]] as const) {
    await page.getByRole("radio", { name: part }).click();
    await expect(code).toHaveValue(color);
  }

  await openTab(page, "Glow");
  await choose(page, "Tide");
  const part = page.locator("#glow-part");
  const colorOf = async (name: string) => {
    await part.getByRole("radio", { name }).click();
    return code.inputValue();
  };
  await colorOf("First color");
  await page.getByRole("option", { name: "Navy" }).click();
  await part.getByRole("radio", { name: "Second color" }).click();
  await page.getByRole("option", { name: "Sky" }).click();
  for (let i = 0; i < 2; i++) {
    expect(await colorOf("First color")).toMatch(/^#263b5e/i);
    expect(await colorOf("Second color")).toMatch(/^#a9cfe6/i);
  }
});

test("a background from the photos stays the same when photos come, and new ones are offered", async ({ page }) => {
  await start(page, ["#d02020", "#d02020"]);
  await openTab(page, "Photo colors");
  await expect(page.locator("#background-choices input")).toHaveCount(3);
  const red = page.getByRole("radio", { name: "Gradient from your photos" });
  await red.check();
  await expect(summary(page)).toHaveText("Photo colors");
  const before = await marginPixels(page, MARGIN_POINTS);
  for (const [r, g, b] of before) expect(r!).toBeGreaterThan(Math.max(g!, b!));

  await addPhotos(page, Array(6).fill("#2050d0"), "8 photos");
  await expect(page.getByRole("radio", { name: "Chosen earlier, from other photos" })).toBeChecked();
  expect(await marginPixels(page, MARGIN_POINTS)).toEqual(before);
  await red.check();
  await expect.poll(async () => (await marginPixels(page, MARGIN_POINTS)).some(([r, , b]) => b! > r!)).toBe(true);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => marginPixels(page, MARGIN_POINTS)).toEqual(before);

  // A plain color from the photos keeps this tab open.
  await page.getByRole("radio", { name: "Color 1 from your photos" }).first().check();
  await expect(page.getByRole("radio", { name: "Photo colors", exact: true })).toBeChecked();
});

test("the heading names a color with a word, also after a reload", async ({ page }) => {
  await addPhotos(page, Array(3).fill("#d02020"), "3 photos");
  await expect(summary(page)).toHaveText("White");
  await page.locator("#preset-strip").getByRole("radio", { name: "Sunshine" }).click();
  await expect(summary(page)).toHaveText("Yellow");
  await page.reload();
  await expect(summary(page)).toHaveText("Yellow");
  await openBackground(page);
  await page.getByRole("option", { name: "Navy" }).click();
  await expect(summary(page)).toHaveText("Navy");
});

test("photos without visible pixels offer no colors", async ({ page }) => {
  const clear = await clearImage(page, "clear.png", false);
  await page.locator("#choose-photos").setInputFiles([clear]);
  await expect(page.locator("#status")).toContainText("Added");
  await openBackground(page);
  await expect(page.getByRole("radio", { name: "Your photo", exact: true })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Photo colors", exact: true })).toBeHidden();
});

test("a photo fills the background, stays when it is removed, and the picked photo comes first", async ({ page }) => {
  test.slow(); // Each change draws all previews again, and with software graphics on a busy machine that adds up to the usual 20 s.
  await page.goto("/?stats");
  await start(page, ["#d02020", "#20a040", "#2050d0"]);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await openTab(page, "Your photo");
  const first = page.locator("#background-choices input").first();
  await expect(first).toHaveAccessibleName("photo 0.jpg, the picked photo");
  await first.check();
  await expect(summary(page)).toHaveText("Your photo, blurred");
  const red = MARGIN_POINTS.map(() => [0xd0, 0x20, 0x20]);
  await expectMargin(page, red, 6);
  const framesSeen = await watchMargin(page);
  await page.locator("#photo-toolbar [data-photo=remove]").click();
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  const framesBefore = (await framesSeen()).length;
  await expect.poll(async () => (await framesSeen()).length).toBeGreaterThan(framesBefore);
  // Adding photos drops the ones that undo can't reach. This one is still behind the collage.
  await addPhotos(page, ["#d0a020"], "3 photos");
  await expectMargin(page, red, 6);
  await expect(page.getByRole("radio", { name: "Chosen earlier, no longer in the collage" })).toBeChecked();
  const frames = await framesSeen();
  expect(frames.length).toBeGreaterThan(1);
  for (const color of frames) expectNear(color, red[0]!, 6); // It didn't go away for a moment either.
});

test("an image of the person's own fills, fits and repeats, with a color behind it", async ({ page }) => {
  await start(page, ["#d02020"]);
  await openTab(page, "Other image");
  const [wide] = await generatePhotos(page, [{ name: "wide.jpg", width: 3000, height: 500, color: "#20a040" }]);
  await page.locator("#background-file").setInputFiles(wide!);
  await expect(summary(page)).toHaveText("Other image");
  const [green, white] = [[0x20, 0xa0, 0x40], [255, 255, 255]];
  await expectMargin(page, MARGIN_POINTS.map(() => green), 4);
  await expect(page.locator("#background-color")).toBeHidden();
  await page.getByRole("radio", { name: "Whole image" }).click();
  // Six times as wide as high, it leaves bands above and below.
  await expectMargin(page, MARGIN_POINTS.map(([, y]) => (y === 0.5 ? green : white)), 4);
  await page.getByRole("option", { name: "Navy" }).click();
  await expectMargin(page, MARGIN_POINTS.map(([, y]) => (y === 0.5 ? green : [0x26, 0x3b, 0x5e])), 4);
  await page.getByRole("radio", { name: "Repeat" }).click();
  await expectMargin(page, MARGIN_POINTS.map(() => green), 4);

  // The next image keeps the color, which shows through its clear half.
  await page.getByRole("radio", { name: "Fill" }).click();
  await page.locator("#background-file").setInputFiles(await clearImage(page, "half.png", true));
  await expectMargin(page, MARGIN_POINTS.map(([x]) => (x < 0.5 ? [0, 0, 0] : x === 0.5 ? undefined : [0x26, 0x3b, 0x5e])), 4);
  await expect(page.locator("#background-color")).toBeVisible();
  await expect(page.locator("#background-choices input")).toHaveCount(2);
  await choose(page, "wide.jpg");
  await expectMargin(page, MARGIN_POINTS.map(() => green), 4);
});

test("an image that can't be opened says so and changes nothing", async ({ page }) => {
  await start(page, ["#d02020"]);
  await openTab(page, "Other image");
  const name = "<img src=x onerror=alert(1)>.png";
  for (const mimeType of ["image/png", "video/mp4"]) {
    await page.locator("#background-file").setInputFiles({ name, mimeType, buffer: Buffer.from("not a picture") });
    await expect(page.getByRole("alert")).toHaveText(`“${name}” couldn’t be opened. Choose a picture such as a JPEG, PNG or WebP file.`);
    await expect(summary(page)).toHaveText("White");
    await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("title", "Undo: Add 1 photo");
  }
  await choose(page, "Linen");
  await expect(page.getByRole("alert")).toBeHidden();
});

test("an image that is gone when undo brings it back keeps a small copy", async ({ page }, testInfo) => {
  await page.addInitScript(() => (window.roomToKeep = async () => 0)); // So that the app has no whole copy of its own.
  await page.reload();
  await start(page, ["#d02020"]);
  await openTab(page, "Other image");
  const [image] = await generatePhotos(page, [{ name: "gone.jpg", width: 300, height: 200, color: "#20a040" }]);
  const path = testInfo.outputPath("gone.jpg");
  await writeFile(path, image!.buffer);
  await page.locator("#background-file").setInputFiles(path);
  await expect(summary(page)).toHaveText("Other image");
  await choose(page, "Linen");
  await rm(path);
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("alert")).toHaveText("“gone.jpg” can’t be read any more, so a small copy is shown.");
  await expectMargin(page, MARGIN_POINTS.map(() => [0x20, 0xa0, 0x40]), 4);
});

for (const frames of ["", ", also when the next frame is late"]) test(`a photo that opens behind the collage while the list of all photos is shown is there when the list closes${frames}`, async ({ page }) => {
  await watchPictures(page);
  await start(page, ["#d02020", "#20a040"]);
  await recordPictureSteps(page);
  await openTab(page, "Your photo");
  await page.locator("#background-choices input").first().check();
  await expect.poll(async () => (await pictureCounts(page)).reading).toBe(1);
  await page.getByRole("button", { name: "All photos" }).click();
  await allowDecoding(page);
  await expect.poll(() => pictureCounts(page)).toMatchObject({ read: 1, reading: 0 });
  // Not only read: the page has it.
  const wholePictures = () => page.evaluate(() => (window as unknown as { steps: string[] }).steps.filter((step) => step === "picture").length);
  await expect.poll(wholePictures).toBe(1);
  if (frames) await page.evaluate(() => {
    const next = requestAnimationFrame;
    window.requestAnimationFrame = (run) => {
      window.requestAnimationFrame = next;
      return Number(setTimeout(() => next(run), 2000));
    };
  });
  await page.keyboard.press("Escape");
  await expect.poll(() => pictureCounts(page)).toMatchObject({ read: 2, reading: 0 });
  await expect.poll(wholePictures).toBe(2); // Before, its small copy is there and has the same color.
  await expectMargin(page, MARGIN_POINTS.map(() => [0xd0, 0x20, 0x20]), 6);
  await page.getByRole("button", { name: "All photos" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#photo-list")).toBeHidden();
  expect(await pictureCounts(page)).toMatchObject({ read: 2, reading: 0 });
});

test("an image that opens late doesn't replace a newer choice, and every picture is closed", async ({ page }) => {
  await watchPictures(page);
  await start(page, ["#d02020", "#2050d0"]);
  await openTab(page, "Other image");
  const images = await generatePhotos(page, ["first.jpg", "second.jpg"].map((name) => ({ name, width: 3000, height: 2000, color: "#20a040" })));
  await page.locator("#background-file").setInputFiles(images[0]!);
  await expect(page.locator("#background-problem")).toHaveText("Opening “first.jpg”…");
  await choose(page, "Linen");
  await allowDecoding(page);
  await openTab(page, "Other image");
  await expect(page.getByRole("radio", { name: "first.jpg" })).not.toBeChecked();
  await expect(summary(page)).toHaveText("Linen");

  // Quick changes between pictures, so some are too late to be shown.
  await page.locator("#background-file").setInputFiles(images[1]!);
  await expect(page.getByRole("radio", { name: "second.jpg" })).toBeChecked();
  await page.evaluate(() => {
    for (let i = 0; i < 6; i++) document.querySelectorAll<HTMLInputElement>("#background-choices input")[i % 2]!.click();
  });
  await openTab(page, "Your photo");
  await page.locator("#background-choices input").first().check();
  await expectMargin(page, MARGIN_POINTS.map(() => [0xd0, 0x20, 0x20]), 6);
  await choose(page, "Linen");
  await expect.poll(async () => {
    const { opened, closed } = await pictureCounts(page);
    return opened > 20 ? opened - closed : "too few";
  }).toBe(0);
  expect((await pictureCounts(page)).largest).toBe(2048);
});

test("going through photos with a held key reads one file at a time, skips those passed by, and is one undo step", async ({ page }) => {
  await watchPictures(page);
  await start(page, ["#d02020", "#20a040", "#2050d0", "#d0a020", "#a020d0", "#20a0d0", "#d06020"]);
  await openTab(page, "Your photo");
  const choices = page.locator("#background-choices input");
  await choices.first().check();
  await expect.poll(async () => (await pictureCounts(page)).reading).toBe(1);
  await choices.first().focus();
  // Down again without up in between repeats the key.
  for (let i = 0; i < 6; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect(choices.nth(6)).toBeChecked();
  await expectMargin(page, MARGIN_POINTS.map(() => [0xd0, 0x60, 0x20]), 6);
  expect(await pictureCounts(page)).toMatchObject({ read: 1, reading: 1 });
  await allowDecoding(page);
  await expect.poll(() => pictureCounts(page)).toMatchObject({ read: 2, reading: 0, mostReading: 1 });
  await expect.poll(async () => { const { opened, closed } = await pictureCounts(page); return opened - closed; }).toBe(0);
  expect((await pictureCounts(page)).read).toBe(2);

  await page.keyboard.press("Control+z");
  await expect(choices.first()).toBeChecked();
  // Separate presses are separate steps.
  await choices.first().focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+z");
  await expect(choices.nth(1)).toBeChecked();
});

test("an image that opens late doesn't replace the background of a preset or Shuffle, unless they keep it", async ({ page }) => {
  await watchPictures(page);
  await start(page, ["#d02020"]);
  await openTab(page, "Other image");
  const names = ["one.jpg", "two.jpg", "three.jpg"];
  const images = await generatePhotos(page, names.map((name) => ({ name, width: 300, height: 200, color: "#20a040" })));
  const open = async (i: number) => {
    await page.locator("#background-file").setInputFiles(images[i]!);
    await expect(page.locator("#background-problem")).toHaveText(`Opening “${names[i]}”…`);
  };
  await open(0);
  await page.locator("#preset-strip").getByRole("radio", { name: "Aurora" }).click();
  await expect(page.locator("#background-problem")).toBeHidden();
  await openTab(page, "Other image");
  await open(1);
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(page.locator("#background-problem")).toBeHidden();
  await expect(summary(page)).not.toHaveText("Aurora"); // Shuffle never keeps the background.
  const shuffled = await summary(page).textContent();
  await allowDecoding(page);
  await openTab(page, "Other image");
  await expect(page.locator("#background-choices input")).toHaveCount(2);
  await expect(summary(page)).toHaveText(shuffled!);

  await page.getByRole("checkbox", { name: "Keep background" }).click();
  await page.evaluate(() => { // Both before the image can be read.
    const chooseFile = document.querySelector<HTMLInputElement>("#background-file")!;
    chooseFile.addEventListener("change", () => document.querySelector<HTMLElement>("#shuffle")!.click(), { once: true });
  });
  await page.locator("#background-file").setInputFiles(images[2]!);
  await expect(summary(page)).toHaveText("Other image");
});

test("New waits for an image that is still opening", async ({ page }) => {
  await watchPictures(page);
  await start(page, ["#d02020"]);
  await openTab(page, "Other image");
  await page.locator("#background-file").setInputFiles(await generatePhotos(page, [{ name: "late.jpg", width: 300, height: 200, color: "#20a040" }]));
  await expect(page.locator("#background-problem")).toHaveText("Opening “late.jpg”…");
  await page.locator("#new-collage").click();
  await expect(page.getByRole("dialog", { name: "Keeping your photos…" })).toBeVisible();
  await allowDecoding(page);
  await page.locator(".kept-collage").click();
  await expect(summary(page)).toHaveText("Other image");
});

for (const step of ["Undo", "Redo", "Removing the last photo"]) {
  test(`${step} while an image opens is not overruled when it arrives`, async ({ page }) => {
    await watchPictures(page);
    await start(page, ["#d02020"]);
    await choose(page, "Linen");
    if (step === "Redo") await page.locator("#undo").click();
    await openTab(page, "Other image");
    await page.locator("#background-file").setInputFiles(await generatePhotos(page, [{ name: "late.jpg", width: 300, height: 200, color: "#20a040" }]));
    await expect(page.locator("#background-problem")).toHaveText("Opening “late.jpg”…");
    if (step === "Removing the last photo") {
      await page.locator("#collage").focus();
      await page.keyboard.press("Enter");
      await page.locator("#photo-toolbar [data-photo=remove]").click();
      await expect(page.locator("#collage")).toBeHidden();
    } else await page.locator(`#${step.toLowerCase()}`).click();
    await expect(page.locator("#background-problem")).toBeHidden();
    await allowDecoding(page);
    if (step === "Undo") {
      await openTab(page, "Other image");
      await expect(page.getByRole("radio", { name: "late.jpg" })).not.toBeChecked();
      await expect(summary(page)).toHaveText("White");
      await page.getByRole("button", { name: "Redo" }).click();
    } else {
      await expect.poll(async () => (await pictureCounts(page)).reading).toBe(0);
      if (step === "Removing the last photo") await addPhotos(page, ["#2050d0"], "1 photo");
      await openTab(page, "Other image");
      await expect(page.getByRole("radio", { name: "late.jpg" })).not.toBeChecked();
    }
    await expect(summary(page)).toHaveText("Linen");
  });
}

test("undo shows a background from earlier photos in its list again", async ({ page }) => {
  await start(page, ["#d02020", "#d02020"]);
  const gradient = page.getByRole("radio", { name: "Gradient from your photos" });
  await openTab(page, "Photo colors");
  await gradient.check();
  await addPhotos(page, Array(6).fill("#2050d0"), "8 photos");
  await expect(page.getByRole("radio", { name: "Chosen earlier, from other photos" })).toBeChecked();
  await gradient.check();
  await openTab(page, "Color");
  await openTab(page, "Photo colors");
  await expect(page.getByRole("radio", { name: "Chosen earlier, from other photos" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("radio", { name: "Chosen earlier, from other photos" })).toBeChecked();
});

test("Film grain takes the whole row when no other slider is beside it", async ({ page }) => {
  await start(page, ["#d02020"]);
  await page.locator("#background-adjustments > summary").click();
  const shareOfRow = () => page.locator("#background-grain").evaluate((grain: HTMLElement) => grain.offsetWidth / (grain.parentElement!.clientWidth - parseFloat(getComputedStyle(grain.parentElement!).paddingLeft) * 2));
  expect(await shareOfRow()).toBeCloseTo(1, 1); // Alone, with a plain color.
  await openTab(page, "Gradient");
  await choose(page, "Lagoon");
  expect(await shareOfRow()).toBeLessThan(0.5); // Beside the angle.
  await openTab(page, "Pattern");
  await page.locator("#background-choices input").first().check();
  const sliders = await page.locator("#background-adjustments ui-slider").filter({ visible: true }).count();
  expect((await shareOfRow()) > 0.9).toBe(sliders % 2 === 1);
});

test("a closed Fine-tune says what was changed, and Undo leaves it closed", async ({ page }) => {
  await start(page, ["#d02020"]);
  const adjust = page.locator("#background-adjustments > summary");
  await expect(adjust).toHaveText("Fine-tune");
  await openTab(page, "Gradient");
  await choose(page, "Lagoon");
  await expect(adjust).toHaveText("Fine-tune"); // It has an angle of its own.
  await adjust.press("Enter");
  await page.getByRole("slider", { name: "Angle" }).press("End");
  await page.getByRole("slider", { name: "Film grain" }).press("ArrowRight");
  await adjust.press("Enter");
  await expect(page.getByRole("slider", { name: "Film grain" })).toBeHidden();
  await expect(adjust.locator("span")).toHaveText("Angle 360°, Film grain 1%");
  await expect(adjust.locator("span")).toBeVisible();
  for (const text of ["Fine-tuneAngle 360°", "Fine-tune"]) {
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(adjust).toHaveText(text);
    await expect(page.locator("#background-adjustments")).not.toHaveAttribute("open");
  }
  await adjust.click();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.locator("#background-angle ui-slider-value")).toHaveText("360°");
  await expect(page.locator("#background-adjustments")).toHaveAttribute("open");
});

test("the angle slider goes to its end and back", async ({ page }) => {
  await start(page, ["#d02020"]);
  await openTab(page, "Gradient");
  await choose(page, "Lagoon");
  const [angle, value] = [page.getByRole("slider", { name: "Angle" }), page.locator("#background-angle ui-slider-value")];
  await page.locator("#background-adjustments > summary").click();
  await angle.press("End");
  await expect(value).toHaveText("360°");
  await angle.press("ArrowLeft");
  await expect(value).toHaveText("359°");
  // A pattern looks the same after half a turn.
  await openTab(page, "Pattern");
  await choose(page, "Deckchair");
  await angle.press("End");
  await expect(value).toHaveText("180°");
});

test("swatches are the same when the worker has no WebGL2 and the page draws them", async ({ page, browser }) => {
  test.slow(); // It opens the app twice.
  /** The middle row of every swatch in three tabs. */
  const swatchesIn = async (page: Page) => {
    const all: number[][] = [];
    for (const tab of ["Gradient", "Pattern", "Your photo"]) {
      await openTab(page, tab);
      const rows = () => page.locator("#background-choices canvas").evaluateAll((canvases) =>
        canvases.map((canvas) => [...(canvas as HTMLCanvasElement).getContext("2d")!.getImageData(0, 48, 96, 1).data]));
      const emptyOnes = async () => (await rows()).filter((row) => row.every((value) => value === 0)).length;
      await expect.poll(emptyOnes, { timeout: 15_000 }).toBe(0);
      all.push(...await rows());
    }
    return all;
  };
  await start(page, ["#d02020", "#2050d0"]);
  const fromWorker = await swatchesIn(page);
  await page.close();
  const other = await (await browser.newContext()).newPage(); // Without the collage that was kept.
  await other.route(/background-worker/, async (route) => {
    const response = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response, body: `const { getContext } = OffscreenCanvas.prototype;
      OffscreenCanvas.prototype.getContext = function (kind, ...options) { return kind === "webgl2" ? null : getContext.call(this, kind, ...options); };
      ${await response.text()}` });
  });
  await other.goto("/");
  await start(other, ["#d02020", "#2050d0"]);
  const fromPage = await swatchesIn(other);
  expect(fromPage.length).toBe(fromWorker.length);
  const mostOff = Math.max(...fromPage.flatMap((row, i) => row.map((value, at) => Math.abs(value - fromWorker[i]![at]!))));
  expect(mostOff).toBeLessThanOrEqual(1);
});

test("swatches: patterns show a few shapes, a late one doesn't cover a newer color, and a dropped photo doesn't stop them", async ({ page }) => {
  await start(page, ["#d02020", "#2050d0", "#20a040"]);
  await openTab(page, "Pattern");
  /** How often the color changes along the middle. */
  const changes = () => page.locator("label", { has: page.getByRole("radio", { name: "Deckchair" }) }).locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 48, 96, 1);
    let count = 0;
    for (let x = 1, isDark = data[0]! < 215; x < 96; x++) if (data[x * 4]! < 215 !== isDark) (isDark = !isDark), count++;
    return count;
  });
  await expect.poll(changes).toBeGreaterThanOrEqual(5);
  expect(await changes()).toBeLessThanOrEqual(7);
  const patterns = page.locator("#background-choices canvas");
  const drawnCount = () => patterns.evaluateAll((all) => all.filter((canvas) => (canvas as HTMLCanvasElement).getContext("2d")!.getImageData(48, 48, 1, 1).data[3]! > 0).length);
  await expect.poll(drawnCount).toBe(patternChoices.length);

  await openTab(page, "Color");
  await page.evaluate(() => {
    document.querySelector<HTMLInputElement>("#suggested-backgrounds input:last-of-type")!.click();
    document.querySelector<HTMLElement>("#background-color ui-color-picker-swatch-item[value='#ffffff']")!.click();
  });
  await expect(summary(page)).toHaveText("White");
  await page.waitForTimeout(500);
  expect(await page.locator("#background-swatch").evaluate((canvas: HTMLCanvasElement) => [...canvas.getContext("2d")!.getImageData(20, 20, 1, 1).data])).toEqual([255, 255, 255, 255]);

  // Undo takes the photos out while their swatches wait, and adding others drops them.
  const files = await generatePhotos(page, [{ name: "new.jpg", width: 300, height: 200, color: "#a020d0" }]);
  await page.evaluate((base64) => {
    const tab = document.querySelector<HTMLElement>("#background-tab [value=photo]")!;
    tab.click();
    const undo = document.querySelector<HTMLButtonElement>("#undo")!;
    while (!undo.disabled) undo.click();
    const chosen = new DataTransfer();
    chosen.items.add(new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], "new.jpg", { type: "image/jpeg" }));
    const input = document.querySelector<HTMLInputElement>("#choose-photos")!;
    input.files = chosen.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, files[0]!.buffer.toString("base64"));
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await openTab(page, "Pattern");
  await expect.poll(drawnCount).toBe(patternChoices.length);
});

test("a photo picked while the Photo tab is open comes first, and focus stays in a list that is built again", async ({ page }) => {
  await start(page, ["#d02020", "#2050d0", "#20a040"]);
  await openTab(page, "Your photo");
  const choices = page.locator("#background-choices input");
  await choices.nth(1).check();
  await choices.nth(1).focus();
  await addPhotos(page, ["#d0a020"], "4 photos");
  await expect(choices).toHaveCount(4);
  await expect(choices.nth(1)).toBeFocused();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await expect(choices.first()).toHaveAccessibleName("photo 1.jpg, the picked photo");
});

test("the photo behind the collage still gets sharp when it is removed while it is being read", async ({ page }) => {
  await watchPictures(page);
  // White above the middle and red below: the small copy mixes them there.
  const photos = await generatePhotos(page, [
    { name: "halves.jpg", width: 3000, height: 2000, color: "#d02020", topColor: "#ffffff" }, { name: "other.jpg", width: 300, height: 200, color: "#2050d0" },
  ]);
  await page.locator("#choose-photos").setInputFiles(photos);
  await expect(page.locator("#status")).toContainText("Added");
  await openBackground(page);
  await openTab(page, "Your photo");
  await recordPictureSteps(page);
  await page.locator("#background-choices input").first().check();
  // In any other order, a photo removed in between could come back.
  await expect.poll(() => page.evaluate(() => (window as unknown as { steps: string[] }).steps)).toEqual(["set photo", "request", "small picture", "read file"]);
  await page.locator("#background-adjustments > summary").click();
  await page.getByRole("slider", { name: "Blur" }).press("Home");
  await expect(summary(page)).toHaveText("Your photo");
  const edge = async () => (await marginPixels(page, [[0.02, 0.495], [0.02, 0.505]])).map(([, green]) => green!);
  await expect.poll(async () => { const [above, below] = await edge(); return above! < 250 && below! > 40; }).toBe(true);

  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.locator("#photo-toolbar [data-photo=remove]").click();
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await allowDecoding(page);
  await expect.poll(async () => { const [above, below] = await edge(); return above! >= 250 && below! <= 40; }).toBe(true);
  await expect(summary(page)).toHaveText("Your photo");
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a transparent background shows a checkerboard, and a lost context brings pictures back", async ({ page }) => {
  await start(page, ["#d02020"]);
  await openTab(page, "None");
  await expect(summary(page)).toHaveText("Transparent");
  await expect(page.locator("#background-adjustments")).toBeHidden();
  await expect.poll(async () => new Set((await marginPixels(page, Array.from({ length: 60 }, (_, i) => [0.1 + i * 0.005, 0.04] as const))).map(String)).size).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(summary(page)).toHaveText("White");
  await expect(page.getByRole("radio", { name: "Color", exact: true })).toBeChecked();

  await openTab(page, "Your photo");
  await page.locator("#background-choices input").first().check();
  const red = MARGIN_POINTS.map(() => [0xd0, 0x20, 0x20]);
  await expectMargin(page, red, 6);
  await page.evaluate(async () => {
    const lost = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    lost.loseContext();
    await new Promise((resolve) => setTimeout(resolve, 50));
    lost.restoreContext();
  });
  await expectMargin(page, red, 6);
});

test("removing all photos takes a picture behind the collage away, and undo brings it back", async ({ page }) => {
  await start(page, ["#d02020", "#d02020"]);
  await openTab(page, "Your photo");
  await page.locator("#background-choices input").first().check();
  const red = MARGIN_POINTS.map(() => [0xd0, 0x20, 0x20]);
  await expectMargin(page, red, 6);
  const bringBack = await removeAllPhotos(page);
  await addPhotos(page, ["#2050d0"], "1 photo");
  await expect(summary(page)).toHaveText("White");
  await expectMargin(page, MARGIN_POINTS.map(() => [255, 255, 255]));
  await page.locator("#undo").click();
  await bringBack();
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await expectMargin(page, red, 6);

  await openTab(page, "Other image");
  await page.locator("#background-file").setInputFiles((await generatePhotos(page, [{ name: "green.jpg", width: 300, height: 200, color: "#20a040" }]))[0]!);
  await expect(summary(page)).toHaveText("Other image");
  const bringBackAgain = await removeAllPhotos(page);
  await expect(summary(page)).toHaveText("White");
  await bringBackAgain();
  await expectMargin(page, MARGIN_POINTS.map(() => [0x20, 0xa0, 0x40]), 4);

  // Nothing of the photos can be seen in a pattern.
  await openTab(page, "Pattern");
  await choose(page, "Picnic");
  await removeAllPhotos(page);
  await addPhotos(page, ["#2050d0"], "1 photo");
  await expect(summary(page)).toHaveText("Picnic");
});

test("in Freeform a photo stays behind the collage while others move, and removing all photos and undo take it away and back", async ({ page }) => {
  await start(page, ["#d02020", "#2050d0", "#20a040"]);
  await openTab(page, "Your photo");
  const choices = page.locator("#background-choices input");
  await choices.first().check();
  const red = MARGIN_POINTS.map(() => [0xd0, 0x20, 0x20]);
  await page.locator("aside > details > summary", { hasText: "Layout" }).click();
  await page.getByRole("radio", { name: "Freeform" }).click();
  await expect(page.locator("#layout-summary")).toHaveText("Freeform");
  await expectMargin(page, red, 6);

  // Over the next photo and on top of the pile, which changes the order in which photos are drawn.
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowDown");
  await page.getByRole("button", { name: "Bring to front" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Bring to front");
  await page.keyboard.press("Escape");
  await openBackground(page);
  await expect(choices.first()).toBeChecked();
  expect(await choices.evaluateAll((all) => all.map((input) => input.ariaLabel))).toEqual(["photo 0.jpg", "photo 1.jpg", "photo 2.jpg"]);
  await expectMargin(page, red, 6);

  // A new background leaves the photos where they are.
  await choices.nth(2).check();
  await expectMargin(page, MARGIN_POINTS.map(() => [0x20, 0xa0, 0x40]), 6);
  await page.locator("#undo").click();
  await expectMargin(page, red, 6);
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Bring to front");

  const bringBack = await removeAllPhotos(page);
  await expect(summary(page)).toHaveText("White");
  await bringBack();
  await expectMargin(page, red, 6);
  await expect(page.locator("#layout-summary")).toHaveText("Freeform");
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Bring to front");
});

test("removing a photo leaves the other small pictures as they are", async ({ page }) => {
  await drawPicturesPlainly(page);
  await start(page, Array.from({ length: 15 }, (_, i) => `hsl(${i * 24} 80% 45%)`));
  await openTab(page, "Your photo");
  // Found and read in one step, because labels that are replaced hand their canvases on.
  const drawnPictures = () => page.evaluate(() => [...document.querySelectorAll("#background-choices label")].map((label) => {
    const { data } = label.querySelector("canvas")!.getContext("2d")!.getImageData(48, 48, 1, 1);
    return [label.querySelector("input")!.ariaLabel!.split(",")[0]!, data.join()] as const;
  }));
  await expect.poll(async () => (await drawnPictures()).filter(([, color]) => color.endsWith(",255")).length).toBe(11);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  const before = new Map(await drawnPictures());
  // Read before anything could be drawn again.
  const blank = await page.evaluate(() => {
    const blanks: number[] = [];
    new MutationObserver(() => blanks.push([...document.querySelectorAll("#background-choices canvas")]
      .filter((canvas) => (canvas as HTMLCanvasElement).getContext("2d")!.getImageData(48, 48, 1, 1).data[3] === 0).length))
      .observe(document.querySelector("#background-choices")!, { childList: true });
    document.querySelector<HTMLElement>("#photo-toolbar [data-photo=remove]")!.click();
    return new Promise<number>((resolve) => setTimeout(() => resolve(Math.max(...blanks)), 500));
  });
  expect(blank).toBeLessThanOrEqual(1);
  await expect.poll(async () => (await drawnPictures()).filter(([, color]) => color.endsWith(",255")).length).toBe(11);
  const after = await drawnPictures();
  expect(after.filter(([name, color]) => before.get(name) === color).length).toBe(10);
});

test("removing the last photo by hand takes the photo behind the collage away in the same step", async ({ page }) => {
  await start(page, ["#d02020", "#d02020"]);
  await openTab(page, "Your photo");
  await page.locator("#background-choices input").first().check();
  const red = MARGIN_POINTS.map(() => [0xd0, 0x20, 0x20]);
  const remove = async () => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.locator("#photo-toolbar [data-photo=remove]").click();
  };
  await remove();
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expectMargin(page, red, 6);
  await remove();
  await expect(page.locator("#collage")).toBeHidden();
  await addPhotos(page, ["#2050d0"], "1 photo");
  await expect(summary(page)).toHaveText("White");
  await page.locator("#undo").click();
  await page.locator("#undo").click();
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expectMargin(page, red, 6);
});

test("small photo pictures follow the size of the collage", async ({ page }) => {
  await page.locator("#choose-photos").setInputFiles([await darkTopImage(page)]);
  await expect(page.locator("#status")).toContainText("Added");
  await openBackground(page);
  await openTab(page, "Your photo");
  const pixels = () => page.locator("#background-choices canvas").evaluate((canvas: HTMLCanvasElement) => [12, 84].map((y) => canvas.getContext("2d")!.getImageData(48, y, 1, 1).data[0]!));
  await expect.poll(async () => { const [top, bottom] = await pixels(); return bottom! - top!; }).toBeGreaterThan(80);
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await openBackground(page);
  // The tall canvas shows only the middle of the photo's height, where it is light.
  await expect.poll(async () => { const [top, bottom] = await pixels(); return bottom! - top!; }).toBeLessThan(40);
  const kept = await pixels();
  await openTab(page, "Color");
  await openTab(page, "Your photo");
  await expect.poll(async () => (await pixels())[1]).toBeGreaterThan(0);
  expect(await pixels()).toEqual(kept);
});

test("a line shows where a dark collage ends", async ({ page }) => {
  await start(page, ["#d02020"]);
  const edge = page.locator("#collage-edge");
  await expect(edge).toBeHidden();
  await page.getByRole("option", { name: "Ink" }).click();
  await expect(edge).toBeVisible();
  /** The lightest pixel within 2 pixels of the middle of each side, and one 8 pixels outside. */
  const atEdge = async () => {
    const stage = (await page.locator("#stage").boundingBox())!;
    const { scale, offsetX, offsetY } = fitView(canvas, { width: stage.width - 56, height: stage.height - 28 - 88 }, 0);
    const [width, height] = [canvas.width * scale, canvas.height * scale];
    const box = (await edge.boundingBox())!;
    expect(box.width / box.height).toBeCloseTo(1.5, 1);
    expect(Math.abs(box.x - stage.x - 28 - offsetX) + Math.abs(box.y - stage.y - 28 - offsetY)).toBeLessThan(1);
    expect(Math.abs(box.width - width) + Math.abs(box.height - height)).toBeLessThan(1);
    const near = [-2, -1, 0, 1].map((d) => [d / width, 0.5] as const);
    const right = [-1, 0, 1, 2].map((d) => [1 + d / width, 0.5] as const);
    const pixels = await marginPixels(page, [...near, ...right, [-8 / width, 0.5]]);
    return [Math.max(...pixels.slice(0, 4).map(([red]) => red!)), Math.max(...pixels.slice(4, 8).map(([red]) => red!)), pixels[8]![0]!];
  };
  const [left, right, outside] = await atEdge();
  expect(Math.min(left!, right!)).toBeGreaterThan(outside! + 40);
  await page.getByRole("option", { name: "Sky" }).click();
  await expect(edge).toBeHidden();
  await page.getByRole("option", { name: "Ink" }).click();
  await removeAllPhotos(page);
  await expect(edge).toBeHidden();

  // The photo behind the collage goes in the same step as the last one in it.
  await addPhotos(page, ["#101010"], "1 photo");
  await openTab(page, "Your photo");
  await page.locator("#background-choices input").first().check();
  await expect(edge).toBeVisible();
  await removeAllPhotos(page);
  await addPhotos(page, ["#d02020"], "1 photo");
  await expect(summary(page)).toHaveText("White");
  await expect(edge).toBeHidden();
});

test("the small picture of a background shows its blur after its photo is removed", async ({ page }) => {
  await page.locator("#choose-photos").setInputFiles([await darkTopImage(page), ...await generatePhotos(page, [{ name: "other.jpg", width: 300, height: 200, color: "#2050d0" }])]);
  await expect(page.locator("#status")).toContainText("Added");
  await openBackground(page);
  await openTab(page, "Your photo");
  const first = page.locator("#background-choices label").first();
  /** Just above and below the line in the photo. A blurred picture mixes them. */
  const atLine = () => first.locator("canvas").evaluate((canvas: HTMLCanvasElement) => [21, 27].map((y) => canvas.getContext("2d")!.getImageData(48, y, 1, 1).data[0]!));
  await expect.poll(async () => (await atLine())[1]).toBeGreaterThan(0);
  const [above, below] = await atLine();
  expect(below! - above!).toBeLessThan(150);
  await first.getByRole("radio").check();
  await page.locator("#background-adjustments > summary").click();
  await page.getByRole("slider", { name: "Blur" }).press("Home");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.locator("#photo-toolbar [data-photo=remove]").click();
  await expect(first.getByRole("radio")).toHaveAccessibleName("Chosen earlier, no longer in the collage");
  await expect.poll(async () => { const [above, below] = await atLine(); return below! - above!; }).toBeGreaterThan(200);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
  test.describe(`on a phone of ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test("opening Background shows its kinds and a row of choices, whatever the background is", async ({ page }) => {
      await start(page, ["#d02020", "#2050d0"]);
      const heading = page.locator("aside > details > summary", { hasText: "Background" });
      for (const [kind, name] of [["Color", "Navy"], ["Gradient", "Carnival"], ["Glow", "Tide"], ["Pattern", "Picnic"], ["Surface", "Dark walnut"], ["Photo colors", "Color mix from your photos"], ["Your photo", "photo 1.jpg"], ["None", "Transparent"]] as const) {
        await openTab(page, kind);
        const choice = kind === "Color" ? page.locator("#background-color [value='#263b5e'] button") : page.locator("#background-choices label", { has: page.getByRole("radio", { name }) });
        await choice.click();
        await page.locator("#background-tab").evaluate((row) => (row.scrollLeft = 0));
        await heading.tap();
        await page.locator("aside").evaluate((panel) => (panel.scrollTop = 0));
        await heading.tap();
        const covered = () => page.evaluate((kind) => {
          const shown = [document.querySelector("aside > details[open] > summary")!, document.querySelector(`#background-tab [data-checked]`)!, document.querySelector(kind === "Color" ? "#background-color ui-color-picker-swatch-item button" : "#background-choices label")!];
          return shown.filter((element) => {
            const { left, top, right, bottom } = element.getBoundingClientRect();
            const corners = [[left + 6, top + 6], [right - 6, top + 6], [left + 6, bottom - 6], [right - 6, bottom - 6]] as const;
            return !corners.every(([x, y]) => element.contains(document.elementFromPoint(x, y)));
          }).map((element) => element.textContent || element.className || element.localName);
        }, kind);
        await expect.poll(covered, kind).toEqual([]);
      }
    });

    test("a group of patterns is one row, moved to the chosen one", async ({ page }) => {
      await start(page, ["#d02020", "#2050d0"]);
      await openTab(page, "Pattern");
      const labels = page.locator("#background-choices label");
      await expect(labels).toHaveCount(patternChoices.length);
      expect(new Set(await labels.evaluateAll((all) => all.map((label) => (label as HTMLElement).offsetTop))).size).toBe(patternGroups.length);
      await page.getByRole("radio", { name: "Sandy scales", exact: true }).click();
      await openTab(page, "Color");
      await openTab(page, "Pattern");
      const chosen = page.locator("#background-choices label", { has: page.getByRole("radio", { name: "Sandy scales" }) });
      await expect.poll(() => chosen.evaluate((label) => label.getBoundingClientRect().right <= label.parentElement!.getBoundingClientRect().right - 40)).toBe(true);
    });

    test("opening a section shows it from its heading", async ({ page }) => {
      await addPhotos(page, ["#d02020", "#2050d0"], "2 photos");
      const panel = page.locator("aside");
      for (const title of ["Background", "Layout", "Size", "Background", "Size", "Layout", "Background"]) {
        const heading = page.locator("aside > details > summary", { hasText: title });
        // With the last section open, the heading is low in the panel instead of near its top.
        if (title === "Background") await panel.evaluate((element) => (element.scrollTop = 0));
        await heading.scrollIntoViewIfNeeded();
        await heading.tap();
        await expect(async () => {
          const [shown, around] = [(await heading.boundingBox())!, (await panel.boundingBox())!];
          expect(shown.y).toBeGreaterThanOrEqual(around.y - 1);
          const section = (await page.locator("aside > details[open]").boundingBox())!;
          const isWhole = section.y + section.height <= around.y + around.height + 1;
          if (!isWhole) expect(shown.y).toBeLessThan(around.y + around.height / 3 + 1);
          if (title === "Background") await expect(page.locator("#suggested-backgrounds")).toBeInViewport({ ratio: 1 });
        }).toPass({ timeout: 3_000 });
      }
    });
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("every kind of background can be reached and tapped", async ({ page }) => {
    await start(page, ["#d02020", "#2050d0"]);
    for (const [tab, name] of [["Gradient", "Carnival"], ["Glow", "Tide"], ["Pattern", "Slate tiles"], ["Photo colors", "Color mix from your photos"], ["Your photo", "photo 1.jpg"], ["Pattern", "Picnic"]] as const) {
      await page.getByRole("radio", { name: tab, exact: true }).tap();
      const choice = page.locator("#background-choices label", { has: page.getByRole("radio", { name }) });
      await choice.scrollIntoViewIfNeeded();
      await choice.tap();
      await expect(choice.getByRole("radio")).toBeChecked();
    }
    await openTab(page, "Other image");
    await page.locator("#background-file").setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
    await expect(page.getByRole("alert")).toContainText("couldn’t be opened");
    const [message, sliders] = [(await page.getByRole("alert").boundingBox())!, page.locator("#background-adjustments")];
    expect(message.y + message.height).toBeLessThanOrEqual((await sliders.boundingBox())!.y);
    await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.querySelector("aside")!.scrollWidth <= document.querySelector("aside")!.clientWidth)).toBe(true);
  });
});

test.describe("a pattern on top", () => {
  const chosen = (page: Page) => page.locator("#pattern-on-top > summary > span");
  const row = (page: Page) => page.locator("#patterns-on-top");
  const kinds: Readonly<Record<string, string>> = { Graffiti: "Drawn", Doodles: "Drawn", Stars: "Shapes", Hearts: "Shapes", Leaves: "Nature", Daisies: "Nature", Zebra: "Animals" };
  const pick = async (page: Page, name: string) => {
    if (kinds[name]) await page.locator("#pattern-group").getByRole("radio", { name: kinds[name] }).click();
    await row(page).locator("label", { hasText: new RegExp(`^${name}`) }).click({ timeout: 20_000 }); // While all of them are drawn for the first time.
  };
  const undo = (page: Page) => page.getByRole("button", { name: "Undo" });
  /** How many of many points in the margin, as people see it, aren't the background's color. */
  const colored = async (page: Page, background = [255, 255, 255]) => {
    const points = Array.from({ length: 200 }, (_, i) => [(i + 0.5) / 200, i % 2 ? 0.04 : 0.96] as const);
    return (await marginPixels(page, points)).filter((color) => color.some((value, i) => Math.abs(value - background[i]!) > 12)).length;
  };

  test("lies on any background, with its color, strength, size and turn, and each change is one undo step", async ({ page }) => {
    test.slow();
    const asked: string[] = [];
    page.on("request", (request) => { if (request.url().includes("pattern-drawings")) asked.push(request.url()); });
    await start(page, ["#d02020", "#2050d0"]);
    await expect(chosen(page)).toHaveText("None");
    expect(asked).toEqual([]);
    await page.locator("#pattern-on-top > summary").click();
    await expect(page.locator("#pattern-on-top-controls")).toBeHidden();
    await pick(page, "Graffiti");
    await expect.poll(() => colored(page), { timeout: 30_000 }).toBeGreaterThan(40);
    expect(asked).toHaveLength(1);
    await expect(summary(page)).toHaveText("White, graffiti");
    // Auto is dark on white, and light on ink.
    await pick(page, "Hearts");
    await expect.poll(async () => { const count = await colored(page); return count > 5 && count < 160; }, { timeout: 30_000 }).toBe(true);
    await page.getByRole("option", { name: "Ink" }).click();
    await expect(summary(page)).toHaveText("Ink, hearts");
    await expect.poll(async () => Math.max(...(await marginPixels(page, Array.from({ length: 200 }, (_, i) => [(i + 0.5) / 200, 0.04] as const))).map(([red]) => red!)), { timeout: 30_000 }).toBeGreaterThan(150);
    for (const name of ["Strength", "Size", "Turn"]) {
      const slider = page.locator("#pattern-on-top").getByRole("slider", { name });
      const value = page.locator(`#pattern-on-top-${name === "Turn" ? "angle" : name.toLowerCase()} ui-slider-value`);
      const before = await value.innerText();
      await slider.focus();
      await page.keyboard.press(name === "Turn" ? "ArrowRight" : "ArrowLeft"); // It starts at 0.
      await expect(value).not.toHaveText(before);
      await undo(page).click();
      await expect(value).toHaveText(before);
    }
    await page.getByRole("radio", { name: "Own color" }).click();
    await page.locator("#pattern-on-top-color").getByRole("option", { name: "Pink" }).click();
    const pink = async () => (await marginPixels(page, Array.from({ length: 200 }, (_, i) => [(i + 0.5) / 200, 0.04] as const))).some(([red, green, blue]) => red! > 180 && green! < 110 && blue! > 80);
    await expect.poll(pink, { timeout: 30_000 }).toBe(true);
    await undo(page).click();
    await expect.poll(pink, { timeout: 30_000 }).toBe(false);
    await pick(page, "None");
    await expect(summary(page)).toHaveText("Ink");
    await expect(page.locator("#pattern-on-top-controls")).toBeHidden();
    await undo(page).click();
    await expect(summary(page)).toHaveText("Ink, hearts");
  });

  test("the later ones come in groups with their own colors, and are there after a reload", async ({ page }) => {
    test.slow();
    await start(page, ["#d02020", "#2050d0"]);
    await page.locator("#pattern-on-top > summary").click();
    await expect(row(page).getByText("Zebra")).toBeHidden();
    await pick(page, "Zebra");
    await expect(row(page).getByText("Graffiti")).toBeHidden();
    await expect(summary(page)).toHaveText("White, zebra");
    await expect.poll(async () => { const count = await colored(page); return count > 40 && count < 160; }, { timeout: 30_000 }).toBe(true);
    await pick(page, "Daisies");
    await expect.poll(async () => (await marginPixels(page, Array.from({ length: 200 }, (_, i) => [(i + 0.5) / 200, 0.04] as const))).some(([red, green]) => red! > 220 && green! < 180), { timeout: 30_000 }).toBe(true);
    // Undo shows the group of the one that is back.
    await undo(page).click();
    await expect(row(page).getByRole("radio", { name: "Zebra" })).toBeChecked();
    await expect(row(page).getByText("Zebra")).toBeVisible();
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 });
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 30_000 });
    await expect.poll(() => colored(page), { timeout: 30_000 }).toBeGreaterThan(40);
  });

  test("its sliders never make the browser work out every style, and it shows what was chosen while it was closed", async ({ page }) => {
    await start(page, ["#d02020", "#2050d0"]);
    await page.locator("#pattern-on-top > summary").click();
    await pick(page, "Graffiti");
    await expect(summary(page)).toHaveText("White, graffiti");
    const strength = page.locator("#pattern-on-top-strength ui-slider-value");
    await expect(strength).toHaveText(/^\d+%$/);
    const before = parseInt((await strength.textContent())!);
    await page.evaluate(() => {
      const ask = Element.prototype.checkVisibility;
      Element.prototype.checkVisibility = function (...options) {
        if (this.id === "pattern-on-top") document.body.dataset.asked = String(Number(document.body.dataset.asked ?? 0) + 1);
        return ask.apply(this, options);
      };
    });
    const asked = () => page.evaluate(() => Number(document.body.dataset.asked ?? 0));
    // The same text put anywhere again would also do it.
    const again = await page.evaluateHandle(() => {
      const places = new Set<string>();
      new MutationObserver((changes) => {
        for (const { target, addedNodes, removedNodes } of changes) {
          if (addedNodes.length === 1 && removedNodes.length === 1 && addedNodes[0] instanceof Text && addedNodes[0].data === removedNodes[0]!.textContent) places.add((target as Element).outerHTML.slice(0, 120));
        }
      }).observe(document.body, { childList: true, subtree: true });
      return places;
    });
    await page.locator("#pattern-on-top").getByRole("slider", { name: "Strength" }).focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
    await expect(strength).toHaveText(`${before - 4}%`);
    expect(await asked()).toBe(0);
    expect(await again.evaluate((places) => [...places].join("\n"))).toBe("");
    // Closed and opened again, it shows what was chosen meanwhile.
    await page.locator("#pattern-on-top > summary").click();
    await undo(page).click();
    await page.locator("#pattern-on-top > summary").click();
    await expect(strength).not.toHaveText(`${before - 4}%`);
    await pick(page, "Hearts");
    await expect(row(page).getByRole("radio", { name: "Hearts" })).toBeChecked();
    expect(await asked()).toBeGreaterThan(0);
  });

  test("the small pictures follow once its sliders rest, not at every step", async ({ page }) => {
    test.setTimeout(180_000);
    await start(page, ["#d02020", "#2050d0"]);
    await page.locator("#pattern-on-top > summary").click();
    await pick(page, "Leaves");
    await expect.poll(() => colored(page), { timeout: 30_000 }).toBeGreaterThan(5);
    const pictures = () => page.evaluate(() => ["#background-swatch", "#patterns-on-top :checked + canvas"].map((canvas) => document.querySelector<HTMLCanvasElement>(canvas)!.toDataURL()));
    let before = await pictures();
    await expect.poll(async () => { const now = await pictures(), isSame = now.join() === before.join(); before = now; return isSame; }, { intervals: [600], timeout: 30_000 }).toBe(true);
    await page.evaluate(() => {
      const ask = Worker.prototype.postMessage as (...all: unknown[]) => void;
      Worker.prototype.postMessage = function (this: Worker, ...all: unknown[]) {
        if (JSON.stringify(all[0]).includes('"draw swatch"')) document.body.dataset.drawn = String(Number(document.body.dataset.drawn ?? 0) + 1);
        return ask.apply(this, all);
      } as never;
    });
    const slider = page.locator("#pattern-on-top").getByRole("slider", { name: "Turn" });
    // The keys come from the page. A slow machine still rests between two of them now and then, and may draw each picture once then.
    await slider.focus();
    const { rests, drawnMeanwhile } = await page.evaluate(async () => {
      const drawn = () => Number(document.body.dataset.drawn ?? 0);
      let [rests, last, before] = [0, 0, 0];
      for (let i = 0; i < 40; i++) {
        if (i === 3) before = drawn(); // The first step draws them at once.
        if (i >= 3 && performance.now() - last > 200) rests++;
        for (const type of ["keydown", "keyup"]) document.activeElement!.dispatchEvent(new KeyboardEvent(type, { key: "ArrowRight", bubbles: true, cancelable: true }));
        last = performance.now();
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      return { rests, drawnMeanwhile: drawn() - before };
    });
    expect(drawnMeanwhile).toBeLessThanOrEqual(rests * (await row(page).locator("canvas").count() + 1));
    await expect.poll(async () => { const now = await pictures(); return now.every((picture, i) => picture !== before[i]); }, { timeout: 30_000 }).toBe(true);
  });

  test("goes with a preset, stays with Keep background, and is there after a reload", async ({ page }) => {
    test.slow();
    await start(page, ["#d02020", "#2050d0"]);
    await page.locator("#pattern-on-top > summary").click();
    await pick(page, "Doodles");
    const preset = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true }).click();
    await preset("Classic");
    await expect(chosen(page)).toHaveText("None");
    await undo(page).click();
    await expect(chosen(page)).toHaveText("Doodles");
    await page.getByRole("checkbox", { name: "Keep background" }).click();
    await preset("Classic");
    await page.getByRole("button", { name: "Shuffle" }).click();
    await expect(chosen(page)).toHaveText("Doodles");
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 });
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 30_000 });
    await openBackground(page);
    await expect(chosen(page)).toHaveText("Doodles");
    await expect.poll(() => colored(page), { timeout: 30_000 }).toBeGreaterThan(3);
  });

  test("says when its drawings can't be loaded, and choosing it again tries again", async ({ page }) => {
    await page.route(/pattern-drawings/, (route) => route.abort());
    await start(page, ["#d02020"]);
    await page.locator("#pattern-on-top > summary").click();
    await pick(page, "Stars");
    await expect(page.locator("#pattern-on-top-problem")).toBeVisible();
    await page.unroute(/pattern-drawings/);
    await pick(page, "Graffiti");
    await expect(page.locator("#pattern-on-top-problem")).toBeHidden();
    await expect.poll(() => colored(page), { timeout: 30_000 }).toBeGreaterThan(20);
  });
});

async function start(page: Page, colors: readonly string[]): Promise<void> {
  await addPhotos(page, colors, colors.length === 1 ? "1 photo" : `${colors.length} photos`);
  await openBackground(page);
}

async function openBackground(page: Page): Promise<void> {
  await page.locator("aside > details > summary", { hasText: "Background" }).click();
}

async function addPhotos(page: Page, colors: readonly string[], count: string): Promise<void> {
  const files: PhotoFile[] = await generatePhotos(page, colors.map((color, i) => ({ name: `photo ${i}.jpg`, width: 300, height: 200, color })));
  await page.locator("#choose-photos").setInputFiles(files);
  await expect(page.locator("#photo-count")).toHaveText(count);
  await expect(page.locator("#status")).toContainText("Added");
  const settings = page.locator("#panel-choice [value=settings]"); // Only on a narrow screen.
  if (await settings.isVisible()) await settings.click();
}

/** A PNG that is clear, except for a black left half if `hasBlackHalf`. */
async function clearImage(page: Page, name: string, hasBlackHalf: boolean): Promise<PhotoFile> {
  const base64 = await page.evaluate((hasBlackHalf) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 200 });
    const context = canvas.getContext("2d")!;
    if (hasBlackHalf) context.fillRect(0, 0, 150, 200);
    return canvas.toDataURL("image/png").split(",")[1]!;
  }, hasBlackHalf);
  return { name, mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}

/** A PNG that is black in its top quarter and white below. */
async function darkTopImage(page: Page): Promise<PhotoFile> {
  const base64 = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 200 });
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 50, 300, 150);
    context.fillStyle = "#000";
    context.fillRect(0, 0, 300, 50);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  return { name: "dark top.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}

const summary = (page: Page) => page.locator("#background-summary");

async function openTab(page: Page, name: string): Promise<void> {
  await page.getByRole("radio", { name, exact: true }).click();
}

async function choose(page: Page, name: string): Promise<void> {
  await page.locator("aside label", { has: page.getByRole("radio", { name, exact: true }) }).first().click();
}

/** What the engine says the gradient looks like at MARGIN_POINTS. */
function gradientColors(gradient: GradientBackground & Background): number[][] {
  const ramp = gradientRamp(gradient.stops);
  const extent = gradientExtent(gradient, canvas);
  if (extent.kind !== "line") throw new Error("Only linear gradients are checked here");
  const [dx, dy] = [extent.end.x - extent.start.x, extent.end.y - extent.start.y];
  return MARGIN_POINTS.map(([x, y]) => {
    const position = ((x * canvas.width - extent.start.x) * dx + (y * canvas.height - extent.start.y) * dy) / (dx * dx + dy * dy);
    const texel = Math.max(0, Math.min(255, Math.floor(position * 256)));
    return [...ramp.slice(texel * 4, texel * 4 + 3)].map((value) => value * 255);
  });
}

/** Notes the color in the middle of the top margin after every frame. Needs `?stats`. The returned function gives what it saw. */
async function watchMargin(page: Page): Promise<() => Promise<number[][]>> {
  const stage = (await page.locator("#stage").boundingBox())!;
  const view = fitView(canvas, { width: stage.width - 56, height: stage.height - 28 - 88 }, 0);
  await page.evaluate(({ x, y }) => {
    const { renderer } = window as unknown as { renderer: Renderer };
    const gl = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!;
    const marginColors: number[][] = [];
    Object.assign(window, { marginColors });
    const { draw } = renderer;
    let isAsked = false;
    renderer.draw = () => {
      draw();
      if (isAsked) return;
      isAsked = true;
      // A frame can draw a preview first. The collage is the last.
      queueMicrotask(() => {
        isAsked = false;
        const pixel = new Uint8Array(4);
        gl.readPixels(x * devicePixelRatio, gl.drawingBufferHeight - y * devicePixelRatio, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        marginColors.push([...pixel.slice(0, 3)]);
      });
    };
  }, { x: Math.round(28 + view.offsetX + canvas.width * view.scale * 0.5), y: Math.round(28 + view.offsetY + canvas.height * view.scale * 0.03) });
  return () => page.evaluate(() => (window as unknown as { marginColors: number[][] }).marginColors);
}

/** Undefined leaves a point out. */
async function expectMargin(page: Page, expected: readonly (readonly number[] | undefined)[], tolerance = 4): Promise<void> {
  // While previews are drawn, one screenshot can take seconds on a slow machine.
  const strip = page.locator("#preset-strip");
  if (await strip.isVisible()) await expect(strip).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
  await expect(async () => {
    const seen = await marginPixels(page, MARGIN_POINTS);
    expected.forEach((color, i) => color && expectNear(seen[i]!, color, tolerance));
  }).toPass({ timeout: 4_000 });
}

function expectNear(seen: readonly number[], expected: readonly number[], tolerance: number): void {
  const off = Math.max(...expected.map((value, i) => Math.abs(value - seen[i]!)));
  expect(off, `${seen} should be ${expected.map(Math.round)}`).toBeLessThanOrEqual(tolerance);
}

/** Reads a screenshot of the fitted canvas, so it checks what a person sees. */
async function marginPixels(page: Page, points: readonly (readonly [number, number])[]): Promise<number[][]> {
  const stage = (await page.locator("#stage").boundingBox())!;
  const view = fitView(canvas, { width: stage.width - 56, height: stage.height - 28 - 88 }, 0);
  const screenshot = (await page.screenshot()).toString("base64");
  return page.evaluate(async ({ screenshot, points }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${screenshot}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]);
  }, { screenshot, points: points.map(([x, y]) => [stage.x + 28 + view.offsetX + x * canvas.width * view.scale, stage.y + 28 + view.offsetY + y * canvas.height * view.scale] as const) });
}

async function swatchPixel(page: Page, name: string): Promise<number[]> {
  return page.locator("aside label", { has: page.getByRole("radio", { name, exact: true }) }).first().locator("canvas")
    .evaluate((canvas: HTMLCanvasElement) => [...canvas.getContext("2d")!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data.slice(0, 3)]);
}

/** For tests of which small picture is where, not of how it looks. Without graphics, none waits until the graphics are ready. */
async function drawPicturesPlainly(page: Page): Promise<void> {
  const answerPlainly = () => addEventListener("message", ({ data: { id, request } }) => {
    if (request.task !== "draw swatch") return postMessage({ id, answer: null });
    const context = new OffscreenCanvas(1, 1).getContext("2d")!;
    const [red, green, blue] = request.picture?.sample.pixels ?? [128, 128, 128];
    context.fillStyle = `rgb(${red} ${green} ${blue})`;
    context.fillRect(0, 0, 1, 1);
    postMessage({ id, answer: context.canvas.transferToImageBitmap() });
  });
  await page.route(/background-worker/, async (route) => route.fulfill({ response: await route.fetch({ maxRetries: 3 }), body: `(${answerPlainly})();` }));
  await page.goto("/");
}

async function watchPictures(page: Page): Promise<void> {
  await page.route(/(background|photo)-worker/, async (route) => {
    const response = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response, body: `(${countPictures})(true, ${route.request().url().includes("background-worker")});\n${await response.text()}` });
  });
  await page.addInitScript(countPictures, false);
  await page.goto("/?stats");
}

/** Lists what the page does to show another background picture, in order. */
async function recordPictureSteps(page: Page): Promise<void> {
  await page.evaluate(() => {
    const steps: string[] = [];
    const { renderer } = window as unknown as { renderer: Renderer };
    const { setBackground, requestBackgroundPicture, setBackgroundPicture } = renderer;
    Object.assign(window, { steps });
    Object.assign(renderer, {
      setBackground(background: Background) {
        steps.push(`set ${background.kind}`);
        setBackground(background);
      },
      requestBackgroundPicture() {
        steps.push("request");
        return requestBackgroundPicture();
      },
      setBackgroundPicture(picture: Parameters<Renderer["setBackgroundPicture"]>[0]) {
        steps.push(!picture ? "no picture" : picture.bitmap.width < 100 ? "small picture" : "picture");
        return setBackgroundPicture(picture);
      },
    } satisfies Partial<Renderer>);
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: { request?: { task?: string } }, ...rest: []) {
      if (message?.request?.task === "decode") steps.push("read file");
      post.call(this, message, ...rest);
    };
  });
}

async function allowDecoding(page: Page): Promise<void> {
  await page.evaluate(() => new BroadcastChannel("background pictures").postMessage("decode"));
}

type PictureCounts = Record<"opened" | "closed" | "largest" | "read" | "reading" | "mostReading", number>;

/** `read` and `reading` are the files that the background worker opened. */
async function pictureCounts(page: Page): Promise<PictureCounts> {
  return page.evaluate(() => (window as unknown as { pictures: PictureCounts }).pictures);
}

/** Counts the pictures that are opened and closed on the page and in workers. In the background worker, decoding waits to be allowed. */
function countPictures(isWorker: boolean, mustWait = false): void {
  const channel = new BroadcastChannel("background pictures");
  const pictures = { opened: 0, closed: 0, largest: 0, read: 0, reading: 0, mostReading: 0 };
  const count = (name: "opened" | "closed", width = 0) => {
    pictures[name]++;
    pictures.largest = Math.max(pictures.largest, width);
    if (isWorker) channel.postMessage({ name, width });
  };
  const countReading = (by: number) => {
    if (isWorker) return channel.postMessage({ reading: by });
    pictures.reading += by;
    pictures.read += Math.max(0, by);
    pictures.mostReading = Math.max(pictures.mostReading, pictures.reading);
  };
  const mayDecode = new Promise<void>((resolve) => channel.addEventListener("message", ({ data }) => {
    if (data === "decode") resolve();
    else if (isWorker) return;
    else if (data.reading) countReading(data.reading);
    else count(data.name, data.width);
  }));
  if (!isWorker) Object.assign(window, { pictures });
  const create = createImageBitmap;
  globalThis.createImageBitmap = (async (source: ImageBitmapSource, options?: ImageBitmapOptions) => {
    const isBackgroundFile = mustWait && source instanceof File;
    if (isBackgroundFile) {
      countReading(1);
      await mayDecode;
    }
    const picture = await create(source, options).finally(() => isBackgroundFile && countReading(-1));
    count("opened", source instanceof File ? 0 : picture.width);
    return picture;
  }) as typeof createImageBitmap;
  const transfer = OffscreenCanvas.prototype.transferToImageBitmap;
  OffscreenCanvas.prototype.transferToImageBitmap = function () {
    count("opened", this.width);
    return transfer.call(this);
  };
  const close = ImageBitmap.prototype.close;
  ImageBitmap.prototype.close = function () {
    if (this.width > 0) count("closed");
    close.call(this);
  };
}

test("the first preset with a blurred background finds everything built", async ({ page }) => {
  await page.addInitScript(() => {
    const ofCollage = (gl: WebGL2RenderingContext) => (gl.canvas as HTMLCanvasElement).id === "collage";
    const { linkProgram, shaderSource, attachShader, useProgram, drawArrays } = WebGL2RenderingContext.prototype;
    const [sources, blurs, built] = [new WeakMap<WebGLShader, string>(), new WeakSet<WebGLProgram>(), { linked: 0, blurred: 0 }];
    let used: WebGLProgram | null = null;
    Object.assign(window, { built });
    Object.assign(WebGL2RenderingContext.prototype, {
      shaderSource(this: WebGL2RenderingContext, shader: WebGLShader, source: string) {
        sources.set(shader, source);
        shaderSource.call(this, shader, source);
      },
      attachShader(this: WebGL2RenderingContext, program: WebGLProgram, shader: WebGLShader) {
        if (sources.get(shader)!.includes("lowAt")) blurs.add(program); // The last of those for a blur.
        attachShader.call(this, program, shader);
      },
      linkProgram(this: WebGL2RenderingContext, program: WebGLProgram) {
        if (ofCollage(this)) built.linked++;
        linkProgram.call(this, program);
      },
      useProgram(this: WebGL2RenderingContext, program: WebGLProgram | null) {
        if (ofCollage(this)) used = program;
        useProgram.call(this, program);
      },
      drawArrays(this: WebGL2RenderingContext, ...how: [number, number, number]) {
        if (ofCollage(this) && used && blurs.has(used)) built.blurred++;
        drawArrays.apply(this, how);
      },
    });
  });
  await page.goto("/");
  const built = () => page.evaluate(() => ({ ...(window as unknown as { built: { linked: number; blurred: number } }).built }));
  await expect.poll(async () => (await built()).blurred, { timeout: 30_000 }).toBe(1); // While nothing else is to do.
  const { linked } = await built();
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c02020", "#20a040", "#2050d0"].map((color, i) => ({ name: `${i}.jpg`, width: 900, height: 600, color }))));
  await expect(page.locator("#status")).toHaveText("Added 3 photos", { timeout: 15_000 });
  await page.locator("#preset-strip").getByRole("radio", { name: "Daydream" }).click();
  await expect.poll(async () => (await built()).blurred, { timeout: 15_000 }).toBeGreaterThan(1);
  expect((await built()).linked).toBe(linked);
});
