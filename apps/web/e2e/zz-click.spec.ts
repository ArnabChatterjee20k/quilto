import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
for (const count of [4, 40]) for (const delay of [0, 100, 400, 1500])
test(`click ${count} ${delay}`, async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const log: string[] = []; Object.assign(window, { log });
    const name = (node: any) => node instanceof Element ? `${node.tagName}${node.id ? "#" + node.id : ""}.${String(node.className?.baseVal ?? node.className).slice(0, 20)}[${(node as any).ariaLabel ?? node.textContent?.trim().slice(0, 12)}]${node.isConnected ? "" : " GONE"}` : String(node);
    for (const type of ["pointerdown", "pointerup", "pointercancel", "click", "change", "focusin", "scroll"]) addEventListener(type, (event) => log.push(`${Math.round(performance.now())} ${type} ${name(event.target)} ${(event as any).clientX ?? ""},${(event as any).clientY ?? ""}`), true);
  });
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color: ["#c03030", "#30a050"][i % 2]! }))));
  await page.waitForTimeout(4000);
  await page.evaluate(() => { for (const d of document.querySelectorAll<HTMLDetailsElement>("aside > details")) { d.removeAttribute("name"); d.open = true; } });
  await page.waitForTimeout(500);
  const butter = page.locator("#background-choices").getByRole("radio", { name: "Butter" }).first();
  for (const way of ["force", "normal"]) {
    await page.getByRole("radio", { name: "Pattern", exact: true }).click();
    await page.locator("#background-choices").getByRole("radio", { name: "Dots" }).first().click({ force: true });
    await page.waitForTimeout(1000);
    await page.evaluate(() => void ((window as any).log.length = 0));
    await page.getByRole("radio", { name: "Gradient", exact: true }).click();
    if (delay) await page.waitForTimeout(delay);
    await butter.click({ force: way === "force" }).catch((error) => console.log("LOST error", String(error).slice(0, 200)));
    const at = await page.evaluate(() => { const r = [...document.querySelectorAll<HTMLInputElement>("#background-choices input")].find((i) => (i.ariaLabel ?? i.closest("label")?.textContent ?? "").includes("Butter"))!.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return `${r.x},${r.y} over: ${e?.tagName}#${e?.id}.${e?.className}`; });
    console.log(`LOST ${count} photos, ${delay} ms, ${way}: ${await butter.isChecked() ? "chosen" : "MISSED"}; ${at}; ${JSON.stringify(await page.evaluate(() => (window as any).log.slice(0, 24)))}`);
  }
});
