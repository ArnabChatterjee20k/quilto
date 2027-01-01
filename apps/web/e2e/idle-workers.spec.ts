import { expect, test, type Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const photoWorkers = (page: Page) => page.workers().filter((worker) => /photo-worker/.test(worker.url())).length;
const add = async (page: Page, from: number, count: number) => page.locator("#choose-photos").setInputFiles(
  await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `tree-${from + i}.jpg`, width: 900, height: 600, color: `hsl(${(from + i) * 17} 50% 40%)` }))));

test("the workers that open photos go when there is nothing to do, except one, and more photos can still be added", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "hardwareConcurrency", { value: 4 }));
  let most = 0;
  page.on("worker", () => (most = Math.max(most, photoWorkers(page))));
  await page.goto("/");
  await add(page, 0, 12);
  await expect(page.locator("#photo-count")).toHaveText("12 photos");
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  expect(most).toBe(3);
  await expect.poll(() => photoWorkers(page), { timeout: 20_000 }).toBe(1);
  await add(page, 12, 12);
  await expect(page.locator("#photo-count")).toHaveText("24 photos");
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await expect.poll(() => photoWorkers(page), { timeout: 20_000 }).toBe(1);
});
