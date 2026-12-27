import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/** A photo alone opens in the shape that suits it. This makes it Photo 3:2, which cuts others, for tests of what happens then. Also while Settings is closed. */
export async function inPhotoSize(page: Page): Promise<void> {
  await expect(page.locator("#status")).toContainText("Added 1 photo", { timeout: 20_000 }); // It has its shape.
  const click = (selector: string) => page.evaluate((selector) => document.querySelector<HTMLElement>(selector)!.click(), selector);
  await click('#size [value="Photo 3:2"]');
  await expect(page.locator("#show-size")).toHaveText(/^Photo/);
  if ((await page.locator("#show-size").textContent()) === "Photo 2:3") await click("#turn-size");
  await expect(page.locator("#show-size")).toHaveText("Photo 3:2");
}
