import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { photoEffects, photoFilters } from "@quilto/engine";
import { generatePhotos } from "./generated-photos.ts";
import { openMore } from "./more-for-photo.ts";
import { resizeWindow } from "./window-size.ts";
import { kept } from "./kept.ts";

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

test("a closed Fine-tune says which sliders were moved, but not again what a look sets", async ({ page }) => {
  const adjust = page.locator("#photo-adjustments > summary");
  await adjust.press("Enter");
  await expect(slider(page, "Fade")).toBeHidden();
  await choose(page, "Warm");
  await expect(page.locator("#photo-colors-summary")).toHaveText("Warm");
  await expect(adjust).toHaveText("Fine-tune");
  await look(page, "Original").click();
  await adjust.press("Enter");
  for (const [name, said] of [["Fade", "Fade 1"], ["Contrast", "Contrast 1, Fade 1"], ["Warmth", "3 changed"]] as const) {
    await slider(page, name).press("ArrowRight");
    await expect(adjust.locator("span")).toHaveText(said);
  }
  await adjust.press("Enter");
  await expect(adjust.locator("span")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(adjust.locator("span")).toHaveText("Contrast 1, Fade 1");
  await expect(slider(page, "Fade")).toBeHidden();
});

test("the small pictures of the looks show the face, once it is found", async ({ page }) => {
  test.slow(); // Finding faces takes seconds.
  await page.getByRole("button", { name: "Undo" }).click();
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "mia.jpg", color: "#a0c0e0", width: 600, height: 1200, face: [0.5, 0.78, 0.2] }]));
  await expect(page.locator("#photo-count")).toHaveText("1 photo", { timeout: 15_000 });
  const redOfMouth = async () => {
    const picture = (await page.locator("#photo-looks canvas").first().screenshot()).toString("base64");
    return page.evaluate(async (base64) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i]! - data[i + 1]! > 60) count++;
      return count;
    }, picture);
  };
  await expect.poll(redOfMouth, { timeout: 30_000 }).toBeGreaterThan(3);
});

test("a look changes all photos and can be changed further, each in one undo step", async ({ page }) => {
  test.slow();
  const summary = page.locator("#photo-colors-summary");
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(summary).toHaveText("Original");
  await choose(page, "Black and white");
  await expect(summary).toHaveText("Black and white");
  await expect.poll(() => mostColor(page), { timeout: 15_000 }).toBeLessThan(6);
  await expect(slider(page, "Saturation")).toHaveValue("-100");

  await expect(slider(page, "Warmth")).toBeDisabled(); // It would change nothing.
  await expect(page.locator("#no-warmth")).toHaveText("Black and white photos have no warmth or tint to change.");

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
  await choose(page, "Vivid");
  await expect(page.locator("#preset-name")).toHaveText("Gallery"); // It is still that preset.
  await page.locator("#preset-strip").getByRole("radio", { name: "Snapshots" }).click();
  await expect(look(page, "Vivid")).toBeChecked();
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(look(page, "Vivid")).toBeChecked();
  await kept(page);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 }); // The page can stand still until all previews are drawn (#409).
  await open(page);
  await expect(look(page, "Vivid")).toBeChecked();
  await expect(slider(page, "Contrast")).toHaveValue("30");
});

test("one photo has its own colors, whatever the others get, until it is the same again", async ({ page }) => {
  test.slow();
  const undo = page.getByRole("button", { name: "Undo" });
  await pickFirst(page);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await expect(scope(page, "This photo")).toBeChecked();
  const same = page.getByRole("button", { name: "Same as the collage" });
  await expect(same).toBeDisabled();
  await choose(page, "Black and white");
  await expect.poll(() => colorsOf(page), { timeout: 15_000 }).toEqual(["grey", "green", "blue"]);
  await expect(page.locator("#photo-colors-summary")).toHaveText("Original"); // Of the collage.
  // The previews show it too.
  await expect.poll(() => page.locator("#preset-strip canvas").first().evaluate((preview: HTMLCanvasElement) => {
    const copy = new OffscreenCanvas(preview.width, preview.height).getContext("2d")!;
    copy.drawImage(preview, 0, 0);
    const { data } = copy.getImageData(0, 0, preview.width, preview.height);
    const has = { red: false, green: false };
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! - data[i + 1]! > 100 && data[i]! - data[i + 2]! > 100) has.red = true;
      if (data[i + 1]! - data[i]! > 60 && data[i + 1]! - data[i + 2]! > 60) has.green = true;
    }
    return has;
  }), { timeout: 15_000 }).toEqual({ red: false, green: true });

  // The others change without it.
  await scope(page, "All photos").click();
  await expect(look(page, "Original")).toBeChecked();
  await expect(page.locator("#own-colors-note")).toHaveText("One photo has its own colors and keeps them.");
  await choose(page, "Vivid");
  await page.locator("#preset-strip").getByRole("radio", { name: "Snapshots" }).click();
  await scope(page, "This photo").click();
  await expect(look(page, "Black and white")).toBeChecked();
  for (let i = 0; i < 2; i++) await undo.click();

  // A drag of a slider is one step.
  await slider(page, "Fade").focus();
  await page.keyboard.down("ArrowRight");
  for (let i = 0; i < 3; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await undo.click();
  await expect(look(page, "Black and white")).toBeChecked();

  await same.click();
  await expect(same).toBeDisabled();
  await expect(look(page, "Original")).toBeChecked();
  await expect.poll(() => colorsOf(page)).toEqual(["red", "green", "blue"]);
  await undo.click();
  await expect.poll(() => colorsOf(page)).toEqual(["grey", "green", "blue"]);

  // It is about the picked photo, and about all of them once none is picked.
  await page.locator("#collage").focus();
  await page.keyboard.press("ArrowRight");
  await expect(look(page, "Original")).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.locator("#colors-for")).toBeHidden();
  await choose(page, "Faded");
  await undo.click();
  await expect.poll(() => colorsOf(page)).toEqual(["grey", "green", "blue"]);
});

