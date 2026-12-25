import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const NAME = "before";
for (let round = 0; round < 32; round++)
  test(`many ${round}`, async ({ playwright, baseURL, browserName }) => {
    test.setTimeout(300_000);
    const isImport = round % 4 === 3;
    const context = await playwright[browserName].launchPersistentContext(await mkdtemp(join(tmpdir(), "quilto-many-")), { baseURL: baseURL! });
    const page = await context.newPage();
    page.on("dialog", (dialog) => void dialog.accept());
    await page.goto("/");
    const add = (count: number, from: number) => generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${from + i}.jpg`, width: 600, height: 700, color: ["#c03030", "#30a050", "#3060d0"][i % 3]!, topColor: `#${(0x100000 + (from + i) * 4099).toString(16)}` })));
    await page.locator("#choose-photos").setInputFiles(await add(3, 0));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    let reloads = 0, isStuck = false, kept = 0;
    for (; reloads < 40 && !isStuck; reloads++) {
      const next = ["Mosaic", "Grid", "Rows"][reloads % 3]!;
      if (isImport) {
        await page.locator("#choose-photos").setInputFiles(await add(6, 3 + reloads * 6));
        await page.waitForTimeout(Math.random() * 600);
      } else await page.getByRole("radio", { name: next, exact: true }).click();
      await page.reload();
      isStuck = await expect(page.locator("#photo-count")).toHaveText(isImport ? /^([3-9]|\d\d+) photos$/ : "3 photos", { timeout: 6000 }).then(() => false, () => true);
      if (!isStuck && !isImport && await page.getByRole("radio", { name: next, exact: true }).getAttribute("aria-checked") === "true") kept++;
    }
    console.log(`MANY ${NAME} ${isImport ? "import" : "click"}: ${isStuck ? "STUCK after" : "fine,"} ${reloads} reloads${isImport ? "" : `, last click kept ${kept}`}; ${await page.locator("#photo-count").textContent()}`);
    await context.close();
  });
