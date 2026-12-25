import { test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
const say = (...words: unknown[]) => console.log("DBG", ...words.map((word) => typeof word === "string" ? word : JSON.stringify(word)));
const fonts = (page: Page) => page.evaluate(async () => {
  const load = await document.fonts.load("700 96px quilto-montserrat", "Summer").then((faces) => faces.map(({ status, unicodeRange }) => [status, unicodeRange.slice(0, 12)]), String);
  return { load, check: document.fonts.check("700 96px quilto-montserrat", "Summer"), all: Array.from(document.fonts).filter((f) => f.status !== "unloaded").map((f) => `${f.family} ${f.status} ${f.unicodeRange.slice(0, 10)}`),
    entries: performance.getEntriesByType("resource").filter(({ name }) => name.includes("woff2")).map((e) => { const r = e as PerformanceResourceTiming; return [r.name.split("/").at(-1), r.transferSize, r.decodedBodySize, r.initiatorType, Math.round(r.duration)]; }) };
});
for (const way of ["none", "abort", "abort-earlier", "never"] as const) test(`fonts ${way}`, async ({ page }) => {
  const seen: string[] = [];
  page.on("request", (request) => request.url().includes("woff2") && seen.push("asked " + request.url().split("/").at(-1)));
  page.on("requestfailed", (request) => request.url().includes("woff2") && seen.push("failed " + request.url().split("/").at(-1)));
  const hold = () => page.route(/montserrat.*woff2/, (route) => { seen.push("ROUTED"); return way === "never" ? undefined : route.abort(); });
  if (way === "abort-earlier") await hold();
  await page.goto("/");
  say(way, "at start", await page.evaluate(() => Array.from(document.fonts).map((f) => `${f.family} ${f.status}`)));
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "a.jpg", width: 900, height: 700, color: "#305080" }]));
  await page.waitForTimeout(1500);
  say(way, "before the hold", seen);
  if (way === "abort" || way === "never") await hold();
  await page.locator("#text-section > summary").click();
  await page.locator("#add-text").click();
  await page.keyboard.type("Summer 2026");
  await page.waitForTimeout(3000);
  say(way, "after", seen, way === "never" ? await page.evaluate(() => [document.fonts.check("700 96px quilto-montserrat", "Summer"), Array.from(document.fonts).map((f) => `${f.family} ${f.status}`)]) : await fonts(page));
});
test("sizes", async ({ page }) => {
  await page.goto("/");
  for (const [width, height] of [[390, 60], [375, 320], [320, 480], [568, 320]] as const) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(300);
    say("asked", width, height, await page.evaluate(() => [innerWidth, innerHeight, document.documentElement.clientHeight, visualViewport!.height]));
  }
});
test.describe("phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
  test("media", async ({ page }) => { await page.goto("/"); say("media", await page.evaluate(() => ["(hover: none)", "(hover: hover)", "(pointer: coarse)", "(any-pointer: coarse)", "(any-hover: hover)"].map((q) => [q, matchMedia(q).matches]))); });
});
