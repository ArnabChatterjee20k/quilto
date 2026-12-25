import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

for (let round = 0; round < 25; round++)
  test(`a change and a reload at once ${round}`, async ({ page }) => {
    test.slow();
    await page.goto("/");
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 700, color }))));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    await page.getByRole("radio", { name: "Mosaic" }).click();
    await page.reload();
    const began = Date.now();
    const seen: string[] = [];
    let last = "";
    while (Date.now() - began < 12_000) {
      const state = await page.evaluate(async () => JSON.stringify({ count: document.querySelector("#photo-count")!.textContent, empty: document.querySelector("#empty")!.getClientRects().length > 0, mosaic: document.querySelector('[role=radio][value=mosaic]')?.getAttribute("aria-checked"), list: document.querySelector("#kept-collages")!.textContent!.replace(/\s+/g, " ").slice(-40), locks: await navigator.locks.query().then(({ held, pending }) => [held!.length, pending!.length]) }));
      if (state !== last) seen.push(`${Date.now() - began} ms ${last = state}`);
      if (state.includes('"count":"3 photos"') && Date.now() - began > 2000) break;
      await page.waitForTimeout(100);
    }
    console.log(`RELOAD ${round}: ${seen.join(" | ")}`);
  });
