import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { openPagesSection, pagesOf, setPageCount, spread, start, switchTo } from "./spread-pages.ts";

const labelsOf = (page: Page) => pagesOf(page).evaluateAll((all) => all.map((button) => button.ariaLabel!.replace(/^Page \d+ of \d+, /, "")));
const chosen = (page: Page) => page.locator("#pages-switch [role=radio][aria-checked=true]");
const layout = (page: Page) => page.locator("#layout ui-segmented-control-item[data-checked]");
const chooseLayout = (page: Page, value: string) => page.locator(`#layout [value=${value}]`).evaluate((item: HTMLElement) => item.click()); // Its section can be closed.

test("one page and back again has the same pages, with their layouts and order, also after the next start", async ({ page }) => {
  await start(page, [3, 2, 4]);
  await spread(page, 3);
  await pagesOf(page).nth(1).click();
  await chooseLayout(page, "circles");
  await pagesOf(page).nth(1).focus();
  await page.keyboard.press("Shift+ArrowLeft");
  expect(await labelsOf(page)).toEqual(["2 photos", "3 photos", "4 photos"]);
  await switchTo(page, "One page");
  await expect(page.locator("#page-strip")).toBeHidden();
  await expect(page.locator("#photo-count")).toHaveText("9 photos");
  await expect(layout(page)).toHaveText("Rows");
  await expect(page.locator("#keeping")).toHaveText(/^Kept/);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("9 photos", { timeout: 20_000 });
  await openPagesSection(page);
  await switchTo(page, "Several pages");
  await expect(pagesOf(page)).toHaveCount(3, { timeout: 20_000 });
  expect(await labelsOf(page)).toEqual(["2 photos", "3 photos", "4 photos"]);
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 3, 2 of 9 photos");
  await expect(layout(page)).toHaveText("Circles");
  await page.locator("#undo").click();
  await expect(chosen(page)).toHaveText("One page");
  await expect(layout(page)).toHaveText("Rows");
});

test("the number works at once, one Undo for each press, and leaves alone what was arranged", async ({ page }) => {
  await start(page, [3, 2, 4]);
  await openPagesSection(page);
  await expect(page.locator("#page-number")).toBeHidden();
  await switchTo(page, "Several pages");
  await expect(page.locator("#page-plan")).toHaveText("9 photos, by date");
  await expect(page.locator("#fewer-pages")).toBeDisabled();
  await setPageCount(page, 3);
  expect(await labelsOf(page)).toEqual(["3 photos", "2 photos", "4 photos"]);
  await expect(page.locator("#pages-summary")).toHaveText("3 pages");
  await page.locator("#undo").click();
  await expect(pagesOf(page)).toHaveCount(2);
  await page.locator("#redo").click();
  await chooseLayout(page, "circles");
  await openPagesSection(page);
  await expect(page.locator("#page-plan")).toHaveText("9 photos, arranged by you");
  await setPageCount(page, 4);
  expect(await labelsOf(page)).toEqual(["3 photos", "2 photos", "2 photos", "2 photos"]);
  await expect(layout(page)).toHaveText("Circles");
  await page.locator("#sort-pages").click();
  await expect(page.locator("#page-plan")).toHaveText("9 photos, by date");
  await expect(page.locator("#sort-pages")).toBeHidden();
});

test("a page is removed beside the strip or with Delete, says where its photos are, and Undo brings it back", async ({ page }) => {
  await start(page, [3, 2, 4]);
  await spread(page, 3);
  await pagesOf(page).nth(1).click();
  await page.getByRole("button", { name: "Remove page 2" }).click();
  await expect(page.locator("#removed")).toContainText("Page 2 is gone. Its 2 photos are on pages 1 and 2 now.");
  expect(await labelsOf(page)).toEqual(["4 photos", "5 photos"]);
  await page.locator("#undo-removal").click();
  expect(await labelsOf(page)).toEqual(["3 photos", "2 photos", "4 photos"]);
  await pagesOf(page).nth(1).focus();
  await page.keyboard.press("Delete");
  await expect(pagesOf(page)).toHaveCount(2);
  await expect(page.locator("#page-strip [aria-current]")).toBeFocused();
});

test("on a computer, the top bar says how many pages there are, and opens them", async ({ page }) => {
  await start(page, [2, 2, 2]);
  const button = page.locator("#show-pages");
  await expect(button).toHaveText("One page");
  await expect(page.locator("aside > details > summary")).toContainText(["Layout", "Pages", "Size"]);
  await button.click();
  await expect(page.locator("#pages-switch")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#layout")).toBeHidden();
  await switchTo(page, "Several pages");
  await expect(button).toHaveText("2 pages");
  await expect(page.locator("#all-photo-count")).toHaveText("6 photos");
  await expect(page.locator("#pages-switch")).toBeInViewport({ ratio: 1 });
});

for (const [width, height] of [[390, 844], [320, 568]] as const)
  test(`at ${width} × ${height}, Pages comes first, the switch stays under the finger, and all that isn't a page comes after the last one`, async ({ page }) => {
    await start(page, [3, 3, 3], { width, height });
    await expect(page.locator("#zoom .shows-pages")).toBeVisible({ visible: width === 390 });
    await openPagesSection(page);
    await expect(page.locator("aside > details > summary").first()).toHaveText(/^Pages/);
    const before = (await page.locator("#pages-switch").boundingBox())!;
    await switchTo(page, "Several pages");
    await expect(pagesOf(page).first()).toBeInViewport({ ratio: 1 });
    expect((await page.locator("#pages-switch").boundingBox())!).toEqual(before);
    await expect(page.locator("#zoom .shows-pages")).toBeHidden();
    await setPageCount(page, 3);
    if (width === 390) for (let i = 0; i < 3; i++) await expect(pagesOf(page).nth(i)).toBeInViewport({ ratio: 1 });
    const [last, add, bin] = await Promise.all([pagesOf(page).last(), page.locator("#add-page"), page.locator("#remove-page")].map(async (each) => (await each.boundingBox())!));
    expect(add!.x).toBeGreaterThanOrEqual(last!.x + last!.width);
    expect(bin!.x).toBeGreaterThanOrEqual(add!.x + add!.width);
    await page.locator("#save-all-pages").click();
    await expect(page.locator("#export-dialog")).toBeVisible();
    await expect(page.locator("#export-pages").getByRole("radio", { name: "All 3 pages" })).toBeChecked();
    await page.keyboard.press("Escape");
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#page-strip #move-to-page")).toHaveCount(0);
    await page.locator('[data-photo="more"]').click();
    await page.getByRole("button", { name: "To another page…" }).click();
    await expect(page.locator("#choose-hint")).toBeVisible();
    await pagesOf(page).nth(1).click();
    expect(await labelsOf(page)).toEqual(["2 photos", "4 photos", "3 photos"]);
  });
