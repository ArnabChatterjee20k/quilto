import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

test("without WebGL2 the page says what is missing, and the last collage is there once it is back", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "one.jpg", width: 300, height: 200, color: "teal" }]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");

  await page.addInitScript(() => {
    if (sessionStorage.getItem("has WebGL2")) return;
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === "webgl2" ? null : getContext.call(this, kind as "2d", ...(rest as []));
    } as typeof getContext;
  });
  await page.reload();
  const message = page.getByRole("alert").filter({ hasText: "Quilto can’t draw here" });
  await expect(message).toBeVisible();
  await expect(message).toContainText("hardware acceleration");
  await expect(message).toContainText("still kept");
  await expect(message).not.toContainText("computer"); // That is for the desktop app.
  await expect(page.getByRole("button")).toHaveText(["Try again"]);

  await page.getByRole("button", { name: "Try again" }).click();
  await expect(message).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem("has WebGL2", "yes"));
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expect(message).toBeHidden();
});
