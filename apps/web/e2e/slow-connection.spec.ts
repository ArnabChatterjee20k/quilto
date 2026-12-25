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

test("a collage file can be chosen before the scripts are there", async ({ page }) => {
  const letGo = await holdMain(page);
  await page.goto("/", { waitUntil: "commit" });
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Open a collage file" }).click()]);
  await chooser.setFiles({ name: "Holiday.quilto", mimeType: "", buffer: Buffer.from("no collage") });
  await expect(page.locator("#before-start")).toBeVisible();
  letGo();
  await expect(page.getByRole("dialog").filter({ hasText: "Holiday" })).toBeVisible();
});

test("someone who comes back reads that their collage is coming before the scripts are there, and sees no start screen", async ({ page, context }) => {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await photos(page));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  const letGo = await holdMain(page);
  await page.reload({ waitUntil: "commit" });
  await expect(page.locator("#opening")).toBeVisible({ timeout: 5000 });
  await expect(page.locator("#status")).toHaveText("Opening your collage…");
  await expect(page.locator("#empty")).toBeHidden();
  letGo();
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
  await expect(page.locator("#opening")).toBeHidden();
  await expect(page.locator("#empty")).toBeHidden();

  // This tab has it open, so another one starts without.
  const other = await context.newPage();
  await holdMain(other);
  await other.goto("/", { waitUntil: "commit" });
  await expect(other.locator("#opening")).toBeAttached();
  await other.waitForTimeout(1000);
  await expect(other.locator("#opening")).toBeHidden();
});

for (const isBack of [false, true])
  test(`scripts that don't arrive are said ${isBack ? "also to someone who was here before" : "on a first visit"}`, async ({ page }) => {
    if (isBack) await page.addInitScript(() => ["last-open-collage", "last-collage-with-photos"].forEach((key) => localStorage.setItem(key, "1")));
    await page.route(MAIN, async (route) => {
      if (isBack) await expect(page.locator("#opening")).toBeVisible();
      await route.abort();
    });
    await page.goto("/");
    await expect(page.locator("#before-start")).toHaveText("Quilto couldn’t be loaded completely. Check your connection, then load the page again.");
    await expect(page.locator("#before-start")).toBeVisible();
    await expect(page.locator("#opening")).toBeHidden();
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
