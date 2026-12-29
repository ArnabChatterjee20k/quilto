import { expect, test } from "@playwright/test";
import type { Locator, Page, Route } from "@playwright/test";
import { adjusting } from "./adjusting.ts";
import { generatePhotos } from "./generated-photos.ts";
import { inPhotoSize } from "./photo-size.ts";
import { carried, drag, edge, nextFrame, ring, swipe } from "./picked-frame.ts";
import { removeAllPhotos } from "./removing-photos.ts";
import { openKeyboard, pressWithFinger } from "./phone-keyboard.ts";
import { moveView } from "./moving-view.ts";
import { openAllFonts } from "./fonts.ts";
import { kept } from "./kept.ts";
import { openMore } from "./more-for-photo.ts";

let pageErrors: Error[];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(
    await generatePhotos(page, ["#d02020", "#20a040", "#2050d0", "#d0a020", "#8020c0", "#20b0b0"].map((color, i) => ({ name: `${i}.jpg`, width: 640, height: 480, color }))),
  );
  await expect(page.locator("#status")).toContainText("Added");
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test("four fonts show at first, and the button below them names another one in use and opens all", async ({ page }) => {
  const fonts = page.locator("#text-font").getByRole("radio");
  const more = page.locator("#text-font + .more-fonts");
  const namesShown = () => fonts.evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")));
  const usual = ["Montserrat", "Fraunces", "Caveat", "Anton"];
  await addText(page, "Mia");
  expect(await namesShown()).toEqual(usual);
  await expect(more).toHaveText("More fonts");
  await fonts.nth(0).focus();
  for (const name of ["Fraunces", "Caveat", "Anton", "Montserrat"]) {
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("#text-font").getByRole("radio", { name })).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(more).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(fonts).toHaveCount(14);
  expect((await namesShown()).slice(0, 4)).toEqual(usual); // They stay where they were.
  await page.locator("#text-font").getByRole("radio", { name: "Kalam" }).click();
  await expect(more).toHaveText("More fonts Kalam");
  await page.keyboard.press("Escape");
  await page.locator("#text-list button").click();
  await expect(fonts).toHaveCount(14); // Open for the whole visit.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });

  await page.reload();
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  await expect.poll(namesShown).toEqual(usual);
  await expect(more).toHaveText("More fonts Kalam");
  await page.locator("#title-place").getByRole("radio", { checked: true }).focus();
  await page.keyboard.press("Tab");
  await expect(fonts.first()).toBeFocused(); // Keys still reach the row while none of the four is in use.
  await more.click();
  await expect(page.locator("#text-font").getByRole("radio", { name: "Kalam" })).toBeChecked();
});

test("opening Text gets only the fonts that it shows", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => void asked.push(request.url()));
  await page.locator("#text-section > summary").click();
  for (const font of [/caveat[^/]*woff2/, /fraunces[^/]*woff2/]) await expect.poll(() => asked.some((url) => font.test(url))).toBe(true);
  await page.waitForLoadState("networkidle");
  expect(asked.filter((url) => /cormorant[^/]*woff2/.test(url))).toEqual([]); // The only one that no look has.
});

test("a long text or a long word stays in one line of its section's heading", async ({ page }) => {
  await addText(page, "Mia");
  const heading = page.locator("#text-section > summary");
  const { height } = (await heading.boundingBox())!;
  for (const words of ["Our long summer by the sea with all of the cousins, and the dog. ".repeat(3).trim(), "Donaudampfschifffahrtsgesellschaftskapitän".repeat(2)]) {
    await page.locator("#text-words").fill(words);
    await expect(page.locator("#text-summary")).toHaveText(words);
    expect((await heading.boundingBox())!.height).toBe(height);
    expect(await page.locator("aside").evaluate((panel) => panel.scrollWidth - panel.clientWidth)).toBe(0);
    await expect(heading.getByText("Text", { exact: true })).toBeInViewport({ ratio: 1 });
  }
});

const look = (page: Page, name: string) => page.locator("#text-looks").getByRole("radio", { name, exact: true });

test("a look changes the letters and what is behind them, not the words, as one step", async ({ page }) => {
  await addText(page, "Our summer");
  const size = (await page.locator("#text-size ui-slider-value").textContent())!;
  await look(page, "Poster").click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Text look");
  await expect(look(page, "Poster")).toBeChecked();
  await expect(page.locator("#text-font").getByRole("radio", { name: "Anton" })).toBeChecked();
  await expect(page.locator("#text-words")).toHaveValue("Our summer");
  await expect(page.locator("#text-size ui-slider-value")).toHaveText(size);
  if (process.env.SHOTS) for (const [width, height] of [[1280, 900], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${process.env.SHOTS}/row-${width}.png` });
    await page.locator("#text-looks").screenshot({ path: `${process.env.SHOTS}/only-${width}.png` });
  }
  await page.locator("#text-backing").getByRole("radio", { name: "Nothing" }).click();
  await expect(page.locator("#text-looks [data-checked]")).toHaveCount(0); // It is the person's own now.
  await page.locator("#undo").click();
  await expect(look(page, "Poster")).toBeChecked();
  await page.locator("#undo").click();
  await expect(page.locator("#text-looks [data-checked]")).toHaveCount(0);
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add text");
});

test("a title in a look follows the background, also after a reload, and gets what it needs on the photos", async ({ page }) => {
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas");
  await look(page, "Magazine").click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Text look");
  await nextFrame(page);
  expect((await ink(page))!.colors).toEqual(["#1b1b1c"]);
  await page.locator("#preset-strip ui-segmented-control-item", { hasText: "Spotlight" }).click();
  await expect(look(page, "Magazine")).toBeChecked();
  await nextFrame(page);
  expect((await ink(page))!.colors).toEqual(["#ffffff"]);
  await kept(page);
  await page.reload();
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  await expect(look(page, "Magazine")).toBeChecked();
  await expect(page.locator("#text-font + .more-fonts")).toHaveText("More fonts Abril Fatface");
  await page.locator("#title-place").getByRole("radio", { name: "On the photos" }).click();
  await nextFrame(page);
  expect((await ink(page))!.colors).toEqual(["#1b1b1c", "#ffffff"]);
  await expect(look(page, "Magazine")).toBeChecked();
  // Another color is the person's own, on the next background, too.
  await page.locator("#title-place").getByRole("radio", { name: "Top" }).click();
  await page.locator("#text-colors").getByRole("radio", { name: "Yellow", exact: true }).click();
  await page.locator("#preset-strip ui-segmented-control-item", { hasText: "Gallery" }).click();
  await nextFrame(page);
  expect((await ink(page))!.colors).toEqual(["#ffd23f"]);
});

test("a text beside the photos gets something behind it when a preset puts photos there, and loses it when they are gone again", async ({ page }) => {
  await adjusting(page, "Padding").then(({ number }) => number.fill("140").then(() => number.press("Enter")));
  const behind = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  const preset = (name: string) => page.locator("#preset-strip ui-segmented-control-item", { hasText: name }).click();
  await addText(page, "With love");
  await look(page, "Magazine").click();
  await page.locator("#collage").focus();
  for (let i = 0; i < 60; i++) await page.keyboard.down("ArrowUp"); // Up to the edge of the collage.
  await page.keyboard.up("ArrowUp");
  await expect(behind("Nothing")).toBeChecked();
  await preset("Spotlight");
  await expect(behind("Box")).toBeChecked();
  await expect(look(page, "Magazine")).toBeChecked();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Preset");
  await page.locator("#undo").click();
  await expect(behind("Nothing")).toBeChecked();
  await page.locator("#redo").click();
  await expect(behind("Box")).toBeChecked();
  await adjusting(page, "Padding").then(({ number }) => number.fill("140").then(() => number.press("Enter")));
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await preset("Gallery");
  await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  await expect(look(page, "Magazine")).toBeChecked();
  await expect(behind("Nothing")).toBeChecked();
  // Beside photos again, it looks as its look does on the background of now, and not as before.
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");
  const letters = async () => {
    await nextFrame(page);
    return (await ink(page))!.colors;
  };
  expect(await letters()).toEqual(["#1b1b1c"]);
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await preset("Spotlight");
  await page.locator("#text-list button").click();
  await expect(behind("Box")).toBeChecked();
  await page.getByRole("checkbox", { name: "Keep layout" }).click();
  await adjusting(page, "Padding").then(({ number }) => number.fill("140").then(() => number.press("Enter")));
  await preset("Darkroom");
  await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  await expect(behind("Nothing")).toBeChecked();
  expect(await letters()).toEqual(["#ffffff"]);
});

for (const name of ["Handwritten", "Magazine"]) {
  test(`a tapped color stays in the look ${name}, beside the photos, on other presets, in a strip and after a reload`, async ({ page }) => {
    test.slow();
    await adjusting(page, "Padding").then(({ number }) => number.fill("140").then(() => number.press("Enter")));
    const colors = page.locator("#text-colors");
    const letters = async () => {
      await nextFrame(page);
      return (await ink(page))!.colors;
    };
    await addText(page, "With love");
    await look(page, name).click();
    await page.locator("#collage").focus();
    for (let i = 0; i < 60; i++) await page.keyboard.down("ArrowUp"); // Up to the edge of the collage.
    await page.keyboard.up("ArrowUp");
    const own = await letters();
    await colors.getByRole("radio", { name: "White", exact: true }).click();
    expect(await letters()).toEqual(["#ffffff"]);
    await expect(look(page, name)).not.toBeChecked(); // So it can be chosen again.
    await page.getByLabel("Text size").press("ArrowRight");
    expect(await letters()).toEqual(["#ffffff"]);
    await page.getByRole("checkbox", { name: "Keep layout" }).click();
    for (const preset of ["Darkroom", "Gallery"]) {
      await page.locator("#preset-strip ui-segmented-control-item", { hasText: preset }).click();
      expect(await letters(), preset).toEqual(["#ffffff"]);
    }
    await page.locator("#title-place").getByRole("radio", { name: "Top" }).click();
    expect(await letters()).toEqual(["#ffffff"]);
    await page.locator("#preset-strip ui-segmented-control-item", { hasText: "Darkroom" }).click();
    await page.locator("#preset-strip ui-segmented-control-item", { hasText: "Gallery" }).click();
    expect(await letters()).toEqual(["#ffffff"]);
    await kept(page);
    await page.reload();
    await page.locator("#text-section > summary").click();
    await page.locator("#text-list button").click();
    expect(await letters()).toEqual(["#ffffff"]);
    await look(page, name).click();
    expect(await letters()).toEqual(own);
  });
}

test("Nothing takes away what a look has behind it on photos, until somebody chooses the look again", async ({ page }) => {
  const behind = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  await addText(page, "Summer");
  for (const name of ["Magazine", "Elegant", "Handwritten"]) {
    await look(page, name).click();
    await expect(behind("Nothing")).not.toBeChecked();
    await behind("Nothing").click();
    await expect(behind("Nothing")).toBeChecked();
    await page.getByLabel("Text size").press("ArrowRight");
    await page.locator("#collage").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move text");
    await page.keyboard.press("Escape"); // Lets go of it.
    await page.locator("#text-list button").click();
    await expect(behind("Nothing"), name).toBeChecked();
    await look(page, name).click();
    await expect(behind("Nothing"), name).not.toBeChecked();
  }
});

test("Nothing behind a text on the photos stays, and its color too, when the background becomes a picture or a dark color", async ({ page }) => {
  const behind = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  await addText(page, "Summer");
  await look(page, "Magazine").click();
  await behind("Nothing").click();
  await nextFrame(page);
  const { colors } = (await ink(page))!;
  await page.locator("details:has(#background-tab) > summary").click();
  for (const kind of ["photo", "gradient"]) {
    await page.locator(`#background-tab [value=${kind}]`).click();
    await page.locator("#background-choices input").first().check();
    await nextFrame(page);
    expect((await ink(page))!.colors).toEqual(colors);
  }
  await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  await expect(behind("Nothing")).toBeChecked();
});

test("with Nothing behind it by choice, a text can be read beside the photos and has its own color on them", async ({ page }) => {
  test.slow();
  await adjusting(page, "Padding").then(({ number }) => number.fill("140").then(() => number.press("Enter")));
  const nothing = page.locator("#text-backing").getByRole("radio", { name: "Nothing", exact: true });
  const preset = (name: string) => page.locator("#preset-strip ui-segmented-control-item", { hasText: name }).click();
  const letters = async () => {
    await nextFrame(page);
    return (await ink(page))!.colors;
  };
  await addText(page, "With love");
  await look(page, "Handwritten").click();
  await nothing.click();
  expect(await letters()).toEqual(["#ffffff"]);
  await page.locator("#collage").focus();
  for (let i = 0; i < 60; i++) await page.keyboard.down("ArrowUp"); // Up to the edge of the collage.
  await page.keyboard.up("ArrowUp");
  await expect(nothing).toBeChecked();
  expect(await letters()).toEqual(["#1b1b1c"]);
  await preset("Spotlight"); // With a photo there.
  await expect(nothing).toBeChecked();
  expect(await letters()).toEqual(["#ffffff"]);
  await page.locator("#undo").click();
  expect(await letters()).toEqual(["#1b1b1c"]);
  const text = await ring(page), { y, height } = await edge(page);
  await drag(page, text, { x: text.x, y: y + height * 0.45 }); // Back onto a photo.
  await expect(nothing).toBeChecked();
  expect(await letters()).toEqual(["#ffffff"]);
});

test("a title with a chosen shadow can be read on a dark preset and is dark again on a light one", async ({ page }) => {
  const shadow = page.locator("#text-backing").getByRole("radio", { name: "Shadow", exact: true });
  await page.locator("#preset-strip ui-segmented-control-item", { hasText: "Gallery" }).click();
  await startTitle(page);
  await page.keyboard.type("Our summer");
  await shadow.click();
  await nextFrame(page);
  const { colors } = (await ink(page))!;
  expect(colors[0]).toBe("#1b1b1c");
  for (const [preset, letters] of [["Darkroom", /^#f[c-f]f[c-f]f[c-f]$/], ["Edge to edge", /^#f[c-f]f[c-f]f[c-f]$/], ["Gallery", /^#1b1b1c$/]] as const) {
    await page.locator("#preset-strip ui-segmented-control-item", { hasText: preset }).click();
    await nextFrame(page);
    await expect(shadow, preset).toBeChecked();
    expect((await ink(page))!.colors[0], preset).toMatch(letters);
  }
  expect((await ink(page))!.colors).toEqual(colors);
});

for (const name of ["Box", "Shadow", "Outline", "Nothing"])
  test(`what somebody chose behind a title stays wherever it goes, with ${name}`, async ({ page }) => {
    test.slow();
    const behind = page.locator("#text-backing").getByRole("radio", { name, exact: true }), place = (to: string) => page.locator("#title-place").getByRole("radio", { name: to, exact: true });
    await startTitle(page);
    await page.keyboard.type("SUMMER");
    if (name === "Nothing") await page.locator("#text-backing").getByRole("radio", { name: "Box", exact: true }).click();
    await behind.click();
    await nextFrame(page);
    const { colors } = (await ink(page))!;
    const expectChosen = async (where: string) => {
      await nextFrame(page);
      await expect(behind, where).toBeChecked();
      expect((await ink(page))!.colors, where).toEqual(colors);
    };
    for (const to of ["Bottom", "On the photos", "Top", "On the photos", "Bottom", "Top"]) {
      await place(to).click();
      await expectChosen(to);
    }
    const title = await ring(page);
    await drag(page, title, { x: title.x, y: title.y + 200 });
    await expectChosen("dragged onto the photos");
    for (const preset of ["Darkroom", "Gallery"]) {
      await page.locator("#preset-strip ui-segmented-control-item", { hasText: preset }).click();
      await expect(behind, preset).toBeChecked();
    }
    await expectChosen("Gallery");
    await page.locator("#shuffle").click();
    await nextFrame(page);
    await expect(behind, "Shuffle").toBeChecked(); // Without anything behind them, the letters can have another color on what Shuffle brought.
  });

test("a text with Nothing behind it can be read at the top and the bottom, also after a reload", async ({ page }) => {
  test.slow();
  const behind = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  await addText(page, "With love");
  await look(page, "Handwritten").click();
  await behind("Nothing").click();
  await nextFrame(page);
  const { colors: onPhotos } = (await ink(page))!;
  await kept(page);
  await page.reload();
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  for (const edge of ["Top", "Bottom"]) {
    await page.locator("#title-place").getByRole("radio", { name: "On the photos", exact: true }).click();
    await nextFrame(page);
    expect((await ink(page))!.colors, "its own color").toEqual(onPhotos);
    await page.locator("#title-place").getByRole("radio", { name: edge, exact: true }).click();
    await nextFrame(page);
    await expect(behind("Nothing"), edge).toBeChecked();
    expect((await ink(page))!.colors, edge).not.toEqual(onPhotos);
  }
});

test("Nothing takes away what a look has behind a title, also after a reload and on other backgrounds", async ({ page }) => {
  const behind = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  await page.locator("details:has(#background-tab) > summary").click();
  await page.locator("#background-tab [value=photo]").click();
  await page.locator("#background-choices input").first().check();
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas");
  await look(page, "Magazine").click();
  await expect(behind("Box")).toBeChecked();
  await behind("Nothing").click();
  await expect(behind("Nothing")).toBeChecked();
  await page.getByLabel("Text size").press("ArrowRight");
  await expect(behind("Nothing")).toBeChecked();
  await kept(page);
  await page.reload();
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  await expect(behind("Nothing")).toBeChecked();
  for (const preset of ["Gallery", "Daydream"]) { // The second one has a photo behind it, too.
    await page.locator("#preset-strip ui-segmented-control-item", { hasText: preset }).click();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Preset");
    await nextFrame(page);
    await expect(behind("Nothing"), preset).toBeChecked();
  }
  await look(page, "Magazine").click();
  await expect(behind("Box")).toBeChecked();
});

test("a look whose font is on its way comes with it, and Undo gives it up before", async ({ page }) => {
  const letIn = await holdFont(page, /anton.*woff2/);
  await addText(page, "Our summer");
  await look(page, "Poster").click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Text look");
  await expect(look(page, "Poster")).toBeChecked();
  await page.locator("#undo").click();
  await expect(page.locator("#text-looks [data-checked]")).toHaveCount(0);
  await look(page, "Bold outline").click();
  letIn();
  await expect(page.locator("#text-font").getByRole("radio", { name: "Anton" })).toBeChecked();
  await expect(look(page, "Bold outline")).toBeChecked();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Text look");
  await page.locator("#undo").click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add text");
});

test("a typed text is one undo step, and presets, layouts, sizes and Shuffle leave it", async ({ page }) => {
  await addText(page, "Mia is 7! 100+ - 0");
  await expect(page.locator("#text-words")).toHaveValue("Mia is 7! 100+ - 0");
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add text");
  await page.keyboard.press("Escape");
  await expect(page.locator("#collage")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#text-ring")).toBeHidden();
  await page.locator("#preset-strip ui-segmented-control-item").nth(3).click();
  await page.locator("#shuffle").click();
  await page.locator("summary", { hasText: "Layout" }).click();
  await page.getByRole("radio", { name: "Patchwork", exact: true }).click();
  await page.locator("summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await expect(page.locator("#text-summary")).toHaveText("Mia is 7! 100+ - 0");
  expect(await ink(page)).toBeTruthy();
  // Shuffle can choose the same layout as the click after it, and that is no step.
  while ((await page.locator("#undo").getAttribute("title")) !== "Undo: Add text") await page.locator("#undo").click();
  await page.locator("#undo").click();
  await expect(page.locator("#text-summary")).toHaveText("None");
  await expect(page.locator("#texts")).toBeHidden();
  await page.locator("#redo").click();
  await expect(page.locator("#text-summary")).toHaveText("Mia is 7! 100+ - 0");
});

test("a text without words is never added, and one that loses its words is gone", async ({ page }) => {
  await addText(page, "   ");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator("#text-summary")).toHaveText("None");
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add 6 photos");
  await expect(page.locator("#texts")).toBeHidden();

  await addText(page, "Gone soon");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Enter"); // Back to the field.
  await expect(page.locator("#text-words")).toBeFocused();
  await expect(page.locator("#picked-ring")).toBeHidden(); // Without a text, Enter picks a photo.
  await page.locator("#text-words").fill("");
  await page.keyboard.press("Escape");
  await expect(page.locator("#text-summary")).toHaveText("None");
  await expect(page.locator("#text-ring")).toBeHidden();
  await page.locator("#undo").click();
  await expect(page.locator("#text-summary")).toHaveText("Gone soon");
});

test("a mouse moves, resizes and turns a text, each as one step, in every layout", async ({ page }) => {
  await addText(page, "Summer");
  await page.keyboard.press("Escape");
  const [start, collage] = [await ring(page), await edge(page)];
  expect(start.x).toBeCloseTo(collage.x + collage.width / 2, 0);

  await drag(page, start, { x: start.x - 150, y: start.y - 290 });
  const moved = await ring(page);
  expect(moved.x).toBeCloseTo(start.x - 150, 0);
  expect(moved.y).toBeCloseTo(start.y - 290, 0);
  // It jumps to the middle from a few pixels away.
  await drag(page, moved, { x: start.x + 4, y: start.y - 270 });
  expect((await ring(page)).x).toBeCloseTo(start.x, 0);

  const before = await ring(page);
  const corner = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
  await drag(page, corner, { x: corner.x + before.width / 2, y: corner.y + before.height / 2 });
  const larger = await ring(page);
  expect(larger.width / before.width).toBeCloseTo(1.5, 1);
  expect(larger.height / before.height).toBeCloseTo(1.5, 1);
  expect(larger.x - larger.width / 2).toBeCloseTo(before.x - before.width / 2, 0); // The other corner stays.
  expect(larger.y - larger.height / 2).toBeCloseTo(before.y - before.height / 2, 0);

  const top = { x: larger.x, y: larger.y - larger.height / 2 - 30 };
  await drag(page, top, { x: larger.x + 200, y: larger.y });
  expect((await ring(page)).angle).toBe(90);
  for (const label of ["Turn text", "Resize text", "Move text", "Move text", "Add text"]) {
    await expect(page.locator("#undo")).toHaveAttribute("title", `Undo: ${label}`);
    await page.locator("#undo").click();
  }
});

test("a narrower text gets more lines but never cuts a word", async ({ page }) => {
  await addText(page, "A day by the sea");
  await page.keyboard.press("Escape");
  const wide = await ring(page);
  await drag(page, { x: wide.x + wide.width / 2, y: wide.y }, { x: wide.x - wide.width, y: wide.y });
  const narrow = await ring(page);
  expect(Math.round(narrow.height / wide.height)).toBeGreaterThanOrEqual(3);
  expect(narrow.width).toBeGreaterThan(narrow.height / 8);
  // A longer word makes the text smaller instead.
  await page.keyboard.press("Enter");
  await page.locator("#text-words").fill("Geburtstagsüberraschungsgästeliste");
  await nextFrame(page);
  const [long, collage] = [await ring(page), await edge(page)];
  expect(long.width).toBeLessThan(collage.width);
  expect(long.height).toBeLessThan(wide.height);
});

test("a text is picked, moved, resized and removed with the keyboard", async ({ page }) => {
  await addText(page, "Kraków");
  await page.keyboard.press("Escape");
  const start = await ring(page);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowUp");
  await nextFrame(page);
  const moved = await ring(page);
  expect(moved.x).toBeGreaterThan(start.x + 3);
  expect(moved.y).toBeLessThan(start.y - 3);
  await page.keyboard.press("Shift+ArrowUp");
  await nextFrame(page);
  expect((await ring(page)).height).toBeGreaterThan(start.height);
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Resize text");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Kraków" }).press("Enter");
  await expect(page.locator("#text-ring")).toBeVisible();
  await expect(page.locator("#collage")).toBeFocused();
  await page.keyboard.type("!"); // Typing goes on in the field.
  await expect(page.locator("#text-words")).toHaveValue("Kraków!");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");
  await expect(page.locator("#text-summary")).toHaveText("None");
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Remove text");
});

test("arrow keys say where a text is and how large", async ({ page }) => {
  await addText(page, "Kraków");
  await page.keyboard.press("Escape");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#status")).toHaveText(/^Moved to 50% across, 8[12]% down$/);
  await page.keyboard.press("Shift+ArrowUp");
  await expect(page.locator("#status")).toHaveText(/^Now \d+% wide, \d+% high$/);
  const share = Number((await page.locator("#status").textContent())!.match(/\d+/)![0]) / 100;
  expect(share).toBeCloseTo((await ring(page)).width / (await edge(page)).width, 2);
});

test("Escape while an input method composes ends only that", async ({ page }) => {
  const client = await page.context().newCDPSession(page);
  const words = page.locator("#text-words");
  const compose = async () => {
    await client.send("Input.imeSetComposition", { text: "とうきょう", selectionStart: 5, selectionEnd: 5 });
    await words.evaluate((field) => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, isComposing: true })));
    await page.keyboard.press("Escape");
    // Safari has ended the composition by then.
    await words.evaluate((field) => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 229, bubbles: true, cancelable: true } as KeyboardEventInit)));
    await nextFrame(page);
  };
  await addText(page, "Tokyo ");
  await compose();
  await expect(words).toHaveValue(/^Tokyo /);
  await words.fill("Tokyo ");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Enter");
  await page.keyboard.type("2026 with everyone ");
  await compose();
  await expect(words).toHaveValue(/^Tokyo 2026 with everyone /);
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Edit text");
});

