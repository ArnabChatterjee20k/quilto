import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { openFrames } from "./frames.ts";
import { generatePhotos } from "./generated-photos.ts";
import { resizeWindow } from "./window-size.ts";

const headings = (page: Page) => page.locator("aside > details > summary");

test.beforeEach(async ({ page }) => {
  // A browser can hide something for the new window a moment before it tells the page. A field that is hidden loses the focus.
  await page.addInitScript(() => {
    const listen = MediaQueryList.prototype.addEventListener;
    MediaQueryList.prototype.addEventListener = function (this: MediaQueryList, type: string, act: any) {
      listen.call(this, type, (event) => setTimeout(() => act.call(this, event), 60));
    };
  });
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 6 }, (_, i) => ({ name: `${i}.jpg`, width: i % 2 ? 1200 : 800, height: i % 2 ? 800 : 1200, color: `hsl(${i * 40} 50% 50%)` }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 30_000 });
});

for (const [width, height] of [[683, 680], [800, 600], [960, 540], [640, 720], [879, 700], [880, 660], [1280, 800]] as const)
  test(`at ${width}x${height} the collage has at least half of the height`, async ({ page }) => {
    await resizeWindow(page, { width, height });
    const isBelow = width < 880, tabs = page.locator("#panel-choice");
    await expect(tabs).toBeVisible({ visible: isBelow });
    for (const name of isBelow ? ["Presets", "Filters", "Settings", "Text", "Stickers"] : [""]) {
      if (name) await tabs.getByRole("radio", { name }).click();
      expect((await page.locator("#stage").boundingBox())!.height, name).toBeGreaterThanOrEqual(height / 2);
    }
    await expect(headings(page)).toHaveText([/^Pages|^Layout/, /./, /./, /./, /./, /^Frames/, /^Light/, /^Background/, /^Filters/, /^Text/, /^Stickers/]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

test("on a laptop all sections are in sight, whichever is open, and the open one shows that it goes on", async ({ page }) => {
  test.slow();
  await resizeWindow(page, { width: 1280, height: 800 });
  const all = await headings(page).count();
  for (let i = all - 1; i >= 0; i--) {
    const heading = headings(page).nth(i), section = heading.locator("..");
    await heading.focus();
    await page.keyboard.press("Enter");
    await expect(section).toHaveAttribute("open");
    for (let j = 0; j < all; j++) await expect(headings(page).nth(j)).toBeInViewport({ ratio: 1 });
    await expect(section.locator("> .controls")).toBeInViewport();
    // Something is cut by its lower edge, unless all of it is there.
    await expect.poll(() => section.evaluate((section) => {
      if (section.scrollHeight <= section.clientHeight + 1) return true;
      const pinned = section.querySelector("#background-adjustments")?.getBoundingClientRect(), edge = Math.min(section.getBoundingClientRect().bottom, pinned?.top ?? Infinity);
      return [...section.querySelectorAll("[role=radio], button, label, p, h2, .row, input")].some((part) => {
        const { top, bottom } = part.getBoundingClientRect();
        return part.checkVisibility() && top < edge - 5 && bottom > edge + 5;
      });
    }), `section ${i}`).toBe(true);
  }
});

test("on a laptop, one choice after the other can be tried without the tiles moving, and what belongs to it is in sight", async ({ page }) => {
  test.slow();
  await resizeWindow(page, { width: 1280, height: 800 });
  const press = async (tile: Locator) => {
    const { x, y, width, height } = (await tile.boundingBox())!;
    await page.mouse.click(x + width / 2, y + height / 2);
    await expect(tile).toBeChecked();
    await page.waitForTimeout(400); // Time for what would scroll.
  };
  for (const [heading, choices, setting, group] of [["Light and shadow", "#light-kind", "#light-strength", ""], ["Frames", "#collage-frame-kind", "#collage-frame-width", "Whole collage"], ["Filters", "#photo-looks", "#filter-strength", ""], ["Filters", "#photo-effects", "#effect-strength", ""]] as const) {
    const section = headings(page).filter({ hasText: heading }).locator("..");
    if (!(await section.evaluate((details: HTMLDetailsElement) => details.open))) await section.locator("> summary").click();
    if (group) await page.getByRole("radio", { name: group }).click();
    const tiles = page.locator(`${choices} [role=radio]:visible`), line = page.locator(setting);
    // As far down as somebody is who looks through them.
    await section.evaluate((section, tiles) => (section.scrollTop += tiles!.getBoundingClientRect().top - section.getBoundingClientRect().top - 60), await page.locator(choices).elementHandle());
    // Those that can be pressed as the section is now, with room for the lines at the edge.
    const bottom = await section.evaluate((section) => section.getBoundingClientRect().bottom);
    const count = await tiles.evaluateAll((all, bottom) => all.filter((tile) => tile.getBoundingClientRect().bottom < bottom - 98).length, bottom);
    expect(count, choices).toBeGreaterThanOrEqual(3);
    const places = () => tiles.evaluateAll((all) => all.map((tile) => Math.round(tile.getBoundingClientRect().top)));
    const before = await places();
    for (let i = 1; i < Math.min(count, 6); i++) {
      await press(tiles.nth(i));
      expect(await places(), `${choices} ${i}`).toEqual(before);
      if (await line.isVisible()) await expect(line.locator("ui-slider-track")).toBeInViewport({ ratio: 0.99 });
    }
    await expect(line).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`${setting.slice(1)}.png`), clip: { x: 959, y: 60, width: 321, height: 740 } });
  }
});

