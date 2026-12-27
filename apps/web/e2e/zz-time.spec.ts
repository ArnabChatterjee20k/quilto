import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
const isChromium = !process.env["QUILTO_BROWSER"];
test.use({ ...(isChromium && { channel: "chromium" }), launchOptions: { args: isChromium ? ["--enable-unsafe-swiftshader"] : [], ignoreDefaultArgs: ["--disable-back-forward-cache"] } });

test("PROBE times", async ({ page, context }) => {
  test.setTimeout(500_000);
  await context.addInitScript(() => {
    const seen: { at: number; what: string }[] = [];
    Object.assign(window, { seen });
    let last = performance.now();
    setInterval(() => { const now = performance.now(); if (now - last > 400) seen.push({ at: Math.round(last), what: `still ${Math.round(now - last)}` }); last = now; }, 20);
    const time = (owner: object, name: string) => {
      const before = (owner as Record<string, (...all: unknown[]) => unknown>)[name]!;
      (owner as Record<string, unknown>)[name] = function (this: unknown, ...all: unknown[]) {
        const start = performance.now();
        try { return before.apply(this, all); } finally { const took = performance.now() - start; if (took > 150) seen.push({ at: Math.round(start), what: `${name} ${Math.round(took)}` }); }
      };
    };
    time(HTMLCanvasElement.prototype, "getContext");
    for (const name of ["linkProgram", "compileShader", "getProgramParameter", "getShaderParameter", "getParameter", "getExtension", "readPixels", "texImage2D", "texSubImage3D", "texStorage3D", "drawArraysInstanced", "drawArrays", "finish", "flush", "getError", "clientWaitSync", "getUniformLocation", "getActiveUniform", "checkFramebufferStatus"]) time(WebGL2RenderingContext.prototype, name);
    time(CanvasRenderingContext2D.prototype, "drawImage"); time(CanvasRenderingContext2D.prototype, "getImageData");
    let count = "";
    const look = () => { const now = document.querySelector("#photo-count")?.textContent ?? ""; if (now !== count) seen.push({ at: Math.round(performance.now()), what: `count ${now}` }); count = now; };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.route("**/other", (route) => route.fulfill({ contentType: "text/html", body: "<!DOCTYPE html><p>Another page</p>" }));
  const say = async (name: string, of: Page) => {
    const start = Date.now();
    await expect(of.locator("#photo-count")).toHaveText("2 photos", { timeout: 100_000 });
    await of.waitForTimeout(6000);
    console.log("PROBE", name, Date.now() - start - 6000, await of.evaluate(() => {
      const [{ responseEnd, domInteractive, domContentLoadedEventEnd, type }] = performance.getEntriesByType("navigation") as [PerformanceNavigationTiming];
      return JSON.stringify({ type, responseEnd: Math.round(responseEnd), interactive: Math.round(domInteractive), loaded: Math.round(domContentLoadedEventEnd), seen: (window as unknown as { seen: { at: number; what: string }[] }).seen.map(({ at, what }) => `${at} ${what}`).join(" | ") });
    }));
  };
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 40_000 });
  for (let i = 0; i < 2; i++) { await page.reload(); await say("alone", page); }
  const second = await context.newPage();
  await second.addInitScript(() => sessionStorage.setItem("collage", "a new one"));
  await second.goto("/");
  await second.waitForTimeout(8000);
  for (let i = 0; i < 2; i++) { await page.bringToFront(); await page.reload(); await say("beside another tab", page); }
  const other = new URL("/other", page.url()).href;
  for (let i = 0; i < 2; i++) {
    await page.evaluate((other) => void setTimeout(() => (location.href = other)), other);
    await page.waitForURL(other);
    await page.waitForTimeout(1000);
    await page.evaluate(() => void setTimeout(() => history.back()));
    await say("after Back, beside another tab", page);
  }
  await second.close();
  await page.waitForTimeout(2000);
  await page.reload();
  await say("alone again", page);
});