test("a text whose font comes after typing gets the lines it would have had", async ({ page, browser, baseURL }) => {
  test.slow();
  const texts = ["ПУТЕШЕСТВИЕ НА МОРЕ", "ЛЕТО\nВСЕЙ СЕМЬЁЙ"];
  const add = async (page: Page) => {
    for (const words of texts) {
      await addText(page, words);
      await page.keyboard.press("Escape");
    }
  };
  const hasFont = (page: Page) => page.evaluate(() => document.fonts.check("700 96px quilto-montserrat", "П"));
  const frames = async (page: Page) => {
    const all = [];
    for (const i of texts.keys()) {
      await page.locator("#collage").focus();
      await page.keyboard.press("Escape");
      await page.locator("#text-list button").nth(i).click();
      all.push(await ring(page));
    }
    return all;
  };
  await add(page);
  await expect.poll(() => hasFont(page)).toBe(true);
  // Typed once more, now that the font is there for certain.
  while (/text/i.test((await page.locator("#undo").getAttribute("title"))!)) await page.locator("#undo").click();
  await add(page);
  const expected = await frames(page);

  // Another visitor, with a slow connection.
  const context = await browser.newContext({ baseURL: baseURL!, viewport: page.viewportSize() });
  const slow = await context.newPage();
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await slow.route(/montserrat-cyrillic/, async (route) => {
    await held;
    await route.continue();
  });
  await slow.goto("/");
  await slow.locator("#choose-photos").setInputFiles(await generatePhotos(slow, [{ name: "a.jpg", width: 600, height: 400, color: "#305080" }])); // In the size of the first page.
  await expect(slow.locator("#collage")).toBeVisible();
  await slow.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0);
  await add(slow);
  await slow.getByRole("radio", { name: "Red", exact: true }).click();
  expect((await frames(slow))[0]!.width).not.toBeCloseTo(expected[0]!.width, 0);
  letGo();
  await expect.poll(() => hasFont(slow)).toBe(true);
  const after = await frames(slow);
  after.forEach((frame, i) => {
    for (const side of ["x", "y", "width", "height"] as const) expect(Math.abs(frame[side] - expected[i]![side]), `${side} of text ${i + 1}`).toBeLessThan(1);
  });
  // It was no step, and is in the ones before.
  await expect(slow.locator("#undo")).toHaveAttribute("title", "Undo: Text color");
  await slow.locator("#undo").click();
  await expect(slow.locator("#undo")).toHaveAttribute("title", "Undo: Add text");
  expect(Math.abs((await frames(slow))[1]!.width - expected[1]!.width)).toBeLessThan(1);
  await context.close();
});

/** Once a font is there, the page reads its file once more, to hold it for saving. Outside of tests that comes from the browser's own copy. */
const isForSaving = (route: Route) => route.request().resourceType() !== "font";

/** As they are written to the device. */
const keptTexts = (page: Page) => page.evaluate(async () => {
  const done = <Result>(request: IDBRequest<Result>) => new Promise<Result>((resolve, reject) => Object.assign(request, { onsuccess: () => resolve(request.result), onerror: () => reject(request.error) }));
  const database = await done(indexedDB.open("quilto"));
  const [kept] = (await done(database.transaction("collages").objectStore("collages").getAll())) as { data: Blob }[];
  database.close();
  return (JSON.parse(await kept!.data.text()) as { choices: { texts: unknown } }).choices.texts;
});

test("a word that was fitted to the device's font is whole when the font comes after a reload", async ({ page }) => {
  test.slow();
  await page.route(/montserrat-cyrillic/, (route) => route.abort());
  await addText(page, "ПУТЕШЕСТВИЕ НА МОРЕ");
  await page.keyboard.press("Escape");
  const before = (await ring(page)).width / (await edge(page)).width;
  await kept(page);
  const written = await keptTexts(page);
  await page.unroute(/montserrat-cyrillic/);
  await page.reload();
  await expect(page.locator("#text-summary")).toHaveText("ПУТЕШЕСТВИЕ НА МОРЕ");
  await expect.poll(() => page.evaluate(() => document.fonts.check("700 96px quilto-montserrat", "П"))).toBe(true);
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  // Our letters are wider, so a frame that kept its width cuts the word.
  expect((await ring(page)).width / (await edge(page)).width).toBeGreaterThan(before * 1.02);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  // That is only how it is drawn.
  await page.getByRole("radio", { name: "Red", exact: true }).click();
  await page.locator("#undo").click();
  await kept(page);
  expect(await keptTexts(page)).toEqual(written);
});

