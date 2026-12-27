import type { Page } from "@playwright/test";

/** On a phone, Export has the file's type and size, and the collage file, in one row each. */
export async function openRow(page: Page, row: "export-file" | "collage-file"): Promise<void> {
  const details = page.locator(`#${row}`);
  if (!(await details.evaluate((element: HTMLDetailsElement) => element.open))) await details.locator("> summary").click();
}
