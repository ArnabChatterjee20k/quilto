import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
const say = (...words: unknown[]) => console.log("DBG", ...words.map((word) => typeof word === "string" ? word : JSON.stringify(word)));
test.describe("look: phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
  test("look: tap", async ({ page }) => {
    page.on("console", (m) => say("console", m.text().slice(0, 200)));
    await page.context().addInitScript(() => { try { Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => 7 }); } catch (e) { console.log("failed", String(e)); } console.log("init", navigator.maxTouchPoints, location.href, typeof TouchEvent, "ontouchstart" in window, matchMedia("(pointer: coarse)").matches); (window as any).ran = 1; });
    await page.goto("/");
    say("tap", await page.evaluate(() => [navigator.maxTouchPoints, (window as any).ran ?? "no", "maxTouchPoints" in Navigator.prototype, "maxTouchPoints" in navigator, String(Object.getOwnPropertyDescriptor(Navigator.prototype, "maxTouchPoints")?.get)]));
  });
});
test("look: message", async ({ page }) => {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "a.jpg", width: 600, height: 400, color: "#a02030" }]));
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Export" }).click(); await page.getByRole("radio", { name: "Quick share" }).click(); await page.getByRole("button", { name: "Save image" }).click();
  await page.locator("#saving-result").waitFor(); await page.locator("#saving-result").hover(); await page.waitForTimeout(8000);
  const { x, y } = (await page.locator("#stage").boundingBox())!; await page.mouse.move(x + 20, y + 20); await page.waitForTimeout(100);
  const look = () => page.evaluate(() => { const m = document.querySelector<HTMLElement>("#saving-result")!; return [m.hidden, m.matches(":hover"), m.matches(":focus-within"), document.activeElement?.outerHTML.slice(0, 80), document.elementFromPoint(20, 20)?.id]; });
  say("message before", await look()); await page.mouse.down(); const from = Date.now();
  for (let i = 0; i < 8; i++) { say("message down", Date.now() - from, await look()); await page.waitForTimeout(500); }
  await page.mouse.up(); for (let i = 0; i < 4; i++) { say("message up", Date.now() - from, await look()); await page.waitForTimeout(500); }
});
