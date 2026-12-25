import type { Locator, Page } from "@playwright/test";

/** Browsers for tests have no keyboard on the screen, so this only says that one covers the bottom. */
export async function openKeyboard(page: Page, height: number): Promise<void> {
  await page.evaluate((height) => {
    Object.defineProperty(visualViewport!, "height", { value: innerHeight - height, configurable: true });
    visualViewport!.dispatchEvent(new Event("resize"));
    return new Promise(requestAnimationFrame);
  }, height);
}

/** A finger that stays down for a moment, on the middle. Chromium only. */
export async function pressWithFinger(page: Page, target: Locator): Promise<void> {
  const { x, y, width, height } = (await target.boundingBox())!;
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + width / 2, y: y + height / 2 }] });
  await page.waitForTimeout(70);
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach();
}
