import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const MAIN = /\/assets\/index-[^/]*\.js$/;
const photos = (page: Page) => generatePhotos(page, ["#c03030", "#30a050", "#3060d0"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color })));

/** The main script comes once the returned function is called. */
async function holdMain(page: Page): Promise<() => void> {
  let letGo = () => {};
  const isLetGo = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(MAIN, async (route) => {
    await isLetGo;
    await route.continue();
  });
  return letGo;
}

test("photos can be chosen before the scripts are there, and are added right after", async ({ page }) => {
  const letGo = await holdMain(page);
  const files = await photos(page);
  await page.goto("/", { waitUntil: "commit" });
  const button = page.getByRole("button", { name: "Choose photos" });
  await expect(button).toBeVisible();
  await expect(page.locator("#before-start")).toBeHidden();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button.click()]);
  expect(chooser.isMultiple()).toBe(true);
  await chooser.setFiles(files);
  await expect(page.locator("#before-start")).toHaveText("Quilto is still loading. It opens what you chose right after that.");
  await expect(page.locator("#status")).toHaveText("Quilto is still loading. It opens what you chose right after that.");
  letGo();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#before-start")).toBeEmpty();
  // And once more, now that all is there. The choice opens once.
  let count = 0;
  page.on("filechooser", () => count++);
  const [another] = await Promise.all([page.waitForEvent("filechooser"), page.locator("#add-photos").click()]);
  await another.setFiles((await generatePhotos(page, [{ name: "4.jpg", width: 500, height: 500, color: "#888822" }])));
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  expect(count).toBe(1);
});

/** The page then takes a second for each of its turns. */
async function getReadySlowly(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const { set } = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
    Object.defineProperty(HTMLImageElement.prototype, "src", { configurable: true, set(source: string) {
      if (source.startsWith("data:image/gif")) setTimeout(() => set!.call(this, source), 1500);
      else set!.call(this, source);
    } });
  });
}

for (const moment of ["before the scripts are there", "between two turns of getting ready"])
  test(`what is chosen, dropped and pasted ${moment} counts exactly once`, async ({ page, browserName }) => {
    const isBetween = moment.startsWith("between");
    const [chosen, dropped, pasted, inFolder] = await generatePhotos(page, ["#c03030", "#30a050", "#3060d0", "#e0b030"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color })));
    let letGo = () => {};
    if (isBetween) await getReadySlowly(page);
    else letGo = await holdMain(page);
    const folder = await mkdtemp(join(tmpdir(), "quilto-"));
    try {
      await page.goto("/", { waitUntil: "commit" });
      await expect(page.getByRole("button", { name: "Choose photos" })).toBeVisible();
      if (isBetween) await page.waitForFunction(() => customElements.get("ui-slider"));
      let choosers = 0;
      page.on("filechooser", () => choosers++);
      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose photos" }).click()]);
      await chooser.setFiles(chosen!);
      const give = (type: string, photo: typeof chosen) => page.evaluate(({ type, bytes, name }) => {
        const given = new DataTransfer();
        given.items.add(new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], name, { type: "image/jpeg" }));
        const event = type === "drop" ? new DragEvent("drop", { dataTransfer: given, bubbles: true, cancelable: true }) : new ClipboardEvent("paste", { clipboardData: given, bubbles: true, cancelable: true });
        return document.body.dispatchEvent(event);
      }, { type, bytes: photo!.buffer.toString("base64"), name: photo!.name });
      expect(await give("drop", dropped)).toBe(false); // The browser doesn't open it itself.
      expect(await give("paste", pasted)).toBe(false);
      let count = 3;
      if (browserName === "chromium") {
        await mkdir(join(folder, "trip"));
        await writeFile(join(folder, "trip", "4.jpg"), inFolder!.buffer);
        const session = await page.context().newCDPSession(page);
        for (const type of ["dragEnter", "dragOver", "drop"] as const) {
          await session.send("Input.dispatchDragEvent", { type, x: 600, y: 300, data: { items: [], files: [join(folder, "trip")], dragOperationsMask: 1 } });
          await page.waitForTimeout(100);
        }
        count = 4;
      }
      const [again] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("Control+O")]);
      expect(again.isMultiple()).toBe(false);
      expect(await page.evaluate(() => document.body.hasAttribute("data-opening") && document.querySelector("#preset-strip")!.childElementCount === 0)).toBe(true); // All that was before it was ready.
      letGo();
      await expect(page.locator("#photo-count")).toHaveText(`${count} photos`);
      await expect(page.locator("#before-start")).toBeEmpty();
      await page.waitForTimeout(500);
      await expect(page.locator("#photo-count")).toHaveText(`${count} photos`);
      expect(choosers).toBe(2);
    } finally {
      await rm(folder, { recursive: true });
    }
  });

test("a collage file can be chosen before the scripts are there", async ({ page }) => {
  const letGo = await holdMain(page);
  await page.goto("/", { waitUntil: "commit" });
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Open a collage file" }).click()]);
  await chooser.setFiles({ name: "Holiday.quilto", mimeType: "", buffer: Buffer.from("no collage") });
  await expect(page.locator("#before-start")).toBeVisible();
  letGo();
  await expect(page.getByRole("dialog").filter({ hasText: "Holiday" })).toBeVisible();
});

test("the start screen doesn't flash before the last collage", async ({ page }) => {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await photos(page));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  const letGo = await holdMain(page);
  await page.reload({ waitUntil: "commit" });
  await expect(page.locator("#empty")).toBeAttached();
  await page.waitForTimeout(500);
  await expect(page.locator("#empty")).toBeHidden();
  letGo();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#empty")).toBeHidden();
});

for (const isBack of [false, true])
  test(`scripts that don't arrive are said ${isBack ? "also to someone who was here before" : "on a first visit"}`, async ({ page }) => {
    if (isBack) await page.addInitScript(() => localStorage.setItem("last-open-collage", "1"));
    await page.route(MAIN, (route) => route.abort());
    await page.goto("/");
    await expect(page.locator("#before-start")).toHaveText("Quilto couldn’t be loaded completely. Check your connection, then load the page again.");
    await expect(page.locator("#before-start")).toBeVisible();
  });

test("photos are added also when what opens them couldn't be loaded ahead", async ({ page }) => {
  let count = 0;
  const isTried = new Promise<void>((resolve) => void page.context().route(/photo-worker/, (route) => {
    if (count++ > 0) return route.continue();
    resolve();
    return route.abort();
  }));
  await page.goto("/");
  await isTried;
  await page.waitForTimeout(500);
  await page.locator("#choose-photos").setInputFiles((await photos(page)).slice(0, 1));
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expect(page.locator("#status")).toHaveText("Added 1 photo");
});
