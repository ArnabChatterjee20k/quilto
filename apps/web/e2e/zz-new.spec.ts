import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
for (let round = 0; round < 40; round++)
test(`new ${round}`, async ({ page }) => {
  test.setTimeout(90_000);
  page.on("dialog", (dialog) => { console.log("NEW dialog", dialog.type(), dialog.message()); void dialog.accept(); });
  await page.addInitScript(() => {
    const began = performance.now(); let last = "";
    const look = () => {
      const say = `${document.querySelector("#photo-count")?.textContent}, ${document.querySelector("#keeping")?.textContent}, empty ${(document.querySelector("#empty") as HTMLElement | null)?.hidden ? "hidden" : "shown"}, ${[...document.querySelectorAll("[role=dialog], dialog[open]")].filter((d) => d.getClientRects().length).map((d) => d.textContent!.trim().slice(0, 40))}`;
      if (say !== last) { last = say; const log = JSON.parse(sessionStorage.getItem("log") ?? "[]"); log.push(`${Math.round(performance.now() - began)}: ${say}`); sessionStorage.setItem("log", JSON.stringify(log.slice(-25))); }
      requestAnimationFrame(look);
    };
    addEventListener("DOMContentLoaded", look);
  });
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [0, 1].map((i) => ({ name: `first-${i}.jpg`, width: 600, height: 400, color: ["#c03030", "#30a050"][i]! }))));
  await page.waitForFunction(() => document.querySelector("#photo-count")?.textContent === "2 photos");
  const began = Date.now();
  await page.locator("#new-collage").click();
  const clicked = Date.now() - began;
  const isThere = await page.locator("#empty").waitFor({ state: "visible", timeout: 40_000 }).then(() => true, () => false);
  const took = Date.now() - began;
  console.log(`NEW ${round} ${isThere ? "" : "NEVER "}clicked ${clicked} ms, there after ${took} ms ${took > 2500 ? JSON.stringify(await page.evaluate(() => sessionStorage.getItem("log"))) : ""}`);
});
