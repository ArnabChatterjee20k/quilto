/** Makes WebKit's database hang with Quilto from before #739 was mended, then opens today's Quilto in the same browser at the same address (#759). */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webkit } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "../e2e/generated-photos.ts";

const URL_OF_APP = "http://localhost:4390/";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function serve(folder: string) {
  const server = spawn(process.execPath, [join(process.cwd(), "../../node_modules/vite/bin/vite.js"), "preview", "--port", "4390", "--strictPort"], { cwd: folder, stdio: "ignore" });
  for (let i = 0; i < 50 && !(await fetch(URL_OF_APP).then((answer) => answer.ok, () => false)); i++) await wait(200);
  return async () => {
    server.kill();
    await new Promise((resolve) => server.once("exit", resolve));
  };
}
const readQuilto = () => Promise.race([new Promise((resolve) => setTimeout(resolve, 5000, "NO ANSWER")), new Promise((resolve) => {
  const opening = indexedDB.open("quilto", 1);
  opening.onerror = () => resolve(`error ${opening.error}`);
  opening.onsuccess = () => {
    const all = opening.result.transaction("collages").objectStore("collages").getAll();
    all.onsuccess = () => {
      opening.result.close();
      resolve(`${all.result.length} collages`);
    };
  };
})]);
const add = async (page: Page, count: number, name: string) => page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["red", "green", "blue"].slice(0, count).map((color, i) => ({ name: `${name}-${i}.jpg`, color, width: 1200, height: 900 }))));
const reaches = async (page: Page, what: string, text: string, timeout: number) => {
  const from = Date.now();
  const did = await page.waitForFunction(([what, text]) => document.querySelector(what!)?.textContent?.includes(text!), [what, text], { timeout }).then(() => true, () => false);
  console.log(`  ${did ? "ok" : "NOT"}: ${what} "${text}" after ${((Date.now() - from) / 1000).toFixed(1)} s`);
  if (!did) console.log("    it says:", await page.locator(what).textContent(), "| note:", await page.locator("#kept-note").textContent());
  return did;
};

for (let session = 1; session <= Number(process.argv[2]); session++) {
  const folder = await mkdtemp(join(tmpdir(), "hang-"));
  let stop = await serve(process.argv[3]!);
  let context = await webkit.launchPersistentContext(folder, { viewport: { width: 1280, height: 800 } });
  let page = context.pages()[0] ?? (await context.newPage());
  page.on("console", (message) => console.log("    page:", message.text().slice(0, 300)));
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(URL_OF_APP);
  await add(page, 3, "old");
  await reaches(page, "#keeping", "Kept on this device", 60_000);
  let hung = 0;
  for (let round = 1; round <= 60 && !hung; round++) {
    await page.getByRole("radio", { name: round % 2 ? "Grid" : "Columns", exact: true }).click();
    await page.reload();
    if (!(await page.waitForFunction(() => document.querySelector("#photo-count")?.textContent === "3 photos", undefined, { timeout: 10_000 }).then(() => true, () => false))) hung = round;
  }
  console.log(`session ${session}: ${hung ? `hung in round ${hung}` : "didn't hang in 60 rounds"}`);
  if (hung) console.log("  in the old one:", await page.evaluate(readQuilto));
  await stop();
  stop = await serve(process.cwd());
  if (hung) {
    await page.goto(URL_OF_APP);
    console.log(" today's Quilto, the first storage hangs");
    const before = await page.evaluate(readQuilto);
    console.log("  the first storage, asked by the page itself:", before);
    for (let i = 0; i < 13; i++) {
      await wait(2000);
      console.log(`  ${(i + 1) * 2} s:`, JSON.stringify(await page.evaluate(() => ["#photo-count", "#keeping", "#kept-note-text", "#status"].map((id) => document.querySelector(id)?.textContent))), "comes back:", await page.evaluate(() => document.body.innerText.includes("Opening")));
    }
    console.log("  the first storage again:", await page.evaluate(readQuilto));
    if (await reaches(page, "#kept-note", "Quilto goes on waiting", 40_000)) {
      await add(page, 2, "new");
      await reaches(page, "#kept-note", "goes into a second one until it does", 90_000);
      await reaches(page, "#keeping", "Kept on this device", 60_000);
      console.log(" after a reload");
      await page.reload();
      await reaches(page, "#photo-count", "2 photos", 60_000);
      await reaches(page, "#kept-note", "goes into a second one until it does", 5000);
    }
    await context.close();
    await wait(3000);
    context = await webkit.launchPersistentContext(folder, { viewport: { width: 1280, height: 800 } });
    page = context.pages()[0] ?? (await context.newPage());
    await page.goto(URL_OF_APP);
    console.log(" browser started anew");
    await reaches(page, "#photo-count", "3 photos", 30_000);
    await reaches(page, "#kept-note", "The collage you made meanwhile is in “Your collages” now.", 30_000);
    await page.locator("#new-collage").click();
    await reaches(page, "#kept-collages", "2 photos", 10_000);
  }
  await context.close();
  await stop();
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
