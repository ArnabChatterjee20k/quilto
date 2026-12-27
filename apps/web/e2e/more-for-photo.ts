import type { Page } from "@playwright/test";

/** On a phone some of a photo's buttons are behind More. Elsewhere this does nothing. */
export async function openMore(page: Page): Promise<void> {
  const more = page.locator("[data-photo=more]");
  await page.locator("#photo-toolbar").waitFor();
  if (await more.isVisible() && (await more.getAttribute("aria-expanded")) === "false") await more.click();
}
