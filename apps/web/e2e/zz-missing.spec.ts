import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

// Whether the line stays away only when the drawings were read before their file was taken away.
for (const mode of ["as in the test", "read before", "never there"] as const) test(`missing: ${mode}`, async ({ page }) => {
  let answered = 0, refused = 0;
  page.on("requestfinished", (request) => void (request.url().includes("later-stickers") && answered++));
  const refuse = () => page.context().route(/later-stickers/, (route) => (refused++, route.abort()));
  if (mode === "never there") await refuse();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#303030", "#505050", "#707070", "#909090", "#b0b0b0", "#606060"].map((color, i) => ({ name: `${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("#status")).toContainText("Added");
  if (mode === "read before") await expect.poll(() => answered, { timeout: 30_000 }).toBeGreaterThan(0);
  const before = answered;
  if (mode !== "never there") await refuse();
  await page.locator("#sticker-section > summary").click();
  await page.locator("#sticker-group").getByText("Everyday").click();
  const line = page.locator("#stickers-missing"), smile = page.getByRole("button", { name: "Add smile", exact: true });
  await expect(smile).toBeVisible();
  await page.waitForTimeout(3000);
  const [saysSo, hasDrawing] = [await line.isVisible(), (await smile.locator("path").count()) > 0];
  console.log(`SEEN ${mode}: read before ${before}, refused ${refused}, line ${saysSo}, drawing ${hasDrawing}`);
  expect(saysSo).toBe(!hasDrawing); // Never neither, never both.
});
