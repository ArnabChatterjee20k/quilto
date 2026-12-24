import type { Page } from "@playwright/test";

/** Waits until the collage is drawn in its new size. Before that, keys and clicks still go by the places that photos had. */
export async function resizeWindow(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
