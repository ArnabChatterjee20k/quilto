import type { Locator, Page } from "@playwright/test";

const ids = { Padding: "margin", Gap: "gap", Border: "frame-width", Corners: "corners", Shadow: "shadow" } as const;

/** The controls of one line in the Adjust section, which is opened. Unlike for a person, the section that was open stays open. */
export async function adjusting(page: Page, name: keyof typeof ids): Promise<{ readonly slider: Locator; readonly track: Locator; readonly number: Locator; readonly back: Locator }> {
  await page.locator("#adjust-section").evaluate((section: HTMLDetailsElement) => {
    section.removeAttribute("name");
    section.open = true;
  });
  const row = page.locator(`#${ids[name]}-row`);
  return { slider: row.getByRole("slider"), track: row.locator("ui-slider-control"), number: row.getByRole("textbox"), back: row.locator(".back") };
}
