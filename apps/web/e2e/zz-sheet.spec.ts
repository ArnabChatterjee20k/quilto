import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
test.use({ storageState: { cookies: [], origins: [] } });
const up = (i: number) => ({ name: `up${i}.jpg`, width: 800, height: 1200, color: ["#d9c7a8", "#9db4a6", "#c79a86"][i % 3]!, topColor: ["#bcd3de", "#e4d9c3", "#a9c1cf"][i % 3]!, face: [0.5, 0.27, 0.13] as const });
const wide = (i: number) => ({ name: `wide${i}.jpg`, width: 1200, height: 800, color: "#8fae7a", topColor: "#b9d6e8", faces: [[0.3, 0.42, 0.07], [0.68, 0.42, 0.07]] as const });
const square = { name: "square.jpg", width: 1000, height: 1000, color: "#c9a0a6", topColor: "#ead9c9", face: [0.5, 0.36, 0.13] as const };
const cases = { upright: [up(0)], wide: [wide(0)], square: [square], two: [up(0), wide(1)], "two-upright": [up(0), up(1)], three: [up(0), wide(1), square] };
for (const [device, viewport] of [["phone", { width: 390, height: 844 }], ["computer", { width: 1280, height: 800 }]] as const) for (const [name, specs] of Object.entries(cases)) test(`${device} ${name}`, async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize(viewport);
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, specs as never));
  await page.waitForFunction(() => performance.getEntriesByName("import-finished").length > 0, undefined, { timeout: 60_000 });
  await page.waitForFunction(() => document.querySelector("#preset-strip")!.hasAttribute("data-for-you") && !document.querySelector("#preset-strip")!.hasAttribute("data-looking"), undefined, { timeout: 60_000 }).catch(() => console.log("SHEET no suggestions"));
  await page.waitForTimeout(6000);
  console.log("SHEET", device, name, JSON.stringify(await page.evaluate(() => { const strip = document.querySelector("#preset-strip") as any; return { left: strip.scrollLeft, chosen: strip.value, row: [...strip.children].filter((c: any) => !c.hidden && c.ariaLabel).map((c: any) => c.ariaLabel) }; })));
  await page.screenshot({ path: `${process.env.SHEET ?? "sheet"}/${device}-${name}.png` });
});