test("a kept text that is drawn with more room for its words is moved and resized like any other", async ({ page }) => {
  test.slow();
  await page.route(/pacifico/, (route) => route.abort());
  await addText(page, "ФОТОГРАФИРОВАНИЕ\nMira");
  await openAllFonts(page);
  await page.getByRole("radio", { name: "Pacifico" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
  await kept(page);
  await page.unroute(/pacifico/);
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.fonts.check("400 98px quilto-pacifico", "МMira"))).toBe(true);
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  const undo = page.locator("#undo");
  const opened = await ring(page);
  const dragFrom = async (x: number, y: number, dx: number, dy: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    if (dx !== 0 || dy !== 0) await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await page.mouse.up();
  };

  await dragFrom(opened.x, opened.y, 0, 0); // Starts typing.
  await page.keyboard.press("Escape");
  await expect(undo).toBeDisabled();

  await dragFrom(opened.x, opened.y, -200, -60); // Over the edge.
  const moved = await ring(page);
  expect(moved.x).toBeCloseTo(opened.x - 200, 0);
  expect(moved.y).toBeCloseTo(opened.y - 60, 0);
  expect([moved.width, moved.height]).toEqual([opened.width, opened.height]);
  await undo.click();
  expect(await ring(page)).toEqual(opened);

  for (const side of [-1, 1]) {
    await dragFrom(opened.x + (side * opened.width) / 2, opened.y, side * 40, 0);
    const wider = await ring(page);
    expect(wider.width).toBeCloseTo(opened.width + 40, 0);
    expect(wider.height).toBeCloseTo(opened.height, 0); // The word is whole, and its letters are as large as before.
    await undo.click();
    expect(await ring(page)).toEqual(opened);
  }
  await expect(undo).toBeDisabled();
});

test("many lines pasted into a new text are whole on the collage", async ({ page }) => {
  for (const [size, lineCount] of [["Photo 3:2", 10], ["Banner 2:1", 10], ["Banner 2:1", 25], ["Story 9:16", 30]] as const) {
    if (!(await page.getByRole("radio", { name: size }).isVisible())) await page.locator("summary", { hasText: /^\s*Size/ }).click();
    await page.getByRole("radio", { name: size }).click();
    await addText(page, "");
    await page.locator("#text-words").fill(Array.from({ length: lineCount }, (_, i) => `Line ${i + 1}`).join("\n"));
    const [text, collage] = [await ring(page), await edge(page)];
    expect(text.y - text.height / 2, `${lineCount} lines on ${size}`).toBeGreaterThanOrEqual(collage.y - 0.5);
    expect(text.y + text.height / 2, `${lineCount} lines on ${size}`).toBeLessThanOrEqual(collage.y + collage.height + 0.5);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Delete");
  }
});

test("the field for Hebrew words goes from right to left", async ({ page }) => {
  await addText(page, "שלום, עולם! 2026");
  const direction = (selector: string) => page.locator(selector).evaluate((element) => getComputedStyle(element).direction);
  expect(await direction("#text-words")).toBe("rtl");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  expect(await direction("#text-list button")).toBe("rtl");
  // The list keeps its focus while the view moves.
  await page.locator("#text-list button").focus();
  await page.getByRole("button", { name: "Zoom in" }).evaluate((button: HTMLElement) => button.click());
  await nextFrame(page);
  await expect(page.locator("#text-list button")).toBeFocused();
  await addText(page, "Kraków");
  expect(await direction("#text-words")).toBe("ltr");
});

test("the angle stays at the end that it is dragged to", async ({ page }) => {
  await addText(page, "Kraków");
  const angle = page.getByRole("slider", { name: "Text angle" });
  for (const [key, value] of [["End", 180], ["Home", -180], ["End", 180]] as const) {
    await angle.focus();
    await page.keyboard.press(key);
    await nextFrame(page);
    await expect(angle).toHaveValue(`${value}`);
  }
});

for (const [what, comeBack] of [
  ["typing starts", (page: Page) => page.locator("#text-words").focus()],
  ["the Text section is opened", async (page: Page) => {
    const heading = page.locator("#text-section > summary");
    await heading.click();
    await expect(page.locator("#text-section")).not.toHaveAttribute("open");
    await heading.click();
  }],
  ["another text is added", (page: Page) => addText(page, "")],
] as const)
  for (const [which, failsAfterwards] of [["that failed", false], ["that is still failing", true]] as const) test(`a font ${which} is asked for once more when ${what}`, async ({ page }) => {
    let [asked, isBack] = [0, false];
    let fail = () => {};
    await page.route(/pacifico-cyrillic-(?!ext)/, async (route) => {
      if (isForSaving(route)) return route.continue();
      asked++;
      if (isBack) return route.continue();
      if (failsAfterwards) await new Promise<void>((resolve) => (fail = resolve));
      return route.abort();
    });
    await addText(page, "ЛЕТО");
    await openAllFonts(page);
    await page.getByRole("radio", { name: "Pacifico" }).click();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
    if (what === "another text is added") {
      await page.locator("#collage").focus();
      await page.keyboard.press("Escape");
    }
    const status = () => page.evaluate(() => [...document.fonts].find(({ family, unicodeRange }) => family.includes("pacifico") && /U\+0?400/i.test(unicodeRange))?.status);
    await expect.poll(status).toBe(failsAfterwards ? "loading" : "error");
    const askedBefore = asked; // The looks need the file, too, and choosing the font asks again.
    expect(askedBefore).toBeGreaterThan(0);
    isBack = true;
    await comeBack(page);
    fail();
    await expect.poll(status).toBe("loaded");
    expect(asked).toBe(askedBefore + 1);
  });

for (const missing of ["cyrillic", "latin"])
  test(`two files of a font that fail one after the other are both asked for once more, also when the ${missing} one is really missing`, async ({ page }) => {
    const [asked, fail]: [Record<string, number>, Record<string, () => void>] = [{}, {}];
    await page.route(/pacifico-(latin|cyrillic)-(?!ext)/, async (route) => {
      if (isForSaving(route)) return route.continue();
      const letters = /pacifico-([a-z]+)/.exec(route.request().url())![1]!;
      asked[letters] = (asked[letters] ?? 0) + 1;
      if (asked[letters] === 1) await new Promise<void>((resolve) => (fail[letters] = resolve));
      return asked[letters] === 1 || letters === missing ? route.abort() : route.continue();
    });
    await addText(page, "ЛЕТО Mira");
    await openAllFonts(page);
    await page.getByRole("radio", { name: "Pacifico" }).click();
    await expect.poll(() => asked).toEqual({ latin: 1, cyrillic: 1 });
    const status = (letters: string) => page.evaluate((letters) => [...document.fonts].find(({ family, unicodeRange }) => family.includes("pacifico") && new RegExp(letters, "i").test(unicodeRange))?.status, letters);
    await page.locator("#text-words").focus();
    fail.latin!();
    await expect.poll(() => asked.latin).toBe(2);
    await expect.poll(() => status("U\\+0+-0*FF")).toBe(missing === "latin" ? "error" : "loaded");
    expect(asked).toEqual({ latin: 2, cyrillic: 1 });
    fail.cyrillic!();
    await expect.poll(() => asked).toEqual({ latin: 2, cyrillic: 2 });
    await expect.poll(() => status("U\\+0?400")).toBe(missing === "latin" ? "loaded" : "error");
    await page.waitForTimeout(1000);
    expect(asked).toEqual({ latin: 2, cyrillic: 2 });
  });

