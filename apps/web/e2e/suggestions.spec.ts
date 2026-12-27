import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos, taken } from "./generated-photos.ts";

const group = (page: Page, name: string) => page.locator("#preset-groups").getByRole("radio", { name, exact: true });
const shown = (page: Page) => page.locator("#preset-strip ui-segmented-control-item:not([hidden])");
const labels = (page: Page) => shown(page).evaluateAll((items) => items.map((item) => item.ariaLabel));

async function addPhotos(page: Page, count: number, from = 0): Promise<void> {
  const photos = await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `photo-${from + i}.jpg`, width: i % 2 ? 900 : 600, height: i % 2 ? 600 : 900, color: ["#c55", "#5a5", "#55c", "#cc5"][i % 4]! })));
  await page.locator("#choose-photos").setInputFiles(photos.map((photo, i) => taken(photo, `2026:05:${10 + (i % 5)} 12:00:00`)));
  await expect(page.locator("#photo-count")).toHaveText(`${from + count} photos`, { timeout: 100_000 });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("For you is the first group and suggests six presets with a reason, and one is a single undo step", async ({ page }) => {
  await addPhotos(page, 12);
  await expect(page.locator("#preset-groups").getByRole("radio").first()).toHaveText("For you");
  await expect(group(page, "All")).toBeChecked();
  const undo = page.getByRole("button", { name: "Undo" });
  const name = await page.locator("#preset-name").textContent();
  const title = await undo.getAttribute("title");
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(6, { timeout: 100_000 });
  const six = await labels(page);
  expect(six.join("\n")).toContain("5 days in May");
  for (const label of six) expect(label).toMatch(/^.+, .+$/);
  expect(await page.locator("#preset-name").textContent()).toBe(name);
  expect(await undo.getAttribute("title")).toBe(title); // Nothing is applied by itself.

  // Keys go through them in the order in which they are seen.
  await shown(page).nth(1).click();
  await expect(page.locator("#preset-name")).toHaveText(six[1]!.split(", ")[0]!);
  await page.keyboard.press("ArrowRight");
  await expect(shown(page).nth(2)).toBeFocused();
  await undo.click();
  if ((await page.locator("#preset-name").textContent()) !== name) await undo.click(); // The arrow key chose one, too.
  await expect(page.locator("#preset-name")).toHaveText(name!);
  expect(await labels(page)).toEqual(six);

  await group(page, "All").click();
  await expect(shown(page).first()).toHaveAccessibleName("Gallery");
  await group(page, "For you").click();
  expect(await labels(page)).toEqual(six);
});

test("the six stay while the collage changes, and photos that come later get their own", async ({ page }) => {
  await addPhotos(page, 6);
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(6, { timeout: 100_000 });
  const six = await labels(page);
  await page.getByRole("button", { name: "Shuffle" }).click();
  await page.waitForTimeout(1500);
  expect(await labels(page)).toEqual(six);
  await addPhotos(page, 7, 6);
  await expect(shown(page)).toHaveCount(6, { timeout: 100_000 });
  expect((await labels(page)).join("\n")).toMatch(/13 photos|days in May/);
});

test("while the layout is kept, no reason speaks of the layout, and the six stay", async ({ page }) => {
  await addPhotos(page, 12);
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(6, { timeout: 100_000 });
  const six = await labels(page);
  const names = (all: (string | null)[]) => all.map((label) => label!.split(", ")[0]);
  const about = /large|Good for|Upright|shape/;
  expect(six.join("\n")).toMatch(about);
  const keepLayout = page.getByRole("checkbox", { name: "Keep layout" });
  await keepLayout.click();
  await expect.poll(async () => (await labels(page)).join("\n")).not.toMatch(about);
  expect(names(await labels(page))).toEqual(names(six));
  await keepLayout.click();
  await expect.poll(() => labels(page)).toEqual(six);
});

for (const [held, size] of [["upright", { width: 390, height: 844 }], ["sideways", { width: 844, height: 390 }]] as const) {
  test(`on a phone held ${held} the reasons are in sight, and the row is as high as for the other groups`, async ({ page }) => {
    await page.setViewportSize(size);
    await addPhotos(page, 12);
    const height = async () => (await page.locator("#preset-strip").boundingBox())!.height;
    await expect(shown(page).first()).toBeVisible();
    const before = await height();
    if (held === "upright") await group(page, "For you").click();
    else await page.locator("#preset-group").selectOption("For you");
    expect(await height()).toBe(before); // Also while it looks at the photos.
    await expect(page.locator("#preset-strip")).not.toHaveAttribute("data-looking", { timeout: 100_000 });
    await expect(shown(page).first().locator("small")).toBeInViewport({ ratio: 1 });
    expect(await height()).toBe(before);
  });
}
