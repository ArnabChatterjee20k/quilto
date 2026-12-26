import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos, taken } from "./generated-photos.ts";

const offer = (page: Page) => page.locator("#offered-title");
const preset = (page: Page, name: string) => page.locator("#preset-strip").getByRole("radio", { name, exact: true });
const collage = async (page: Page) => (await page.locator("#stage").boundingBox())!;

async function addPhotos(page: Page, years: readonly (number | undefined)[]): Promise<void> {
  const photos = await generatePhotos(page, years.map((_, i) => ({ name: `photo-${i}.jpg`, width: i % 2 ? 800 : 600, height: 600, color: ["#c55", "#5a5", "#55c", "#cc5"][i % 4]! })));
  await page.locator("#choose-photos").setInputFiles(photos.map((photo, i) => (years[i] ? taken(photo, `${years[i]}:06:05 12:00:00`) : photo)));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
}

/** The words of the texts in the collage. */
const texts = (page: Page) => page.locator("#text-section > summary");

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("a preset for an occasion offers a title, which comes with one tap and goes with one undo step", async ({ page }) => {
  await addPhotos(page, [2024, 2026, 2024, 2024]);
  await expect(offer(page)).toBeHidden();
  const before = await collage(page);

  // Trying presets adds nothing by itself.
  for (const [name, words] of [["Birthday", "Happy birthday"], ["Travel", "Travel"], ["Year in review", "2024"]] as const) {
    await preset(page, name).click();
    await expect(offer(page)).toHaveAccessibleName(`Add title: ${words}`);
    await expect(preset(page, name)).toBeInViewport({ ratio: 0.9 });
    expect(await collage(page)).toEqual(before);
    await expect(texts(page)).toContainText("None");
  }
  await preset(page, "Gallery").click();
  await expect(offer(page)).toBeHidden();

  await preset(page, "Year in review").click();
  await offer(page).click();
  await expect(offer(page)).toBeHidden();
  await expect(texts(page)).toContainText("2024");
  await expect(preset(page, "Year in review")).toBeChecked();
  await page.keyboard.press("Control+z");
  await expect(texts(page)).toContainText("None");
  await expect(preset(page, "Year in review")).toBeChecked();
  await expect(offer(page)).toBeVisible();

  // The person's own words stay, and nothing is offered on top of them.
  await offer(page).click();
  await preset(page, "Birthday").click();
  await expect(offer(page)).toBeHidden();
  await expect(texts(page)).toContainText("2024");
});

test("on the large dots of Birthday, the title is white with a shadow", async ({ page }) => {
  await addPhotos(page, [2024, 2024]);
  await preset(page, "Birthday").click();
  await offer(page).click();
  await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
  await expect(page.locator("#text-section").getByRole("radio", { name: "Shadow" })).toBeChecked();
  await page.keyboard.press("Control+z");
  await expect(texts(page)).toContainText("None");
});

test("a year is only offered when photos say when they were taken", async ({ page }) => {
  await addPhotos(page, [undefined, undefined]);
  await preset(page, "Year in review").click();
  await page.waitForTimeout(1500); // Reading the dates takes a moment.
  await expect(offer(page)).toBeHidden();
  await preset(page, "Travel").click();
  await expect(offer(page)).toHaveAccessibleName("Add title: Travel");
});

test("in Freeform, the title is a text at the top of the photos, and the same button is gone then", async ({ page }) => {
  await addPhotos(page, [2026, 2026, 2026, 2026]);
  await page.getByRole("radio", { name: "Freeform", exact: true }).click();
  await page.getByRole("checkbox", { name: "Keep layout" }).click(); // A preset would leave Freeform otherwise.
  await preset(page, "Birthday").click();
  await offer(page).click();
  await expect(texts(page)).toContainText("Happy birthday");
  await expect(offer(page)).toBeHidden();
  await page.keyboard.press("Control+z");
  await expect(texts(page)).toContainText("None");
});

for (const [width, height] of [[320, 568], [390, 844], [480, 320], [667, 375], [844, 390], [1280, 800]] as const)
  test(`at ${width}x${height}, the button has room beside the presets, and moves nothing`, async ({ page }) => {
    await addPhotos(page, [2026, 2026, 2026, 2026]);
    await page.setViewportSize({ width, height });
    await page.locator("#preset-strip").getByRole("radio", { name: "Birthday" }).scrollIntoViewIfNeeded();
    const before = await collage(page);
    await preset(page, "Birthday").click();
    await expect(offer(page)).toBeInViewport({ ratio: 1 });
    expect(await collage(page)).toEqual(before);
    expect(await offer(page).evaluate((element) => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight)).toBe(true);
    const [button, chosen, line] = await Promise.all([offer(page).boundingBox(), preset(page, "Birthday").boundingBox(), page.locator("#presets").boundingBox()]);
    expect(chosen!.x + chosen!.width).toBeLessThanOrEqual(button!.x - (height > 520 ? 19 : -1)); // Also not faded.
    expect(button!.x + button!.width).toBeLessThanOrEqual(line!.x + line!.width);
    // At least two presets are in sight before it.
    const left = height > 520 ? line!.x : await page.locator("#preset-group").evaluate((list) => list.getBoundingClientRect().right);
    const inSight = await page.locator("#preset-strip ui-segmented-control-item:not([hidden])").evaluateAll((items, [from, to]) => items.filter((item) => item.getBoundingClientRect().left >= from! - 1 && item.getBoundingClientRect().right <= to! + 1).length, [left, button!.x]);
    expect(inSight).toBeGreaterThanOrEqual(2);
    // The presets stay where they are when it goes.
    await page.mouse.click(button!.x + button!.width / 2, button!.y + button!.height / 2);
    await expect(offer(page)).toBeHidden();
    expect((await preset(page, "Birthday").boundingBox())!.x).toBeCloseTo(chosen!.x, 0);
  });
