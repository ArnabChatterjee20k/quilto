import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { kept } from "./kept.ts";

// Playwright turns off that Back shows a page from the browser's memory, and the small Chromium for tests can't do it.
const isChromium = !process.env["QUILTO_BROWSER"];
test.use({ ...(isChromium && { channel: "chromium" }), launchOptions: { args: isChromium ? ["--enable-unsafe-swiftshader"] : [], ignoreDefaultArgs: ["--disable-back-forward-cache"] } });


/** What the page shows and what is stored, for a while. */
async function watch(name: string, page: Page, seconds: number): Promise<void> {
  let last = "";
  const start = Date.now();
  while (Date.now() - start < seconds * 1000) {
    const now = await Promise.race([page.evaluate(async () => {
      const stored = await Promise.race([new Promise((resolve) => {
        const opening = indexedDB.open("quilto");
        opening.onerror = () => resolve("error");
        opening.onblocked = () => resolve("blocked");
        opening.onsuccess = async () => {
          const names = [...opening.result.objectStoreNames];
          const counts = await Promise.all(names.map((name) => new Promise((done) => { const asked = opening.result.transaction(name).objectStore(name).count(); asked.onsuccess = () => done(`${name}:${asked.result}`); asked.onerror = () => done(`${name}:error`); })));
          opening.result.close();
          resolve(counts.join(" "));
        };
      }), new Promise((resolve) => setTimeout(resolve, 3000, "no answer"))]);
      const { held, pending } = await navigator.locks.query();
      const text = (selector: string) => document.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim().slice(0, 150);
      return JSON.stringify({ count: text("#photo-count"), status: text("#status"), keeping: text("#keeping"), empty: !document.querySelector<HTMLElement>("#empty")?.hidden, note: [...document.querySelectorAll<HTMLElement>(".message")].filter((message) => message.offsetParent).map((message) => message.innerText.slice(0, 200)), list: text("#kept-collages")?.slice(0, 250), stored, held: held?.map(({ name, clientId }) => `${name} ${clientId?.slice(-4)}`), pending: pending?.map(({ name }) => name), id: sessionStorage.getItem("collage"), hidden: document.hidden });
    }).catch((error: Error) => `error ${error.message.slice(0, 80)}`), new Promise<string>((resolve) => setTimeout(resolve, 8000, "the page doesn't answer"))]);
    if (now !== last) console.log("PROBE", name, Math.round((Date.now() - start) / 100) / 10, now);
    last = now;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
test("a removed photo is gone at the next start in another tab, and Back loads its page again", async ({ page, context }) => {
  test.setTimeout(400_000); context.on('console', (message) => ['warning', 'error'].includes(message.type()) && console.log('PROBE console', message.text().slice(0, 200)));
  await page.route("**/other", (route) => route.fulfill({ contentType: "text/html", body: "<p>Another page</p>" }));
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  await page.reload(); // From now on, the only files are the stored ones.
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await page.waitForTimeout(1500);
  const other = new URL("/other", page.url()).href;
  await page.evaluate((other) => void setTimeout(() => (location.href = other)), other);
  await page.waitForURL(other);
  await page.waitForTimeout(1000);

  const second = await context.newPage();
  await second.addInitScript(() => sessionStorage.setItem("collage", "a new one"));
  await second.goto("/");
  await expect(second.locator("#kept-collages li")).toHaveCount(1);
  const originals = () => second.evaluate(() => new Promise<number>((resolve) => {
    const opening = indexedDB.open("quilto");
    opening.onsuccess = () => {
      const asked = opening.result.transaction("originals").objectStore("originals").count();
      asked.onsuccess = () => {
        opening.result.close();
        resolve(asked.result);
      };
    };
  }));
  await expect.poll(originals).toBe(2);
  await page.evaluate(() => void setTimeout(() => history.back()));
  await watch("removed: first", page, 50);
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await expect(page.locator("#undo")).toBeDisabled();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
});

for (const isDeleted of [false, true])
  test(`after Back, a collage that another tab ${isDeleted ? "deleted" : "opened"} meanwhile isn't written over`, async ({ page, context }) => {
    test.setTimeout(400_000); context.on('console', (message) => ['warning', 'error'].includes(message.type()) && console.log('PROBE console', message.text().slice(0, 200)));
    await page.route("**/other", (route) => route.fulfill({ contentType: "text/html", body: "<p>Another page</p>" }));
    await page.goto("/");
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color }))));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    const other = new URL("/other", page.url()).href;
    await page.evaluate((other) => void setTimeout(() => (location.href = other)), other);
    await page.waitForURL(other);
    await page.waitForTimeout(1000);

    const second = await context.newPage();
    await second.goto("/");
    await second.waitForTimeout(4000);
    // Where the first page is gone for good, a new tab opens its collage at once.
    const isOpenThere = !(await second.locator("#collage").isHidden());
    if (isOpenThere && isDeleted) await second.locator("#new-collage").click();
    if (!isDeleted) {
      if (!isOpenThere) await second.locator("#kept-collages li button").first().click();
      await expect(second.locator("#photo-count")).toHaveText("2 photos");
      await second.getByRole("radio", { name: "Patchwork", exact: true }).click();
      await second.waitForTimeout(1500);
    } else {
      await second.getByRole("button", { name: /^Delete/ }).click();
      await expect(second.locator("#kept-collages")).toContainText("Deleted");
    }
    await page.evaluate(() => void setTimeout(() => history.back()));
    await watch(`${isDeleted}: first`, page, 25);
    await expect(page.locator("#kept-collages")).toContainText(isDeleted ? "Deleted" : "Open in another tab", { timeout: 20_000 });
    await expect(page.locator("#collage")).toBeHidden();
    if (!isDeleted) {
      await second.reload();
      await watch("opened: second", second, 60);
      await expect(second.locator("#photo-count")).toHaveText("2 photos");
      await expect(second.getByRole("radio", { name: "Patchwork", exact: true })).toBeChecked();
    }
  });
