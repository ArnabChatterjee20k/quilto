import { presetsInAll, presetsInOrder } from "@quilto/engine";
import type { Page } from "@playwright/test";

/** Shows the presets among which this one is: under All, or only in its group. */
export async function showGroupOf(page: Page, name: string): Promise<void> {
  const group = presetsInAll.some((preset) => preset.name === name) ? "All" : presetsInOrder.find((preset) => preset.name === name)!.group;
  await page.locator("#preset-groups").getByRole("radio", { name: group, exact: true }).click();
}