test("on a laptop, the line at the edge doesn't cover what was chosen with the keys, and is in its own place further down", async ({ page }) => {
  await resizeWindow(page, { width: 1280, height: 800 });
  await headings(page).filter({ hasText: "Light and shadow" }).click();
  const shadows = page.locator("#light-kind [role=radio]:visible"), strength = page.locator("#light-strength");
  await shadows.nth(1).click();
  await expect(strength).toBeInViewport({ ratio: 0.99 });
  for (let i = 2; i < await shadows.count(); i++) {
    await page.keyboard.press("ArrowRight");
    await expect(shadows.nth(i)).toBeChecked();
    await expect.poll(async () => (await shadows.nth(i).boundingBox())!.y + (await shadows.nth(i).boundingBox())!.height - (await strength.boundingBox())!.y).toBeLessThanOrEqual(0);
  }
  await page.locator("#light-section").evaluate((section) => (section.scrollTop = section.scrollHeight));
  await expect.poll(() => page.evaluate(() => document.querySelector("#light-strength")!.getBoundingClientRect().bottom <= document.querySelector("#light-brightness")!.getBoundingClientRect().top)).toBe(true);
});

test("the wheel moves only the open section, also at its end", async ({ page }) => {
  await resizeWindow(page, { width: 1280, height: 800 });
  const heading = headings(page).filter({ hasText: "Size" }), section = heading.locator("..");
  await heading.click();
  const view = await page.locator("#stage").screenshot();
  await section.locator(".controls").hover();
  const scrolled = () => section.evaluate((section) => section.scrollHeight - section.clientHeight - section.scrollTop);
  await expect.poll(async () => (await page.mouse.wheel(0, 400), scrolled())).toBeLessThan(2);
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(300);
  expect(await page.locator("aside").evaluate((panel) => panel.scrollTop)).toBe(0);
  expect((await page.locator("#stage").screenshot()).equals(view)).toBe(true);
  await expect(heading).toBeInViewport({ ratio: 1 });
});

