import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

/** The middle and size of the frame around the picked text or sticker, in the window. */
export async function ring(page: Page) {
  await nextFrame(page);
  const { x, y } = (await page.locator("#stage").boundingBox())!;
  const frame = await page.locator("#text-ring").evaluate((element: HTMLElement) => {
    const [left, top, angle] = element.style.transform.match(/-?[\d.]+/g)!.map(Number) as [number, number, number];
    const [width, height] = [element.style.width, element.style.height].map(parseFloat) as [number, number];
    return { x: left + width / 2, y: top + height / 2, width, height, angle };
  });
  return { ...frame, x: frame.x + x, y: frame.y + y };
}

/** The whole collage in the window. */
export async function edge(page: Page) {
  await nextFrame(page);
  const { x, y } = (await page.locator("#stage").boundingBox())!;
  const box = await page.locator("#collage-edge").evaluate((element: HTMLElement) => {
    const [left, top] = element.style.transform.match(/-?[\d.]+/g)!.map(Number) as [number, number];
    return { x: left, y: top, width: parseFloat(element.style.width), height: parseFloat(element.style.height) };
  });
  return { ...box, x: box.x + x, y: box.y + y };
}

export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

export async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  const client = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
    client.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
  // All at once, because a finger that seems to rest before it moves picks up what is under it.
  const steps = [1, 2, 3, 4, 5].map((i) => ({ x: from.x + ((to.x - from.x) * i) / 5, y: from.y + ((to.y - from.y) * i) / 5 }));
  await Promise.all([send("touchStart", from), ...steps.map((at) => send("touchMove", at)), send("touchEnd")]);
}

/** Where a finger's pull brings what it began on. That follows once the finger is 11 pixels away, so that a tap can slip, and it doesn't jump after the finger. */
export function carried(from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number } {
  const part = 11 / Math.hypot(to.x - from.x, to.y - from.y);
  return { x: to.x - (to.x - from.x) * part, y: to.y - (to.y - from.y) * part };
}

export function nextFrame(page: Page): Promise<void> {
  return page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

/** After a tap, the click comes a moment later. Until then the slider is hidden, and can't have the focus: the keys would move the sticker. */
export async function focusSize(page: Page): Promise<void> {
  const size = page.getByLabel("Sticker size");
  await expect(size).toBeVisible();
  await size.focus();
  await expect(size).toBeFocused();
}

/** Lets go of the text or sticker, and waits until its buttons are gone. They hide the messages. */
export async function letGo(page: Page): Promise<void> {
  await page.locator("[data-text=done]").tap();
  await expect(page.locator("#text-toolbar")).toBeHidden();
}
