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

/** Opens Pages, and Settings on a phone. */
export async function openPagesSection(page: Page): Promise<void> {
  await page.evaluate(() => (document.querySelector<HTMLDetailsElement>("#pages-section")!.open = true));
  if ((page.viewportSize()?.width ?? 0) < 480) await page.locator("#panel-choice [value=settings]").click();
}

export const switchTo = (page: Page, which: "One page" | "Several pages") => page.locator("#pages-switch").getByRole("radio", { name: which }).click();

export async function setPageCount(page: Page, count: number): Promise<void> {
  await expect(page.locator("#page-number")).toBeVisible({ timeout: 20_000 });
  const shown = page.locator("#page-count > :first-child");
  for (let now = Number(await shown.textContent()); now !== count; now += Math.sign(count - now)) {
    await page.locator(now < count ? "#more-pages" : "#fewer-pages").click();
    await expect(shown).toHaveText(`${now + Math.sign(count - now)}`);
  }
}

export async function spread(page: Page, count: number): Promise<void> {
  await openPagesSection(page);
  await switchTo(page, "Several pages");
  await setPageCount(page, count);
  await expect(pagesOf(page)).toHaveCount(count);
}
