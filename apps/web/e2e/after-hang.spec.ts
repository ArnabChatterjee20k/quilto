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

for (let round = 0; round < 8; round++)
  test(`after it hangs ${round}`, async ({ playwright, baseURL, browserName }) => {
    test.setTimeout(400_000);
    const folder = await mkdtemp(join(tmpdir(), "quilto-hang-"));
    const open = () => playwright[browserName].launchPersistentContext(folder, { baseURL: baseURL! });
    let context = await open();
    const page = await context.newPage();
    const isBack = (timeout: number) => expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout }).then(() => true, () => false);
    await page.goto("/");
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 700, color }))));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    let reloads = 0;
    for (; reloads < 40; reloads++) {
      await page.getByRole("radio", { name: ["Mosaic", "Grid", "Rows"][reloads % 3]!, exact: true }).click();
      await page.reload();
      if (!(await isBack(5000))) break;
    }
    const say = (text: string) => console.log(`HANG ${round} ${text}`);
    say(`${reloads} reloads in order`);
    if (reloads === 40) return void (await context.close());
    const files = async () => (await readdir(folder, { recursive: true })).filter((name) => /IndexedDB/i.test(name));
    say(`while it hangs, beside it\n    ${await ask(context, LOOK)}`);
    await context.close();
    await new Promise((resolve) => setTimeout(resolve, 2000));
    for (const name of await files()) {
      const { size, isFile } = await stat(join(folder, name)).then((found) => ({ size: found.size, isFile: found.isFile() }));
      if (isFile) say(`file ${name.split("/").slice(-2).join("/").slice(-90)} ${size}`);
    }
    context = await open();
    say(`browser started anew\n    ${await ask(context, LOOK)}`);
    await context.close();
    context = await open();
    say(`anew again, only collages\n    ${await ask(context, `const keys = await inTime("keys", () => of("collages").getAllKeys()); if (Array.isArray(keys)) for (const key of keys) { await inTime("get", () => of("collages").get(key), 20000); }`)}`);
    await context.close();
    context = await open();
    const later = await context.newPage();
    await later.goto("/");
    say(`the app: ${await expect(later.locator("#photo-count")).toHaveText("3 photos", { timeout: 60_000 }).then(() => "back", () => "not back in a minute")}: ${await later.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 200))}`);
    await context.close();
  });