test("in a low window the name of the open section stays while the panel scrolls", async ({ page }) => {
  await resizeWindow(page, { width: 960, height: 540 });
  const heading = headings(page).filter({ hasText: "Size" });
  await heading.click();
  await page.locator("aside").evaluate((panel) => (panel.scrollTop += 300));
  await expect(heading).toBeInViewport({ ratio: 1 });
  await heading.click();
  await expect(heading.locator("..")).not.toHaveAttribute("open");
  await expect(heading).toBeInViewport({ ratio: 1 });
});

test("a window that gets narrow and wide again keeps what is open and what is being typed", async ({ page }) => {
  const wide = { width: 1280, height: 800 }, half = { width: 683, height: 680 }, tab = (name: string) => page.locator("#panel-choice").getByRole("radio", { name });
  await resizeWindow(page, wide);
  await headings(page).filter({ hasText: "Text" }).click();
  await page.locator("#add-text").click();
  const words = page.locator("#text-words");
  await words.fill("Our sum");
  for (const [size, typed] of [[half, "m"], [wide, "e"], [half, "r"]] as const) {
    await resizeWindow(page, size);
    await expect(words).toBeFocused();
    await expect(words).toBeInViewport();
    await page.keyboard.type(typed);
  }
  await expect(words).toHaveValue("Our summer");
  await expect(tab("Text")).toBeChecked();

  // Another section that is opened beside the collage is the one that shows below it.
  await resizeWindow(page, wide);
  await headings(page).filter({ hasText: "Frames" }).click();
  await resizeWindow(page, half);
  await expect(tab("Settings")).toBeChecked();
  await expect(page.locator("#frame")).toBeInViewport();
  await tab("Presets").click();
  await resizeWindow(page, wide);
  await expect(page.locator("#frame")).toBeInViewport();
});

for (const [name, open, field, first, more] of [
  ["letters of a shape", async (page: Page) => {
    await page.locator("#layout").getByRole("radio", { name: "Shape", exact: true }).click();
    await page.locator("#shape-form").getByRole("radio", { name: "Number or letters", exact: true }).click();
  }, "#shape-words", "AB", "C"],
  ["words on the frame", async (page: Page) => {
    await openFrames(page, "Whole collage");
    await page.locator("#collage-frame-kind").getByRole("radio", { name: "Mac window" }).click();
  }, "#collage-frame-words-part input >> nth=0", "Our sum", "m"],
  ["a side of the size", async (page: Page) => {
    await headings(page).filter({ hasText: "Size" }).click();
    await page.locator("#size").getByRole("radio", { name: "Your own" }).click();
  }, "#size-width input", "12", "3"],
  ["the padding", async (page: Page) => headings(page).filter({ hasText: "Adjust" }).click(), "[aria-label='Padding as a number']", "1", "2"],
] as const)
  test(`${name}: what is being typed goes on in another window size`, async ({ page }) => {
    const wide = { width: 1280, height: 800 }, half = { width: 683, height: 680 };
    await resizeWindow(page, wide);
    await open(page);
    const words = page.locator(field);
    await words.click();
    await words.selectText();
    await page.keyboard.type(first);
    await resizeWindow(page, half);
    await expect(words).toBeFocused();
    await page.keyboard.type(more);
    await expect(words).toHaveValue(first + more);
    await resizeWindow(page, wide);
    await expect(words).toBeFocused();
    await expect(words).toBeInViewport({ ratio: 0.99 });
  });

test("Move and resize brings width, height and angle into sight", async ({ page }) => {
  await resizeWindow(page, { width: 1280, height: 800 });
  await headings(page).filter({ hasText: "Size" }).click();
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  await page.mouse.click(x + width / 4, y + height / 4);
  await page.getByRole("button", { name: "Move and resize" }).click();
  for (const id of ["width", "height", "angle"]) await expect(page.locator(`#tile-${id} ui-slider-control`)).toBeInViewport({ ratio: 0.95 }); // All but a part of a pixel.
});