test("letters are drawn in their font as soon as its file is there, also when another file of it is missing", async ({ page }) => {
  await page.route(/pacifico-latin-(?!ext)/, (route) => route.abort());
  const letIn = await holdFont(page, /pacifico-cyrillic-(?!ext)/);
  await addText(page, "ПУТЕШЕСТВИЕ Mira");
  await openAllFonts(page);
  await page.getByRole("radio", { name: "Pacifico" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font"); // The Latin file is given up.
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  const drawn = () => page.locator("#texts").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const before = await drawn();
  await page.waitForTimeout(1000);
  expect(await drawn()).toBe(before);

  const { width } = await ring(page);
  letIn();
  await expect.poll(drawn).not.toBe(before); // Nobody touches the page.
  expect((await ring(page)).width).toBeCloseTo(width, 1); // That would be kept.
});

test("a kept text stays as it was made after a visit in which one of its font files is missing", async ({ page }) => {
  test.slow();
  await addText(page, "ПУТЕШЕСТВИЕ\nMira");
  await openAllFonts(page);
  await page.getByRole("radio", { name: "Oswald" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
  const size = page.locator("#text-size").getByRole("slider");
  await size.focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowRight");
  const now = async () => {
    const { width, height } = await ring(page);
    return { size: await size.inputValue(), width: Math.round(width), height: Math.round(height) };
  };
  const keep = () => kept(page, 1200); // Longer, as nothing may be written on the later visits.
  const visit = async (missing: string) => {
    await page.reload();
    await expect.poll(() => page.evaluate(() => [...document.fonts].filter(({ family }) => family.includes("oswald")).map(({ status }) => status).sort().join(" "))).toContain(missing);
    await nextFrame(page);
    await page.locator("#text-section > summary").click();
    await page.locator("#text-list button").click();
  };
  const made = await now();
  await keep();
  const written = await keptTexts(page);
  await page.route(/oswald-cyrillic-(?!ext)/, (route) => route.abort());
  await visit("error loaded");
  expect(await size.inputValue()).toBe(made.size);
  await keep();
  expect(await keptTexts(page)).toEqual(written);
  await page.unroute(/oswald-cyrillic-(?!ext)/);
  await visit("loaded loaded");
  expect(await now()).toEqual(made);
});

test("a waiting new text and a font that can't be loaded cost nothing", async ({ page }) => {
  await addText(page, "");
  const framesIn = (ms: number) => page.evaluate(async (ms) => {
    let count = 0;
    const real = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) => (count++, real(callback));
    await new Promise((resolve) => setTimeout(resolve, ms));
    window.requestAnimationFrame = real;
    return count;
  }, ms);
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  await expect.poll(() => framesIn(1000), { timeout: 20_000 }).toBeLessThan(3); // Sharper photos can still come.

  let asked = 0;
  await page.route(/montserrat-cyrillic/, (route) => {
    asked++;
    return route.abort();
  });
  await page.keyboard.insertText("ЛЕТО");
  await expect.poll(() => asked).toBe(1);
  await page.keyboard.press("Escape");
  for (let i = 0; i < 20; i++) {
    await moveView(page, 0, i % 2 ? -40 : 40);
    await nextFrame(page);
  }
  await page.keyboard.press("ArrowRight"); // A change to the texts.
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move text");
  for (let i = 0; i < 3; i++) await nextFrame(page);
  expect(asked).toBe(1);

  // Only what the person does about it, or a connection that is back, is worth another try. Opening all fonts is that, too.
  await openAllFonts(page);
  await expect.poll(() => asked).toBe(2);
  await page.getByRole("radio", { name: "Pacifico" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
  await page.getByRole("radio", { name: "Montserrat" }).click();
  await expect.poll(() => asked).toBe(3);
  await expect(page.getByRole("radio", { name: "Montserrat" })).toBeChecked();
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await expect.poll(() => asked).toBe(4);
});

test("fonts, sizes, colors and what is behind a text are one step each, and typing keeps them", async ({ page }) => {
  await addText(page, "Hello");
  await openAllFonts(page);
  await page.getByRole("radio", { name: "Pacifico" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
  await page.getByRole("radio", { name: "Outline", exact: true }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Behind the text");
  // White letters would have a white outline, so that gets dark.
  await page.getByRole("radio", { name: "White", exact: true }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Text color");
  await nextFrame(page);
  expect((await ink(page))!.colors).toEqual(["#1b1b1c", "#ffffff"]);
  const before = await ring(page);
  await page.getByRole("slider", { name: "Text size" }).focus();
  await page.keyboard.press("ArrowRight");
  await nextFrame(page);
  expect((await ring(page)).height).toBeGreaterThan(before.height);
  await page.locator("#text-words").focus();
  await page.keyboard.type(" there");
  await expect(page.locator("#text-font + .more-fonts")).toHaveText("More fonts Pacifico");
  await expect(page.getByRole("radio", { name: "White", exact: true })).toBeChecked();
  await page.locator("#undo").click();
  await expect(page.locator("#text-words")).toHaveValue("Hello");
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Text size");
});

for (const [edgeName, side] of [["top", -1], ["bottom", 1]] as const)
  test(`a text at the ${edgeName} stays whole while it grows, and undo puts it back`, async ({ page }) => {
    await addText(page, "Mia is 7!");
    await page.keyboard.press("Escape");
    const [start, collage] = [await ring(page), await edge(page)];
    const y = collage.y + collage.height / 2 + side * (collage.height / 2 - start.height / 2 - 10); // Any nearer, the edge catches it.
    await drag(page, start, { x: start.x + 60, y });
    const placed = await ring(page);
    expect(Math.abs(placed.y - y)).toBeLessThan(1); // It didn't grow, so it is where it was dropped.
    const expectWhole = async () => {
      const [text, collage] = [await ring(page), await edge(page)];
      expect(text.y - text.height / 2).toBeGreaterThan(collage.y);
      expect(text.y + text.height / 2).toBeLessThan(collage.y + collage.height);
      expect(text.x - text.width / 2).toBeGreaterThan(collage.x);
      expect(text.x + text.width / 2).toBeLessThan(collage.x + collage.width);
      return text;
    };
    await page.locator("#text-words").focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("24 December");
    const longer = await expectWhole();
    expect(longer.x).toBeCloseTo(placed.x, 0);
    await page.keyboard.press("Escape");
    await page.locator("#undo").click();
    await page.locator("#collage").focus();
    expect(await ring(page)).toEqual(placed);

    await page.getByRole("slider", { name: "Text size" }).focus();
    for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowRight");
    expect((await expectWhole()).height).toBeGreaterThan(placed.height);
    for (let i = 0; i < 8; i++) await page.locator("#undo").click();
    expect(await ring(page)).toEqual(placed);

    await openAllFonts(page);
    for (const font of ["Pacifico", "Caveat"]) {
      await page.getByRole("radio", { name: font }).click();
      await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
      if (font === "Pacifico") await expectWhole(); // Its lines are higher.
      await page.locator("#undo").click();
    }
    // The same text takes more of a flatter canvas's height.
    await page.locator("summary", { hasText: /^\s*Size/ }).click();
    await page.getByRole("radio", { name: "Banner 2:1" }).click();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Size");
    await expectWhole();
    // Also on the flattest that can be typed.
    await page.getByRole("radio", { name: "Your own", exact: true }).click();
    await page.getByRole("textbox", { name: "Height", exact: true }).fill("750");
    await page.keyboard.press("Enter");
    await expect(page.locator("#size-summary")).toHaveText("3000 × 750 px");
    await expectWhole();
    for (let i = 0; i < 3; i++) await page.locator("#undo").click();
    expect(await ring(page)).toEqual(placed);
  });

test("a text goes when none of the first photos can be opened", async ({ page }) => {
  await removeAllPhotos(page);
  // Reading the file waits until there is a text.
  await page.evaluate(() => {
    const { postMessage } = Worker.prototype;
    const held = new Promise<void>((resolve) => Object.assign(window, { letGo: resolve }));
    Worker.prototype.postMessage = function (...args: [unknown]) {
      void held.then(() => postMessage.apply(this, args));
    };
  });
  await page.locator("#choose-photos").setInputFiles({ name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no photo") });
  await page.evaluate(() => (document.querySelector("#add-text") as HTMLElement).click());
  await page.evaluate(() => (window as unknown as { letGo(): void }).letGo());
  await expect(page.locator("#skipped")).toBeVisible();
  await expect(page.locator("#empty")).toBeVisible();
  for (const part of ["#text-ring", "#text-toolbar", "#texts"]) await expect(page.locator(part)).toBeHidden();
});

test("a text is no part of the look: the preset stays marked and still changes nothing", async ({ page }) => {
  const marked = page.locator("#preset-strip").getByRole("radio", { checked: true });
  const note = page.locator("#nothing-new-note");
  await page.locator("#preset-strip").getByRole("radio", { name: "Classic" }).click();
  for (const name of ["Keep layout", "Keep background"]) await page.getByRole("checkbox", { name }).click();
  await page.waitForTimeout(1000); // Sooner, it would count as part of the choice before.
  await marked.click();
  await expect(note).toBeVisible();
  await addText(page, "Mia is 7!");
  await expect(note).toBeHidden(); // A change ends it.
  await page.keyboard.press("Escape");
  await expect(page.locator("#preset-name")).toHaveText("Classic");
  await marked.click();
  await expect(note).toBeVisible();
  await expect(page.locator("#undo")).toHaveAttribute("title", /text/i); // The preset made no step.
});

test("texts go with the last photo, and undo brings both back", async ({ page }) => {
  await addText(page, "For Grandma");
  const bringBack = await removeAllPhotos(page);
  await expect(page.locator("#texts")).toBeHidden();
  await expect(page.locator("#text-toolbar")).toBeHidden();
  await bringBack();
  await expect(page.locator("#text-summary")).toHaveText("For Grandma");
  expect(await ink(page)).toBeTruthy();
});

test("a text goes to the back and to the front of the others, each as one step, and what is in front is picked", async ({ page }) => {
  await addText(page, "Under");
  await expect(page.locator("#text-pile")).toBeHidden();
  const place = await ring(page);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await addText(page, "Over");
  await page.keyboard.press("Escape");
  await drag(page, await ring(page), place);
  const [front, back] = [page.locator("#text-pile [data-to=front]"), page.locator("#text-pile [data-to=back]")];
  const inFront = async () => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Escape");
    await expect(page.locator("#text-ring")).toBeHidden();
    await page.mouse.click(place.x, place.y);
    await expect(page.locator("#text-ring")).toBeVisible();
    await nextFrame(page);
    return page.locator("#text-words").inputValue();
  };
  await expect(front).toBeDisabled();
  const before = await page.locator("#texts").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await back.focus();
  await page.keyboard.press("Enter");
  await expect(back).toBeDisabled();
  await expect(back).toBeFocused();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Text to the back");
  await expect.poll(() => page.locator("#texts").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(before);
  expect(await inFront()).toBe("Under");
  await page.locator("#undo").click();
  expect(await inFront()).toBe("Over");
  await back.click();
  await front.click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Text to the front");
  expect(await inFront()).toBe("Over");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

  test("a tap sends a text to the back, and its button is as high as a finger needs", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Text").tap();
    for (const words of ["Mia", "Tom"]) {
      await page.locator("#add-text").tap();
      await page.keyboard.type(words);
      await page.keyboard.press("Escape");
      if (words === "Mia") await page.locator("#text-toolbar [data-text=done]").tap();
    }
    const back = page.locator("#text-pile [data-to=back]");
    expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await back.tap();
    await expect(back).toBeDisabled();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Text to the back");
    await page.locator("#text-toolbar [data-text=done]").tap();
    await expect(page.locator("#text-list button")).toHaveText(["Tom", "Mia"]);
  });

  test("a name is added with a few taps, and the collage is seen while typing", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Text").tap();
    await page.locator("#add-text").tap();
    await expect(page.locator("#text-words")).toBeFocused();
    await openKeyboard(page, 290);
    await page.keyboard.type("Mia");
    const shown = [edge(page), page.locator("#text-words").boundingBox(), page.locator("#stop-typing").boundingBox()];
    for (const box of (await Promise.all(shown)) as { y: number; height: number }[]) {
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(664 - 290);
    }
    const [, words, done] = (await Promise.all(shown)) as { x: number; y: number; width: number }[];
    expect(done!.y).toBe(words!.y); // Beside each other over the whole width, so that the collage has more room.
    expect(done!.x + done!.width - words!.x).toBeGreaterThan(340);
    await pressWithFinger(page, page.locator("#stop-typing"));
    await expect(page.locator("#stop-typing")).toBeHidden();
    await openKeyboard(page, 0);
    await expect(page.locator("header")).toBeVisible();
    await expect(page.locator("#text-toolbar")).toBeInViewport({ ratio: 1 });
    await page.locator("[data-text=done]").tap();
    await expect(page.locator("#text-summary")).toHaveText("Mia");
  });

  test("zoomed in, a new title is in sight above the keyboard while it is typed, and the view goes back after that", async ({ page, browserName }) => {
    test.skip(browserName === "webkit", "As a phone, it has no mouse wheel to zoom in with.");
    const ring = page.locator("#text-ring");
    const viewNow = () => page.locator("#collage-edge").evaluate((edge) => [edge.style.transform, edge.style.width].join());
    const zoomIn = async () => {
      const { x, y, width, height } = (await page.locator("#stage").boundingBox())!;
      await page.mouse.move(x + width / 2, y + height * 0.8);
      await page.keyboard.down("Control");
      for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -10);
      await page.keyboard.up("Control");
    };
    const isAboveKeyboard = async () => {
      const [words, stage] = [(await ring.boundingBox())!, (await page.locator("#stage").boundingBox())!];
      return words.x >= stage.x && words.x + words.width <= stage.x + stage.width && words.y >= stage.y && words.y + words.height <= stage.y + stage.height;
    };
    await page.locator("#panel-choice").getByText("Text").tap();
    await zoomIn();
    const zoomedIn = await viewNow();
    await page.locator("#add-title").tap();
    await openKeyboard(page, 290);
    await page.keyboard.type("Summer");
    await expect.poll(isAboveKeyboard).toBe(true);
    await page.keyboard.press("Enter");
    await page.keyboard.type("by the sea");
    await expect.poll(isAboveKeyboard).toBe(true);
    await page.screenshot({ path: test.info().outputPath("title.png") });
    await pressWithFinger(page, page.locator("#stop-typing"));
    await openKeyboard(page, 0);
    await expect.poll(async () => (await viewNow()).split(",").at(-1)).toBe(zoomedIn.split(",").at(-1));
    expect(await isAboveKeyboard()).toBe(false);

    // Whoever moves the view meanwhile stays there.
    await page.locator("#text-toolbar [data-text=edit]").tap();
    await openKeyboard(page, 290);
    await expect.poll(isAboveKeyboard).toBe(true);
    await page.mouse.move(195, 150);
    await page.mouse.wheel(0, 40);
    await expect.poll(isAboveKeyboard).toBe(false);
    const own = await viewNow();
    await page.keyboard.type("!");
    await page.waitForTimeout(300);
    await pressWithFinger(page, page.locator("#stop-typing"));
    await openKeyboard(page, 0);
    await page.waitForTimeout(300);
    expect((await viewNow()).split(",").at(-1)).toBe(own.split(",").at(-1));
  });

  test("colors from the photos follow them while the presets are hidden", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Text").tap();
    await removeAllPhotos(page);
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "new.jpg", width: 640, height: 480, color: "#10c0c0" }]));
    await expect(page.locator("#photo-count")).toHaveText("1 photo");
    await page.locator("#add-text").tap();
    await expect(page.locator("#text-colors [aria-label*=photos]")).toHaveCount(1);
  });

  test("a finger moves a text, picked or not, and elsewhere it moves the view", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Text").tap();
    await page.locator("#add-text").tap();
    await page.keyboard.type("Mia");
    await page.locator("#stop-typing").evaluate((button: HTMLElement) => button.click());
    const start = await ring(page);
    const above = { x: start.x, y: start.y - 60 };
    await swipe(page, start, above);
    const middle = carried(start, above);
    expect((await ring(page)).y).toBeCloseTo(middle.y, 0);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move text");
    await page.locator("[data-text=done]").tap();
    const [collage, beside] = [await edge(page), { x: middle.x + 40, y: middle.y }];
    await swipe(page, middle, beside);
    await expect(page.locator("#text-ring")).toBeVisible();
    expect((await ring(page)).x).toBeCloseTo(carried(middle, beside).x, 0);
    expect((await edge(page)).x).toBeCloseTo(collage.x, 0);
    await page.locator("#undo").tap();
    expect((await ring(page)).x).toBeCloseTo(middle.x, 0);
    await page.locator("[data-text=done]").tap();
    const elsewhere = { x: middle.x, y: collage.y + collage.height - 30 };
    await swipe(page, elsewhere, { x: elsewhere.x + 40, y: elsewhere.y });
    await expect(page.locator("#text-ring")).toBeHidden();
    expect((await edge(page)).x).toBeCloseTo(collage.x + 40, 0);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move text");
    await page.touchscreen.tap(middle.x + 40, middle.y);
    await expect(page.locator("#text-ring")).toBeVisible();
    await expect(page.locator("#text-words")).not.toBeFocused();
    await page.touchscreen.tap(middle.x + 40, middle.y);
    await expect(page.locator("#text-words")).toBeFocused();
  });

  test("a tap right after a flick counts", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Text").tap();
    await page.locator("#add-text").tap();
    await page.keyboard.type("Mia");
    await page.locator("#stop-typing").evaluate((button: HTMLElement) => button.click());
    const start = await ring(page);
    const [done, undo] = [await middleOf(page.locator("[data-text=done]")), await middleOf(page.locator("#undo"))];
    await flickAndTap(page, start, { x: start.x, y: start.y - 60 }, done);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move text");
    await expect(page.locator("#text-ring")).toBeHidden();

    await page.touchscreen.tap(start.x, start.y - 60);
    await expect(page.locator("#text-ring")).toBeVisible();
    const slider = page.locator("#text-size ui-slider-control");
    await slider.scrollIntoViewIfNeeded();
    const middle = await middleOf(slider);
    await flickAndTap(page, middle, { x: middle.x + 60, y: middle.y }, undo);
    await expect(page.locator("#redo")).toHaveAttribute("title", "Redo: Text size");
  });

  test("a text that a late move takes from a resting finger is moved in one step", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Text").tap();
    await page.locator("#add-text").tap();
    await page.keyboard.type("Mia");
    await page.locator("#stop-typing").evaluate((button: HTMLElement) => button.click());
    const [from, collage, steps] = [await ring(page), await edge(page), (await page.locator("#undo").getAttribute("title"))!];
    await page.locator("[data-text=done]").tap();
    await expect(page.locator("#text-ring")).toBeHidden();
    await page.locator("#collage").evaluate((element, { x, y }) => {
      element.setPointerCapture = () => {};
      const make = (type: string, x: number, coalescedEvents: PointerEvent[] = []) =>
        new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, pointerType: "touch", bubbles: true, coalescedEvents });
      element.dispatchEvent(make("pointerdown", x));
      Object.assign(window, { lateMove: make("pointermove", x + 40, [make("pointermove", x + 40)]) });
    }, from);
    await expect(page.locator("#text-ring")).toBeVisible();
    await page.locator("#collage").evaluate((element) => element.dispatchEvent((window as unknown as { lateMove: Event }).lateMove));
    expect((await ring(page)).x).toBeCloseTo(carried(from, { x: from.x + 40, y: from.y }).x, 0);
    expect((await edge(page)).x).toBeCloseTo(collage.x, 0);
    await page.locator("#collage").evaluate((element, { x, y }) => {
      for (const type of ["pointerup", "lostpointercapture"]) element.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x + 40, clientY: y, pointerType: "touch", bubbles: true }));
    }, from);
    await page.locator("#undo").tap();
    await expect(page.locator("#undo")).toHaveAttribute("title", steps);
  });

  /** A swipe of 40 pixels to the right that the page only hears of after `noticed`, when it has taken the finger for one that rests. */
  async function lateSwipe(page: Page, from: { x: number; y: number }, noticed: () => Promise<unknown>) {
    const collage = page.locator("#collage");
    await collage.evaluate((element, { x, y }) => {
      element.setPointerCapture = () => {};
      const make = (type: string, x: number, coalescedEvents: PointerEvent[] = []) =>
        new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, pointerType: "touch", bubbles: true, coalescedEvents });
      element.dispatchEvent(make("pointerdown", x));
      const events = [make("pointermove", x + 40, [make("pointermove", x + 40)]), make("pointerup", x + 40), make("lostpointercapture", x + 40)];
      Object.assign(window, { goOn: () => events.forEach((event) => element.dispatchEvent(event)) });
    }, from);
    await noticed();
    await page.evaluate(() => (window as unknown as { goOn(): void }).goOn());
  }

  test("a late swipe over a locked photo leaves the picked text and says nothing, but a finger that rests there is told", async ({ page }) => {
    const collage = await edge(page);
    const onPhoto = { x: collage.x + collage.width * 0.17, y: collage.y + collage.height * 0.2 };
    await page.touchscreen.tap(onPhoto.x, onPhoto.y);
    await openMore(page);
    await page.getByRole("button", { name: "Lock place" }).tap();
    await page.locator("[data-photo=done]").tap();
    await page.locator("#panel-choice").getByText("Text").tap();
    await page.locator("#add-text").tap();
    await page.keyboard.type("Mia");
    await page.locator("#stop-typing").evaluate((button: HTMLElement) => button.click());
    const [before, text] = [await edge(page), await ring(page)];
    await lateSwipe(page, onPhoto, () => expect(page.locator("#photo-note")).toBeVisible());
    await expect(page.locator("#photo-note")).toBeHidden({ timeout: 500 }); // It would go by itself, but later.
    await expect(page.locator("#text-ring")).toBeVisible();
    expect((await edge(page)).x).toBeCloseTo(before.x + 40, 0);
    expect((await ring(page)).x).toBeCloseTo(text.x + 40, 0);

    await page.locator("#collage").dispatchEvent("pointerdown", { pointerId: 1, clientX: onPhoto.x + 40, clientY: onPhoto.y, pointerType: "touch", bubbles: true });
    await expect(page.locator("#photo-note")).toBeVisible();
    await expect(page.locator("#text-ring")).toBeHidden();
  });

  test("typing goes on after a late swipe, in one undo step, and a finger that rests on a photo ends it when it is lifted", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Text").tap();
    await page.locator("#add-text").tap();
    await page.keyboard.type("Mia");
    const words = page.locator("#text-words");
    const before = await edge(page);
    const onPhoto = { x: before.x + before.width * 0.17, y: before.y + before.height * 0.2 };
    await lateSwipe(page, onPhoto, () => page.waitForTimeout(700));
    expect((await edge(page)).x).toBeCloseTo(before.x + 40, 0);
    await expect(words).toBeFocused();
    await page.keyboard.type("!?");
    await expect(words).toHaveValue("Mia!?");
    await page.locator("#undo").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add 6 photos");
    await page.locator("#redo").evaluate((button: HTMLElement) => button.click());
    await expect(page.locator("#text-summary")).toHaveText("Mia!?");

    await page.locator("#add-text").evaluate((button: HTMLElement) => button.click());
    await page.keyboard.type("Leo");
    const touch = (type: string) => page.locator("#collage").dispatchEvent(type, { pointerId: 1, clientX: onPhoto.x + 40, clientY: onPhoto.y, pointerType: "touch", bubbles: true });
    await touch("pointerdown");
    await page.waitForTimeout(700);
    await expect(words).toBeFocused();
    await touch("pointerup");
    await touch("lostpointercapture");
    await expect(page.locator("#text-ring")).toBeHidden();
    await expect(page.locator("#picked-ring")).toBeHidden();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add text");
  });
});

