import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
test("spread", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 4 }, (_, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color: "#c03030" }))));
  await page.waitForTimeout(3000);
  await page.evaluate(() => { for (const d of document.querySelectorAll<HTMLDetailsElement>("aside > details")) { d.removeAttribute("name"); d.open = true; } });
  await page.getByRole("radio", { name: "Gradient", exact: true }).click();
  for (const force of [true, false]) {
    const say = async (when: string) => console.log(`SPREAD ${force} ${when}`, JSON.stringify(await page.evaluate(() => ({ visible: ["spread", "angle"].map((id) => document.getElementById(`background-${id}`)!.checkVisibility()), hidden: document.getElementById("background-spread")!.hidden, checked: [...document.querySelectorAll<HTMLInputElement>("#background-choices input:checked")].map((i) => i.getAttribute("aria-label") ?? i.value), count: document.querySelectorAll("#background-choices input").length }))));
    const butter = page.locator("#background-choices").getByRole("radio", { name: "Butter" });
    await say("before");
    console.log("SPREAD found", await butter.count(), JSON.stringify(await butter.first().boundingBox()));
    await butter.first().click({ force }).catch((e) => console.log("SPREAD error", String(e).slice(0, 300)));
    await page.waitForTimeout(500); await say("after click");
    await butter.first().dispatchEvent("click"); await page.waitForTimeout(500); await say("after event");
    await page.getByRole("radio", { name: "Color", exact: true }).click(); await page.getByRole("radio", { name: "Gradient", exact: true }).click();
  }
});
