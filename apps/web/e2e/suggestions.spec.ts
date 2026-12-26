import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos, taken } from "./generated-photos.ts";

const group = (page: Page, name: string) => page.locator("#preset-groups").getByRole("radio", { name, exact: true });
const shown = (page: Page) => page.locator("#preset-strip ui-segmented-control-item:not([hidden])");
const labels = (page: Page) => shown(page).evaluateAll((items) => items.map((item) => item.ariaLabel));

async function addPhotos(page: Page, count: number, from = 0): Promise<void> {
  const photos = await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `photo-${from + i}.jpg`, width: i % 2 ? 900 : 600, height: i % 2 ? 600 : 900, color: ["#c55", "#5a5", "#55c", "#cc5"][i % 4]! })));
  await page.locator("#choose-photos").setInputFiles(photos.map((photo, i) => taken(photo, `2026:05:${10 + (i % 5)} 12:00:00`)));
  await expect(page.locator("#photo-count")).toHaveText(`${from + count} photos`, { timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("For you is the first group and suggests twelve presets with a reason, and one is a single undo step", async ({ page }) => {
  await addPhotos(page, 12);
  await expect(page.locator("#preset-groups").getByRole("radio").first()).toHaveText("For you");
  await expect(group(page, "All")).toBeChecked();
  const undo = page.getByRole("button", { name: "Undo" });
  const name = await page.locator("#preset-name").textContent();
  const title = await undo.getAttribute("title");
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(12, { timeout: 20_000 });
  const twelve = await labels(page);
  expect(twelve.join("\n")).toContain("5 days in May");
  for (const label of twelve) expect(label).toMatch(/^.+, .+$/);
  expect(await page.locator("#preset-name").textContent()).toBe(name);
  expect(await undo.getAttribute("title")).toBe(title); // Nothing is applied by itself.

  // Keys go through them in the order in which they are seen.
  await shown(page).nth(1).click();
  await expect(page.locator("#preset-name")).toHaveText(twelve[1]!.split(", ")[0]!);
  await page.keyboard.press("ArrowRight");
  await expect(shown(page).nth(2)).toBeFocused();
  await undo.click();
  if ((await page.locator("#preset-name").textContent()) !== name) await undo.click(); // The arrow key chose one, too.
  await expect(page.locator("#preset-name")).toHaveText(name!);
  expect(await labels(page)).toEqual(twelve);

  await group(page, "All").click();
  await expect(shown(page).first()).toHaveAccessibleName("Gallery");
  await group(page, "For you").click();
  expect(await labels(page)).toEqual(twelve);
});

test("they stay while the collage changes, and photos that come later get their own", async ({ page }) => {
  await addPhotos(page, 6);
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(12, { timeout: 20_000 });
  const twelve = await labels(page);
  await page.getByRole("button", { name: "Shuffle" }).click();
  await page.waitForTimeout(1500);
  expect(await labels(page)).toEqual(twelve);
  await addPhotos(page, 7, 6);
  await expect(shown(page)).toHaveCount(12, { timeout: 30_000 });
  expect((await labels(page)).join("\n")).toMatch(/13 photos|days in May/);
});

test("while the layout is kept, no reason speaks of the layout, and they stay", async ({ page }) => {
  await addPhotos(page, 12);
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(12, { timeout: 20_000 });
  const twelve = await labels(page);
  const names = (all: (string | null)[]) => all.map((label) => label!.split(", ")[0]);
  const about = /large|Good for|Upright|shape/;
  expect(twelve.join("\n")).toMatch(about);
  const keepLayout = page.getByRole("checkbox", { name: "Keep layout" });
  await keepLayout.click();
  await expect.poll(async () => (await labels(page)).join("\n")).not.toMatch(about);
  expect(names(await labels(page))).toEqual(names(twelve));
  await keepLayout.click();
  await expect.poll(() => labels(page)).toEqual(twelve);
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
    await expect(page.locator("#preset-strip")).not.toHaveAttribute("data-looking", { timeout: 20_000 });
    await expect(shown(page).first().locator("small")).toBeInViewport({ ratio: 1 });
    expect(await height()).toBe(before);
  });
}

const names = async (page: Page) => (await labels(page)).map((label) => label!.split(", ")[0]!);
const ideas = (page: Page) => page.locator("#preset-strip .idea:not([hidden]):not(#more-ideas)");
const strip = (page: Page) => page.locator("#preset-strip");

test("More ideas puts six others in place of the last six and shows them, and says when it begins again", async ({ page }) => {
  test.slow();
  await addPhotos(page, 12);
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(12, { timeout: 20_000 });
  const first = await names(page);
  const seen = new Set(first);
  const more = page.getByRole("button", { name: "More ideas" });
  await expect(ideas(page)).toHaveText("A short video"); // It comes once the browser has said that it can make one.
  const width = await strip(page).evaluate((row) => row.scrollWidth);
  for (let round = 1; ; round++) {
    await more.focus();
    await page.keyboard.press("Enter");
    const now = await names(page);
    expect(now.slice(0, 6)).toEqual(first.slice(0, 6));
    expect(now).toHaveLength(12);
    await expect(shown(page).nth(6)).toBeInViewport({ ratio: 0.9 });
    expect(await strip(page).evaluate((row) => row.scrollWidth)).toBe(width);
    if (now[6] === first[6]) {
      expect(round).toBeGreaterThan(1);
      expect(now).toEqual(first);
      await expect(page.getByText("Those were all ideas. These are the first ones again.").first()).toBeAttached();
      break;
    }
    for (const name of now.slice(6)) {
      expect(seen.has(name), name).toBe(false);
      seen.add(name);
    }
    expect(round).toBeLessThan(6);
  }
});

test("three of the last six bring a filter, a light and a frame in one step, but nothing over the person's own", async ({ page }) => {
  test.slow();
  await addPhotos(page, 12);
  const [filter, light, frame] = [page.locator("#photo-colors-summary"), page.locator("#light-summary"), page.locator("#collage-frame-summary")];
  const all = () => page.evaluate(() => [...document.querySelectorAll("aside summary .summary, aside summary [id$=summary]")].map(({ id, textContent }) => `${id} ${textContent}`));
  const before = await all();
  const { undo, name } = { undo: page.locator("#undo"), name: page.locator("#preset-name") };
  const [title, start] = [await undo.getAttribute("title"), await name.textContent()];
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(12, { timeout: 20_000 });
  const finished = /filter|album|black and white|ink|shadow|[Ll]ight (from|through)|window|frame|border|line around|print/;
  const lines = await labels(page);
  const special = lines.flatMap((label, i) => (i >= 6 && finished.test(label!) ? [i] : []));
  expect(special, lines.join("\n")).toHaveLength(3);
  for (const i of special) {
    await shown(page).nth(i).click();
    await expect(name).toHaveText(lines[i]!.split(", ")[0]!);
    const changed = [await filter.textContent() !== "Original", await light.textContent() !== "None", await frame.textContent() !== "None"].filter(Boolean);
    expect(changed, lines[i]!).toHaveLength(1);
    await undo.click();
    await expect(name).toHaveText(start!);
    expect(await all()).toEqual(before);
    expect(await undo.getAttribute("title")).toBe(title);
  }
  // One after the other, only the last one's is there.
  for (const i of special) await shown(page).nth(i).click();
  expect([await filter.textContent() !== "Original", await light.textContent() !== "None", await frame.textContent() !== "None"].filter(Boolean)).toHaveLength(1);

  await page.getByRole("checkbox", { name: "Keep background" }).click();
  await expect.poll(async () => (await labels(page)).slice(6).filter((label) => finished.test(label!)).length).toBe(0);
});

test("photos from many months of one year get that year as a number, which is one step", async ({ page }) => {
  test.slow();
  const photos = await generatePhotos(page, Array.from({ length: 60 }, (_, i) => ({ name: `y${i}.jpg`, width: 300, height: i % 2 ? 200 : 300, color: ["#c55", "#5a5", "#55c"][i % 3]! })));
  await page.locator("#choose-photos").setInputFiles(photos.map((photo, i) => taken(photo, `2025:${String(1 + (i % 12)).padStart(2, "0")}:05 12:00:00`)));
  await expect(page.locator("#photo-count")).toHaveText("60 photos", { timeout: 30_000 });
  const name = await page.locator("#preset-name").textContent();
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(12, { timeout: 20_000 });
  await ideas(page).filter({ hasText: "As a number" }).click();
  await expect(page.locator("#preset-name")).toHaveText("Big number");
  await expect(page.locator("#shape-words")).toHaveValue("2025");
  await page.locator("#undo").click();
  await expect(page.locator("#preset-name")).toHaveText(name!);
});

test("a hundred photos can become one picture, and that idea is gone while they are one", async ({ page }) => {
  test.slow();
  const photos = await generatePhotos(page, Array.from({ length: 100 }, (_, i) => ({ name: `m${i}.jpg`, width: 90, height: 60, color: ["#c55", "#5a5", "#55c", "#cc5"][i % 4]! })));
  await page.locator("#choose-photos").setInputFiles(photos);
  await expect(page.locator("#photo-count")).toHaveText("100 photos", { timeout: 40_000 });
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(12, { timeout: 20_000 });
  const idea = ideas(page).filter({ hasText: "One picture made of all" });
  await idea.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#layout").getByRole("radio", { name: "Photomosaic" })).toBeChecked();
  await expect(idea).toBeHidden();
  await expect(page.locator("#more-ideas")).toBeFocused();
  await page.locator("#undo").click();
  await expect(idea).toBeVisible();
});

test("photos of a trip can become a short video, and that opens Export with it", async ({ page }) => {
  await addPhotos(page, 12);
  await group(page, "For you").click();
  await expect(shown(page)).toHaveCount(12, { timeout: 20_000 });
  const idea = ideas(page).filter({ hasText: "A short video" });
  await expect(idea).toBeVisible();
  await idea.click();
  await expect(page.getByRole("dialog").getByRole("radio", { name: /^Video/ })).toBeChecked();
});
