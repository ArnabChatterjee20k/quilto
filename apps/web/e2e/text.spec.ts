import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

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
  await page.getByRole("radio", { name: "Mosaic" }).click();
  await page.locator("summary", { hasText: "Size" }).click();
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

  await drag(page, start, { x: start.x - 150, y: start.y + 90 });
  const moved = await ring(page);
  expect(moved.x).toBeCloseTo(start.x - 150, 0);
  expect(moved.y).toBeCloseTo(start.y + 90, 0);
  // It jumps to the middle from a few pixels away.
  await drag(page, moved, { x: start.x + 4, y: start.y + 70 });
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
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#status")).toHaveText(/^Moved to 50% across, 5[12]% down$/);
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
  await slow.locator("#choose-photos").setInputFiles(await generatePhotos(slow, [{ name: "a.jpg", width: 640, height: 480, color: "#305080" }]));
  await expect(slow.locator("#collage")).toBeVisible();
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

test("a word that was fitted to the device's font is whole when the font comes after a reload", async ({ page }) => {
  test.slow();
  await page.route(/montserrat-cyrillic/, (route) => route.abort());
  await addText(page, "ПУТЕШЕСТВИЕ НА МОРЕ");
  await page.keyboard.press("Escape");
  const before = (await ring(page)).width / (await edge(page)).width;
  await page.waitForTimeout(600); // It is written half a second after a change.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.unroute(/montserrat-cyrillic/);
  await page.reload();
  await expect(page.locator("#text-summary")).toHaveText("ПУТЕШЕСТВИЕ НА МОРЕ");
  await expect.poll(() => page.evaluate(() => document.fonts.check("700 96px quilto-montserrat", "П"))).toBe(true);
  await page.locator("#text-section > summary").click();
  await page.locator("#text-list button").click();
  // Our letters are wider, so a frame that kept its width cuts the word.
  expect((await ring(page)).width / (await edge(page)).width).toBeGreaterThan(before * 1.02);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
});

test("many lines pasted into a new text are whole on the collage", async ({ page }) => {
  for (const [size, lineCount] of [["Photo 3:2", 10], ["Banner 2:1", 10], ["Banner 2:1", 25], ["Story 9:16", 30]] as const) {
    if (!(await page.getByRole("radio", { name: size }).isVisible())) await page.locator("summary", { hasText: "Size" }).click();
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
  await page.locator("#zoom button").first().evaluate((button: HTMLElement) => button.click());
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
  const { x, y } = await ring(page);
  await page.mouse.move(x, y);
  for (let i = 0; i < 20; i++) {
    await page.mouse.wheel(0, i % 2 ? 40 : -40);
    await nextFrame(page);
  }
  await page.keyboard.press("ArrowRight"); // A change to the texts.
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move text");
  for (let i = 0; i < 3; i++) await nextFrame(page);
  expect(asked).toBe(1);

  // Only what the person does about it, or a connection that is back, is worth another try.
  await page.getByRole("radio", { name: "Pacifico" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
  await page.getByRole("radio", { name: "Montserrat" }).click();
  await expect.poll(() => asked).toBe(2);
  await expect(page.getByRole("radio", { name: "Montserrat" })).toBeChecked();
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await expect.poll(() => asked).toBe(3);
});

test("fonts, sizes, colors and what is behind a text are one step each, and typing keeps them", async ({ page }) => {
  await addText(page, "Hello");
  await page.getByRole("radio", { name: "Pacifico" }).click();
  await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
  await page.getByRole("radio", { name: "Outline" }).click();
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
  await expect(page.getByRole("radio", { name: "Pacifico" })).toBeChecked();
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
    const y = collage.y + collage.height / 2 + side * (collage.height / 2 - start.height / 2 - 4);
    await drag(page, start, { x: start.x + 60, y });
    const placed = await ring(page);
    expect(placed.y).toBeCloseTo(y, 0); // It didn't grow, so it is where it was dropped.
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

    for (const font of ["Pacifico", "Caveat"]) {
      await page.getByRole("radio", { name: font }).click();
      await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Font");
      if (font === "Pacifico") await expectWhole(); // Its lines are higher.
      await page.locator("#undo").click();
    }
    // The same text takes more of a flatter canvas's height.
    await page.locator("summary", { hasText: "Size" }).click();
    await page.getByRole("radio", { name: "Banner 2:1" }).click();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Size");
    await expectWhole();
    // Also on the flattest that can be typed.
    await page.getByRole("textbox", { name: "Height", exact: true }).fill("750");
    await page.keyboard.press("Enter");
    await expect(page.locator("#size-summary")).toHaveText("3000 × 750 px");
    await expectWhole();
    for (let i = 0; i < 2; i++) await page.locator("#undo").click();
    expect(await ring(page)).toEqual(placed);
  });

test("a text goes when none of the first photos can be opened", async ({ page }) => {
  await page.getByRole("button", { name: "Start over" }).click();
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

test("starting over takes texts away with the photos, and undo brings both back", async ({ page }) => {
  await addText(page, "For Grandma");
  await page.locator("#start-over").click();
  await expect(page.locator("#texts")).toBeHidden();
  await expect(page.locator("#text-toolbar")).toBeHidden();
  await page.locator("#undo-removal").click();
  await expect(page.locator("#text-summary")).toHaveText("For Grandma");
  expect(await ink(page)).toBeTruthy();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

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
    await page.locator("#stop-typing").tap();
    await openKeyboard(page, 0);
    await expect(page.locator("header")).toBeVisible();
    await expect(page.locator("#text-toolbar")).toBeInViewport({ ratio: 1 });
    await page.locator("[data-text=done]").tap();
    await expect(page.locator("#text-summary")).toHaveText("Mia");
  });

  test("colors from the photos follow them while the presets are hidden", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Text").tap();
    await page.locator("#start-over").tap();
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "new.jpg", width: 640, height: 480, color: "#10c0c0" }]));
    await expect(page.locator("#photo-count")).toHaveText("1 photo");
    await page.locator("#add-text").tap();
    await expect(page.locator("#text-colors [aria-label*=photos]")).toHaveCount(1);
  });

  test("a finger moves the picked text, and elsewhere it moves the view", async ({ page }) => {
    await page.locator("#panel-choice").getByText("Text").tap();
    await page.locator("#add-text").tap();
    await page.keyboard.type("Mia");
    await page.locator("#stop-typing").evaluate((button: HTMLElement) => button.click());
    const start = await ring(page);
    await swipe(page, start, { x: start.x, y: start.y + 60 });
    expect((await ring(page)).y).toBeCloseTo(start.y + 60, 0);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move text");
    await page.locator("[data-text=done]").tap();
    const [collage, middle] = [await edge(page), { x: start.x, y: start.y + 60 }];
    await swipe(page, middle, { x: middle.x + 40, y: middle.y });
    await expect(page.locator("#text-ring")).toBeHidden(); // A finger that rests first would pick the text up instead.
    expect((await edge(page)).x).toBeCloseTo(collage.x + 40, 0);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move text");
    await page.touchscreen.tap(middle.x + 40, middle.y);
    await expect(page.locator("#text-ring")).toBeVisible();
    await expect(page.locator("#text-words")).not.toBeFocused();
    await page.touchscreen.tap(middle.x + 40, middle.y);
    await expect(page.locator("#text-words")).toBeFocused();
  });

  test("a text picked up by mistake goes back when a late move says that the finger didn't rest", async ({ page }) => {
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
    await expect(page.locator("#text-ring")).toBeHidden();
    expect((await edge(page)).x).toBeCloseTo(collage.x + 40, 0);
    await expect(page.locator("#undo")).toHaveAttribute("title", steps);
  });
});

