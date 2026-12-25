import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

test("clicks", async ({ page }) => {
  await page.goto("/");
  await page.setContent(`<style>.c * { pointer-events: none } button { display:block; margin:20px }</style>
    <button id=plain>Next photo</button><button id=same>Next photo</button><button id=data>Next photo</button><button id=span><span>Next photo</span></button><button id=covered class=c><span>Next photo</span></button><button id=after>Next photo</button>
    <button id=whole>Next photo</button>`);
  await page.evaluate(() => {
    const b = (id: string) => document.getElementById(id)!;
    Object.assign(window, { clicked: [] });
    addEventListener("click", ({ target }) => (window as any).clicked.push((target as Element).id || (target as Element).tagName));
    b("same").addEventListener("mousedown", () => (b("same").textContent = "Next photo"));
    b("data").addEventListener("mousedown", () => ((b("data").firstChild as Text).data = "Next picture"));
    b("span").addEventListener("mousedown", () => (b("span").firstElementChild!.textContent = "Next photo"));
    b("covered").addEventListener("mousedown", () => (b("covered").firstElementChild!.textContent = "Next photo"));
    b("whole").addEventListener("mousedown", () => (b("whole").innerHTML = "<span>Next photo</span>"));
    b("after").addEventListener("mouseup", () => (b("after").textContent = "Next photo"));
  });
  for (const id of ["plain", "same", "data", "span", "covered", "whole", "after"]) await page.locator(`#${id}`).click();
  console.log("LOOK clicked", await page.evaluate(() => JSON.stringify((window as any).clicked)));
});

test.describe("phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
  test("tap", async ({ page }) => {
    await page.goto("/");
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "large.jpg", width: 3000, height: 2000, color: "#2050d0" }]));
    await page.locator("#photo-count").waitFor();
    console.log("LOOK pointers", await page.evaluate(() => JSON.stringify(["(pointer: coarse)", "(any-pointer: coarse)", "(hover: none)", "(any-hover: hover)"].map((q) => [q, matchMedia(q).matches]).concat([["points", navigator.maxTouchPoints as any], ["touchstart", ("ontouchstart" in window) as any]]))));
    await page.getByRole("button", { name: "All photos" }).tap();
    await page.waitForTimeout(500);
    await page.evaluate(() => { for (const t of ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "click"]) addEventListener(t, (e) => console.log("LOOK", t, (e as PointerEvent).pointerType ?? "", (e as MouseEvent).clientX, (e as MouseEvent).clientY, (e.target as Element).id || (e.target as Element).tagName), { capture: true }); });
    page.on("console", (m) => m.text().startsWith("LOOK") && console.log(m.text()));
    const { x, y, width } = (await page.locator("#photo-list").boundingBox())!;
    const cell = (width - 44) / 3;
    await page.touchscreen.tap(x + 12 + cell - 19, y + 8 + (cell * 0.85 + cell * 2 / 3) / 2 - 19);
    await page.waitForTimeout(1000);
    console.log("LOOK list", x, y, width, await page.locator("#photo-list").evaluate((l) => `${l.clientWidth} of ${(l as HTMLElement).offsetWidth}`), "open", await page.getByRole("dialog").count(), await page.locator("#all-photos").isHidden());
  });
});
