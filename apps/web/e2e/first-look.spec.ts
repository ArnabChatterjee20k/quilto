import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { photosWithFaces } from "./face-finder.ts";
import { generatePhotos } from "./generated-photos.ts";
import { inPhotoSize } from "./photo-size.ts";
import type { PhotoSpec } from "./generated-photos.ts";

const group = (page: Page, name: string) => page.locator("#preset-groups").getByRole("radio", { name, exact: true });
const strip = (page: Page) => page.locator("#preset-strip");
const shown = (page: Page) => page.locator("#preset-strip ui-segmented-control-item:not([hidden])");
const size = (page: Page) => page.locator("#show-size");
const upright: PhotoSpec = { name: "upright.jpg", width: 800, height: 1200, color: "#b98", face: [0.5, 0.3, 0.13] };
const wide: PhotoSpec = { name: "wide.jpg", width: 1200, height: 800, color: "#8b9" };

async function add(page: Page, specs: readonly PhotoSpec[], count = specs.length): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, specs));
  await expect(page.locator("#photo-count")).toHaveText(count === 1 ? "1 photo" : `${count} photos`, { timeout: 30_000 });
  await expect(page.locator("#import-progress")).toBeHidden({ timeout: 30_000 });
}
/** With the suggestions that come once somebody has looked at the photos. */
const suggested = (page: Page, count = 12) => expect(shown(page)).toHaveCount(count, { timeout: 30_000 });

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("a photo alone chooses the size once, which is no step, and photos that come later leave it", async ({ page }) => {
  await add(page, [upright]);
  await expect(size(page)).toHaveText("Photo 2:3");
  await expect(page.locator("#undo")).toHaveAttribute("title", /Add 1 photo/);
  await add(page, [wide], 2);
  await expect(size(page)).toHaveText("Photo 2:3");
  for (let i = 0; i < 2; i++) await page.locator("#undo").click();
  await expect(page.locator("#undo")).toBeDisabled();
  await add(page, [{ ...upright, name: "square.jpg", height: 800 }]);
  await expect(size(page)).toHaveText("Square");
  await page.locator("#undo").click();
  await add(page, [upright, wide], 2);
  await expect(size(page)).toHaveText("Photo 3:2");
});

test("a photo chooses the size also when a file that came with it can't be opened", async ({ page }) => {
  const [photo] = await generatePhotos(page, [upright]);
  const broken = { name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no photo") };
  for (const files of [[photo!, broken], [broken, photo!]]) {
    await page.locator("#choose-photos").setInputFiles(files);
    await expect(page.locator("#photo-count")).toHaveText("1 photo", { timeout: 30_000 });
    await expect(size(page)).toHaveText("Photo 2:3");
    await page.locator("#undo").click();
    await expect(page.locator("#photo-count")).toBeHidden({ timeout: 20_000 });
    await page.reload();
  }
});

test("a kept collage that gets many photos offers pages, also when For you was open the last time", async ({ page }) => {
  test.slow();
  await add(page, [upright, wide]);
  await group(page, "For you").click();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await add(page, Array.from({ length: 48 }, (_, i) => ({ name: `${i}.jpg`, width: 300, height: 200, color: `hsl(${i * 37} 50% 50%)` })), 50);
  await expect(page.locator("#pages-note")).toBeVisible();
});

test("a size that somebody chose stays, also after a reload", async ({ page }) => {
  await add(page, [upright]);
  await inPhotoSize(page);
  await expect(size(page)).toHaveText("Photo 3:2");
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("1 photo", { timeout: 15_000 });
  await expect(size(page)).toHaveText("Photo 3:2");
});

test("suggestions begin with the first and leave out what the collage has, and the next collage opens with them too", async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  await add(page, [upright]);
  await group(page, "For you").click();
  await suggested(page);
  await expect(strip(page)).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  expect(await strip(page).evaluate((strip) => strip.scrollLeft)).toBe(0);
  await expect(shown(page).first()).toBeInViewport({ ratio: 1 });
  const labels = await shown(page).evaluateAll((items) => items.map((item) => item.ariaLabel!));
  expect(labels.filter((label) => /^Gallery|row|column|grid|side by side/i.test(label))).toEqual([]);

  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.getByRole("button", { name: "New collage" }).click();
  await expect(page.locator("#photo-count")).toBeHidden({ timeout: 20_000 });
  await add(page, [wide]);
  await expect(group(page, "For you")).toBeChecked();
  await group(page, "All").click();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.getByRole("button", { name: "New collage" }).click();
  await expect(page.locator("#photo-count")).toBeHidden({ timeout: 20_000 });
  await add(page, [wide]);
  await page.waitForTimeout(500);
  await expect(group(page, "All")).toBeChecked();
});

test("a finished look is marked only while the collage has its light, filter or frame", async ({ page }) => {
  test.slow();
  await add(page, [upright, wide]);
  await group(page, "For you").click();
  await suggested(page);
  const look = shown(page).filter({ hasText: /Palm shadow|Light from a window|Shadow of a branch/ }).first();
  const name = (await look.locator("span").first().textContent())!;
  const preset = strip(page).getByRole("radio", { name, exact: true });
  await group(page, "All").click();
  if (!(await preset.isVisible())) await group(page, "On a surface").click(); // Some are only in their group.
  await preset.click();
  await expect(page.locator("#preset-name")).toHaveText(name);
  await group(page, "For you").click();
  const again = strip(page).getByRole("radio", { name: new RegExp(`^${name}, `) });
  await expect(again).toBeVisible();
  await expect(again).not.toBeChecked();
  await again.click();
  await expect(again).toBeChecked();
  await expect(page.locator("#undo")).toHaveAttribute("title", /Preset/);
  await page.locator("#undo").click();
  await expect(again).not.toBeChecked();
});

const portrait: PhotoSpec = { ...upright, name: "portrait.jpg", face: [0.5, 0.42, 0.3] };
const others = Array.from({ length: 110 }, (_, i): PhotoSpec => ({ name: `${i}.jpg`, width: 300, height: 200, color: `hsl(${i * 37} 50% ${30 + (i % 5) * 10}%)` }));
for (const hasFitting of [true, false]) test(hasFitting ? "one picture made of all takes a photo whose face the size leaves whole" : "without one, turning the collage is offered right below it", async ({ page }) => {
  test.setTimeout(240_000);
  await add(page, [portrait, ...(hasFitting ? [{ ...wide, name: "across.jpg", face: [0.5, 0.45, 0.14] as const }] : []), ...others]);
  await group(page, "For you").click();
  const idea = page.locator("#preset-strip button", { hasText: "One picture made of all" });
  await expect(idea).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => photosWithFaces(page), { timeout: 90_000 }).toBe(hasFitting ? 2 : 1);
  await idea.click();
  await expect(page.locator("#mosaic-note")).toBeHidden({ timeout: 60_000 });
  const note = page.locator("#turn-note");
  if (hasFitting) {
    await expect(page.locator("#formed-photos input:checked")).toHaveAttribute("aria-label", "across.jpg");
    return await expect(note).toBeHidden();
  }
  await expect(note).toContainText("of that photo is cut off.");
  await note.getByRole("button", { name: "Turn the collage" }).click({ timeout: 30_000 }); // The photomosaic can be moving.
  await expect(size(page)).toHaveText("Photo 2:3");
  await expect(note).toBeHidden();
  await page.locator("#undo").click();
  await expect(size(page)).toHaveText("Photo 3:2");
});
