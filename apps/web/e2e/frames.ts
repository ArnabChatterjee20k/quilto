import type { Page } from "@playwright/test";

/** Opens the section Frames at one of its two sides, on a phone in Settings. */
export async function openFrames(page: Page, side: "Each photo" | "Whole collage"): Promise<void> {
  const settings = page.locator("#panel-choice").getByRole("radio", { name: "Settings" });
  if (await settings.isVisible()) await settings.click();
  const section = page.locator("#frames-section");
  if (!(await section.evaluate((details: HTMLDetailsElement) => details.open))) await section.locator("> summary").click();
  await page.locator("#frames-of").getByRole("radio", { name: side }).click();
}

/** For tests that have every section open at once. */
export async function showBothFrames(page: Page): Promise<void> {
  await page.locator("#photo-style-section, #collage-frame-section").evaluateAll((parts) => { for (const part of parts) (part as HTMLElement).hidden = false; });
}
