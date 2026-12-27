import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const menu = (page: Page) => page.locator("#thing-menu");
const inMenu = (page: Page, name: string) => menu(page).getByRole("menuitem", { name });
const toolbar = (page: Page) => page.locator("#photo-toolbar");
const zoomLevel = (page: Page) => page.locator("#zoom-level");

async function middle(page: Page) {
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 - 60 };
}
const collage = async (page: Page) => {
  await page.waitForTimeout(300);
  return page.locator("#collage").screenshot();
};

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#8899aa", "#99aa88", "#aa9988", "#9988aa", "#a88"].map((color, i) => ({ name: `photo-${i}.jpg`, width: 400, height: 400, color }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
});

test("a right click on a photo picks it and opens a menu with what its toolbar offers", async ({ page }) => {
  const { x, y } = await middle(page);
  await page.mouse.click(x, y, { button: "right" });
  await expect(menu(page)).toBeVisible();
  const box = (await menu(page).boundingBox())!;
  expect(Math.abs(box.x - x) + Math.min(Math.abs(box.y - y), Math.abs(box.y + box.height - y))).toBeLessThan(400);
  const offered = await toolbar(page).locator("[data-photo]:visible:not([data-photo=done])").evaluateAll((all) => all.map((button) => button.getAttribute("aria-label") ?? button.textContent!.replace(/\s+/g, " ").trim()));
  await expect(menu(page).getByRole("menuitem").locator("span")).toHaveText(offered.map((name) => (name === "Colors" ? "Photo colors" : name)));
  await expect(menu(page).locator("hr + [role=menuitem]")).toContainText("Remove");
  await expect(inMenu(page, "Remove").locator("kbd")).toHaveText("Delete");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(toolbar(page)).toBeVisible(); // It stays picked.
  await page.mouse.click(x, y, { button: "right" });
  await inMenu(page, "Remove").click();
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
});

test("the menu key opens the menu of a picked text, and Edit text leads to its field", async ({ page }) => {
  await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  await page.locator("#text-words").fill("Our year");
  await page.keyboard.press("Escape");
  await page.keyboard.press("ContextMenu");
  await expect(inMenu(page, "Edit text")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#text-words")).toBeFocused();
});

test("the menu goes by keys from its first to its last item and back, and gives the focus back", async ({ page }) => {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ContextMenu");
  await expect(inMenu(page, "Swap")).toBeFocused();
  for (const [key, name] of [["ArrowUp", "Remove"], ["ArrowDown", "Swap"], ["ArrowDown", "Make large"], ["End", "Remove"], ["Home", "Swap"]] as const) {
    await page.keyboard.press(key);
    await expect(inMenu(page, name)).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(page.locator("#collage")).toBeFocused();
  await expect(toolbar(page)).toBeVisible();
});

test("the menu stays in the window: beyond its right and lower edge it opens to the other side", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 480 });
  await page.waitForTimeout(500);
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  for (const [across, down] of [[0.3, 0.3], [0.7, 0.3], [0.3, 0.5], [0.7, 0.5]] as const) {
    await page.mouse.click(x + width * across, y + height * down, { button: "right" });
    await expect(menu(page)).toBeVisible();
    await expect(menu(page)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
  }
});

test("beside the collage, the browser's own menu comes", async ({ page }) => {
  await page.evaluate(() => addEventListener("contextmenu", (event) => (document.body.dataset.menuKept = String(!event.defaultPrevented))));
  const { x, y } = (await page.locator("#collage").boundingBox())!;
  await page.mouse.click(x + 3, y + 3, { button: "right" });
  await expect(page.locator("body")).toHaveAttribute("data-menu-kept", "true");
  await expect(menu(page)).toBeHidden();
});

test("the wheel leaves a collage where it is that fits, and moves a larger one to its end but not out of the window", async ({ page }) => {
  const { x, y } = await middle(page);
  await page.mouse.move(x, y);
  const before = await collage(page);
  for (const by of [300, -300]) await page.mouse.wheel(by, by);
  expect(before.equals(await collage(page))).toBe(true);
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Zoom in" }).click();
  await page.mouse.move(x, y);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400);
  const end = await collage(page);
  await page.mouse.wheel(0, 400);
  expect(end.equals(await collage(page))).toBe(true);
  await page.mouse.click(x, y); // A photo is still there.
  await expect(toolbar(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.wheel(0, -120);
  expect(end.equals(await collage(page))).toBe(false);
});

test("Ctrl+S opens Export, and Ctrl+A marks no words of the app but all in a field", async ({ page }) => {
  const marked = () => page.evaluate(() => String(getSelection()));
  await page.locator("#collage").focus();
  await page.keyboard.press("ControlOrMeta+a");
  expect(await marked()).toBe("");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.locator("#export-dialog").getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("#show-all-photos").click();
  await page.locator("#all-photos-done").focus();
  await page.keyboard.press("ControlOrMeta+a");
  await expect(page.locator("#remove-ticked")).toBeVisible();
  for (let i = 0; i < 2; i++) await page.keyboard.press("Escape");
  await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  const words = page.locator("#text-words");
  await words.fill("Our year");
  await page.keyboard.press("ControlOrMeta+a");
  expect(await words.evaluate((field: HTMLTextAreaElement) => field.selectionEnd - field.selectionStart)).toBe(8);
});

test("? and Keys open the list of keys, but not while somebody types, and a phone has no button for it", async ({ page }) => {
  const list = page.locator("#keys-dialog").getByRole("dialog", { name: "Keys" });
  await page.locator("#collage").focus();
  await page.keyboard.press("?");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Keys", exact: true }).click();
  await expect(list).toContainText("Undo");
  await list.getByRole("button", { name: "Done" }).click();
  await expect(zoomLevel(page)).toBeVisible();
  await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  await page.keyboard.type("Why?");
  await expect(list).toBeHidden();
  await expect(page.locator("#text-words")).toHaveValue("Why?");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#show-keys")).toBeHidden();
});

test("Enter at the end of a title leaves no empty line, and one in the middle stays", async ({ page }) => {
  await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  const words = page.locator("#text-words");
  await words.pressSequentially("Our\nyear");
  for (let i = 0; i < 2; i++) await words.press("Enter");
  await expect(words).toHaveValue("Our\nyear\n\n");
  await words.press("Escape");
  await expect(words).toHaveValue("Our\nyear");
  await page.locator("#collage").press("ControlOrMeta+z");
  await expect(page.locator("#undo")).not.toHaveAttribute("title", /text/i); // All of it was one step.
});
