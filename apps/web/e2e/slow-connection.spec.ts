import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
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

/** From now on. Otherwise Playwright only starts when somebody waits for one, and a key or a click right after that can be faster. */
function catchChoosers(page: Page): void {
  page.on("filechooser", () => {});
}

/** Until the page itself listens. The scripts still aren't there. */
async function openUntilListening(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "commit" });
  await page.waitForFunction(() => window.earlyFiles);
}

/** The pictures between the turns of getting ready never come, as when someone turned pictures off. With `alsoTime`, the page doesn't go on after a moment either, until the returned function is called. */
async function holdBetweenTurns(page: Page, alsoTime: boolean): Promise<() => Promise<void>> {
  await page.addInitScript((alsoTime) => {
    const { setTimeout } = window;
    if (alsoTime) window.setTimeout = ((then: () => void, ms?: number, ...rest: unknown[]) => {
      if (isHeld && ms === 50) held.push(then);
      else return setTimeout(then, ms, ...rest);
    }) as typeof setTimeout;
    const { get, set } = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
    const held: (() => void)[] = [];
    let isHeld = true;
    Object.assign(window, { goOn: () => {
      isHeld = false;
      for (const show of held) show();
    } });
    Object.defineProperty(HTMLImageElement.prototype, "src", { configurable: true, get, set(source: string) {
      if (isHeld && source.startsWith("data:image/gif")) held.push(() => set!.call(this, source));
      else set!.call(this, source);
    } });
  }, alsoTime);
  return () => page.evaluate(() => (window as unknown as { goOn(): void }).goOn());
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
  await openUntilListening(page);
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

test("it starts also where pictures never load", async ({ page }) => {
  await holdBetweenTurns(page, false);
  await page.goto("/", { waitUntil: "commit" });
  await expect(page.locator("#preset-strip > *").first()).toBeAttached();
  await page.locator("#choose-photos").setInputFiles(await photos(page));
  await expect(page.locator("#photo-count")).toHaveText("3 photos");
});

for (const moment of ["before the scripts are there", "between two turns of getting ready"]) test(`everything chosen, dropped and pasted ${moment} is added, each once and in order`, async ({ page, browserName }) => {
  const isBetween = moment.startsWith("between");
  const letGo = await (isBetween ? holdBetweenTurns(page, true) : holdMain(page));
  const all = await generatePhotos(page, ["#c03030", "#30a050", "#3060d0", "#e0b030", "#a040a0", "#40a0a0", "#777777", "#222266"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color })));
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    await openUntilListening(page);
    if (isBetween) await page.waitForFunction(() => customElements.get("ui-segmented-control"));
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
      if (type === "drop") return document.body.dispatchEvent(new DragEvent("drop", { dataTransfer: given, ...init }));
      // Firefox leaves the files out of one that a page makes.
      return document.body.dispatchEvent(Object.defineProperty(new ClipboardEvent("paste", init), "clipboardData", { value: given }));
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
    await letGo();
    await expect(page.locator("#photo-count")).toHaveText(`${count} photos`);
    await page.waitForTimeout(500);
    await expect(page.locator("#photo-count")).toHaveText(`${count} photos`);
    await expect(page.locator("#before-start")).toBeEmpty();
    // Their order is the one of the collage that is kept.
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    expect(await keptPhotoNames(page)).toEqual(all.slice(0, count).map(({ name }) => name));
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("while the end of the page is still on its way, the start page is there, and what is chosen or dropped counts", async ({ page, baseURL }) => {
  const files = await photos(page);
  let sendRest = () => {};
  const isAsked = new Promise<void>((resolve) => (sendRest = resolve));
  const server = createServer((request, response) => void (async () => {
    const answer = await fetch(new URL(request.url!, baseURL));
    const body = Buffer.from(await answer.arrayBuffer());
    response.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "" });
    if (request.url === "/") {
      const lastButton = "Open a collage file</button>";
      const middle = body.indexOf(lastButton) + lastButton.length;
      expect(middle).toBeLessThan(body.length / 2);
      response.write(body.subarray(0, middle));
      await isAsked;
      response.end(body.subarray(middle));
    } else response.end(body);
  })());
  await new Promise<void>((resolve) => server.listen(0, resolve));
  try {
    await page.goto(`http://localhost:${(server.address() as AddressInfo).port}/`, { waitUntil: "commit" });
    // WebKit draws nothing before the whole page is there, and Playwright would wait for that here and with a click.
    await page.waitForFunction(() => window.earlyFiles, null, { polling: 50 });
    const input = page.locator("#choose-photos");
    await input.evaluate((element) => element.addEventListener("click", () => element.setAttribute("data-clicked", "")));
    const button = page.getByRole("button", { name: "Choose photos" });
    await expect(button).toBeVisible();
    await button.dispatchEvent("click");
    await expect(input).toHaveAttribute("data-clicked");
    await input.setInputFiles(files.slice(0, 2));
    await expect(page.locator("#before-start")).toBeVisible();
    const isTaken = await page.evaluate((bytes) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], "dropped.jpg", { type: "image/jpeg" }));
      return !document.body.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
    }, files[2]!.buffer.toString("base64"));
    expect(isTaken).toBe(true);
    expect(await page.evaluate(() => document.readyState)).toBe("loading");
    sendRest();
    await expect(page.locator("#photo-count")).toHaveText("3 photos");
  } finally {
    sendRest();
    server.close();
    server.closeAllConnections();
  }
});

test("a chosen folder and Ctrl+O also work before the scripts are there", async ({ page }) => {
  const letGo = await holdMain(page);
  const folder = await mkdtemp(join(tmpdir(), "quilto-"));
  try {
    const files = await photos(page);
    for (const [i, name] of ["10.jpg", "9.jpg", ".hidden.jpg"].entries()) await writeFile(join(folder, name), files[i]!.buffer);
    catchChoosers(page);
    await openUntilListening(page);
    await page.locator("#choose-folder").setInputFiles(folder);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("Control+O")]);
    expect(chooser.isMultiple()).toBe(false);
    letGo();
    await expect(page.locator("#photo-count")).toHaveText("2 photos");
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
    expect(await keptPhotoNames(page)).toEqual(["9.jpg", "10.jpg"]);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test("a collage file can be chosen before the scripts are there", async ({ page }) => {
  const letGo = await holdMain(page);
  await openUntilListening(page);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Open a collage file" }).click()]);
  await chooser.setFiles({ name: "Holiday.quilto", mimeType: "", buffer: Buffer.from("no collage") });
  await expect(page.locator("#before-start")).toBeVisible();
  letGo();
  // "Opening Holiday…" can be gone at once, but the answer stays.
  await expect(page.getByRole("dialog").filter({ hasText: "It is no collage that was saved with Quilto." })).toBeVisible();
});

test("the start screen doesn't flash before the last collage", async ({ page }) => {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await photos(page));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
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
    if (isBack) return;
    // It stays true for someone who chooses photos now.
    await page.locator("#choose-photos").setInputFiles(await photos(page));
    await expect(page.locator("#before-start")).toHaveText("Quilto couldn’t be loaded completely. Check your connection, then load the page again and choose your files once more.");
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
