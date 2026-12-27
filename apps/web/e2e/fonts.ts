import type { Page } from "@playwright/test";

/** Shows all fonts and not only the usual four. */
export async function openAllFonts(page: Page, control = "#text-font"): Promise<void> {
  const more = page.locator(`${control} + .more-fonts`);
  if ((await more.getAttribute("aria-expanded")) === "false") await more.click();
}
