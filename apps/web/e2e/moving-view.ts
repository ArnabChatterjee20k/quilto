import type { Page } from "@playwright/test";

/** Moves the collage in its window with the middle button, also one that fits. The pointer ends that far from the middle of the window. */
export async function moveView(page: Page, dx: number, dy: number): Promise<void> {
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + width / 2 + dx, y + height / 2 + dy, { steps: 2 });
  await page.mouse.up({ button: "middle" });
}
