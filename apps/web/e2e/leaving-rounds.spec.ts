import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
const ROUNDS = 25;
async function choose(page: Page, count: number) {
  const files = await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `p-${Math.random()}-${i}.jpg`, width: 900, height: 700, color: "#c02020", topColor: "#f4f0e0" })));
  await page.locator("#choose-photos").setInputFiles(files);
}
const kept = (page: Page) => expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
const count = (page: Page) => page.locator("#photo-count").textContent();
test("rounds of quick clicks and a real reload", async ({ page }) => {
  test.setTimeout(600_000);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/");
  await choose(page, 3);
  await kept(page);
  const names = ["Patchwork", "Rows", "Grid"];
  const lost: string[] = [];
  for (const clicks of [1, 3]) for (let n = 0; n < ROUNDS; n++) {
    const order = [1, 2, 0].map((i) => names[(n + i) % 3]!).slice(3 - clicks);
    const buttons = await Promise.all(order.map((name) => page.getByRole("radio", { name, exact: true }).elementHandle()));
    await Promise.all([page.waitForEvent("load"), page.evaluate((buttons) => { for (const button of buttons) (button as HTMLElement).click(); location.reload(); }, buttons)]);
    await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
    if (!(await page.getByRole("radio", { name: order.at(-1)!, exact: true }).isChecked())) lost.push(`${clicks} clicks, round ${n}`);
    await kept(page);
  }
  console.log(`ROUNDS clicks: lost ${lost.length} of ${2 * ROUNDS}: ${lost.join("; ")}`);
});
test("rounds of a removed photo and a closed tab", async ({ page, context }) => {
  test.setTimeout(600_000);
  const quiet = await context.newPage();
  await page.goto("/");
  await choose(page, ROUNDS + 1);
  await kept(page);
  let tab = page;
  let [lost, before] = [0, ROUNDS + 1];
  for (let n = 0; n < ROUNDS; n++) {
    await tab.locator("#collage").focus();
    await tab.keyboard.press("Enter");
    await tab.keyboard.press("Delete");
    await tab.close();
    tab = await context.newPage();
    await tab.goto("/");
    await expect(tab.locator("#photo-count")).toHaveText(/^[1-9]/, { timeout: 20_000 });
    const now = parseInt((await count(tab))!);
    if (now !== before - 1) lost++;
    before = now;
    await kept(tab);
  }
  console.log(`ROUNDS removal: lost ${lost} of ${ROUNDS}`);
  await quiet.close();
});
