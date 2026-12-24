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

test("graphics that stop during work and don't come back are told, and a new try brings the collage back", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "one.jpg", width: 300, height: 200, color: "teal" }]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  const stopGraphics = () => page.evaluate(() => {
    const lost = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    Object.assign(window, { bringGraphicsBack: () => lost.restoreContext() });
    lost.loseContext();
  });
  const bringGraphicsBack = () => page.evaluate(() => (window as unknown as { bringGraphicsBack(): void }).bringGraphicsBack());
  const message = page.getByRole("alert").filter({ hasText: "Your collage can’t be drawn now" });

  // Nothing is said about a short loss.
  await stopGraphics();
  await page.waitForTimeout(500);
  await bringGraphicsBack();
  await page.waitForTimeout(4000);
  await expect(message).toBeHidden();

  await stopGraphics();
  await expect(message).toBeVisible();
  await expect(message).toContainText("Your collage is kept");
  await bringGraphicsBack();
  await expect(message).toBeHidden();

  await stopGraphics();
  await message.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expect(page.locator("#collage")).toBeVisible();
  await expect(message).toBeHidden();
  const colorInMiddle = () => page.locator("#collage").screenshot().then((picture) => page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(1, 1).getContext("2d")!;
    context.drawImage(bitmap, bitmap.width / 2, bitmap.height / 2, 1, 1, 0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((value) => Math.round(value / 16) * 16);
  }, picture.toString("base64")));
  await expect.poll(colorInMiddle).toEqual([0, 128, 128]);
});