test("a title gets a strip of its own from the start, and photos move only when its height changes", async ({ page }) => {
  const before = await photosOf(page);
  await startTitle(page);
  const waiting = await photosOf(page);
  expect(waiting.top).toBeGreaterThan(before.top + 20);
  expect(waiting.bottom).toBeCloseTo(before.bottom, 0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  expect(await photosOf(page)).toEqual(before);
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add 6 photos");

  await startTitle(page);
  await page.keyboard.type("M");
  expect(await photosOf(page)).toEqual(waiting);
  await page.keyboard.type("ira & Jonas");
  expect(await photosOf(page)).toEqual(waiting);
  await expect(page.locator("#add-title")).toBeHidden();
  await expect(page.locator("#add-text")).toBeVisible();
  const [title, collage] = [await ring(page), await edge(page)];
  expect(title.x).toBeCloseTo(collage.x + collage.width / 2, 0);
  expect(title.y + title.height / 2).toBeLessThan(waiting.top);
  await page.keyboard.press("Enter");
  await page.keyboard.type("12 June 2027");
  expect((await photosOf(page)).top).toBeGreaterThan(waiting.top + 20);
  // However long it is, the photos keep most of the collage.
  await page.locator("#text-words").fill("All of us by the sea\n".repeat(9));
  const crowded = await photosOf(page);
  expect(crowded.bottom - crowded.top).toBeGreaterThan((before.bottom - before.top) * 0.58);
  expect((await ring(page)).y + (await ring(page)).height / 2).toBeLessThan(crowded.top + 1);
  await page.keyboard.press("Escape");
  await page.locator("#undo").click();
  expect(await photosOf(page)).toEqual(before);
});

test("the presets' pictures follow the title, also while it is being typed", async ({ page }) => {
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas");
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
  const one = await previewInk(page);
  expect(one.top).toBeGreaterThan(0);
  expect(one.bottom).toBe(0);
  await page.keyboard.press("Enter");
  await page.keyboard.type("12 June 2027");
  await expect.poll(async () => (await previewInk(page)).top, { timeout: 15_000 }).toBeGreaterThan(one.top * 1.3);
  await expect(page.locator("#text-words")).toBeFocused();
  await page.getByRole("radio", { name: "Bottom", exact: true }).click();
  await expect.poll(() => previewInk(page), { timeout: 15_000 }).toMatchObject({ top: 0 });
  expect((await previewInk(page)).bottom).toBeGreaterThan(0);
});

test("presets, Shuffle and sizes keep the title in its strip, in a color that can be read", async ({ page }) => {
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  expect((await ink(page))!.colors).toContain("#1b1b1c");
  await page.locator("#preset-strip ui-segmented-control-item", { hasText: "Spotlight" }).click();
  await nextFrame(page);
  expect((await ink(page))!.colors).toContain("#ffffff");
  await page.locator("#shuffle").click();
  await page.locator("summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  const collage = await edge(page);
  const { y, height } = await ring(page);
  expect(y - height / 2).toBeGreaterThanOrEqual(collage.y + (collage.height * 250) / 1920 - 1); // Apps put their buttons above.
  expect(y).toBeLessThan(collage.y + collage.height * 0.2);
  // A color that the person chose stays.
  await page.getByRole("radio", { name: "Red", exact: true }).click();
  for (const change of [() => {}, () => page.locator("#preset-strip ui-segmented-control-item", { hasText: "Gallery" }).click(), () => page.locator("#shuffle").click()]) {
    await change();
    await nextFrame(page);
    expect((await ink(page))!.colors).toContain("#d2402f");
    expect((await ink(page))!.colors).not.toContain("#ffffff");
  }
});

test("a text that undo just took away can't be removed, moved or typed in", async ({ page }) => {
  for (const [act, selector] of [["Delete", ""], ["ArrowLeft", ""], ["Shift+ArrowUp", ""], ["Enter", ""], ["Remove", "[data-text=remove]"], ["Edit", "[data-text=edit]"]] as const) {
    await addText(page, "Mira");
    await page.keyboard.press("Escape");
    await expect(page.locator("#text-ring")).toBeVisible();
    await page.evaluate(([act, selector]) => {
      document.querySelector("#status")!.textContent = "";
      document.querySelector<HTMLElement>("#undo")!.click(); // Before the next frame, which lets go of the text.
      if (selector) document.querySelector<HTMLElement>(`#text-toolbar ${selector}`)!.click();
      else document.querySelector("#collage")!.dispatchEvent(new KeyboardEvent("keydown", { key: act.split("+").at(-1)!, shiftKey: act.startsWith("Shift"), bubbles: true, cancelable: true }));
    }, [act, selector] as const);
    await expect(page.locator("#text-ring"), act).toBeHidden();
    await expect(page.locator("#text-words"), act).not.toBeFocused();
    await expect(page.locator("#status"), act).not.toContainText(/Text|Moved/);
    await expect(page.locator("#text-summary"), act).toHaveText("None");
    await expect(page.locator("#redo"), act).toBeEnabled();
    await page.locator("#collage").focus();
    await page.keyboard.press("Escape");
  }
});

test("while a title is dragged in a story, the shaded parts say what they are", async ({ page }) => {
  for (const [width, height] of [[1280, 720], [390, 780]] as const) {
    await page.setViewportSize({ width, height });
    if (width === 1280) {
      await page.locator("summary", { hasText: /^\s*Size/ }).click();
      await page.getByRole("radio", { name: "Story 9:16" }).click();
      await addText(page, "Mira & Jonas");
      await page.keyboard.press("Escape");
    }
    await nextFrame(page);
    const words = page.locator("#covered-by-apps span");
    const [text, collage] = [await ring(page), await edge(page)];
    await page.mouse.move(text.x, text.y);
    await page.mouse.down();
    await page.mouse.move(text.x + 5, text.y + 30, { steps: 5 });
    await expect(page.locator("#covered-by-apps")).toHaveCSS("opacity", "1");
    await expect(words).toHaveText(["Apps cover this", "Apps cover this"]);
    const covered = (collage.height * 250) / 1920;
    for (const [i, top] of [collage.y, collage.y + collage.height - covered].entries()) {
      const box = (await words.nth(i).boundingBox())!;
      expect(box.y, `${width}, ${i}`).toBeGreaterThanOrEqual(top - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(top + covered + 1);
      expect(box.x).toBeGreaterThanOrEqual(collage.x);
      expect(box.x + box.width).toBeLessThanOrEqual(collage.x + collage.width);
    }
    await page.mouse.up();
    await expect(page.locator("#covered-by-apps")).toHaveCSS("opacity", "0");
  }
});

test("a story shows what apps will cover, but only during a drag", async ({ page }) => {
  await page.locator("summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await addText(page, "Mira & Jonas");
  await page.keyboard.press("Escape");
  const covered = page.locator("#covered-by-apps");
  await expect(covered).toHaveCSS("opacity", "0");
  const [text, collage] = [await ring(page), await edge(page)];
  const dragAndLook = async (from: { x: number; y: number }, opacity: string) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 5, from.y + 30, { steps: 5 });
    await expect(covered).toHaveCSS("opacity", opacity);
  };
  await dragAndLook(text, "1");
  const box = (await covered.boundingBox())!;
  expect([box.x, box.y, box.width, box.height].map(Math.round)).toEqual([collage.x, collage.y, collage.width, collage.height].map(Math.round));
  expect(await covered.evaluate((parts) => parseFloat(getComputedStyle(parts).borderTopWidth))).toBeCloseTo((collage.height * 250) / 1920, -1);
  await page.mouse.up();
  await expect(covered).toHaveCSS("opacity", "0");

  const photo = { x: collage.x + collage.width / 3, y: collage.y + collage.height * 0.9 };
  await page.mouse.click(photo.x, photo.y);
  await dragAndLook(photo, "1");
  await page.mouse.up();
  await page.keyboard.press("Escape");

  await page.locator("summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Post 4:5" }).click();
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  await dragAndLook(await ring(page), "0");
  await page.mouse.up();
});

test("in Freeform, a new title in a story starts below what apps cover", async ({ page }) => {
  await page.locator("summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await page.locator("summary", { hasText: "Layout" }).click();
  await page.getByRole("radio", { name: "Freeform" }).click();
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas, 12 June 2027");
  await nextFrame(page);
  const [title, collage] = [await ring(page), await edge(page)];
  expect(title.y - title.height / 2).toBeGreaterThanOrEqual(collage.y + (collage.height * 250) / 1920 - 1);
  expect(title.y).toBeLessThan(collage.y + collage.height * 0.3);
});

test("a title that is dragged out is a text on the photos, which get the room back in the same step", async ({ page }) => {
  const before = await photosOf(page);
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas");
  await page.keyboard.press("Escape");
  const [title, withTitle] = [await ring(page), await photosOf(page)];
  await drag(page, title, { x: title.x + 20, y: title.y + 10 }); // Still in the strip.
  expect(await ring(page)).toEqual(title);
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add text");
  await drag(page, title, { x: title.x, y: title.y + 200 });
  expect((await ring(page)).y).toBeCloseTo(title.y + 200, 0);
  expect(await photosOf(page)).toEqual(before);
  expect((await ink(page))!.colors).toEqual(["#1b1b1c", "#ffffff"]); // With a box, so that it can be read there.
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move text");
  await page.locator("#undo").click();
  expect(await photosOf(page)).toEqual(withTitle);

  // The keyboard and the buttons do the same.
  await page.locator("#collage").focus();
  await page.keyboard.press("ArrowDown");
  const below = await photosOf(page);
  expect(below.top).toBeCloseTo(before.top, 0);
  expect(below.bottom).toBeLessThan(before.bottom - 20);
  await page.getByRole("radio", { name: "On the photos" }).click();
  expect(await photosOf(page)).toEqual(before);
  await page.getByRole("radio", { name: "Top", exact: true }).click();
  expect(await photosOf(page)).toEqual(withTitle);
  expect(await ring(page)).toEqual(title);
  await page.getByRole("radio", { name: "Bottom", exact: true }).click();
  const [atBottom, collage] = [await ring(page), await edge(page)];
  expect(atBottom.y - atBottom.height / 2).toBeGreaterThan((await photosOf(page)).bottom - 1);
  expect(atBottom.y + atBottom.height / 2).toBeLessThan(collage.y + collage.height);
});

for (const [on, viewport] of [["a computer", { width: 1280, height: 800 }], ["a phone", { width: 390, height: 844 }]] as const)
  test(`an invitation has its title and its details beside the photos, on ${on}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(viewport);
    const showPanel = async (name: string) => {
      const panel = page.locator("#panel-choice");
      if (await panel.isVisible()) await panel.getByText(name).click();
    };
    for (const size of ["Story 9:16", "A4"]) {
      await showPanel("Settings");
      if (!(await page.getByRole("radio", { name: size, exact: true }).isVisible())) await page.locator("#size-section > summary").click();
      await page.getByRole("radio", { name: size, exact: true }).click();
      await showPanel("Text");
      const before = await photosOf(page);
      await startTitle(page);
      await page.keyboard.type("Mira turns 40");
      const withTitle = await photosOf(page);
      const title = await ring(page);
      await addText(page, "Saturday 14 March, 7 pm");
      expect((await photosOf(page)).top).toBeCloseTo(withTitle.top, 0);
      await page.keyboard.press("Enter");
      await page.keyboard.type("Garden house, Lime Road 4");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Bring an umbrella");
      const [photos, details, collage] = [await photosOf(page), await ring(page), await edge(page)];
      expect(photos.top).toBeCloseTo(withTitle.top, 0);
      expect(photos.bottom).toBeLessThan(withTitle.bottom - 20);
      expect(title.y + title.height / 2).toBeLessThan(photos.top + 1);
      expect(details.y - details.height / 2).toBeGreaterThan(photos.bottom - 1);
      expect(details.y + details.height / 2).toBeLessThan(collage.y + collage.height * (size === "Story 9:16" ? 1670 / 1920 : 1) + 1); // Apps put their buttons below.
      await expect(page.getByRole("radio", { name: "Bottom", exact: true })).toBeChecked();
      await page.keyboard.press("Escape");
      await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add text");
      await page.locator("#undo").click();
      expect(await photosOf(page)).toEqual(withTitle);
      await page.locator("#undo").click();
      expect(await photosOf(page)).toEqual(before);
    }
  });

test("texts at the same edge stand below each other, in an order that can be changed", async ({ page }) => {
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas");
  await addText(page, "12 June 2027");
  const beside = await photosOf(page);
  await page.getByRole("radio", { name: "Top", exact: true }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move text");
  const [date, photos] = [await ring(page), await photosOf(page)];
  expect(date.y + date.height / 2).toBeLessThan(photos.top + 1);
  expect(photos.top).toBeGreaterThan(beside.top + 10);
  expect(photos.bottom).toBeGreaterThan(beside.bottom + 10);
  await page.keyboard.press("Escape");
  await page.locator("#text-list button").first().click();
  await nextFrame(page);
  const title = await ring(page);
  expect(title.y + title.height / 2).toBeLessThan(date.y - date.height / 2 + 1);
  await expect(page.getByRole("button", { name: "Move up" })).toBeDisabled();
  await page.getByRole("button", { name: "Move down" }).click();
  await nextFrame(page);
  expect((await ring(page)).y).toBeGreaterThan(title.y + 10);
  expect(await photosOf(page)).toEqual(photos);
  await page.locator("#undo").click();
  await page.locator("#undo").click();
  expect(await photosOf(page)).toEqual(beside);

  // The first line that is still waiting for its words has its place there, too.
  await page.locator("#undo").click();
  await page.locator("#add-text").click();
  await page.getByRole("radio", { name: "Top", exact: true }).click();
  await nextFrame(page);
  const waiting = await photosOf(page);
  await page.locator("#text-words").pressSequentially("1");
  expect((await photosOf(page)).top).toBeCloseTo(waiting.top, 0);

  // The next visit has them at the same places, one at each edge too.
  await page.getByRole("radio", { name: "Bottom", exact: true }).click();
  const left = await photosOf(page);
  const place = await ring(page);
  await page.keyboard.press("Escape");
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("6 photos");
  await expect.poll(() => photosOf(page)).toEqual(left);
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").nth(1).click();
  await nextFrame(page);
  expect(await ring(page)).toEqual(place);
});

test("more texts start on the photos, and so does the second one where photos would keep too little room", async ({ page }) => {
  const [top, bottom, onPhotos] = ["Top", "Bottom", "On the photos"].map((name) => page.getByRole("radio", { name, exact: true })) as [Locator, Locator, Locator];
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas");
  await expect(top).toBeChecked();
  await addText(page, "12 June 2027");
  await expect(bottom).toBeChecked();
  const beside = await photosOf(page);
  await addText(page, "With Lena");
  await expect(onPhotos).toBeChecked();
  expect(await photosOf(page)).toEqual(beside);
  await page.keyboard.press("Escape");
  await page.locator("#undo").click();
  await page.locator("#undo").click();
  await page.locator("#text-list button").first().click();
  await page.locator("#text-words").fill("All of us by the sea\n".repeat(9));
  const crowded = await photosOf(page);
  await addText(page, "12 June 2027");
  await expect(onPhotos).toBeChecked();
  expect(await photosOf(page)).toEqual(crowded);
});

test("the details of an invitation cover only a small part of the photos in every shape, and can be read", async ({ page }) => {
  test.slow();
  for (const [width, height] of [[4000, 1000], [3000, 1500], [1600, 1600], [1000, 4000]] as const) {
    await page.keyboard.press("Escape");
    await chooseSize(page, width, height);
    await startTitle(page);
    await page.keyboard.type("Mira turns 40");
    if (width / height < 4) await addText(page, "Saturday 14 March"); // Has a strip of its own there.
    await addText(page, "Saturday 14 March, 7 pm\nGarden house, Lime Road 4\nBring an umbrella");
    await expect(page.getByRole("radio", { name: "On the photos" })).toBeChecked();
    const [text, collage] = [await ring(page), await edge(page)];
    const shape = `${width} x ${height}`;
    expect((text.width * text.height) / (collage.width * collage.height), shape).toBeLessThan(0.15);
    expect(text.height / Math.min(collage.width, collage.height), shape).toBeGreaterThan(0.12); // Three lines.
    while (await page.locator("#undo").getAttribute("title").then((title) => title?.startsWith("Undo: Add text") || title?.startsWith("Undo: Add title"))) await page.locator("#undo").click();
  }
});

test("on a very wide canvas, details that grow onto the photos get a box, and lose it when they are beside the photos again", async ({ page }) => {
  await chooseSize(page, 4000, 1000);
  await startTitle(page);
  await page.keyboard.type("Mira turns 40");
  await addText(page, "Saturday 14 March, 7 pm");
  const behind = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  await expect(page.getByRole("radio", { name: "On the photos" })).toBeChecked();
  await expect(behind("Nothing")).toBeChecked();
  await page.keyboard.type("\nGarden house, Lime Road 4\nBring an umbrella");
  await expect(behind("Box")).toBeChecked();
  for (let i = 0; i < "\nGarden house, Lime Road 4\nBring an umbrella".length; i++) await page.keyboard.press("Backspace");
  await expect(behind("Nothing")).toBeChecked();

  // What the person chose stays.
  await behind("Outline").click();
  await page.locator("#text-words").press("End");
  await page.keyboard.type("\nGarden house, Lime Road 4\nBring an umbrella");
  await nextFrame(page);
  await expect(behind("Outline")).toBeChecked();
});

test("Nothing behind a new text on the photos stays when somebody types on", async ({ page }) => {
  await startTitle(page);
  await page.keyboard.type("Mira turns 40");
  await addText(page, "Saturday 14 March");
  await addText(page, "With Lena");
  const behind = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  await expect(behind("Box")).toBeChecked();
  await behind("Nothing").click();
  await page.locator("#text-words").press("End");
  await page.keyboard.type(" and Jonas\nand all");
  await nextFrame(page);
  await expect(page.locator("#text-words")).toHaveValue("With Lena and Jonas\nand all");
  await expect(behind("Nothing")).toBeChecked();
  await page.locator("#text-size").getByRole("slider").focus();
  await page.keyboard.press("ArrowRight");
  await nextFrame(page);
  await expect(behind("Nothing")).toBeChecked();
});

test("details below the photos can still be read after a change to a very wide canvas, and Size says how large they are", async ({ page }) => {
  await startTitle(page);
  await page.keyboard.type("Mira turns 40");
  await addText(page, "Saturday 14 March, 7 pm\nGarden house, Lime Road 4\nBring an umbrella");
  await expect(page.getByRole("radio", { name: "Bottom", exact: true })).toBeChecked();
  await chooseSize(page, 4000, 1000);
  await page.locator("#text-section > summary").click();
  await nextFrame(page);
  const [text, collage] = [await ring(page), await edge(page)];
  expect(text.height / collage.height).toBeGreaterThan(0.15); // Three lines.
  await expect(page.locator("#text-size ui-slider-value")).toHaveText("1");
  await expect(page.locator("#small-text-note")).toBeHidden();
  await page.locator("#text-words").fill("All of us by the sea\n".repeat(9)); // No room for so many.
  await expect(page.locator("#small-text-note")).toBeVisible();
});

test("a text that had to be smaller in its strip is as large as before once there is room", async ({ page }) => {
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas");
  const { height } = await ring(page);
  const type = async (words: string) => {
    await page.locator("#text-words").fill(words);
    await page.locator("#text-words").blur();
    await nextFrame(page);
  };
  await type("All of us by the sea\n".repeat(9).trim());
  const crowded = await ring(page);
  expect(crowded.height).toBeLessThan(height * 8);
  await type("All of us by the sea\n".repeat(9).trim() + "!");
  expect((await ring(page)).height).toBeCloseTo(crowded.height, 0);
  await type("Mira & Jonas");
  expect((await ring(page)).height).toBeCloseTo(height, 0);
});

test("a text that nobody has moved makes room for other texts while it grows, and one that was put somewhere stays there", async ({ page }) => {
  test.slow();
  await page.locator("#size-section > summary").click();
  await page.getByRole("radio", { name: "Banner 2:1", exact: true }).click();
  await startTitle(page);
  await page.keyboard.type("Mira turns 40");
  await addText(page, "With Lena and Jonas");
  await page.getByRole("radio", { name: "On the photos" }).click(); // Wherever it started.
  await page.keyboard.press("Escape");
  const other = await ringOf(page, "With Lena and Jonas");
  const covers = (text: Ring) => Math.abs(text.x - other.x) < (text.width + other.width) / 2 - 1 && Math.abs(text.y - other.y) < (text.height + other.height) / 2 - 1;

  await page.locator("#add-text").click();
  const places = new Set<number>();
  for (const letter of "Saturday 14 March, 7 pm\nGarden house, Lime Road 4\nBring an umbrella\nand a cake\nor two") {
    await page.keyboard.press(letter === "\n" ? "Enter" : letter);
    await nextFrame(page);
    const text = await ring(page);
    expect(covers(text), `after ${letter}`).toBe(false);
    places.add(Math.round(text.y));
  }
  expect(places.size).toBeLessThan(4); // It doesn't jump at every letter.
  const small = await ring(page);
  await page.locator("#text-size").getByRole("slider").focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await nextFrame(page);
  expect((await ring(page)).height).toBeGreaterThan(small.height * 1.3);
  expect(covers(await ring(page))).toBe(false);
  while ((await page.locator("#undo").getAttribute("title")) !== "Undo: Add text") await page.locator("#undo").click();
  await nextFrame(page);
  expect(await ring(page)).toEqual(small);
  await page.keyboard.press("Escape");
  await page.locator("#undo").click();
  await expect(page.locator("#text-list button")).toHaveCount(2); // One step.

  // Also when it was only moved there and back.
  await page.locator("#add-text").click();
  await page.keyboard.type("7 pm");
  await page.locator("#collage").focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  const put = await ring(page);
  await page.locator("#text-words").focus();
  await page.locator("#text-words").press("End");
  await page.keyboard.type("\n\n\nGarden house");
  await nextFrame(page);
  const grown = await ring(page);
  expect(grown.height).toBeGreaterThan(put.height * 2);
  expect(grown.y).toBeCloseTo(put.y, 0);
  expect(covers(grown)).toBe(true);
});

test("a text that nobody has moved goes out of the way of one that is put below the photos or back on them", async ({ page }) => {
  test.slow();
  const letGo = async () => {
    await page.keyboard.press("Escape"); // Ends the typing.
    await page.keyboard.press("Escape");
  };
  await page.locator("#size-section > summary").click();
  await page.getByRole("radio", { name: "Banner 2:1", exact: true }).click();
  await startTitle(page);
  await page.keyboard.type("Mira turns 40");
  await addText(page, "With Lena and Jonas");
  await page.getByRole("radio", { name: "On the photos" }).click();
  await page.keyboard.press("Escape");
  const other = await ringOf(page, "With Lena and Jonas");
  await page.locator("#add-text").click();
  for (const line of ["Saturday 14 March, 7 pm", "Garden house, Lime Road 4", "Bring an umbrella", "and a cake"]) {
    await page.keyboard.type(line);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.press("Backspace");
  await letGo();
  const covers = (one: Ring, two: Ring) => Math.abs(one.x - two.x) < (one.width + two.width) / 2 - 1 && Math.abs(one.y - two.y) < (one.height + two.height) / 2 - 1;
  const both = async () => [await ringOf(page, "Saturday"), await ringOf(page, "With Lena and Jonas")] as const;
  const choose = async (place: string) => {
    await page.locator("#text-list button", { hasText: "Saturday" }).click();
    await page.getByRole("radio", { name: place, exact: true }).click();
    await nextFrame(page);
    await page.keyboard.press("Escape");
  };

  for (const place of ["Bottom", "On the photos", "Top", "On the photos", "Bottom"]) {
    await choose(place);
    expect(covers(...(await both())), place).toBe(false);
  }
  for (let i = 0; i < 5; i++) await page.locator("#undo").click(); // Each was one step.
  await nextFrame(page);
  expect(await ringOf(page, "With Lena and Jonas")).toEqual(other);

  // Also while the one below the photos grows, and it comes back with the lines gone.
  await page.locator("#undo").click();
  const linesBelow = ["7 pm", "\nGarden house\nBring an umbrella\nand a cake"];
  const typeBelow = async () => {
    await page.locator("#add-text").click();
    await page.getByRole("radio", { name: "Bottom", exact: true }).click();
    await page.locator("#text-words").focus();
    for (const some of linesBelow) {
      await page.keyboard.type(some);
      await nextFrame(page);
    }
  };
  await typeBelow();
  for (const _ of linesBelow.join("")) await page.keyboard.press("Backspace"); // Without Undo, so nothing else brings it back.
  await letGo();
  expect(await ringOf(page, "With Lena and Jonas")).toEqual(other);
  await typeBelow();
  await letGo();
  const [grown, away] = [await ringOf(page, "7 pm"), await ringOf(page, "With Lena and Jonas")];
  expect(covers(grown, away)).toBe(false);
  expect(away.y).toBeLessThan(other.y);
  await page.locator("#undo").click();
  await nextFrame(page);
  expect(await ringOf(page, "With Lena and Jonas")).toEqual(other);

  // One that a person put somewhere stays there.
  await page.locator("#text-list button", { hasText: "With Lena" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  const put = await ring(page);
  await page.keyboard.press("Escape");
  await page.locator("#add-text").click();
  await page.keyboard.type("Saturday\n\n\n7 pm");
  await letGo();
  await choose("Bottom");
  expect((await ringOf(page, "With Lena and Jonas")).y).toBeCloseTo(put.y, 0);
});

test("in Freeform, no title moves a photo", async ({ page }) => {
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas");
  await page.keyboard.press("Escape");
  await page.locator("summary", { hasText: "Layout" }).click();
  await page.getByRole("radio", { name: "Freeform" }).click();
  const placed = await photosOf(page);
  await page.locator("#collage").focus();
  await page.keyboard.press("Delete");
  await expect(page.locator("#text-summary")).toHaveText("None");
  expect(await photosOf(page)).toEqual(placed);
  await startTitle(page);
  await page.keyboard.type("Lena");
  expect(await photosOf(page)).toEqual(placed);
  const [title, collage] = [await ring(page), await edge(page)];
  expect(title.y - title.height / 2).toBeLessThan(collage.y + collage.height * 0.05);
  await expect(page.locator("#title-place")).toBeHidden();
});

test("a new text stays off the large photo, also on a phone", async ({ page }) => {
  for (const viewport of [{ width: 1200, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const panel = page.locator("#panel-choice");
    if (await panel.isVisible()) await panel.getByText("Presets").click();
    await page.locator("#preset-strip ui-segmented-control-item", { hasText: "Spotlight" }).click();
    if (await panel.isVisible()) await panel.getByText("Text").click();
    await addText(page, "Mia");
    const [text, collage] = [await ring(page), await edge(page)];
    expect(text.y - text.height / 2).toBeGreaterThan(collage.y + collage.height * 0.6);
    expect(text.y + text.height / 2).toBeLessThan(collage.y + collage.height);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Delete");
  }
});

test("a text goes onto one line as soon as it fits, and keeps a width that it was pulled to", async ({ page }) => {
  await addText(page, "Mira & Jonas, 12 June 2027");
  const size = page.getByRole("slider", { name: "Text size" });
  await size.focus();
  for (let i = 0; i < 30 && Number(await size.inputValue()) < 9; i++) await page.keyboard.press("ArrowRight");
  const lines = async () => {
    const { height } = await ring(page);
    return height / ((Number(await size.inputValue()) / 100) * (await edge(page)).width);
  };
  expect(await lines()).toBeGreaterThan(2.2);
  const twoLines = await ring(page);
  const right = { x: twoLines.x + twoLines.width / 2, y: twoLines.y };
  await drag(page, right, { x: right.x + 40, y: right.y }); // Not enough for one line.
  const pulled = await ring(page);
  expect(pulled.height).toBeCloseTo(twoLines.height, 0);
  expect(pulled.width).toBeCloseTo(twoLines.width + 40, 0);
  expect(pulled.x).toBeCloseTo(twoLines.x + 20, 0);
  await page.locator("#undo").click();
  await size.focus();
  for (let i = 0; i < 40 && Number(await size.inputValue()) > 5; i++) await page.keyboard.press("ArrowLeft");
  expect(await lines()).toBeLessThan(1.8);
});

test("a dragged text catches at the edge, and Export names one that was pulled over it", async ({ page }) => {
  const note = page.locator("#text-note");
  const openExport = async () => {
    await page.locator("#export").click();
    await expect(page.locator("#save-picture")).toBeVisible();
  };
  await addText(page, "Summer by the lake");
  await page.keyboard.press("Escape");
  const [start, collage] = [await ring(page), await edge(page)];
  const bottom = collage.y + collage.height;
  await drag(page, start, { x: start.x + 30, y: bottom - start.height / 2 + 18 }); // A little too far.
  const caught = await ring(page);
  expect(caught.y + caught.height / 2).toBeCloseTo(bottom, 0);
  await openExport();
  await expect(note).toBeHidden();
  await page.keyboard.press("Escape");

  await page.locator("#text-section > summary").scrollIntoViewIfNeeded();
  await drag(page, caught, { x: caught.x, y: caught.y + 60 });
  expect((await ring(page)).y).toBeCloseTo(caught.y + 60, 0);
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");
  await openExport();
  await expect(note).toHaveText("“Summer by the lake” is cut off at the edge.");
  await page.getByRole("button", { name: "Show the text" }).click();
  await expect(page.locator("#text-ring")).toBeVisible();
  await expect(page.locator("#collage")).toBeFocused();
});

test("a text at the edge isn't called cut off when only its empty corner is, after a turn", async ({ page }) => {
  await addText(page, "Seaside");
  await page.locator("#collage").focus();
  const [start, collage] = [await ring(page), await edge(page)];
  await drag(page, start, { x: collage.x + start.width / 2 + 6, y: start.y });
  expect((await ring(page)).x - start.width / 2).toBeCloseTo(collage.x, 0);
  await page.getByRole("slider", { name: "Text angle" }).focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowRight");
  await page.locator("#export").click();
  await expect(page.locator("#save-picture")).toBeVisible();
  await expect(page.locator("#text-note")).toBeHidden();
});

for (const [what, meanwhile] of [
  ["something else about the text changes", (page: Page) => page.getByRole("radio", { name: "Shadow", exact: true }).click()],
  ["the text is let go", async (page: Page) => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Escape");
    await expect(page.locator("#text-controls")).toBeHidden();
  }],
] as const) test(`a chosen font arrives also when ${what} while its file is loading`, async ({ page }) => {
  let letIn = () => {};
  const isHeld = new Promise<void>((resolve) => (letIn = resolve));
  await page.route(/pacifico.*woff2/, async (route) => {
    await isHeld;
    await route.continue();
  });
  const asked = page.waitForRequest(/pacifico.*woff2/);
  await addText(page, "Seaside");
  await openAllFonts(page);
  await page.getByRole("radio", { name: "Pacifico" }).click();
  await asked;
  const isShadow = what !== "the text is let go";
  await meanwhile(page);
  if (isShadow) await expect(page.locator("#text-font + .more-fonts")).toHaveText("More fonts Pacifico");
  letIn();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
  if (!isShadow) await page.locator("#text-list button").click();
  await expect(page.locator("#text-font + .more-fonts")).toHaveText("More fonts Pacifico");
  await expect(page.getByRole("radio", { name: isShadow ? "Shadow" : "Box", exact: true })).toBeChecked();
});

/** Holds back the file of a font, which the list of fonts asks for already. No picture can be taken until it is let in. */
async function holdFont(page: Page, file: RegExp): Promise<() => void> {
  let letIn = () => {};
  const isHeld = new Promise<void>((resolve) => (letIn = resolve));
  await page.route(file, async (route) => {
    await isHeld;
    await route.continue();
  });
  return letIn;
}

const hasFont = (page: Page, name: string) => page.evaluate((name) => [...document.fonts].some(({ family, status }) => family.includes(name) && status === "loaded"), name);

test("in Freeform, a title's font that arrives after it was let go moves no photo", async ({ page }) => {
  const letIn = await holdFont(page, /caveat.*woff2/);
  await startTitle(page);
  await page.keyboard.type("Mira & Jonas");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.locator("summary", { hasText: "Layout" }).click();
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  await page.getByRole("radio", { name: "Caveat" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator("#text-controls")).toBeHidden();
  letIn();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
  const placed = await photosOf(page);
  await page.locator("#undo").click();
  await expect(page.locator("#undo")).not.toHaveAttribute("title", "Undo: Font");
  expect(await photosOf(page)).toEqual(placed);
});

test("in Freeform, no photo moves when the usual font of a title that was typed before arrives, also with Undo and Redo after that", async ({ page }) => {
  test.slow();
  const letIn = await holdFont(page, /montserrat.*woff2/);
  const [undo, redo] = [page.locator("#undo"), page.locator("#redo")];
  await startTitle(page);
  await page.keyboard.type("Mira and Jonas on the long road");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.locator("summary", { hasText: "Layout" }).click();
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter"); // Picks a photo, so its ring shows where it is.
  const ringOfPhoto = page.locator("#picked-ring");
  await expect(ringOfPhoto).toBeVisible();
  const place = async () => {
    await nextFrame(page);
    return ringOfPhoto.evaluate(({ style }: HTMLElement) => [style.transform, style.width, style.height]);
  };
  const before = await place();
  await page.locator("summary", { hasText: "Background" }).click();
  await page.getByRole("option", { name: "Navy" }).last().click();
  const background = (await undo.getAttribute("title"))!;
  await page.getByRole("option", { name: "Sky" }).last().click();
  await undo.click();
  expect(await place()).toEqual(before);

  const arrived = page.waitForResponse(/montserrat.*woff2/);
  letIn();
  await arrived;
  await expect.poll(() => hasFont(page, "montserrat")).toBe(true);
  await nextFrame(page);
  expect(await place()).toEqual(before);
  await expect(undo).toHaveAttribute("title", background);
  await undo.click();
  expect(await place()).toEqual(before);
  await redo.click();
  expect(await place()).toEqual(before);
  await redo.click();
  expect(await place()).toEqual(before);
  await expect(redo).toBeDisabled();
});

/** In its own font it takes two lines at size 5, in the device's font one. */
const WIDER_IN_ITS_FONT = "WWW MMM ".repeat(3).trim();

for (const layout of ["Rows", "Freeform"]) for (const [when, first] of [["comes late in the second visit", "comes"], ["came late in the first visit, too", "is late"], ["never came in the first visit", "fails"]] as const)
  test(`no photo of a kept collage in ${layout} moves when the font of its title ${when}`, async ({ page }) => {
    test.slow();
    let letIn = first === "is late" ? await holdFont(page, /montserrat.*woff2/) : () => {};
    if (first === "fails") await page.route(/montserrat.*woff2/, (route) => route.abort());
    await startTitle(page);
    await page.keyboard.type(WIDER_IN_ITS_FONT);
    await page.keyboard.press("Escape");
    await page.locator("#text-size").getByRole("slider").focus();
    await page.keyboard.press("Home"); // 2
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    await page.locator("summary", { hasText: "Layout" }).click();
    await page.getByRole("radio", { name: layout }).click();
    if (first === "is late") {
      await page.waitForTimeout(1200); // It is kept in the device's font first.
      letIn();
    }
    if (first !== "fails") await expect.poll(() => hasFont(page, "montserrat")).toBe(true);
    await kept(page, 1200);
    const before = await photoFrame(page);

    await page.unrouteAll();
    letIn = await holdFont(page, /montserrat.*woff2/);
    await page.reload();
    await expect(page.locator("#text-summary")).toHaveText(WIDER_IN_ITS_FONT);
    await expect(page.locator("#photo-count")).toHaveText("6 photos");
    expect(await photoFrame(page)).toEqual(before);
    expect(await hasFont(page, "montserrat")).toBe(false);
    letIn();
    await expect.poll(() => hasFont(page, "montserrat")).toBe(true);
    await nextFrame(page);
    expect(await photoFrame(page)).toEqual(before);
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  });

test("the places that photos get when a title's font arrives after a change are kept", async ({ page }) => {
  test.slow();
  const reload = async () => {
    await kept(page, 1200);
    await page.unrouteAll();
    const letIn = await holdFont(page, /montserrat.*woff2/);
    await page.reload();
    await expect(page.locator("#text-summary")).toHaveText(WIDER_IN_ITS_FONT);
    return letIn;
  };
  await startTitle(page);
  await page.keyboard.type(WIDER_IN_ITS_FONT);
  await page.keyboard.press("Escape");
  await page.locator("#text-size").getByRole("slider").focus();
  await page.keyboard.press("Home");
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  const letIn = await reload();
  await (await adjusting(page, "Padding")).slider.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(1200); // It is kept in the device's font first.
  const early = await photoFrame(page);
  letIn();
  await expect.poll(() => photoFrame(page)).not.toEqual(early);
  const before = await photoFrame(page);
  await reload();
  expect(await photoFrame(page)).toEqual(before);
});

test("Undo and Redo give up a font that is still on its way, and what can be redone stays", async ({ page }) => {
  test.slow();
  const letIn = await holdFont(page, /caveat.*woff2/);
  const [undo, redo] = [page.locator("#undo"), page.locator("#redo")];
  const font = (name: string) => page.getByRole("radio", { name });
  await addText(page, "Seaside");
  await page.keyboard.press("Escape");
  for (const name of ["Shadow", "Box"]) await page.getByRole("radio", { name, exact: true }).click();
  await undo.click();
  await undo.click();
  const last = (await undo.getAttribute("title"))!;

  await font("Caveat").click();
  await expect(undo).toHaveAttribute("title", "Undo: Font");
  await undo.click();
  await expect(undo).toHaveAttribute("title", last);
  await expect(font("Caveat")).not.toBeChecked();

  // The font that it has already.
  await font("Caveat").click();
  await font("Montserrat").click();
  await expect(undo).toHaveAttribute("title", last);

  await font("Caveat").click();
  await redo.click();
  await expect(font("Caveat")).not.toBeChecked();
  await expect(redo).toHaveAttribute("title", "Redo: Behind the text");
  letIn();
  await expect.poll(() => hasFont(page, "caveat")).toBe(true);
  await nextFrame(page);
  await expect(undo).toHaveAttribute("title", "Undo: Behind the text");
  await expect(redo).toHaveAttribute("title", "Redo: Behind the text");
  await font("Caveat").click();
  await expect(undo).toHaveAttribute("title", "Undo: Font");
  await expect(font("Caveat")).toBeChecked();
});

test("a font that arrives while another text is dragged stays when that drag is taken back, and is a step of its own", async ({ page }) => {
  const letIn = await holdFont(page, /caveat.*woff2/);
  await addText(page, "Seaside");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await addText(page, "Lena");
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "Caveat" }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");
  await page.locator("#text-list button", { hasText: "Seaside" }).click();
  const before = await ring(page);
  await page.mouse.move(before.x, before.y);
  await page.mouse.down();
  await page.mouse.move(before.x + 60, before.y + 40, { steps: 4 });
  const arrived = page.waitForResponse(/caveat.*woff2/);
  letIn();
  await arrived;
  await expect.poll(() => hasFont(page, "caveat")).toBe(true);
  await nextFrame(page);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
  const after = await ring(page);
  expect([after.x, after.y]).toEqual([before.x, before.y]);
  await page.keyboard.press("Escape");
  await page.locator("#text-list button", { hasText: "Lena" }).click();
  await expect(page.getByRole("radio", { name: "Caveat" })).toBeChecked();
});

test("a text after a title has the title's font and color, and gets a box on the photos", async ({ page }) => {
  await page.locator("#preset-strip ui-segmented-control-item", { hasText: "Spotlight" }).click();
  await startTitle(page);
  await page.keyboard.type("Lake days");
  await openAllFonts(page);
  await page.getByRole("radio", { name: "Pacifico" }).click();
  await page.keyboard.press("Escape");
  await addText(page, "Mira & Jonas");
  await expect(page.getByRole("radio", { name: "Nothing", exact: true })).toBeChecked();
  await expect(page.locator("#text-font + .more-fonts")).toHaveText("More fonts Pacifico");
  await expect(page.getByRole("radio", { name: "White", exact: true })).toBeChecked();
  await page.getByRole("radio", { name: "On the photos" }).click();
  await expect(page.getByRole("radio", { name: "Box", exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: "White", exact: true })).toBeChecked();
  // What someone chooses stays, wherever the text goes.
  await page.getByRole("radio", { name: "Nothing", exact: true }).click();
  await page.locator("#collage").focus();
  const text = await ring(page);
  await drag(page, text, { x: text.x, y: text.y - 100 });
  await expect(page.getByRole("radio", { name: "Nothing", exact: true })).toBeChecked();
});

test("Export names a text that has nearly the background's color", async ({ page }) => {
  await addText(page, "Mira & Jonas");
  await page.getByRole("radio", { name: "Nothing" }).click();
  await page.locator("#collage").focus();
  const [text, collage] = [await ring(page), await edge(page)];
  await drag(page, text, { x: text.x, y: collage.y + collage.height - text.height / 2 });
  await page.keyboard.press("Escape");
  const note = page.locator("#text-note");
  const openExport = async () => {
    await page.locator("#export").click();
    await expect(page.locator("#save-picture")).toBeVisible();
  };
  await openExport();
  await expect(note).toBeHidden(); // Dark on white.
  await page.keyboard.press("Escape");
  await page.locator("#preset-strip ui-segmented-control-item", { hasText: "Exhibition" }).click(); // Dark red.
  await openExport();
  await expect(note).toHaveText("“Mira & Jonas” is hard to read on this background.");
  await page.getByRole("button", { name: "Show the text" }).click();
  await expect(page.locator("#text-ring")).toBeVisible();
});

test("Export names a text that is as dark as the photos behind it, and the choice of nothing behind it stays", async ({ page }) => {
  await removeAllPhotos(page);
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#202830", "#28201c", "#1c2420", "#241c28"].map((color, i) => ({ name: `dark-${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  await addText(page, "With love");
  const note = page.locator("#text-note"), backing = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  const inExport = async () => {
    await page.locator("#export").click();
    await expect(page.locator("#save-picture")).toBeVisible();
    await page.waitForTimeout(500); // What is behind the letters is drawn first.
  };
  await page.getByRole("radio", { name: "Ink", exact: true }).click();
  await inExport();
  await expect(note).toBeHidden(); // Its box makes it clear.
  await page.keyboard.press("Escape");
  await backing("Nothing").click();
  await inExport();
  await expect(note).toHaveText("“With love” is hard to read where it is.");
  await page.getByRole("button", { name: "Show the text" }).click();
  await expect(page.locator("#text-ring")).toBeVisible();
  await expect(backing("Nothing")).toBeChecked();
  await page.getByRole("radio", { name: "White", exact: true }).click();
  await inExport();
  await expect(note).toBeHidden();
});

test("a text that is dragged onto photos where it can't be read gets a box, in the same step, and loses it beside them", async ({ page }) => {
  test.slow();
  await removeAllPhotos(page);
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#202830", "#28201c", "#1c2420", "#241c28"].map((color, i) => ({ name: `dark-${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  await adjusting(page, "Padding").then(({ number }) => number.fill("140").then(() => number.press("Enter")));
  const behind = (name: string) => page.locator("#text-backing").getByRole("radio", { name, exact: true });
  const [undo, collage] = [page.locator("#undo"), await edge(page)];
  await startTitle(page);
  await page.keyboard.type("Our summer");
  for (const words of ["With love", "See you soon"]) {
    await addText(page, words);
    await page.locator("#collage").focus();
    let text = await ring(page);
    if (!(await behind("Nothing").isChecked())) { // It found no room beside the photos.
      await page.keyboard.press("Escape");
      continue;
    }
    const start = text;
    await drag(page, text, { x: text.x, y: collage.y + collage.height * 0.45 });
    await expect(behind("Box"), words).toBeChecked();
    await page.screenshot({ path: test.info().outputPath(`${words}.png`) });
    await expect(undo).toHaveAttribute("title", "Undo: Move text");
    await undo.click();
    await expect(behind("Nothing")).toBeChecked();
    expect((await ring(page)).y).toBeCloseTo(start.y, 0);
    await page.locator("#redo").click();
    await expect(behind("Box")).toBeChecked();
    text = await ring(page);
    await drag(page, text, start);
    await expect(behind("Nothing")).toBeChecked();
    // By hand it stays without, also when it is moved with the keys.
    text = await ring(page);
    await drag(page, text, { x: text.x, y: collage.y + collage.height * 0.45 });
    await expect(behind("Box")).toBeChecked();
    await behind("Nothing").click();
    await page.locator("#collage").focus();
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(600);
    await expect(behind("Nothing")).toBeChecked();
    await page.keyboard.press("Escape");
  }
});

test("an open text offers the colors of new photos as soon as they are found", async ({ page }) => {
  await addText(page, "Mia");
  const offered = () => page.locator("#text-colors [aria-label*=photos]").evaluateAll((colors) => colors.map((color) => color.outerHTML.match(/#[0-9a-f]{6}/i)?.[0]));
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false");
  const before = await offered();
  expect(before[0]).toBeTruthy();
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: { request?: { task?: string } }, ...rest: []) {
      // Until nothing else asks for a frame any more.
      if (message?.request?.task === "find colors") setTimeout(() => (document.body.dataset.askedForColors = "", post.call(this, message, ...rest)), 3000);
      else post.call(this, message, ...rest);
    };
  });
  const colors = ["#10c0c0", "#e0c010", "#8020c0", "#20a040"];
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, colors.map((color, i) => ({ name: `new${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("body")).toHaveAttribute("data-asked-for-colors", { timeout: 15_000 });
  await expect.poll(offered).not.toEqual(before);
});

async function chooseSize(page: Page, width: number, height: number): Promise<void> {
  if (!(await page.getByRole("radio", { name: "Your own", exact: true }).isVisible())) await page.locator("#size-section > summary").click();
  await page.getByRole("radio", { name: "Your own", exact: true }).click();
  for (const [name, side] of [["Width", width], ["Height", height]] as const) {
    await page.getByRole("textbox", { name, exact: true }).fill(`${side}`);
    await page.getByRole("textbox", { name, exact: true }).press("Enter");
  }
}

async function addText(page: Page, words: string): Promise<void> {
  if (!(await page.locator("#text-section").getAttribute("open").then((open) => open !== null))) await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await expect(page.locator("#text-words")).toBeFocused();
  await page.keyboard.type(words);
  await nextFrame(page);
}

type Ring = Awaited<ReturnType<typeof ring>>;

/** Of a text in the list, which is open while none is picked. */
async function ringOf(page: Page, words: string): Promise<Ring> {
  await page.locator("#text-list button", { hasText: words }).click();
  await nextFrame(page);
  const found = await ring(page);
  await page.keyboard.press("Escape");
  return found;
}

async function startTitle(page: Page): Promise<void> {
  if (!(await page.locator("#text-section").getAttribute("open").then((open) => open !== null))) await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  await expect(page.locator("#text-words")).toBeFocused();
  await nextFrame(page);
}

/** Picks a photo, whose frame is part of the page. Pictures of the page would wait for fonts. */
async function photoFrame(page: Page): Promise<string[]> {
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape"); // Lets go of a picked text.
  await page.keyboard.press("Enter");
  await expect(page.locator("#picked-ring")).toBeVisible();
  await nextFrame(page);
  const frame = await page.locator("#picked-ring").evaluate(({ style }: HTMLElement) => [style.transform, style.width, style.height]);
  await page.keyboard.press("Escape");
  return frame;
}

/** Where the colorful photos begin and end in the window, seen near the left edge of a white collage. No short title is there. */
async function photosOf(page: Page): Promise<{ top: number; bottom: number }> {
  const { x, y, width, height } = await edge(page);
  await nextFrame(page);
  const picture = (await page.screenshot({ clip: { x: x + width * 0.12, y, width: 1, height } })).toString("base64");
  const [first, last] = await page.evaluate(async (picture) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
    const context = new OffscreenCanvas(1, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = context.getImageData(0, 0, 1, context.canvas.height);
    const colorful = Array.from({ length: data.length / 4 }, (_, i) => i).filter((i) => Math.max(...data.subarray(i * 4, i * 4 + 3)) - Math.min(...data.subarray(i * 4, i * 4 + 3)) > 60);
    return [colorful[0]!, colorful.at(-1)! + 1] as const;
  }, picture);
  return { top: y + first, bottom: y + last };
}

/** How many dark points the first preset's picture has in its upper and lower half. */
function previewInk(page: Page): Promise<{ top: number; bottom: number }> {
  return page.locator("#preset-strip canvas").first().evaluate((canvas: HTMLCanvasElement) => {
    const { width, height } = canvas;
    const rows = Math.round(height / 2);
    const darkIn = (y: number) => {
      const { data } = canvas.getContext("2d")!.getImageData(0, y, width, rows);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (Math.max(data[i]!, data[i + 1]!, data[i + 2]!) < 130) count++;
      return count;
    };
    return { top: darkIn(0), bottom: darkIn(height - rows) };
  });
}

/** The most common two colors of the texts, or nothing if there are none on screen. */
function ink(page: Page): Promise<{ colors: string[] } | undefined> {
  return page.locator("#texts").evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    if (canvas.hidden) return undefined;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    const counts = new Map<string, number>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 255) continue;
      const color = `#${[...data.subarray(i, i + 3)].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
      counts.set(color, (counts.get(color) ?? 0) + 1);
    }
    if (counts.size === 0) return undefined;
    return { colors: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([color]) => color).sort() };
  });
}

async function middleOf(locator: Locator): Promise<{ x: number; y: number }> {
  const { x, y, width, height } = (await locator.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
}

/** With the times of a real finger, however busy the machine is. */
async function flickAndTap(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, tapAt: { x: number; y: number }): Promise<void> {
  const client = await page.context().newCDPSession(page);
  let time = Date.now();
  const send = async (type: "touchStart" | "touchMove" | "touchEnd", after: number, at?: { x: number; y: number }) => {
    time += after;
    await new Promise((resolve) => setTimeout(resolve, time - Date.now()));
    await client.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [], timestamp: time / 1000 });
  };
  await send("touchStart", 0, from);
  for (let i = 1; i <= 8; i++) await send("touchMove", 12, { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 });
  await send("touchEnd", 4);
  await send("touchStart", 100, tapAt);
  await send("touchEnd", 60);
}

for (const byHand of [false, true])
  test(`another size keeps the head of the only photo${byHand ? ", moved by hand," : ""} whole as the preset does there, and so does a title`, async ({ page }) => {
    test.slow(); // Finding faces takes seconds.
    await page.locator("#undo").click(); // The photos from before.
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "anna.jpg", width: 900, height: 1200, color: "#a0c0e0", face: [0.5, 0.48, 0.24] }]));
    await expect(page.locator("#photo-count")).toHaveText("1 photo");
    const named = (name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
    const shape = async () => {
      const [, width, height] = await photoFrame(page);
      return parseFloat(width!) / parseFloat(height!);
    };
    const resize = async (name: string) => {
      if (!(await page.locator("#size").isVisible())) await page.locator("#size-section > summary").click();
      await page.locator("#size").getByRole("radio", { name }).click();
    };
    await inPhotoSize(page);
    await expect(async () => {
      await named("Gallery").click();
      await named("Birthday").click();
      expect(await shape()).toBeLessThan(1.4);
    }).toPass();
    if (byHand) {
      await page.locator("#collage").focus();
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: "Crop", exact: true }).click();
      await page.keyboard.press("+");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Escape");
    }
    const first = await shape();
    await resize("Wide 16:9");
    const wide = await shape();
    expect(wide).toBeLessThan(1.4);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Size");
    await page.locator("#undo").click();
    expect(await shape()).toBe(first);
    await page.locator("#redo").click();
    expect(await shape()).toBe(wide);
    await named("Gallery").click();
    await named("Birthday").click();
    expect(await shape()).toBeCloseTo(wide, 5);
    await startTitle(page);
    await page.keyboard.type("Anna is 60");
    await page.keyboard.press("Escape");
    const withTitle = await shape();
    expect(withTitle).toBeLessThan(1.4);
    // A kept collage opens as it was.
    await page.waitForTimeout(600); // It is written half a second after a change.
    await expect(page.locator("#keeping")).toHaveText("Kept on this device");
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText("1 photo");
    await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false");
    expect(await shape()).toBeCloseTo(withTitle, 5);
    await expect(page.locator("#undo")).toBeDisabled();
  });