test("an open text offers the colors of new photos as soon as they are found", async ({ page }) => {
  await addText(page, "Mia");
  await page.locator("#text-words").blur(); // Previews and their colors wait while someone types.
  const offered = () => page.locator("#text-colors [aria-label*=photos]").evaluateAll((colors) => colors.map((color) => color.outerHTML.match(/#[0-9a-f]{6}/i)?.[0]));
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false");
  const before = await offered();
  expect(before[0]).toBeTruthy();
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: { request?: { task?: string } }, ...rest: []) {
      // Until nothing else asks for a frame any more.
      if (message.request?.task === "find colors") setTimeout(() => (document.body.dataset.askedForColors = "", post.call(this, message, ...rest)), 3000);
      else post.call(this, message, ...rest);
    };
  });
  const colors = ["#10c0c0", "#e0c010", "#8020c0", "#20a040"];
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, colors.map((color, i) => ({ name: `new${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("body")).toHaveAttribute("data-asked-for-colors", { timeout: 15_000 });
  await expect.poll(offered).not.toEqual(before);
});

async function addText(page: Page, words: string): Promise<void> {
  if (!(await page.locator("#text-section").getAttribute("open").then((open) => open !== null))) await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await expect(page.locator("#text-words")).toBeFocused();
  await page.keyboard.type(words);
  await nextFrame(page);
}

/** The middle and size of the frame around the picked text, in the window. */
async function ring(page: Page) {
  await nextFrame(page);
  const { x, y } = (await page.locator("#stage").boundingBox())!;
  const frame = await page.locator("#text-ring").evaluate((element: HTMLElement) => {
    const [left, top, angle] = element.style.transform.match(/-?[\d.]+/g)!.map(Number) as [number, number, number];
    const [width, height] = [element.style.width, element.style.height].map(parseFloat) as [number, number];
    return { x: left + width / 2, y: top + height / 2, width, height, angle };
  });
  return { ...frame, x: frame.x + x, y: frame.y + y };
}

/** The whole collage in the window. */
async function edge(page: Page) {
  await nextFrame(page);
  const { x, y } = (await page.locator("#stage").boundingBox())!;
  const box = await page.locator("#collage-edge").evaluate((element: HTMLElement) => {
    const [left, top] = element.style.transform.match(/-?[\d.]+/g)!.map(Number) as [number, number];
    return { x: left, y: top, width: parseFloat(element.style.width), height: parseFloat(element.style.height) };
  });
  return { ...box, x: box.x + x, y: box.y + y };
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

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  const client = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
    client.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
  // All at once, because a finger that seems to rest before it moves picks up what is under it.
  const steps = [1, 2, 3, 4, 5].map((i) => ({ x: from.x + ((to.x - from.x) * i) / 5, y: from.y + ((to.y - from.y) * i) / 5 }));
  await Promise.all([send("touchStart", from), ...steps.map((at) => send("touchMove", at)), send("touchEnd")]);
}

/** Browsers for tests have no keyboard on the screen, so this only says that one covers the bottom. */
async function openKeyboard(page: Page, height: number): Promise<void> {
  await page.evaluate((height) => {
    Object.defineProperty(visualViewport!, "height", { value: innerHeight - height, configurable: true });
    visualViewport!.dispatchEvent(new Event("resize"));
  }, height);
  await nextFrame(page);
}

function nextFrame(page: Page): Promise<void> {
  return page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}
