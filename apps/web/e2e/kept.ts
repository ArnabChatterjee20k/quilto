import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/** Waits until the last change is written to the device. Before that, the page still says that it kept the ones before. */
export async function kept(page: Page, settledMs = 600): Promise<void> {
  await page.waitForTimeout(settledMs); // A change is written half a second later.
  // On a slow machine that comes later, and until it is written, leaving asks. Seldom, because photos stop arriving for a moment when somebody leaves.
  await expect.poll(() => page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    return dispatchEvent(new Event("beforeunload", { cancelable: true }));
  }), { timeout: 40_000, intervals: [3000] }).toBe(true);
  await expect(page.locator("#keeping")).toHaveText(/^Kept on this device/, { timeout: 30_000 });
}
