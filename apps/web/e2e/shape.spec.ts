import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

test("photos form a heart, a star or what the person writes, which is one undo step and comes back in the next visit", async ({ page }) => {
  await start(page, 12);
  const [field, summary] = [page.getByLabel("Your number or letters"), page.locator("#layout-summary")];
  await section(page, "Layout");
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await expect(summary).toContainText("Shape");
  await expect(form(page, "Heart")).toBeChecked();
  await expect(field).toBeHidden();
  await expect(page.locator("#shape-few")).toBeHidden();
  await form(page, "Star").click();
  await form(page, "Number or letters").click();
  await expect(field).toHaveValue("");
  await expect(page.locator("#shape-note")).toContainText("“50” is an example.");
  await expect(page.locator("#shape-few")).toBeHidden();
  await field.click();
  await page.keyboard.type("mi");
  await page.getByRole("button", { name: "Add a heart" }).click();
  await page.keyboard.type("日");
  await expect(field).toHaveValue("MI♥");
  await expect(page.locator("#shape-note")).toContainText("Up to 4 letters");
  await page.keyboard.type("á9");
  await expect(field).toHaveValue("MI♥A");
  await expect(page.locator("#shape-few")).toContainText("so 20 or more");
  await page.keyboard.press("Enter");
  await expect(page.locator("#shape-note")).toBeHidden();
  const undo = page.getByRole("button", { name: "Undo" });
  await undo.click();
  await expect(field).toHaveValue("");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(field).toHaveValue("MI♥A");
  // Another layout and back.
  await page.getByRole("radio", { name: "Grid", exact: true }).click();
  await expect(field).toBeHidden();
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await expect(field).toHaveValue("MI♥A");
  await page.waitForTimeout(600); // A change is written half a second later.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload();
  await expect(summary).toContainText("Shape", { timeout: 20_000 });
  await section(page, "Layout");
  await expect(field).toHaveValue("MI♥A");
});

test("a shape offers a square when much stays empty, and says what it can't have", async ({ page }) => {
  await start(page, 8);
  await section(page, "Size");
  await page.locator("#size").getByRole("radio", { name: /9:16/ }).click();
  await section(page, "Layout");
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  await page.getByRole("button", { name: "Use a square" }).click();
  await expect(page.locator("#shape-offer")).toBeHidden();
  await expect(page.locator("#show-size")).toContainText("Square");
  await section(page, "Photo style");
  await expect(page.locator("#shadow")).toBeHidden();
  await expect(page.locator("#shadow-note")).toContainText("no shadows");
  await page.locator("#frame").getByRole("radio", { name: "Film", exact: true }).click();
  await expect(page.locator("#frame-note")).toHaveText("This frame needs photos with four corners. In a shape it is plain, without holes.");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await section(page, "Text");
  await expect(page.locator("#caption-hidden")).toContainText("no captions");
});

test("outside of the shape nothing is there to pick", async ({ page }) => {
  await start(page, 12);
  await section(page, "Layout");
  await page.getByRole("radio", { name: "Shape", exact: true }).click();
  const { x, y, width, height } = (await page.locator("#collage").boundingBox())!;
  const toolbar = page.locator("#photo-toolbar");
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(toolbar).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(toolbar).toBeHidden();
  // Between the heart's lower side and the canvas's corner.
  await page.mouse.click(x + width * 0.36, y + height * 0.72);
  await page.waitForTimeout(100);
  await expect(toolbar).toBeHidden();
});

const form = (page: Page, name: string) => page.locator("#shape-form").getByRole("radio", { name });

async function section(page: Page, name: string): Promise<void> {
  const part = page.locator("aside > details", { has: page.locator("summary", { hasText: name }) }).first();
  if (!(await part.evaluate((details: HTMLDetailsElement) => details.open))) await part.locator("summary").first().click();
}

async function start(page: Page, count: number): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: 300, height: [200, 400, 300][i % 3]!, color: `hsl(${i * 29} 60% 45%)` }))));
  await expect(page.locator("#status")).toContainText(`Added ${count} photos`, { timeout: 20_000 });
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
}
