/** In WebKit: is a collage still whole after a restart of the browser when it was copied, or opened from a file, and another one was deleted? */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webkit } from "@playwright/test";
import type { Page } from "@playwright/test";
import { preview } from "vite";
import { generatePhotos } from "../e2e/generated-photos.ts";

const server = await preview({ preview: { port: 0 }, logLevel: "error" });
const address = server.resolvedUrls!.local[0]!;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const kept = (page: Page) => page.waitForFunction(() => document.querySelector("#keeping")?.textContent === "Kept on this device", undefined, { timeout: 60_000 });
const shows = (page: Page, count: number) => page.waitForFunction((text) => document.querySelector("#photo-count")?.textContent === text, `${count} photos`, { timeout: 20_000 });
const rows = (page: Page) => page.locator("#kept-collages li");
const startNew = async (page: Page) => {
  const loaded = page.waitForEvent("load", { timeout: 8000 }).catch(() => undefined);
  await page.locator("#new-collage").click();
  await loaded;
  await page.locator("#empty").waitFor();
  await wait(1000);
};
const ids = (page: Page) => page.evaluate(() => new Promise<string[]>((resolve) => {
  const opening = indexedDB.open("quilto");
  opening.onsuccess = () => {
    const all = opening.result.transaction("collages").objectStore("collages").getAllKeys();
    all.onsuccess = () => {
      opening.result.close();
      resolve((all.result as string[]).map((id) => id.slice(0, 4)));
    };
  };
}));
const add = async (page: Page, count: number, name: string) => {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c04030", "#3060c0", "#30a060", "#d0a020"].slice(0, count).map((color, i) => ({ name: `${name}-${i}.jpg`, color, width: 1600, height: 1200 }))));
  await shows(page, count);
  await page.waitForTimeout(1500);
  await kept(page);
};
const save = async (page: Page) => {
  await page.locator("#export").click();
  const downloaded = page.waitForEvent("download", { timeout: 20_000 }).then(() => "saved", () => undefined);
  await page.locator("#save-picture").click();
  return (await downloaded) ?? `NOT SAVED: ${await page.locator("#saving-result-text").textContent()} | ${await page.locator("#status").textContent()}`;
};

/** Each leaves a collage with 3 photos, and one with 2 that is deleted for good. */
const ways: Record<string, (page: Page) => Promise<void>> = {
  async "a copy, then the first one is deleted"(page) {
    await add(page, 3, "a");
    await startNew(page);
    await rows(page).getByRole("button", { name: /^Make a copy/ }).click();
    await page.waitForFunction(() => document.querySelectorAll("#kept-collages li").length === 2 || document.querySelector("#photo-count")?.textContent === "3 photos", undefined, { timeout: 20_000 });
    await wait(1500);
    if ((await rows(page).count()) < 2) await startNew(page); // It was opened.
    await rows(page).nth(1).waitFor();
    await rows(page).last().getByRole("button", { name: /^Delete/ }).click();
    await wait(13_000);
  },
  async "a copy, deleted at once by a reload"(page) {
    await add(page, 3, "a");
    await startNew(page);
    await rows(page).getByRole("button", { name: /^Make a copy/ }).click();
    await page.waitForFunction(() => document.querySelectorAll("#kept-collages li").length === 2 || document.querySelector("#photo-count")?.textContent === "3 photos", undefined, { timeout: 20_000 });
    await wait(1500);
    if ((await rows(page).count()) < 2) await page.locator("#new-collage").click(); // It was opened.
    await rows(page).nth(1).waitFor();
    await rows(page).last().getByRole("button", { name: /^Delete/ }).click();
    await wait(100);
    await page.reload(); // A start removes it.
    await wait(3000);
  },
  async "New, then another one is deleted"(page) {
    await add(page, 2, "b");
    await startNew(page);
    await add(page, 3, "a");
    await startNew(page);
    await rows(page).filter({ hasText: "2 photos" }).getByRole("button", { name: /^Delete/ }).click();
    await wait(13_000);
  },
  async "opened from a file, then the first one is deleted"(page) {
    await add(page, 3, "a");
    await page.locator("#export").click();
    const [file] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), page.locator("#save-collage-file").click()]);
    const path = join(tmpdir(), `${Date.now()}.quilto`);
    await file.saveAs(path);
    await page.keyboard.press("Escape");
    await page.getByRole("radio", { name: "Grid", exact: true }).click(); // Otherwise the kept one opens.
    await wait(3000);
    await startNew(page);
    await page.locator("#choose-photos").setInputFiles(path).catch(() => page.locator("input[type=file]").last().setInputFiles(path));
    await shows(page, 3);
    await wait(5000);
    await startNew(page);
    await rows(page).nth(1).waitFor();
    await rows(page).first().getByRole("button", { name: /^Delete/ }).click();
    await wait(13_000);
  },
};

/** Opens the collage that is left, and saves its picture. */
async function look(page: Page): Promise<{ result: string; start: string }> {
    await wait(3000);
    const count = await rows(page).count();
    if ((await page.locator("#photo-count").textContent()) !== "3 photos" && count > 0) await rows(page).first().getByRole("button").first().click();
    await shows(page, 3).catch(() => {});
    await wait(1500);
    const start = `${await page.locator("#photo-count").textContent()}, note "${(await page.locator("#kept-note-text").textContent())?.trim()}", ${count} others`;
    const result = (await page.locator("#photo-count").textContent()) === "3 photos" ? await save(page) : `NOT OPENED: ${await page.locator("#status").textContent()}`;
  return { result, start };
}

const tally: Record<string, Record<string, number>> = {};
for (let session = 1; session <= Number(process.argv[2]); session++) for (const [name, make] of Object.entries(ways).filter(([name]) => name.includes(process.argv[3] ?? ""))) {
  const folder = await mkdtemp(join(tmpdir(), "copies-"));
  let result = "";
  try {
    let context = await webkit.launchPersistentContext(folder, { viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    let page = context.pages()[0] ?? (await context.newPage());
    page.on("dialog", (dialog) => void dialog.accept());
    await page.goto(address);
    const first: string[] = [];
    void page.waitForFunction(() => document.querySelector("#keeping")?.textContent === "Kept on this device", undefined, { timeout: 60_000 }).then(() => ids(page)).then((all) => first.push(...all)).catch(() => {});
    await make(page);
    const left = `first ${first}, left ${await ids(page)}`;
    await page.reload();
    const before = await look(page);
    await context.close();
    await wait(1000);
    context = await webkit.launchPersistentContext(folder, { viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    page = context.pages()[0] ?? (await context.newPage());
    await page.goto(address);
    const after = await look(page);
    result = `before a restart ${before.result}, after ${after.result}`;
    const start = `${before.start} | ${after.start}, ${left}`;
    console.log(`${session} ${name}: ${result} (${start})`);
    await context.close();
  } catch (error) {
    result = "trial failed";
    console.log(`${session} ${name}: TRIAL FAILED ${String(error).slice(0, 400)}`);
  }
  const short = result.replace(/: [^,]*/g, "");
  (tally[name] ??= {})[short] = (tally[name]![short] ?? 0) + 1;
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {});
}
console.log("TALLY", JSON.stringify(tally, undefined, 1));
process.exit(0);
