import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { FileChooser, Page } from "@playwright/test";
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

/** The names of the photos in the only collage that is kept, in its order. */
function keptPhotoNames(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const ask = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const database = await ask(indexedDB.open("quilto"));
    const [collage] = (await ask(database.transaction("collages").objectStore("collages").getAll())) as [{ data: Blob | Uint8Array<ArrayBuffer> }];
    database.close();
    return (JSON.parse(await new Response(collage.data).text()) as { photoNames: string[] }).photoNames;
  });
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

test("everything chosen, dropped and pasted before the scripts are there is added, each once and in order", async ({ page, browserName }) => {
  const letGo = await holdMain(page);
  const all = await generatePhotos(page, ["#c03030", "#30a050", "#3060d0", "#e0b030", "#a040a0", "#40a0a0", "#777777", "#222266"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color })));
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    await page.goto("/", { waitUntil: "commit" });
    const choose = async (button: string, files: Parameters<FileChooser["setFiles"]>[0]) => {
      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: button }).click()]);
      await chooser.setFiles(files);
    };
    await choose("Choose photos", all.slice(0, 3));
    await choose("Choose photos", all.slice(3, 5));
    const give = (type: string, photo: (typeof all)[number]) => page.evaluate(({ type, bytes, name }) => {
      const given = new DataTransfer();
      given.items.add(new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], name, { type: "image/jpeg" }));
      const init = { bubbles: true, cancelable: true };
      return document.body.dispatchEvent(type === "drop" ? new DragEvent("drop", { dataTransfer: given, ...init }) : new ClipboardEvent("paste", { clipboardData: given, ...init }));
    }, { type, bytes: photo.buffer.toString("base64"), name: photo.name });
    expect(await give("drop", all[5]!)).toBe(false); // The browser doesn't open it itself.
    expect(await give("paste", all[6]!)).toBe(false);
    let count = 7;
    if (browserName === "chromium") {
      await mkdir(join(folder, "trip"));
      await writeFile(join(folder, "trip", "7.jpg"), all[7]!.buffer);
      await writeFile(join(folder, "trip", ".hidden.jpg"), all[7]!.buffer);
      const session = await page.context().newCDPSession(page);
      for (const type of ["dragEnter", "dragOver", "drop"] as const) await session.send("Input.dispatchDragEvent", { type, x: 600, y: 300, data: { items: [], files: [join(folder, "trip")], dragOperationsMask: 1 } });
      await expect.poll(() => page.evaluate(() => window.earlyFiles!.given.length)).toBe(5);
      count = 8;
    }
    await expect(page.locator("#before-start")).toHaveText("Quilto is still loading. It opens what you chose right after that.");
    letGo();
    await expect(page.locator("#photo-count")).toHaveText(`${count} photos`);
    await page.waitForTimeout(500);
    await expect(page.locator("#photo-count")).toHaveText(`${count} photos`);
    await expect(page.locator("#before-start")).toBeEmpty();
    // Their order is the one of the collage that is kept.
    await expect(page.locator("#keeping")).toHaveText("Kept on this device");
    expect(await keptPhotoNames(page)).toEqual(all.slice(0, count).map(({ name }) => name));
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a chosen folder and Ctrl+O also work before the scripts are there", async ({ page }) => {
  const letGo = await holdMain(page);
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const files = await photos(page);
    for (const [i, name] of ["10.jpg", "9.jpg", ".hidden.jpg"].entries()) await writeFile(join(folder, name), files[i]!.buffer);
    await page.goto("/", { waitUntil: "commit" });
    await page.locator("#choose-folder").setInputFiles(folder);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("Control+O")]);
    expect(chooser.isMultiple()).toBe(false);
    letGo();
    await expect(page.locator("#photo-count")).toHaveText("2 photos");
    await expect(page.locator("#keeping")).toHaveText("Kept on this device");
    expect(await keptPhotoNames(page)).toEqual(["9.jpg", "10.jpg"]);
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

  // Beside this tab, a new one starts without.
  const other = await context.newPage();
  await holdMain(other);
  await other.goto("/", { waitUntil: "commit" });
  await expect(other.locator("#opening")).toBeAttached();
  await other.waitForTimeout(1000);
  await expect(other.locator("#opening")).toBeHidden();
});

for (const isBack of [false, true])
  test(`when the scripts don't arrive, the page says so instead and offers to try again, ${isBack ? "also to someone with a collage, which is safe" : "also after photos were chosen"}`, async ({ page }) => {
    await page.goto("/");
    const files = await photos(page);
    if (isBack) {
      await page.locator("#choose-photos").setInputFiles(files);
      await expect(page.locator("#keeping")).toHaveText("Kept on this device");
    }
    let breakOff = () => {};
    const isBroken = new Promise<void>((resolve) => (breakOff = resolve));
    await page.route(MAIN, async (route) => {
      await isBroken;
      await route.abort();
    });
    await page.reload({ waitUntil: "commit" });
    await expect(page.locator(isBack ? "#opening" : "#empty")).toBeVisible();
    if (!isBack) {
      await page.locator("#choose-photos").setInputFiles(files);
      await expect(page.locator("#before-start")).toBeVisible();
    }
    breakOff();
    const message = page.getByRole("alert");
    await expect(message.getByRole("heading")).toHaveText("Quilto couldn’t be loaded completely");
    await expect(message.getByText("Your collage is still on this device.")).toBeVisible({ visible: isBack });
    await expect(message.getByText("After that, choose your files once more.")).toBeVisible({ visible: !isBack });
    await expect(page.locator("#empty")).toBeHidden();
    await expect(page.locator("#opening")).toBeHidden();
    await page.unroute(MAIN);
    await message.getByRole("button", { name: "Try again" }).click();
    if (isBack) await expect(page.locator("#photo-count")).toHaveText("3 photos");
    else await expect(page.locator("body")).not.toHaveAttribute("data-opening");
    await expect(message).toBeHidden();
  });

test("a connection that stops is no dead end: after 20 seconds the page offers to try again, until the scripts are there", async ({ page }) => {
  await page.clock.install();
  const letGo = await holdMain(page);
  await page.goto("/", { waitUntil: "commit" });
  const stillLoading = page.locator("#still-loading");
  await expect(page.getByRole("button", { name: "Choose photos" })).toBeVisible();
  await page.clock.runFor(15_000);
  await expect(stillLoading).toBeHidden();
  await page.clock.runFor(6000);
  await expect(stillLoading).toBeVisible();
  await expect(page.getByRole("button", { name: "Choose photos" })).toBeVisible();
  const loads = page.waitForEvent("framenavigated");
  await stillLoading.getByRole("button", { name: "Try again" }).click();
  await loads;
  await expect(stillLoading).toBeHidden();
  await page.clock.runFor(21_000);
  await expect(stillLoading).toBeVisible();
  letGo();
  await expect(stillLoading).toBeHidden();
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