test("filters and effects go to the photo that is selected, without a press on Colors, and to all once none is", async ({ page }) => {
  test.slow();
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  await expect(page.locator("#colors-for")).toBeHidden();
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await expect(scope(page, "This photo")).toBeChecked();
  await choose(page, "Black and white");
  await expect.poll(async () => (await colorsOf(page)).filter((color) => color === "grey").length, { timeout: 15_000 }).toBe(1);
  // All photos counts for as long as this one is selected.
  await scope(page, "All photos").click();
  await choose(page, "Vivid");
  await expect(scope(page, "All photos")).toBeChecked();
  await page.locator("#collage").focus();
  await page.keyboard.press("ArrowRight");
  await expect(scope(page, "This photo")).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.locator("#colors-for")).toBeHidden();
  await choose(page, "Black and white");
  await expect.poll(() => colorsOf(page), { timeout: 15_000 }).toEqual(["grey"]); // The same colors side by side count once.
});

test("a photo's own colors go along when it is swapped, are there in the next visit, and go with the photo", async ({ page }) => {
  test.slow();
  await pickFirst(page);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await choose(page, "Black and white");
  await page.locator("[data-photo=swap]").click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect.poll(() => colorsOf(page), { timeout: 15_000 }).toEqual(["blue", "green", "grey"]);
  await kept(page);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 15_000 });
  await expect.poll(() => colorsOf(page), { timeout: 15_000 }).toEqual(["blue", "green", "grey"]);
  await open(page);
  await expect(page.locator("#own-colors-note")).toBeVisible();
  await pickFirst(page);
  await page.keyboard.press("ArrowRight");
  await page.locator("[data-photo=remove]").click();
  await expect(page.locator("#own-colors-note")).toBeHidden();
});

test("a photo keeps its own colors when it is made large, when another one is, and in the next visit", async ({ page }) => {
  test.slow();
  const seen = async () => (await colorsOf(page)).sort();
  const pickedPart = async () => {
    const ring = await page.locator("#picked-ring").boundingBox();
    const canvas = await page.locator("#collage-edge").evaluate(({ style }) => parseFloat(style.width) * parseFloat(style.height));
    return ring ? (ring.width * ring.height) / canvas : 0;
  };
  await pickFirst(page);
  await page.keyboard.press("ArrowRight");
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await choose(page, "Black and white");
  await expect.poll(seen, { timeout: 15_000 }).toEqual(["green", "grey", "red"]);
  await page.getByRole("button", { name: "Make large" }).click();
  await expect.poll(pickedPart).toBeGreaterThan(0.4);
  await expect(look(page, "Black and white")).toBeChecked();
  await expect(page.locator("#photo-note")).toBeHidden({ timeout: 15_000 }); // It covers colors, for five seconds.
  await expect.poll(seen).toEqual(["green", "grey", "red"]);
  await page.locator("#collage").focus();
  await page.keyboard.press("ArrowRight");
  await expect(look(page, "Original")).toBeChecked();
  await page.getByRole("button", { name: "Make large" }).click();
  await expect.poll(pickedPart).toBeGreaterThan(0.4);
  await expect(look(page, "Original")).toBeChecked();
  await kept(page);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 15_000 });
  await expect.poll(seen, { timeout: 15_000 }).toEqual(["green", "grey", "red"]);
});

test("on a small phone, the colors of one photo open under the collage", async ({ page }) => {
  await resizeWindow(page, { width: 320, height: 640 });
  await page.locator("#panel-choice").getByRole("radio", { name: "Presets" }).click();
  await pickFirst(page);
  await openMore(page);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await expect(scope(page, "This photo")).toBeInViewport({ ratio: 1 });
  await expect(look(page, "Bright")).toBeInViewport({ ratio: 1 });
  const [photo, toolbar] = await Promise.all(["#picked-ring", "#photo-toolbar"].map(async (id) => (await page.locator(id).boundingBox())!));
  expect(photo!.y).toBeGreaterThan(50);
  expect(photo!.y + photo!.height).toBeLessThan(toolbar!.y); // It stays in sight while its colors change.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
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

test("a look that is undone before the page is drawn again isn't marked", async ({ page }) => {
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("#photo-looks ui-segmented-control-item[value=black-and-white]")!.click();
    document.querySelector<HTMLElement>("#undo")!.click();
  });
  await expect(look(page, "Original")).toBeChecked();
  await choose(page, "Black and white"); // It isn't taken for the chosen one.
  await expect(page.locator("#photo-colors-summary")).toHaveText("Black and white");
});

