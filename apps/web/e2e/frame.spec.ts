import { mkdtemp, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

/** Asks the storage step by step, on a page without the app. */
async function ask(context: BrowserContext, code: string): Promise<string> {
  const page = await context.newPage();
  await page.route("**/plain", (route) => route.fulfill({ contentType: "text/html", body: "plain" }));
  await page.goto("/plain");
  const said = await page.evaluate(`(async () => {
    const said = [];
    const inTime = (what, ask, ms = 4000) => new Promise((done) => {
      const began = performance.now();
      const say = (text) => { said.push(what + ": " + text + " (" + Math.round(performance.now() - began) + " ms)"); };
      const timer = setTimeout(() => { say("NO ANSWER"); done("no answer"); }, ms);
      try {
        const request = ask();
        request.onsuccess = () => { clearTimeout(timer); const { result } = request; say(result instanceof IDBDatabase ? "open" : result instanceof Blob ? "file of " + result.size : Array.isArray(result) ? result.length + " " + JSON.stringify(result).slice(0, 160) : JSON.stringify(result) + (result && result.data instanceof Blob ? " file of " + result.data.size : "")); done(result); };
        request.onerror = () => { clearTimeout(timer); say("error " + request.error); done("error"); };
        request.onblocked = () => say("blocked");
      } catch (error) { clearTimeout(timer); say("thrown " + error); done("error"); }
    });
    const db = await inTime("open", () => indexedDB.open("quilto"), 30000);
    if (!(db instanceof IDBDatabase)) return said.join("\\n    ");
    const of = (name, mode) => db.transaction(name, mode).objectStore(name);
    ${code}
    db.close();
    return said.join("\\n    ");
  })()`);
  await page.close();
  return said as string;
}
const LOOK = `
    for (const name of ["originals", "pictures", "collages"]) await inTime("count " + name, () => of(name).count());
    for (const name of ["originals", "pictures", "collages"]) {
      const keys = await inTime("keys of " + name, () => of(name).getAllKeys());
      if (Array.isArray(keys)) for (const key of keys) await inTime("get " + name + " " + JSON.stringify(key).slice(-20), () => of(name).get(key));
    }`;


for (let round = 0; round < 8; round += 2)
  test(`with the frame ${round}`, async ({ playwright, baseURL, browserName }) => {
    test.setTimeout(400_000);
    const isImport = round % 2 === 0;
    const context = await playwright[browserName].launchPersistentContext(await mkdtemp(join(tmpdir(), "quilto-hang-")), { baseURL: baseURL! });
    const page = await context.newPage();
    page.on("dialog", (dialog) => void dialog.accept());
    const say = (text: string) => console.log(`FRAME ${isImport ? "import" : "click"} ${text}`);
    const add = (count: number, from: number) => generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${from + i}.jpg`, width: 600, height: 700, color: ["#c03030", "#30a050", "#3060d0"][i % 3]!, topColor: `#${(0x100000 + (from + i) * 4099).toString(16)}` })));
    await page.goto("/");
    await page.locator("#choose-photos").setInputFiles(await add(3, 0));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    let reloads = 0, isBack = true, kept = 0;
    for (; reloads < 40 && isBack; reloads++) {
      const next = ["Mosaic", "Grid", "Rows"][reloads % 3]!;
      if (isImport) {
        await page.locator("#choose-photos").setInputFiles(await add(6, 3 + reloads * 6));
        await page.waitForTimeout(Math.random() * 600);
      } else await page.getByRole("radio", { name: next, exact: true }).click();
      await page.reload();
      isBack = await expect(page.locator("#photo-count")).toHaveText(/^([3-9]|\d\d+) photos$/, { timeout: 6000 }).then(() => true, () => false);
      if (isBack && !isImport && (await page.getByRole("radio", { name: next, exact: true }).getAttribute("aria-checked")) === "true") kept++;
    }
    const count = await page.locator("#photo-count").textContent();
    await page.locator("#choose-photos").setInputFiles(await add(2, 900));
    const isKept = await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 30_000 }).then(() => true, () => false);
    const found = await ask(context, `
          for (const name of ["originals", "pictures", "collages"]) await inTime("count " + name, () => of(name).count());
          for (const name of ["originals", "pictures", "collages"]) await inTime("write " + name, () => of(name, "readwrite").put(new Blob(["x"]), "probe"));`);
    say(`${isBack ? "fine" : "NOT BACK"} after ${reloads} reloads, ${isImport ? "" : `last click kept ${kept}, `}${count}, 2 more kept: ${isKept}, storage ${found.includes("NO ANSWER") ? "HANGS" : "answers"}; it says "${await page.locator("#keeping").textContent()}": ${await page.locator("#kept-note-text").textContent()} ${found.replace(/\n/g, ";").slice(0, 160)}`);
    await context.close();
  });