test("another size leaves no text on another, also one that was put somewhere, as one step, and the first size brings all back", async ({ page }) => {
  test.slow();
  await page.locator("#undo").click(); // The photos from before.
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "mum.jpg", width: 900, height: 1200, color: "#a0c0e0", face: [0.5, 0.48, 0.24] }]));
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await page.locator("#preset-strip").getByRole("radio", { name: "Birthday", exact: true }).click();
  const all = ["Happy birthday Mum", "With love, Mia", "12 June 2027"];
  const resize = async (name: string) => {
    if (!(await page.locator("#size").isVisible())) await page.locator("#size-section > summary").click();
    await page.locator("#size").getByRole("radio", { name }).click();
    await nextFrame(page);
  };
  const rings = async () => {
    if (await page.locator("#text-section").getAttribute("open") === null) await page.locator("#text-section > summary").click();
    await expect(async () => {
      if (await page.locator("#text-toolbar").isVisible()) await page.keyboard.press("Escape");
      await expect(page.locator("#text-list")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    const found: Ring[] = [];
    for (const words of all) found.push(await ringOf(page, words));
    return found;
  };
  const expectApart = (found: readonly Ring[], where: string) => {
    for (const [i, one] of found.entries()) for (const other of found.slice(i + 1)) {
      // Their x and y are the middle.
      expect.soft(Math.abs(one.x - other.x) > (one.width + other.width) / 2 - 1 || Math.abs(one.y - other.y) > (one.height + other.height) / 2 - 1, `${where}: ${all[i]} and another`).toBe(true);
    }
  };
  await resize("Post 4:5");
  await startTitle(page);
  await page.keyboard.type(all[0]!);
  for (const words of all.slice(1)) await addText(page, words);
  await page.keyboard.press("Escape");
  const first = await rings();
  expectApart(first, "at first");
  const sizes = ["Banner 2:1", "Wide 16:9", "Photo 3:2", "Story 9:16", "Square"];
  for (const size of sizes) {
    await resize(size);
    expectApart(await rings(), size);
  }
  await resize("Post 4:5");
  expect(await rings()).toEqual(first);
  // Right above the date, by hand.
  await page.locator("#text-list button", { hasText: all[1]! }).click();
  await page.getByRole("radio", { name: "On the photos", exact: true }).click();
  await page.locator("#collage").focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Escape");
  const byHand = await rings();
  expectApart(byHand, "by hand");
  for (const size of sizes) {
    await resize(size);
    expectApart(await rings(), `${size}, one by hand`);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Size");
    await page.locator("#undo").click();
    await nextFrame(page);
    expect(await rings()).toEqual(byHand);
  }
});

test("texts without room for all get smaller together, and where they could hardly be read, the smaller ones are in front and a line says so", async ({ page }) => {
  test.setTimeout(100_000); // It loads the page twice and measures each text five times.
  const all = ["We wish you a day full of sun, cake and good friends around you", "12 June", "Come to the garden at three, and bring a chair and warm clothes"];
  const resize = async (name: string) => {
    if (!(await page.locator("#size").isVisible())) await page.locator("#size-section > summary").click();
    await page.locator("#size").getByRole("radio", { name }).click();
    await nextFrame(page);
  };
  const openTexts = () => page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  const rings = async () => {
    await openTexts();
    const found: Ring[] = [];
    for (const words of all) {
      await page.locator("#text-list button", { hasText: words }).click();
      found.push(await ring(page));
      await page.keyboard.press("Escape");
      await expect(page.locator("#text-list")).toBeVisible();
    }
    return found;
  };
  const expectApart = (found: readonly Ring[]) => {
    const inOrder = found.toSorted((one, other) => one.y - other.y);
    for (const [i, one] of inOrder.slice(1).entries()) expect(one.y - inOrder[i]!.y).toBeGreaterThan((one.height + inOrder[i]!.height) / 2 - 1);
  };
  const line = page.locator("#nothing-new-note", { hasText: "Not enough room for all texts in this size" });
  await resize("Story 9:16");
  await openTexts();
  for (const words of all) {
    await addText(page, words);
    if (words !== "12 June") {
      await page.locator("#text-size").getByRole("slider").focus();
      for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    }
    await page.keyboard.press("Escape");
  }
  const first = await rings();
  expectApart(first);
  await resize("Banner 2:1");
  await expect(line).toBeHidden();
  const low = await rings();
  expectApart(low);
  const parts = low.map(({ width }, i) => width / first[i]!.width / (low[0]!.width / first[0]!.width));
  for (const part of parts) expect(part).toBeCloseTo(1, 1); // Together.
  await expect(page.locator("#keeping")).toContainText("Kept");
  await resize("Story 9:16");
  expect(await rings()).toEqual(first); // Their sizes too.

  // Also when the page is loaded in between.
  await resize("Banner 2:1");
  const keeping = page.locator("#keeping");
  await expect(keeping).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).not.toHaveText("", { timeout: 20_000 });
  expect(await rings()).toEqual(low);
  await resize("Story 9:16");
  expect(await rings()).toEqual(first);

  // More than fit even in the smallest letters.
  for (let i = 0; i < 9; i++) {
    await openTexts();
    await addText(page, `${i}: ${all[0]!.repeat(6)}`);
    await page.keyboard.press("Escape");
  }
  await resize("Banner 2:1");
  await expect(line).toBeVisible();
  await openTexts();
  if (await page.locator("#text-list").isHidden()) await page.locator("[data-text=done]").click(); // The last one is still picked.
  await expect(page.locator("#text-list button")).toHaveCount(12);
  await expect(page.locator("#text-list button").last()).toHaveText("12 June"); // The smallest is in front.
  await expect(line).toBeHidden({ timeout: 15_000 }); // It goes by itself.
});