test("moving the collage leaves the settings alone, because each write to the page would cost every frame time", async ({ page }) => {
  await choose(page, "Black and white");
  await expect(page.locator("#no-warmth")).toBeVisible();
  await expect(slider(page, "Saturation")).toHaveValue("-100");
  const settled = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await settled();
  await page.evaluate(() => {
    const counted = window as unknown as { changes: string[] };
    counted.changes = [];
    new MutationObserver((changes) => counted.changes.push(...changes.map(({ target, attributeName }) => `${target.nodeName} ${attributeName}`)))
      .observe(document.querySelector("#photo-colors-section")!, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  const zoom = await page.locator("#zoom-level").textContent();
  await page.keyboard.down("Control");
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  for (let i = 0; i < 10; i++) await page.mouse.wheel(20, 20);
  await expect(page.locator("#zoom-level")).not.toHaveText(zoom!); // It really moved.
  await settled();
  expect(await page.evaluate(() => (window as unknown as { changes: string[] }).changes)).toEqual([]);
});

test("every filter is shown on the person's own photo, in groups", async ({ page }) => {
  test.slow();
  const seen = new Map<string, string>();
  for (const group of await page.locator("#filter-groups").getByRole("radio").all()) {
    await group.click();
    const names = await page.locator("#photo-looks").getByRole("radio").allTextContents();
    expect(names[0]).toBe("Original");
    expect(names.length).toBeGreaterThan(3);
    const middles = () => page.locator("#photo-looks canvas:visible").evaluateAll((canvases) =>
      (canvases as HTMLCanvasElement[]).map((canvas) => [...canvas.getContext("2d")!.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data]));
    // They are drawn just after the section opens. The first photo is red.
    await expect.poll(async () => { const [red, green, blue] = (await middles())[0]!; return red! - Math.max(green!, blue!); }).toBeGreaterThan(100);
    (await middles()).forEach((color, i) => seen.set(names[i]!, `${color}`));
  }
  expect([...seen.keys()].sort()).toEqual(["Original", ...photoFilters.map(({ name }) => name)].sort());
  expect(new Set(seen.values()).size).toBe(seen.size);
  await expect(page.locator("#photo-colors-summary")).toHaveText("Original"); // Looking changes nothing.
});

test("the group follows the filter, also after Undo, and the arrow keys stay in it", async ({ page }) => {
  await choose(page, "Honey");
  await page.keyboard.press("ArrowRight");
  await expect(look(page, "Late sun")).toBeChecked();
  await choose(page, "Jungle");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(look(page, "Late sun")).toBeChecked();
  await group(page, "Film").click();
  await expect(look(page, "Album")).toBeVisible();
  await expect(look(page, "Late sun")).toBeHidden();
  await expect(page.locator("#photo-colors-summary")).toHaveText("Late sun");
});

test("Strength goes from the photo as it is to the whole filter, in one undo step, and is there in the next visit", async ({ page }) => {
  test.slow();
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(slider(page, "Strength")).toBeHidden();
  await choose(page, "Ink");
  await expect.poll(() => mostColor(page), { timeout: 15_000 }).toBeLessThan(6);
  await expect(slider(page, "Warmth")).toBeDisabled();
  await slider(page, "Strength").focus();
  await page.keyboard.down("Home");
  await page.keyboard.up("Home");
  await expect.poll(() => mostColor(page)).toBeGreaterThan(100);
  await expect(slider(page, "Warmth")).toBeEnabled(); // There is color again.
  await expect(look(page, "Ink")).toBeChecked();
  await undo.click();
  await expect(slider(page, "Strength")).toHaveValue("100");
  await expect.poll(() => mostColor(page)).toBeLessThan(6);

  await slider(page, "Strength").focus();
  await page.keyboard.down("ArrowLeft");
  for (let i = 0; i < 4; i++) await page.keyboard.down("ArrowLeft");
  await page.keyboard.up("ArrowLeft");
  await slider(page, "Highlights").press("ArrowLeft");
  for (const name of ["Vignette", "Grain"]) await slider(page, name).press("ArrowRight");
  await expect(page.locator("#photo-colors-summary")).toHaveText("Your own");
  await kept(page);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 15_000 });
  await open(page);
  await expect(slider(page, "Strength")).toHaveValue("95");
  await expect(slider(page, "Highlights")).toHaveValue("-1");
  for (const name of ["Vignette", "Grain"]) await expect(slider(page, name)).toHaveValue(String(photoFilters.find(({ id }) => id === "ink")!.adjustments[name === "Vignette" ? "vignette" : "grain"] + 1));
  // Another filter starts with all of it.
  await choose(page, "Vivid");
  await expect(slider(page, "Strength")).toHaveValue("100");
});

test("a slider always changes something, also when the filter was turned down to nothing", async ({ page }) => {
  test.slow();
  await choose(page, "Ink");
  await expect.poll(() => mostColor(page), { timeout: 15_000 }).toBeLessThan(6);
  await slider(page, "Strength").press("Home");
  await expect.poll(() => mostColor(page)).toBeGreaterThan(100);
  await slider(page, "Fade").press("End");
  await expect(slider(page, "Strength")).toHaveValue("100");
  await expect(slider(page, "Fade")).toHaveValue("100");
  await expect(slider(page, "Contrast")).toHaveValue("0"); // Ink itself doesn't come back.
  expect(await mostColor(page)).toBeGreaterThan(50);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(slider(page, "Strength")).toHaveValue("0");
});

for (const size of [{ width: 320, height: 640 }, { width: 667, height: 375 }, { width: 1280, height: 800 }])
  test(`at ${size.width}x${size.height}, every filter's name has room in its tile, and the marked one and Strength are in sight`, async ({ page }) => {
    test.slow();
    await resizeWindow(page, size);
    if (size.width < 500) await page.locator("#panel-choice").getByRole("radio", { name: "Filters" }).click();
    else {
      const summary = page.locator("aside > details > summary", { hasText: "Filters and effects" });
      await summary.click();
      await summary.click(); // Opening it moves it to the top.
    }
    for (const { name } of photoFilters.filter(({ group }) => group === "black and white" || group === "film")) {
      await choose(page, name);
      const tile = look(page, name);
      await expect(tile).toBeInViewport({ ratio: 0.99 });
      await expect(page.locator("#filter-strength ui-slider-track")).toBeInViewport({ ratio: 0.99 });
      const room = await tile.evaluate((item) => {
        const words = document.createRange();
        words.selectNodeContents(item.lastChild!);
        const [text, box] = [words.getBoundingClientRect(), item.getBoundingClientRect()];
        return Math.min(text.left - box.left, box.right - text.right);
      });
      expect(room, name).toBeGreaterThanOrEqual(4);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
  });

test("a section is in its place as soon as it is open, so a quick press on a filter hits it", async ({ page }) => {
  await resizeWindow(page, { width: 1280, height: 800 });
  const summary = page.locator("aside > details > summary", { hasText: "Filters and effects" });
  await summary.click();
  await expect(look(page, "Bright")).toBeHidden();
  // On a busy page the browser tells that a section has opened only after the next press has begun.
  await page.evaluate(() => addEventListener("toggle", (event) => {
    if (!event.isTrusted) return;
    event.stopImmediatePropagation();
    document.querySelector("#photo-looks")!.addEventListener("pointerdown", () => event.target!.dispatchEvent(new Event("toggle")), { once: true });
  }, { capture: true }));
  await summary.click();
  await look(page, "Bright").click();
  await expect(page.locator("#photo-colors-summary")).toHaveText("Bright");
  await expect(page.locator("#filter-strength ui-slider-track")).toBeInViewport({ ratio: 0.99 });
});

test("each section is full and in its place in the turn in which it opens, and stays there", async ({ page }) => {
  for (const size of [{ width: 1280, height: 800 }, { width: 1024, height: 600 }]) {
    await resizeWindow(page, size);
    const moved = await page.evaluate(async () => {
      const panel = document.querySelector("aside")!;
      const later: string[] = [];
      const opened = new Map<string, number>();
      for (const section of panel.querySelectorAll<HTMLDetailsElement>(":scope > details")) {
        const title = section.querySelector("summary > :first-child, summary")!.textContent.trim();
        const place = () => `${title}: ${Math.round(section.getBoundingClientRect().top)}, ${Math.round(section.getBoundingClientRect().height)} high`;
        section.open = false;
        await new Promise((resolve) => setTimeout(resolve, 100));
        section.open = true;
        for (let i = 0; i < 3; i++) await Promise.resolve();
        const now = place();
        opened.set(title, section.offsetHeight);
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (place() !== now) later.push(`${now} -> ${place()}`);
        // Opening what is open already moves nothing.
        panel.scrollTop += 40;
        const scrolled = panel.scrollTop;
        section.open = true;
        await new Promise((resolve) => setTimeout(resolve, 50));
        if (panel.scrollTop !== scrolled) later.push(`${title} was opened again`);
      }
      return { later, count: opened.size };
    });
    expect(moved.later).toEqual([]);
    expect(moved.count).toBeGreaterThan(7);
  }
});

test("the tiles are as sharp as the screen", async ({ page }) => {
  await expect.poll(() => look(page, "Bright").locator("canvas").evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBeGreaterThanOrEqual(200);
});

test("the tiles read a large photo no larger than they need, and one photo at a time", async ({ page }) => {
  test.slow();
  const reads = await page.evaluateHandle(() => {
    const seen = { sizes: [] as number[], atOnce: 0, most: 0 };
    const decode = ImageDecoder.prototype.decode, create = window.createImageBitmap;
    window.createImageBitmap = (async (source: ImageBitmapSource, ...rest: []) => {
      seen.most = Math.max(seen.most, ++seen.atOnce);
      const bitmap = await create(source, ...rest).finally(() => seen.atOnce--);
      if (source instanceof File) seen.sizes.push(bitmap.width);
      return bitmap;
    }) as typeof createImageBitmap;
    ImageDecoder.prototype.decode = async function (...args) {
      seen.most = Math.max(seen.most, ++seen.atOnce);
      const result = await decode.apply(this, args).finally(() => seen.atOnce--);
      seen.sizes.push(result.image.displayWidth);
      return result;
    };
    return seen;
  });
  await pickFirst(page);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await page.locator("#collage").focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight");
  await expect(page.locator("#status")).toHaveText(/^Photo 3 of 3/);
  await expect.poll(() => reads.evaluate((seen) => seen.sizes.length)).toBeGreaterThan(0);
  await expect.poll(() => reads.evaluate((seen) => seen.atOnce)).toBe(0);
  expect(await reads.evaluate((seen) => Math.max(...seen.sizes))).toBe(300); // Of 1200.
  expect(await reads.evaluate((seen) => seen.most)).toBe(1);
});

test("holding a button shows the photos as they were, for as long as it is held", async ({ page }) => {
  test.slow();
  const button = page.getByRole("button", { name: "Hold to see the original" });
  await expect(button).toBeHidden();
  await choose(page, "Ink");
  await expect.poll(() => mostColor(page), { timeout: 15_000 }).toBeLessThan(6);
  await button.hover();
  await page.mouse.down();
  await expect.poll(() => mostColor(page)).toBeGreaterThan(100);
  await expect(look(page, "Ink")).toBeChecked(); // Nothing is changed.
  await page.mouse.move(5, 5);
  await page.mouse.up(); // Let go somewhere else.
  await expect.poll(() => mostColor(page)).toBeLessThan(6);
  await button.focus();
  await page.keyboard.down("Space");
  await expect.poll(() => mostColor(page)).toBeGreaterThan(100);
  await page.keyboard.up("Space");
  await expect.poll(() => mostColor(page)).toBeLessThan(6);
  // One photo alone, though the others stay changed.
  await pickFirst(page);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await button.hover();
  await page.mouse.down();
  await expect.poll(() => colorsOf(page)).toContain("red");
  expect(await colorsOf(page)).not.toContain("green");
  await page.mouse.up();
  await expect.poll(() => colorsOf(page)).not.toContain("red");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(look(page, "Original")).toBeChecked(); // It was one step, from choosing the filter.
  await expect(button).toBeHidden();
});

test("opening the section gets the graphics ready for the first change of the colors", async ({ page }) => {
  test.slow();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await open(page); // Closed, and the page starts anew.
  await page.addInitScript(() => {
    const { linkProgram } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.linkProgram = function (program) {
      const { dataset } = document.body;
      const drawsPhotos = this.getAttachedShaders(program)!.some((shader) => this.getShaderSource(shader)!.includes("hexagonReach")); // Backgrounds can be prepared at any time.
      const kind = this.getAttachedShaders(program)!.some((shader) => this.getShaderSource(shader)!.includes("#define SHAPED")) ? "programsInShape" : "programs";
      if (drawsPhotos && (this.canvas as HTMLElement).id === "collage") dataset[kind] = `${Number(dataset[kind] ?? 0) + 1}`;
      linkProgram.call(this, program);
    };
  });
  await page.goto("/?stats");
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  const programs = () => page.evaluate(() => Number(document.body.dataset.programs));
  const before = await programs();
  await open(page);
  await expect.poll(programs).toBe(before + 2); // One for colors, which draws shadows and frames too, as the previews need it, and one for effects.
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
  // One photo's own colors are drawn with the same programs, also after all others are as they were.
  await pickFirst(page);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await choose(page, "Black and white");
  await scope(page, "All photos").click();
  await look(page, "Original").click();
  await expect.poll(() => colorsOf(page), { timeout: 15_000 }).toEqual(["grey", "green", "blue"]);
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  expect(await programs()).toBe(before + 2);
  // Those for a collage in a shape are apart. They come once nothing happens: one for any collage, one for colors and one for effects.
  await expect.poll(() => page.evaluate(() => document.body.dataset.programsInShape), { timeout: 30_000 }).toBe("3");
});

test("an effect lies over all photos, stays with every filter, and goes with None", async ({ page }) => {
  test.slow();
  const summary = page.locator("#photo-colors-summary"), undo = page.getByRole("button", { name: "Undo" });
  await expect(slider(page, "Effect strength")).toBeHidden();
  await effect(page, "Two colors").click();
  await expect(summary).toHaveText("Two colors");
  await expect(slider(page, "Effect strength")).toHaveValue("70");
  await expect.poll(() => colorsOf(page), { timeout: 15_000 }).not.toEqual(["red", "green", "blue"]);
  await choose(page, "Warm");
  await expect(summary).toHaveText("Warm, Two colors");
  await expect(effect(page, "Two colors")).toBeChecked();
  await slider(page, "Effect strength").press("ArrowRight");
  await expect(slider(page, "Effect strength")).toHaveValue("71");
  await undo.click();
  await expect(slider(page, "Effect strength")).toHaveValue("70");
  await effect(page, "None").click();
  await expect(summary).toHaveText("Warm");
  await look(page, "Original").click();
  await expect.poll(() => colorsOf(page), { timeout: 15_000 }).toEqual(["red", "green", "blue"]);
});

test("one photo can have its own effect, also after the page is opened again", async ({ page }) => {
  test.slow();
  await pickFirst(page);
  await page.keyboard.press("ArrowDown");
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await effect(page, "Two colors").click();
  const isOnlySecond = async () => {
    const colors = await colorsOf(page);
    return colors.includes("red") && colors.includes("blue") && !colors.includes("green");
  };
  await expect.poll(isOnlySecond, { timeout: 15_000 }).toBe(true);
  await expect(page.locator("#photo-colors-summary")).toHaveText("Original");
  for (let i = 0; i < 3; i++) await slider(page, "Effect strength").press("ArrowLeft");
  await expect(slider(page, "Effect strength")).toHaveValue("67");
  await kept(page);
  await page.reload();
  await expect.poll(isOnlySecond, { timeout: 30_000 }).toBe(true);
  await open(page);
  await expect(page.locator("#own-colors-note")).toContainText("One photo has its own colors");
  await expect(effect(page, "None")).toBeChecked();
  await pickFirst(page);
  await page.keyboard.press("ArrowDown");
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await expect(effect(page, "Two colors")).toBeChecked();
  await expect(slider(page, "Effect strength")).toHaveValue("67");
});

test("the light of an effect takes any color, one step back at a time, and is there again when the page is opened", async ({ page }) => {
  test.slow();
  const summary = page.locator("#photo-colors-summary"), undo = page.getByRole("button", { name: "Undo" }), row = page.locator("#effect-colors");
  const effectColor = (name: string) => row.getByRole("radio", { name, exact: true });
  await expect(row).toBeHidden();
  await effect(page, "Leaves").click();
  await expect(row).toBeHidden(); // Leaves keep their color.
  await effect(page, "Pink light").click();
  await expect(effectColor("Its own color")).toBeChecked();
  await expect(summary).toHaveText("Pink light");
  await effectColor("Blue").check({ force: true });
  await expect(summary).toHaveText("Blue light");
  await expect(effect(page, "Pink light")).toBeChecked();

  // Every step in the browser's window for colors shows, and all of them are one step back.
  const own = row.getByLabel("Your own color", { exact: true });
  await own.evaluate((input: HTMLInputElement) => {
    for (const value of ["#30c060", "#20c080", "#10d0a0"]) {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(summary).toHaveText("Light in your color");
  await expect(own).toHaveValue("#10d0a0");
  await undo.click();
  await expect(summary).toHaveText("Blue light");
  await expect(effectColor("Blue")).toBeChecked();
  await undo.click();
  await expect(summary).toHaveText("Pink light");
  await page.getByRole("button", { name: "Redo" }).click();

  // A filter leaves the color of the light alone, and another effect starts with its own.
  await choose(page, "Warm");
  await expect(summary).toHaveText("Warm, Blue light");
  await kept(page);
  await page.reload();
  await open(page);
  await expect(summary).toHaveText("Warm, Blue light", { timeout: 30_000 });
  await expect(effectColor("Blue")).toBeChecked();
  await effect(page, "Two colors").click();
  await expect(effectColor("Its own color")).toBeChecked();
  await expect(row.getByRole("radio")).toHaveCount(7);
  await expect(row.locator("[type=color]")).toHaveCount(2);
  await effectColor("Forest and mint").check({ force: true });
  await expect(summary).toHaveText("Warm, Two colors");
});

test("one photo has the light of its effect in its own color", async ({ page }) => {
  test.slow();
  await effect(page, "Two colors").click();
  await expect.poll(() => colorsOf(page), { timeout: 15_000 }).not.toEqual(["red", "green", "blue"]);
  await pickFirst(page);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await page.locator("#effect-colors").getByRole("radio", { name: "Forest and mint" }).check({ force: true });
  await expect(page.locator("#own-colors-note")).toContainText("One photo has its own colors");
  await scope(page, "All photos").click();
  await expect(page.locator("#effect-colors").getByRole("radio", { name: "Its own color" })).toBeChecked();
});

for (const width of [320, 390])
  test(`at ${width} px, the colors of an effect are in one row below its strength`, async ({ page }) => {
    await resizeWindow(page, { width, height: 844 });
    await page.locator("#panel-choice").getByRole("radio", { name: "Filters" }).click();
    await part(page, "Effects");
    for (const name of ["Pink light", "Two colors"]) {
      await effect(page, name).click();
      const swatches = page.locator("#effect-colors .swatches > label");
      // The row of this effect, and no longer the one before it.
      await expect(page.locator("#effect-colors .own-color")).toHaveCount(name === "Two colors" ? 2 : 1);
      await swatches.last().scrollIntoViewIfNeeded();
      await expect(swatches.last()).toBeInViewport({ ratio: 0.99 });
      const boxes = await swatches.evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect));
      expect(new Set(boxes.map(({ top }) => Math.round(top))).size).toBeLessThanOrEqual(width === 390 && name === "Pink light" ? 1 : 2);
      for (const box of boxes) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(32);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

for (const size of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 667, height: 375 }])
  test(`at ${size.width}x${size.height}, every effect can be reached and its strength is in sight`, async ({ page }) => {
    test.slow();
    await resizeWindow(page, size);
    if (size.width < 500) {
      await page.locator("#panel-choice").getByRole("radio", { name: "Filters" }).click();
      await page.locator("#photo-effects-part > summary").click(); // It was open for the larger window. On a phone people open it.
      await part(page, "Effects");
    }
    for (const { name } of photoEffects) {
      await effect(page, name).click();
      await expect(effect(page, name)).toBeInViewport({ ratio: 0.99 });
      await expect(page.locator("#effect-strength ui-slider-track")).toBeInViewport({ ratio: 0.99 });
      const room = await effect(page, name).evaluate((item) => {
        const words = document.createRange();
        words.selectNodeContents(item.lastChild!);
        const [text, box] = [words.getBoundingClientRect(), item.getBoundingClientRect()];
        return Math.min(text.left - box.left, box.right - text.right);
      });
      expect(room, name).toBeGreaterThanOrEqual(4);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
  });

test("on a phone, Filters has the filters, and effects and colors in lines that open, and Settings has the rest", async ({ page }) => {
  test.slow();
  await resizeWindow(page, { width: 390, height: 844 });
  const tab = (name: string) => page.locator("#panel-choice").getByRole("radio", { name });
  const collage = () => page.locator("#stage").boundingBox();
  const line = (name: string) => page.locator("#photo-colors-section .adjust > summary", { hasText: name });
  await tab("Settings").click();
  await expect(page.locator("aside > details > summary:visible")).toHaveText([/^Pages/, /^Carousel/, /^Size/, /^Adjust/, /^Layout/, /^Frames/, /^Light and shadow/, /^Background/]);
  const before = await collage();
  await tab("Filters").click();
  expect(await collage()).toEqual(before);
  await expect(look(page, "Bright")).toBeInViewport({ ratio: 1 });
  for (const name of ["Fine-tune", "Effects"]) // Open from the start of the test, which had more room.
    if (await line(name).evaluate((summary) => (summary.parentElement as HTMLDetailsElement).open)) await line(name).click();
  await look(page, "Original").scrollIntoViewIfNeeded();
  await expect(line("Effects")).toBeInViewport({ ratio: 1 });
  await expect(line("Fine-tune")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#see-original")).toBeHidden();
  await look(page, "Bright").click();
  await expect(page.getByRole("slider", { name: "Strength", exact: true })).toBeVisible();
  await expect(line("Effects"), "with a filter chosen").toBeInViewport({ ratio: 1 });

  // With the keyboard.
  await page.getByRole("checkbox", { name: "Match photos" }).focus();
  await page.keyboard.press("Tab");
  await expect(line("Effects")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#photo-effects").getByRole("radio")).toHaveText(["None", ...photoEffects.map(({ name }) => name)]);
  await effect(page, "Two colors").click();
  await expect(line("Effects")).toHaveText("EffectsTwo colors");
  await expect(page.locator("#see-original")).toBeVisible();
  await part(page, "Fine-tune");
  await expect(slider(page, "Brightness")).toBeVisible();

  // The other tabs open what they showed before, and so does this one.
  await tab("Text").click();
  await tab("Filters").click();
  await expect(effect(page, "Two colors")).toBeVisible();
  await pickFirst(page);
  await openMore(page);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await expect(look(page, "Bright")).toBeInViewport({ ratio: 1 });
  await tab("Settings").click();
  await expect(page.locator("aside > details[open] > summary")).toBeVisible();
});

test("on a phone, Move and resize after Colors leads to the settings of the photo, and no tab is empty when something else opens", async ({ page }) => {
  test.slow();
  await resizeWindow(page, { width: 390, height: 844 });
  const tab = (name: string) => page.locator("#panel-choice").getByRole("radio", { name, exact: true });
  await tab("Text").click();
  await page.locator("#add-title").click();
  await page.locator("#text-words").fill("Us");
  await expect(page.locator("#text-ring")).toBeVisible();
  const title = (await page.locator("#text-ring").boundingBox())!;
  await page.locator("#text-toolbar [data-text=done]").click();
  await tab("Filters").click();
  await page.mouse.click(title.x + title.width / 2, title.y + title.height / 2);
  await expect(tab("Text")).toBeChecked();
  await expect(page.locator("#text-words")).toBeInViewport();
  await page.locator("#text-toolbar [data-text=done]").click();

  await pickFirst(page);
  await openMore(page);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  await expect(tab("Filters")).toBeChecked();
  await openMore(page);
  await page.getByRole("button", { name: "Move and resize" }).click();
  await expect(tab("Settings")).toBeChecked();
  await expect(page.getByLabel("Photo width in percent")).toBeInViewport();
  await tab("Filters").click();
  await expect(look(page, "Bright")).toBeInViewport({ ratio: 1 });
});

test("on a phone, the first change with a slider doesn't move it", async ({ page }) => {
  await resizeWindow(page, { width: 390, height: 844 });
  await page.locator("#panel-choice").getByRole("radio", { name: "Filters" }).click();
  await part(page, "Fine-tune");
  const contrast = slider(page, "Contrast");
  await contrast.scrollIntoViewIfNeeded();
  await contrast.focus();
  const { y } = (await contrast.boundingBox())!;
  await contrast.press("ArrowRight");
  await expect(page.locator("#see-original")).toHaveJSProperty("hidden", false);
  expect((await contrast.boundingBox())!.y).toBeCloseTo(y, 0);
});

/** With the sliders. */
test("Match photos brings dark and light photos together, switched on and off or by its slider, each in one undo step, and is there in the next visit", async ({ page }) => {
  test.slow();
  await useGreys(page);
  const match = slider(page, "Match strength"), isOn = page.getByRole("checkbox", { name: "Match photos" }), undo = page.getByRole("button", { name: "Undo" });
  await expect(isOn).not.toBeChecked();
  await expect(match).toBeHidden();
  await expect(page.locator("#match-note")).toBeHidden();
  const before = await greysApart(page);
  expect(before).toBeGreaterThan(90);
  await isOn.click();
  await expect(match).toHaveValue("60");
  await expect(isOn).toBeChecked();
  await expect(page.locator("#match-note")).toHaveText("Brings light and colors of all photos closer together.");
  await undo.click();
  await expect(isOn).not.toBeChecked();
  await expect(match).toBeHidden();
  await page.locator("label", { hasText: "Match photos" }).click();
  await expect.poll(() => greysApart(page), { timeout: 15_000 }).toBeLessThan(before * 0.85);
  const usual = await greysApart(page);
  await match.press("End");
  await expect.poll(() => greysApart(page)).toBeLessThan(usual - 5);
  const button = page.getByRole("button", { name: "Hold to see the original" });
  await button.hover();
  await page.mouse.down();
  await expect.poll(() => greysApart(page)).toBeGreaterThan(before - 5);
  await page.mouse.up();
  await expect.poll(() => greysApart(page)).toBeLessThan(usual - 5);
  await undo.click();
  await expect(match).toHaveValue("60");
  await expect(page.locator("#keeping")).toHaveText(/Kept/);
  await page.reload();
  await open(page);
  await expect(match).toHaveValue("60");
  await expect.poll(() => greysApart(page), { timeout: 15_000 }).toBeLessThan(before * 0.85);
  // All the way down is off, but the slider stays while somebody has it.
  await match.press("Home");
  await expect(isOn).not.toBeChecked();
  await expect(match).toBeVisible();
  await match.press("ArrowRight");
  await expect(isOn).toBeChecked();
  await match.press("Home");
  await isOn.focus();
  await expect(match).toBeHidden();
  await expect.poll(() => greysApart(page)).toBeGreaterThan(before - 5);
  await isOn.click();
  await expect(match).toHaveValue("60");
  await isOn.click();
  await expect(match).toBeHidden();
});

test("the others come closer to the photo that is picked for it, until they match all again", async ({ page }) => {
  test.slow();
  await useGreys(page);
  await pickFirst(page);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  const [first] = await greys(page);
  await page.getByRole("button", { name: "Match to this photo" }).click();
  await expect(slider(page, "Match strength")).toHaveValue("60");
  await expect(page.locator("#match-note")).toHaveText("The other photos come closer to this one.");
  await expect.poll(async () => (await greys(page))[2], { timeout: 15_000 }).toBeLessThan(224); // From 228. It is nearly white, so it stays light.
  expect(Math.abs((await greys(page))[0]! - first!)).toBeLessThan(3);
  await scope(page, "All photos").click();
  await expect(page.locator("#match-note")).toHaveText("All photos come closer to one of them.");
  await page.getByRole("button", { name: "Match to all photos" }).click();
  await expect(page.getByRole("button", { name: /Match to/ })).toBeHidden();
  await expect.poll(async () => (await greys(page))[0]! - first!, { timeout: 15_000 }).toBeGreaterThan(3);
});

test("the saved picture has the photos matched as on screen", async ({ page }) => {
  test.slow();
  await useGreys(page);
  await page.getByRole("checkbox", { name: "Match photos" }).click();
  await slider(page, "Match strength").press("End");
  await expect.poll(() => greysApart(page), { timeout: 15_000 }).toBeLessThan(85);
  const shown = await greys(page);
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  const saved = await greysIn(page, (await readFile(await download.path())).toString("base64"));
  saved.forEach((grey, i) => expect(Math.abs(grey - shown[i]!)).toBeLessThan(3));
});

test("a picture saved right after switching on, or after a reload, waits until the photos match", async ({ page }) => {
  test.slow();
  // Measuring takes long here.
  await page.addInitScript(() => {
    const { postMessage } = Worker.prototype;
    Worker.prototype.postMessage = function (message: unknown, ...others: []) {
      const isMatching = typeof message === "object" && message !== null && "toMatch" in message;
      setTimeout(() => postMessage.call(this, message, ...others), isMatching ? 3000 : 0);
    };
  });
  await page.reload();
  await useGreys(page);
  const isOn = page.getByRole("checkbox", { name: "Match photos" });
  const savedApart = async (isNew: boolean) => {
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("radio", { name: "PNG" }).click();
    const download = page.waitForEvent("download", { timeout: 30_000 });
    await page.getByRole("button", { name: "Save image" }).click();
    if (isNew) await expect(page.locator("#saving")).toBeVisible(); // Also while it only waits.
    const found = await greysIn(page, (await readFile(await (await download).path())).toString("base64"));
    await page.locator("#dismiss-saving-result").click();
    return found.at(-1)! - found[0]!;
  };
  const before = await greysApart(page);
  await isOn.click();
  const first = await savedApart(true);
  expect(first).toBeLessThan(before * 0.85);
  expect(Math.abs((await savedApart(false)) - first)).toBeLessThan(2);
  await expect(page.locator("#keeping")).toHaveText(/Kept/);
  await page.reload();
  await expect(page.getByRole("button", { name: "Export" })).toBeEnabled({ timeout: 20_000 });
  expect(Math.abs((await savedApart(true)) - first)).toBeLessThan(2);
});

test("a picture is saved all the same when the photos can't be measured", async ({ page }) => {
  test.slow();
  await page.route(/face-worker/, (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", { predicate: (request) => /face-worker/.test(request.url()), timeout: 30_000 });
  await useGreys(page);
  await failed; // While looking for faces, before anything is to match.
  await page.getByRole("checkbox", { name: "Match photos" }).click();
  await page.getByRole("button", { name: "Export" }).click();
  await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), page.getByRole("button", { name: "Save image" }).click()]);
});

async function open(page: Page): Promise<void> {
  await page.locator("aside > details > summary", { hasText: "Filters and effects" }).click();
  await page.locator("#photo-adjustments").evaluate((details: HTMLDetailsElement) => (details.open = true));
}
const look = (page: Page, name: string) => page.locator("#photo-looks").getByRole("radio", { name, exact: true });
/** Opens a line of Filters. */
async function part(page: Page, name: "Effects" | "Fine-tune"): Promise<void> {
  const line = page.locator(name === "Effects" ? "#photo-effects-part" : "#photo-adjustments");
  if (!(await line.evaluate((details: HTMLDetailsElement) => details.open))) await line.locator("> summary").click();
}
const effect = (page: Page, name: string) => page.locator("#photo-effects").getByRole("radio", { name, exact: true });
const group = (page: Page, name: string) => page.locator("#filter-groups").getByRole("radio", { name, exact: true });
async function choose(page: Page, name: string): Promise<void> {
  await group(page, photoFilters.find((filter) => filter.name === name)!.group.replace(/^./, (first) => first.toUpperCase())).click();
  await look(page, name).click();
}
const slider = (page: Page, name: string) => page.locator("#photo-colors-section").getByRole("slider", { name });

const scope = (page: Page, name: string) => page.locator("#colors-for").getByRole("radio", { name });

async function pickFirst(page: Page): Promise<void> {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#photo-toolbar")).toBeVisible();
}

/** What the photos are in the collage as it is on screen, from left to right and top to bottom. */
async function colorsOf(page: Page): Promise<string[]> {
  const screen = (await page.locator("#collage").screenshot()).toString("base64");
  return page.evaluate(async (screen) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${screen}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const found = new Map<string, { x: number; y: number; count: number }>();
    for (let y = 0; y < bitmap.height; y += 4)
      for (let x = 0; x < bitmap.width; x += 4) {
        const [red, green, blue] = data.subarray((y * bitmap.width + x) * 4) as unknown as [number, number, number];
        const most = Math.max(red, green, blue), least = Math.min(red, green, blue);
        const name = most - least > 60 ? (most === red ? (green > 100 ? "" : "red") : most === green ? "green" : "blue") : most > 60 && most < 200 ? "grey" : "";
        if (!name) continue; // The page, the canvas and the mark around the picked photo.
        const sum = found.get(name) ?? { x: 0, y: 0, count: 0 };
        found.set(name, { x: sum.x + x, y: sum.y + y, count: sum.count + 1 });
      }
    const middles = [...found].filter(([, { count }]) => count > 600).map(([name, { x, y, count }]) => ({ name, x: x / count, y: y / count }));
    return middles.sort((one, other) => (Math.abs(one.y - other.y) > 60 ? one.y - other.y : one.x - other.x)).map(({ name }) => name);
  }, screen);
}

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

/** Another collage of a dark, a middle and a light photo, side by side. */
async function useGreys(page: Page): Promise<void> {
  await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "New collage" }).click()]);
  await expect(page.locator("#collage")).toBeHidden();
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#7a7a7a", "#a0a0a0", "#e4e4e4"].map((color, i) => ({ name: `grey ${i}.jpg`, width: 1200, height: 800, color }))));
  await expect(page.locator("#status")).toContainText("Added 3", { timeout: 15_000 });
  await expect(page.locator("#collage")).toBeVisible();
  await open(page);
}
const greys = async (page: Page) => greysIn(page, (await page.locator("#collage").screenshot()).toString("base64"));
const greysApart = async (page: Page) => (([dark, , light]) => light! - dark!)(await greys(page));

/** The color of each photo in a picture, from dark to light. Only in its middle, because controls lie over the edges. */
function greysIn(page: Page, picture: string): Promise<number[]> {
  return page.evaluate(async (picture) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
    const [width, height] = [bitmap.width >> 1, bitmap.height >> 1];
    const context = new OffscreenCanvas(width, height).getContext("2d")!;
    context.drawImage(bitmap, -bitmap.width / 4, -bitmap.height / 4);
    const { data } = context.getImageData(0, 0, width, height), counts = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 4) counts[data[i]!]!++;
    // Two steps next to each other are one color, whose pixels are rounded by turns.
    return [...counts.keys()].filter((grey) => grey < 253 && counts[grey]! > (width * height) / 50 && counts[grey]! >= counts[grey - 1]! && counts[grey]! > counts[grey + 1]!);
  }, picture);
}
