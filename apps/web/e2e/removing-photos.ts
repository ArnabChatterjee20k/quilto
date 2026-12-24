import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/** With the keyboard, each as a step of its own. Returns what brings them all back. */
export async function removeAllPhotos(page: Page): Promise<() => Promise<void>> {
  const collage = page.locator("#collage");
  for (let i = 0; i < 2; i++) await page.keyboard.press("Escape"); // A text can be picked, or still being typed.
  let count = 0;
  for (; await collage.isVisible(); count++) {
    await collage.focus();
    await page.keyboard.press("Enter");
    const before = await page.locator("#photo-count").textContent();
    await page.keyboard.press("Delete");
    await expect(page.locator("#photo-count")).not.toHaveText(before!);
  }
  await expect(page.locator("#empty")).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur()); // Or the next collage has the outline of the keyboard's focus.
  return async () => {
    for (let i = 0; i < count; i++) await page.locator("#undo").click();
  };
}
