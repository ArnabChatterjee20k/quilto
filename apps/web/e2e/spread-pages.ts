import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos, taken } from "./generated-photos.ts";

export const colors = ["#7fa8c9", "#d9a566", "#6f9a72", "#c77d7d", "#8d7fb8", "#d8c27a"];
export const pagesOf = (page: Page) => page.locator("#page-strip li button");

/** So many photos on each day, one day after the other. */
export async function start(page: Page, perDay: readonly number[], size = { width: 1280, height: 800 }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto("/");
  const drawn = await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: i % 2 ? 300 : 200, height: i % 2 ? 200 : 300, color, topColor: colors[(i + 2) % 6]! })));
  const files = perDay.flatMap((count, day) => Array.from({ length: count }, (_, i) => taken({ ...drawn[(day * 2 + i) % 6]!, name: `day-${day}-${i}.jpg` }, `2026:07:${10 + day} 1${i % 10}:00:00`)));
  await page.setInputFiles("#choose-photos", files);
  await expect(page.locator("#import-progress")).toBeHidden();
  await expect(page.locator("#export")).toBeEnabled();
}

export async function spread(page: Page, count: number): Promise<void> {
  await page.evaluate(() => (document.querySelector<HTMLDetailsElement>("#size-section")!.open = true));
  if ((page.viewportSize()?.width ?? 0) < 480) await page.locator("#panel-choice [value=settings]").click();
  const thumb = page.locator("#page-count input");
  await thumb.focus();
  await page.keyboard.press("Home");
  for (let i = 2; i < count; i++) await page.keyboard.press("ArrowRight");
  await expect(page.locator("#page-plan")).toContainText(`${count} pages by date`);
  await expect(page.locator("#page-plan")).not.toContainText("reading");
  await page.locator("#spread-photos").click();
  await expect(pagesOf(page)).toHaveCount(count);
}
