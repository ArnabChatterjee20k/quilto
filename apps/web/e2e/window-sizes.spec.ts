import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { resizeWindow } from "./window-size.ts";

const headings = (page: Page) => page.locator("aside > details > summary");

test.beforeEach(async ({ page }) => {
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
    await expect(headings(page)).toHaveText([/^Size|^Layout/, /./, /./, /^Frames/, /^Light/, /^Background/, /^Filters/, /^Text/, /^Stickers/]);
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

test("on a laptop, what belongs to a choice comes into sight with it, also with the keys", async ({ page }) => {
  await resizeWindow(page, { width: 1280, height: 800 });
  await headings(page).filter({ hasText: "Light and shadow" }).click();
  const shadows = page.locator("#light-kind [role=radio]:visible"), strength = page.locator("#light-strength ui-slider-track");
  await shadows.nth(1).click();
  for (let i = 1; i < await shadows.count(); i++) {
    if (i > 1) await page.keyboard.press("ArrowRight");
    await expect(shadows.nth(i)).toBeChecked();
    await expect(shadows.nth(i)).toBeInViewport({ ratio: 0.99 });
  }
  await expect(strength).toBeInViewport({ ratio: 0.99 });
  await headings(page).filter({ hasText: "Frames" }).click();
  await page.locator("#frame").getByRole("radio", { name: "Torn" }).click();
  await expect(page.locator("#to-border")).toBeInViewport({ ratio: 0.99 });
  await expect(headings(page).filter({ hasText: "Frames" })).toBeInViewport({ ratio: 1 });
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