test("with the Tab key everything in Background can be seen, also with Fine-tune unfolded", async ({ page }) => {
  await resizeWindow(page, { width: 1280, height: 720 });
  const heading = headings(page).filter({ hasText: "Background" }), fineTune = page.locator("#background-adjustments");
  await heading.click();
  for (const isUnfolded of [false, true]) {
    if (isUnfolded) await fineTune.locator("summary").click();
    await heading.focus();
    for (const key of ["Tab", "Shift+Tab"]) {
      let stops = 0;
      while (stops < 40) {
        await page.keyboard.press(key);
        const stop = await page.evaluate(() => {
          const focused = document.activeElement!, bar = document.querySelector<HTMLElement>("#background-adjustments")!, section = bar.closest<HTMLElement>("aside > details")!;
          if (!section.contains(focused) || focused.parentElement === section) return undefined;
          const { top, bottom } = focused.getBoundingClientRect(), around = section.getBoundingClientRect(), isBar = bar.contains(focused) || getComputedStyle(bar).position === "static";
          return { name: focused.outerHTML.slice(0, 120), above: top - around.top - section.querySelector("summary")!.offsetHeight, below: (isBar ? around.bottom : bar.getBoundingClientRect().top) - bottom };
        });
        if (!stop) break;
        stops++;
        expect(stop.above, `${key} ${stop.name}`).toBeGreaterThanOrEqual(-1);
        expect(stop.below, `${key} ${stop.name}`).toBeGreaterThanOrEqual(-1);
      }
      expect(stops).toBeGreaterThan(4);
    }
  }
});

test("in browsers that would keep several sections open, one closes the others", async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(HTMLDetailsElement.prototype, "name"));
  await page.route("/", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('<details name="settings"', "<details") });
  });
  await page.reload();
  for (const name of ["Adjust", "Frames", "Background"]) {
    await headings(page).filter({ hasText: name }).click();
    await expect(page.locator("aside > details[open] > summary")).toHaveText([new RegExp(`^${name}`)]);
  }
  await headings(page).filter({ hasText: "Background" }).click();
  await expect(page.locator("aside > details[open]")).toHaveCount(0);
});

test("after a low window, all names are in sight again in a high one", async ({ page }) => {
  await resizeWindow(page, { width: 960, height: 540 });
  await headings(page).filter({ hasText: "Stickers" }).click();
  await expect.poll(() => page.locator("aside").evaluate((panel) => panel.scrollTop)).toBeGreaterThan(50);
  await resizeWindow(page, { width: 1280, height: 800 });
  for (let i = 0; i < 9; i++) await expect(headings(page).nth(i)).toBeInViewport({ ratio: 1 });
});

for (const [width, height] of [[640, 720], [960, 1000]] as const)
  test(`at ${width}x${height} the note about people has its question above its buttons, all in its box`, async ({ page }) => {
    await resizeWindow(page, { width, height });
    const { box, text, buttons, zoom } = await page.evaluate(() => {
      const place = (element: Element) => element.getBoundingClientRect().toJSON() as DOMRect, note = document.querySelector<HTMLElement>("#everybody-note")!;
      for (const other of document.querySelectorAll<HTMLElement>("#stage .message")) other.hidden = other !== note;
      note.querySelector("span")!.textContent = "8 photos don’t show everybody.";
      note.querySelector("#look-at-cut")!.textContent = "Look at them";
      return { box: place(note), text: place(note.querySelector("span")!), buttons: [...note.querySelectorAll("button")].map(place), zoom: place(document.querySelector("#zoom")!) };
    });
    for (const button of buttons) {
      expect(button.left).toBeGreaterThanOrEqual(box.left);
      expect(button.right).toBeLessThanOrEqual(box.right);
      expect(button.top).toBeGreaterThanOrEqual(text.bottom - 1);
      expect(button.top).toBeCloseTo(buttons[0]!.top, 0);
    }
    expect(text.height).toBeLessThan(30);
    expect(box.right).toBeLessThanOrEqual(zoom.left);
    await page.screenshot({ path: test.info().outputPath("note.png") });
  });