test("a title makes the only photo lower and narrower, so the head stays whole, in one step", async ({ page }) => {
  test.slow(); // Finding faces takes seconds.
  await page.locator("#undo").click(); // The photos from before.
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "anna.jpg", width: 900, height: 1200, color: "#a0c0e0", face: [0.5, 0.48, 0.24] }]));
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  const preset = page.locator("#preset-strip").getByRole("radio", { name: "Birthday", exact: true });
  const wide = async () => parseFloat((await photoFrame(page))[1]!) / (await edge(page)).width;
  await inPhotoSize(page);
  await expect(async () => {
    await page.locator("#preset-strip").getByRole("radio", { name: "Gallery", exact: true }).click();
    await preset.click();
    expect(await wide()).toBeLessThan(0.8);
  }).toPass();
  const before = await wide();
  await startTitle(page);
  await page.keyboard.type("Anna is 60");
  await page.keyboard.press("Escape");
  await expect(preset).toBeChecked();
  const withTitle = await wide();
  expect(withTitle).toBeLessThan(before - 0.05);
  await page.locator("#undo").click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Preset");
  expect(await wide()).toBe(before);
  await page.locator("#redo").click();
  await page.locator("#text-list button").first().click();
  await page.getByRole("button", { name: "Remove", exact: true }).first().click();
  expect(await wide()).toBe(before);
});
