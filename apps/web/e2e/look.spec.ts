import { test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { resizeWindow } from "./window-size.ts";
const say = (...words: unknown[]) => console.log("DBG", ...words.map((word) => typeof word === "string" ? word : JSON.stringify(word)));
const add = async (page: Page, sizes: readonly (readonly [number, number])[]) => page.locator("#choose-photos").setInputFiles(await generatePhotos(page, sizes.map(([width, height], i) => ({ name: `p${i}.jpg`, width, height, color: "#2050d0" }))));
const hear = (page: Page) => page.evaluate(() => { const heard: unknown[] = []; Object.assign(window, { heard }); for (const kind of ["touchstart", "touchend", "pointerdown", "pointerup", "click"]) document.addEventListener(kind, (e) => heard.push([kind, (e.target as Element).id || (e.target as Element).tagName, Math.round((e as MouseEvent).clientX), Math.round((e as MouseEvent).clientY)]), true); });
const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: unknown[] }).heard.splice(0));
test("low", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/"); await add(page, Array.from({ length: 30 }, () => [300, 200] as const));
  await page.getByRole("button", { name: "All photos" }).click(); await page.waitForTimeout(500);
  for (const height of [844, 300, 60, 100, 844]) { await page.setViewportSize({ width: 390, height }); for (const wait of [50, 1000]) { await page.waitForTimeout(wait); say("low", height, wait, await page.evaluate(() => { const list = document.querySelector("#photo-list")!; const dialog = list.closest("[role=dialog], dialog, ui-dialog"); return [innerHeight, list.clientHeight, getComputedStyle(list).height, dialog?.clientHeight, dialog?.tagName]; })); } }
});
for (const scale of [1, 3]) test.describe(`phone ${scale}`, () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 }, deviceScaleFactor: scale });
  test(`tap ${scale}`, async ({ page }) => {
    await page.goto("/"); await add(page, [[3000, 2000]]); await page.waitForTimeout(1500);
    await page.getByRole("button", { name: "All photos" }).tap(); await page.waitForTimeout(800); await hear(page);
    const { x, y, width } = (await page.locator("#photo-list").boundingBox())!; const cell = (width - 44) / 3;
    const [atX, atY] = [x + 12 + cell - 19, y + 8 + (cell * 0.85 + cell * 2 / 3) / 2 - 19];
    say("list", [x, y, width], "tap at", [atX, atY], await page.evaluate(([atX, atY]) => { const button = document.querySelector("#look-closer") as HTMLElement; const box = button.getBoundingClientRect(); const list = document.querySelector("#photo-list")!; return [button.hidden, box.x, box.y, box.width, box.height, document.elementFromPoint(atX!, atY!)?.id, list.clientWidth, (list as HTMLElement).offsetWidth]; }, [atX, atY]));
    for (let i = 0; i < 2; i++) { await page.touchscreen.tap(atX, atY); await page.waitForTimeout(1500); say("heard", await heard(page), await page.evaluate(() => [document.querySelectorAll("#look-photos [data-photo=large]").length, (document.querySelector("#look-closer") as HTMLElement).hidden])); }
  });
});
test("note", async ({ page }) => {
  await page.goto("/"); await add(page, [[2400, 2400], [320, 320]]); await page.waitForTimeout(1000);
  await page.locator("aside > details > summary", { hasText: "Size" }).click();
  await page.getByRole("radio", { name: "Your own", exact: true }).click(); await page.getByRole("radio", { name: "Centimeters" }).click();
  for (const [name, value] of [["Width", "20"], ["Height", "15"]] as const) { const field = page.getByLabel(name, { exact: true }).first(); await field.fill(value); await field.press("Enter"); }
  await hear(page);
  for (const size of [[320, 568], [375, 320]] as const) {
    await resizeWindow(page, { width: size[0], height: size[1] }); await page.getByRole("button", { name: "Export" }).click(); await page.waitForTimeout(500);
    await page.evaluate(() => { document.querySelector("#faces-note")!.textContent = "3 photos don’t show everybody."; document.querySelector("#text-note")!.textContent = "The text “Summer” is hard to read on its background."; });
    const look = () => page.evaluate(() => { const go = [...document.querySelectorAll("button")].find((b) => b.textContent!.includes("Note below"))!; const dialog = document.querySelector("#print-note")!.closest("[role=dialog], ui-dialog-content, dialog")!; const top = (id: string) => Math.round(document.querySelector(id)!.getBoundingClientRect().top);
      return { go: [go.hidden, ...Object.values(go.getBoundingClientRect().toJSON()).slice(0, 4)], tops: ["#print-note", "#faces-note", "#text-note", ".dialog-buttons"].map(top), active: document.activeElement!.id || document.activeElement!.tagName, scroll: [dialog.tagName, dialog.scrollTop, dialog.scrollHeight, dialog.clientHeight] }; });
    for (let i = 0; i < 4; i++) { await page.waitForTimeout(300); say("note", size, i, await look()); const go = page.getByRole("button", { name: "Note below" }); if (await go.isHidden()) break; const b = (await go.boundingBox())!; await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(1200); say("clicked", await heard(page), await look()); }
    await page.keyboard.press("Escape");
  }
});
