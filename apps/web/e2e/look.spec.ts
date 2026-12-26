import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { test } from "@playwright/test";
const folder = new URL("./drawn/", import.meta.url);
const files = readdirSync(folder).sort();
const photos = (count: number) => Array.from({ length: count }, (_, i) => { const name = files[i % files.length]!; return { name: `${i}-${name}`, mimeType: "image/jpeg", buffer: Buffer.concat([readFileSync(new URL(name, folder)), Buffer.from(`${i}`)]) }; });
mkdirSync("test-results/look", { recursive: true });
for (const [width, height] of [[390, 844], [1280, 800]] as const) for (const count of [12, 40, 130, 1000])
  test.describe(`${width} ${count}`, () => {
    test.use({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500, deviceScaleFactor: width < 500 ? 2 : 1 });
    test("look", async ({ page }) => {
      test.setTimeout(400_000);
      const shot = (name: string) => page.screenshot({ path: `test-results/look/${width}-${count}-${name}.png` });
      page.on("console", (message) => console.log(message.type(), message.text()));
      page.on("pageerror", (error) => console.log("PAGEERROR", error));
      await page.goto("/");
      await page.locator("#choose-photos").setInputFiles(photos(count));
      await page.waitForFunction(() => /Added/.test(document.querySelector("#status")!.textContent!), undefined, { timeout: 200_000 });
      const quiet = async () => { await page.waitForTimeout(2500); };
      const click = (selector: string) => page.locator(selector).first().evaluate((element: HTMLElement) => element.click());
      const pick = (group: string, value: string) => page.locator(group).evaluate((element: any, value) => { const item = element.querySelector(`[value="${value}"]`); (item.querySelector("[role=radio],input,button") ?? item).click(); }, value);
      await quiet();
      if (width < 500) { await page.locator("#layout").evaluate((e) => e.closest("details")!.setAttribute("open", "")); }
      else await click("aside > details > summary:has-text('Layout')");
      await pick("#layout", "shape"); await quiet(); await shot("heart");
      await pick("#shape-form", "star"); await quiet(); await shot("star");
      await pick("#shape-form", "letters"); await quiet(); await shot("example");
      for (const words of ["A♥M", "2026"]) {
        await page.locator("#shape-words").evaluate((field: HTMLInputElement, words) => { field.value = words; field.dispatchEvent(new InputEvent("input", { bubbles: true })); field.dispatchEvent(new FocusEvent("blur")); }, words);
        await quiet(); await shot(words);
      }
      for (const preset of ["sweetheart", "big-number"]) { await pick("#preset-strip", preset); await quiet(); await shot(preset); }
      await page.locator(`#preset-strip [value=big-number]`).scrollIntoViewIfNeeded().catch(() => {}); await quiet(); await shot("strip");
      await pick("#frame", "none"); await quiet(); await shot("no-frame");
      for (const frame of ["framed", "paper", "stamp"]) { await pick("#frame", frame); await quiet(); await shot(`frame-${frame}`); }
      const opened = await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => /settings|layout|edit/i.test(b.id + b.textContent)).map((b) => `${b.id} ${b.textContent!.trim()}`));
      writeFileSync(`test-results/look/${width}-${count}.txt`, opened.join("\n"));
    });
  });
