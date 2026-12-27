import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { dropLateAnswers } from "./late-answers.ts";

// What somebody did right before the page went. WebKit loses everything that begins to be written to the database then
// (#779). Here every browser takes itself for WebKit, and the frame that keeps the collage goes at `pagehide`.
test.beforeEach(async ({ context, page }) => {
  
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "vendor", { get: () => "Apple Computer, Inc." }));
  await page.goto("/");
});
test.afterEach(dropLateAnswers);

const layout = (page: Page, name: string) => page.getByRole("radio", { name, exact: true });

/** The clicks and the end of the page in one go, so nothing else runs between them. A browser can take long until it ends it. */
async function clickAndReload(page: Page, ...names: string[]): Promise<void> {
  const buttons = await Promise.all(names.map((name) => layout(page, name).elementHandle()));
  await Promise.all([page.waitForEvent("load"), page.evaluate((buttons) => {
    for (const button of buttons) (button as HTMLElement).click();
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));
    location.reload();
  }, buttons)]);
}

async function pickFirst(page: Page): Promise<void> {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
}

/** Of three in a row. */
async function pickLast(page: Page): Promise<void> {
  await pickFirst(page);
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowRight");
}

const notes = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("left-choices-")).length);

test("the last of several quick changes is there after a reload at once", async ({ page }) => {
  await choose(page, 3);
  await kept(page, 3);
  await clickAndReload(page, "Patchwork", "Rows", "Grid");
  await expectPhotos(page, 3);
  await expect(layout(page, "Grid")).toBeChecked();
  await kept(page, 3);
  expect(await notes(page)).toBe(0);
});

test("a photo that is removed right before the tab closes is gone at the next start, and its files once somebody changes something", async ({ page, context }) => {
  await choose(page, 3);
  await kept(page, 3);
  await pickFirst(page);
  // Its frame gets nothing any more.
  await page.evaluate(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));
  });
  expect(await notes(page)).toBe(1);
  expect(await fileCount(page)).toBe(3);
  await page.close();
  const next = await context.newPage();
  await next.addInitScript(() => sessionStorage.getItem("collage") ?? sessionStorage.setItem("collage", "a new one"));
  await next.goto("/");
  await expect(next.locator("#kept-collages li")).toContainText(["2 photos"]);
  await expect.poll(() => notes(next)).toBe(0);
  await next.locator("#kept-collages .kept-collage").click();
  await expectPhotos(next, 2);
  await expect(next.locator("#kept-note")).not.toContainText("couldn’t");
  // The note alone never deletes them, however often it is opened.
  await kept(next, 3);
  await next.reload();
  await expectPhotos(next, 2);
  await kept(next, 3);
  await layout(next, "Grid").click();
  await expect(next.locator("#keeping")).toHaveText("Kept on this device");
  await expect.poll(() => read(next, `ask(all.objectStore("pictures").count(["from a note", sessionStorage.getItem("collage")]))`)).toBe(0);
  await next.reload();
  await expectPhotos(next, 2);
  await kept(next, 2);
});

test("a collage whose last photo is removed right before a reload is gone", async ({ page }) => {
  await choose(page, 1);
  await kept(page, 1);
  await pickFirst(page);
  await Promise.all([page.waitForEvent("load"), page.evaluate(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));
    location.reload();
  })]);
  await expect(page.locator("#empty")).toBeVisible();
  await expect.poll(() => notes(page)).toBe(0);
  await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(0);
  // Its files go once somebody changes something.
  expect(await fileCount(page)).toBe(1);
  await choose(page, 3);
  await kept(page, 3);
  expect(await read(page, `ask(all.objectStore("collages").count())`)).toBe(1);
});

test("a photo that is added after one was removed right before leaving never gets the place of that one", async ({ page }) => {
  await choose(page, 3);
  await kept(page, 3);
  await pickLast(page);
  await Promise.all([page.waitForEvent("load"), page.evaluate(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }));
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false }));
    location.reload();
  })]);
  await expectPhotos(page, 2);
  const ids = `ask(all.objectStore("originals").getAllKeys()).then((keys) => keys.map(([, id]) => id))`;
  await expect.poll(() => read(page, ids)).toEqual(["photo-0", "photo-1", "photo-2"]);
  await choose(page, 1);
  await expectPhotos(page, 3);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 100_000 });
  await expect.poll(async () => (await read(page, ids) as string[]).includes("photo-3")).toBe(true);
  await page.reload();
  await expectPhotos(page, 3);
  await kept(page, 3);
  expect(await read(page, ids)).toEqual(["photo-0", "photo-1", "photo-3"]);
  // Nor does a later one get the number of one whose files are gone.
  await pickLast(page);
  await page.keyboard.press("Delete");
  await expectPhotos(page, 2);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.waitForTimeout(500);
  await page.reload();
  await kept(page, 2);
  await choose(page, 1);
  await kept(page, 3);
  expect(await read(page, ids)).toEqual(["photo-0", "photo-1", "photo-4"]);
});

test("a photo that is replaced right before leaving stays when the new one isn't stored", async ({ page }) => {
  await choose(page, 3);
  await kept(page, 3);
  await page.evaluate(() => new Promise<void>((resolve) => {
    const opening = indexedDB.open("quilto");
    opening.onsuccess = () => {
      const asked = opening.result.transaction("collages").objectStore("collages").getAll();
      asked.onsuccess = () => {
        opening.result.close();
        const { data } = asked.result[0] as { data: Uint8Array<ArrayBuffer> };
        const { choices, photoNames } = JSON.parse(new TextDecoder().decode(data)) as { choices: { photoIds: string[] }; photoNames: string[] };
        choices.photoIds[0] = "photo-99";
        localStorage.setItem(`left-choices-${sessionStorage.getItem("collage")}`, JSON.stringify({ changedAt: Date.now() + 1000, choices, photoNames, had: ["photo-0", "photo-1", "photo-2"] }));
        resolve();
      };
    };
  }));
  await page.reload();
  await expectPhotos(page, 3);
  await kept(page, 3);
  await expect(page.locator("#kept-note")).not.toContainText("couldn’t");
  expect(await notes(page)).toBe(0);
});

test("what is noted right before leaving never removes a photo when it is old, broken or about another collage", async ({ page }) => {
  await choose(page, 3);
  await kept(page, 3);
  const later = Date.now() + 1e6;
  for (const [id, note] of [
    ["", "{"], ["", "null"], ["", {}], ["", { changedAt: later }], ["", { changedAt: later, choices: null }], ["", { changedAt: later, choices: { photoIds: "photo-0" } }],
    ["", { changedAt: later, choices: { photoIds: ["photo-0", 7] } }], ["", { changedAt: 1, choices: { photoIds: [] } }], ["", { changedAt: "later", choices: { photoIds: [] } }], ["another", { changedAt: later, choices: { photoIds: ["photo-0"] } }],
    // Its page never had them in this collage.
    ["", { changedAt: later, choices: { photoIds: [] } }], ["", { changedAt: later, choices: { photoIds: ["photo-0"] }, had: ["photo-0", "photo-1"] }],
  ] as const) {
    await page.evaluate(([id, note]) => localStorage.setItem(`left-choices-${id || sessionStorage.getItem("collage")}`, typeof note === "string" ? note : JSON.stringify(note)), [id, note] as const);
    await page.reload();
    await expectPhotos(page, 3);
    await kept(page, 3);
    expect(await notes(page)).toBe(0);
  }
});

test("a tab that is hidden with a change notes it until it is stored, and another tab leaves it alone", async ({ page, context }) => {
  await choose(page, 2);
  await kept(page, 2);
  await layout(page, "Patchwork").click();
  await layout(page, "Rows").click();
  const noted = page.evaluate(() => {
    document.querySelector<HTMLElement>("#undo")!.click();
    Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    return Object.keys(localStorage).filter((key) => key.startsWith("left-choices-")).length;
  });
  expect(await noted).toBe(1);
  await expect.poll(() => notes(page)).toBe(0);

  await page.evaluate(() => localStorage.setItem(`left-choices-${sessionStorage.getItem("collage")}`, JSON.stringify({ changedAt: Date.now() + 1e6, choices: { photoIds: [] } })));
  const second = await context.newPage();
  await second.goto("/");
  await expect(second.locator("#kept-collages li")).toContainText(["Open in another tab"]);
  expect(await fileCount(second)).toBe(2);
  await layout(page, "Rows").click(); // What this tab stores is newer.
  await expect.poll(() => notes(page)).toBe(0);
});

test("photos that wait for a storage that doesn't answer are still there after Back", async ({ page }) => {
  await reloadWithoutAnswer(page);
  await choose(page, 2);
  await expectPhotos(page, 2);
  await page.evaluate(() => {
    Object.assign(window, { isSamePage: true });
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => "isSamePage" in window)).toBe(true);
  await expectPhotos(page, 2);
  await letAnswer(page);
  await kept(page, 2);
});

/** Leaves the page and comes back to it as it was, which only WebKit's own page cache does for real. */
async function goAndBack(page: Page, meanwhile?: () => Promise<void>): Promise<void> {
  await page.evaluate(() => {
    Object.assign(window, { isSamePage: true });
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  });
  await meanwhile?.();
  await page.evaluate(() => void setTimeout(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))));
}

const isSamePage = (page: Page) => page.evaluate(() => "isSamePage" in window);

test("photos that aren't kept yet stay in the page after Back, and are kept then", async ({ page }) => {
  await choose(page, 3);
  await expectPhotos(page, 3);
  expect(await asks(page)).toBe(true); // The originals wait a second before they are stored.
  await goAndBack(page);
  await kept(page, 3);
  expect(await isSamePage(page)).toBe(true);
  await expectPhotos(page, 3);
  await expect.poll(() => asks(page)).toBe(false);

  await goAndBack(page); // Nothing would be lost, so it is the simple way.
  await expect.poll(() => isSamePage(page).catch(() => true)).toBe(false);
  await expectPhotos(page, 3);
  await kept(page, 3);
  await expect(page.locator("#kept-note")).not.toContainText("couldn’t");
});

test("after Back, a collage file still names photos that haven't arrived, and they are kept once they do", async ({ page }) => {
  await page.addInitScript(() => {
    const { slice } = Blob.prototype;
    const isSilent = (file: Blob) => file instanceof File && file.name === "photo-3-0.jpg" && !("isDriveBack" in parent);
    Blob.prototype.slice = function (start, end, type) {
      const part = slice.call(this, start, end, type);
      return !isSilent(this) ? part : Object.assign(part, { arrayBuffer: async () => {
        while (isSilent(this)) await new Promise((resolve) => setTimeout(resolve, 50));
        return slice.call(this, start, end).arrayBuffer();
      } });
    };
    Reflect.deleteProperty(window, "showSaveFilePicker");
  });
  await page.route(/assets\/(index|faces-on-collage)-.*\.js/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, body: (await answer.text()).replaceAll(/\b3e4\b|\b30000\b/g, "3000") });
  });
  await page.reload();
  await choose(page, 3);
  await expect(page.locator("#skipped-summary")).toContainText("1 photo hasn’t arrived yet");
  await kept(page, 2);
  await goAndBack(page);
  await kept(page, 2);
  expect(await isSamePage(page)).toBe(true);

  await page.getByRole("button", { name: "Export" }).click();
  const download = page.waitForEvent("download", { timeout: 100_000 });
  await page.getByRole("button", { name: "Save as a file…" }).click();
  await download;
  await expect(page.locator("#saving-result-text")).toContainText("photo-3-0.jpg is not in this file, because it hasn’t arrived yet");
  await page.keyboard.press("Escape");
  await page.evaluate(() => Object.assign(window, { isDriveBack: true }));
  await expectPhotos(page, 3);
  await kept(page, 3);
});

test("after Back, photos of an earlier visit are still there for Undo, and everything is kept in the same collage", async ({ page }) => {
  await choose(page, 3);
  await kept(page, 3);
  await page.reload();
  await expectPhotos(page, 3);
  await kept(page, 3);
  await pickFirst(page);
  await page.keyboard.press("Delete");
  await expectPhotos(page, 2);
  await page.locator("#choose-photos").setInputFiles((await files(page, 5)).slice(0, 2));
  await expectPhotos(page, 4);
  expect(await asks(page)).toBe(true);
  await goAndBack(page);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 100_000 });
  expect(await isSamePage(page)).toBe(true);
  await page.locator("#undo").click(); // The photos that were added.
  await page.locator("#undo").click(); // The one that was removed.
  await expectPhotos(page, 3);
  await page.locator("#redo").click();
  await page.locator("#redo").click();
  await page.locator("#undo").click();
  await page.locator("#undo").click();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 100_000 });
  await page.reload();
  await expectPhotos(page, 3);
  await kept(page, 3);
  await expect(page.locator("#kept-note")).not.toContainText(/couldn’t|small cop/);
  await expect(page.locator("#kept-collages li")).toHaveCount(0);
});

test("photos that were still coming back come after Back, also with others that were just added", async ({ page }) => {
  await choose(page, 3);
  await kept(page, 3);
  await page.addInitScript(() => { // The frame that keeps the collage goes before it has sent them.
    const { get, set } = Object.getOwnPropertyDescriptor(MessagePort.prototype, "onmessage")!;
    Object.assign(window, { isWithout: true });
    Object.defineProperty(MessagePort.prototype, "onmessage", { get, set(this: MessagePort, take: (event: MessageEvent) => void) {
      set!.call(this, (event: MessageEvent) => (event.data?.thumbnails && "isWithout" in window) || take.call(this, event));
    } });
  });
  await page.reload();
  await expectPhotos(page, 3);
  await page.locator("#choose-photos").setInputFiles((await files(page, 5)).slice(0, 2));
  await expectPhotos(page, 5);
  expect(await asks(page)).toBe(true);
  await goAndBack(page, () => page.evaluate(() => void delete (window as { isWithout?: true }).isWithout));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 100_000 });
  await expect(page.locator("#import-progress")).toBeHidden();
  await kept(page, 5);
  expect(await isSamePage(page)).toBe(true);
});

test("after Back, what another page did to the collage meanwhile counts", async ({ page, context }) => {
  await choose(page, 2);
  await kept(page, 2);
  await page.locator("#choose-photos").setInputFiles((await files(page, 5)).slice(0, 1));
  await expectPhotos(page, 3);
  expect(await asks(page)).toBe(true);
  await goAndBack(page, async () => {
    const next = await context.newPage();
    await next.goto("/");
    await expect(next.locator("#collage")).toBeVisible();
    await layout(next, "Patchwork").click();
    await expect(next.locator("#keeping")).toHaveText(/Kept on this device|Not all kept/ /* When only the small copy of the last photo was stored. */, { timeout: 100_000 });
    await next.close();
  });
  await expect.poll(() => isSamePage(page).catch(() => true), { timeout: 100_000 }).toBe(false);
  await expect(page.locator("#collage")).toBeVisible();
  await expect(layout(page, "Patchwork")).toBeChecked();
});

for (const staysOpen of [false, true])
  test(`photos that weren't kept before another tab changed the collage are named after Back, when that tab ${staysOpen ? "is still open" : "was closed"}`, async ({ page, context }) => {
    await choose(page, 2);
    await kept(page, 2);
    // Neither these photos nor the change of the collage are stored before the page goes.
    await page.evaluate(() => (IDBObjectStore.prototype.put = () => { throw new DOMException("no", "AbortError"); }));
    await page.locator("iframe").first().evaluate((frame: HTMLIFrameElement) => ((frame.contentWindow as Window & typeof globalThis).IDBObjectStore.prototype.put = () => { throw new DOMException("no", "AbortError"); }));
    await page.locator("#choose-photos").setInputFiles((await files(page, 5)).slice(2));
    await expectPhotos(page, 5);
    await goAndBack(page, async () => {
      const next = await context.newPage();
      await next.goto("/");
      await expectPhotos(next, 2);
      await layout(next, "Patchwork").click();
      await expect(next.locator("#keeping")).toHaveText("Kept on this device", { timeout: 100_000 });
      if (!staysOpen) await next.close();
    });
    await expect.poll(() => isSamePage(page).catch(() => true), { timeout: 100_000 }).toBe(false);
    const note = page.locator("#kept-note");
    await expect(note).toContainText("3 photos that you added here weren’t kept, because the collage was changed in another tab. Add them again.");
    await expect(note.locator("li")).toHaveText(["photo-5-2.jpg", "photo-5-3.jpg", "photo-5-4.jpg"]);
    await page.reload();
    await expect(page.locator("#keeping, #kept-collages li").first()).toBeAttached();
    await expect(note).not.toContainText("weren’t kept");
  });

const asks = (page: Page) => page.evaluate(() => !dispatchEvent(new Event("beforeunload", { cancelable: true })));

test("leaving asks while chosen photos are still being read, and not any more once they are kept", async ({ page }) => {
  await choose(page, 2);
  await kept(page, 2);
  await expect.poll(() => asks(page)).toBe(false);
  await page.evaluate(async () => {
    const picture = await new Promise<Blob>((resolve) => {
      const canvas = document.createElement("canvas");
      canvas.getContext("2d")!.fillRect(0, 0, 300, 150);
      canvas.toBlob((blob) => resolve(blob!), "image/jpeg");
    });
    const slow = { name: "slow.jpg", isFile: true, file: (resolve: (file: File) => void) => Object.assign(window, { finishReading: () => resolve(new File([picture], "slow.jpg", { type: "image/jpeg" })) }) };
    const drop = new DragEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], items: [{ kind: "file", webkitGetAsEntry: () => slow, getAsFile: () => null }] } });
    document.body.dispatchEvent(drop);
  });
  expect(await asks(page)).toBe(true);
  await page.waitForTimeout(1000);
  expect(await asks(page)).toBe(true);
  await page.evaluate(() => (window as unknown as { finishReading(): void }).finishReading());
  await expectPhotos(page, 3);
  await kept(page, 3);
  await expect.poll(() => asks(page)).toBe(false);
});

test("leaving asks while a photo is still being replaced", async ({ page }) => {
  await page.addInitScript(() => {
    const { postMessage } = Worker.prototype;
    const held: (() => void)[] = [];
    Object.assign(window, { goOn: () => {
      delete (window as { holdsPhotos?: true }).holdsPhotos; // What is only sent now goes too.
      for (const send of held.splice(0)) send();
    } });
    Worker.prototype.postMessage = function (this: Worker, ...input: [unknown]) {
      if ("holdsPhotos" in window && (input[0] as { file?: File }).file) held.push(() => postMessage.apply(this, input));
      else postMessage.apply(this, input);
    };
  });
  await page.reload();
  await choose(page, 2);
  await kept(page, 2);
  await expect.poll(() => asks(page)).toBe(false);
  await page.evaluate(() => Object.assign(window, { holdsPhotos: true }));
  await pickFirst(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace with another photo" }).click();
  await (await chooser).setFiles(await files(page, 1));
  await expect.poll(() => asks(page)).toBe(true);
  await page.evaluate(() => (window as unknown as { goOn(): void }).goOn());
  await expect(page.locator("#status")).toHaveText("Photo replaced");
  await expect.poll(() => asks(page), { timeout: 100_000 }).toBe(false);

  await page.evaluate(() => Object.assign(window, { holdsPhotos: true }));
  const next = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace with another photo" }).click();
  await (await next).setFiles({ name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no photo") });
  await expect.poll(() => asks(page)).toBe(true);
  await page.evaluate(() => (window as unknown as { goOn(): void }).goOn());
  await expect(page.locator("#skipped-summary")).toContainText("couldn’t be opened");
  await expect.poll(() => asks(page)).toBe(false);
});

/** The image behind the collage can be opened slowly, from the next visit on. */
async function holdImages(page: Page): Promise<(what: "hold" | "go on") => Promise<void>> {
  await page.route(/background-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, body: `{
      const { createImageBitmap } = self;
      const goes = new BroadcastChannel("open images");
      let isHeld = false, goOn = () => {};
      goes.onmessage = ({ data }) => { isHeld = data === "hold"; if (!isHeld) goOn(); };
      self.createImageBitmap = async (...input) => { if (isHeld) await new Promise((resolve) => (goOn = resolve)); return createImageBitmap(...input); };
    }\n${await answer.text()}` });
  });
  return (what) => page.evaluate((what) => new BroadcastChannel("open images").postMessage(what), what);
}

test("leaving asks while an image of one's own is opened for the background, until it is kept", async ({ page }) => {
  const images = await holdImages(page);
  await page.reload();
  await choose(page, 2);
  await kept(page, 2);
  await expect.poll(() => asks(page)).toBe(false);

  await images("hold");
  await putImageBehind(page, "#204060");
  await expect(page.locator("#background-problem")).toContainText("Opening");
  expect(await asks(page)).toBe(true);
  await page.evaluate(() => { // From then on, each time that something could be let go of.
    const wasAsked: string[] = [];
    Object.assign(window, { wasAsked });
    const look = () => {
      const isKept = document.getElementById("keeping")!.textContent === "Kept on this device";
      const isOpened = document.getElementById("background-problem")!.textContent === "";
      const seen = `${isOpened ? "opened" : "opening"}, ${isKept ? "kept" : "not kept"}: ${dispatchEvent(new Event("beforeunload", { cancelable: true })) ? "doesn't ask" : "asks"}`;
      if (wasAsked.at(-1) !== seen) wasAsked.push(seen);
      setTimeout(look);
    };
    look();
  });
  await images("go on");
  await kept(page, 3);
  await expect.poll(() => asks(page)).toBe(false);
  const wasAsked = await page.evaluate(() => (window as unknown as { wasAsked: string[] }).wasAsked);
  expect(wasAsked).toContain("opened, not kept: asks");
  expect(wasAsked.filter((seen) => seen.endsWith("doesn't ask"))).toEqual(["opened, kept: doesn't ask"]);
  await page.reload();
  await expectPhotos(page, 2);
  await expect(page.locator("#background-summary")).toHaveText("Your image");

  await images("hold");
  await page.locator("#background-file").setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("no picture") });
  await expect.poll(() => asks(page)).toBe(true);
  await images("go on");
  await expect(page.locator("#background-problem")).toContainText("couldn’t be opened");
  expect(await asks(page)).toBe(false);

  await images("hold");
  await putImageBehind(page, "#806040");
  await expect.poll(() => asks(page)).toBe(true);
  await layout(page, "Grid").click();
  expect(await asks(page)).toBe(true);
  await page.locator("#undo").click(); // The person went on with something else.
  await expect.poll(() => asks(page)).toBe(false);
});

test("a file that can't be opened while the storage doesn't answer never costs the last collage", async ({ page }) => {
  await choose(page, 3);
  await kept(page, 3);
  await reloadWithoutAnswer(page);
  // Without a press, because the page shows the last collage only when nothing has begun.
  await page.locator("#choose-photos").setInputFiles({ name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no photo") });
  await expect(page.locator("#skipped-summary")).toContainText("couldn’t be opened");
  await letAnswer(page);
  await expectPhotos(page, 3);
  await kept(page, 3);
  await page.unroute(/keeping-worker/);
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: false })));
  expect(await notes(page)).toBe(0);
  await page.reload();
  await expectPhotos(page, 3);
  await kept(page, 3);
});

test("an image of one's own that wasn't kept before the page went is named at the next start, once, and never one that is there", async ({ page }) => {
  const images = await holdImages(page);
  const note = page.locator("#kept-note");
  const lost = "The background image “#204060.jpg” couldn’t be brought back. Choose it again.";
  await page.reload();
  await choose(page, 2);
  await kept(page, 2);
  await images("hold");
  await putImageBehind(page, "#204060");
  await expect(page.locator("#background-problem")).toContainText("Opening");
  await page.reload();
  await expectPhotos(page, 2);
  await expect(note).toContainText(lost);
  await expect(page.locator("#background-summary")).toHaveText("White");
  await page.reload();
  await expectPhotos(page, 2);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await expect(note).toBeHidden();

  await putImageBehind(page, "#204060");
  await kept(page, 3);
  await page.reload();
  await expectPhotos(page, 2);
  await expect(page.locator("#background-summary")).toHaveText("Your image");
  await expect(note).toBeHidden();

  // The message goes once another image is chosen, and a long name doesn't push it out of sight.
  await page.setViewportSize({ width: 320, height: 568 });
  await images("hold");
  const [long] = await generatePhotos(page, [{ name: `${"long".repeat(28)}.jpg`, width: 900, height: 600, color: "#208040" }]);
  await page.locator("#background-file").setInputFiles(long!);
  await expect(page.locator("#background-problem")).toContainText("Opening");
  await page.reload();
  await expectPhotos(page, 2);
  await expect(note).toContainText("couldn’t be brought back");
  expect(await page.locator("#kept-note-text").evaluate((text) => {
    const words = document.createRange();
    words.selectNodeContents(text);
    const [inner, outer] = [words.getBoundingClientRect(), text.closest(".message")!.getBoundingClientRect()];
    return inner.left >= outer.left && inner.right <= outer.right;
  })).toBe(true);
  await page.locator("#background-file").setInputFiles(long!);
  await expect(note).toBeHidden();
  await kept(page, 4);
  await page.setViewportSize({ width: 1200, height: 800 });

  // The image was given up for something else.
  await images("hold");
  await putImageBehind(page, "#806040");
  await expect(page.locator("#background-problem")).toContainText("Opening");
  await layout(page, "Grid").click();
  await page.locator("#undo").click();
  await expect(page.locator("#background-problem")).toHaveText("");
  await page.reload();
  await expectPhotos(page, 2);
  await expect(note).toBeHidden();
});

async function putImageBehind(page: Page, color: string): Promise<void> {
  await page.locator("#background-file").setInputFiles(await generatePhotos(page, [{ name: `${color}.jpg`, width: 900, height: 600, color, topColor: color }]));
}

test("a change right before leaving is kept with an image behind the collage, and an image that isn't stored yet never costs the one before", async ({ page }) => {
  await choose(page, 3);
  await putImageBehind(page, "#204060");
  await kept(page, 4);
  await clickAndReload(page, "Patchwork", "Rows", "Grid");
  await expectPhotos(page, 3);
  await expect(layout(page, "Grid")).toBeChecked();
  await kept(page, 4);

  await page.evaluate(() => new Promise<void>((resolve) => {
    const opening = indexedDB.open("quilto");
    opening.onsuccess = () => {
      const asked = opening.result.transaction("collages").objectStore("collages").getAll();
      asked.onsuccess = () => {
        opening.result.close();
        const { choices, photoNames } = JSON.parse(new TextDecoder().decode((asked.result[0] as { data: Uint8Array<ArrayBuffer> }).data)) as { choices: { background: { imageId: string } }; photoNames: string[] };
        const had = [choices.background.imageId];
        choices.background.imageId = "image-99";
        localStorage.setItem(`left-choices-${sessionStorage.getItem("collage")}`, JSON.stringify({ changedAt: Date.now() + 1000, choices, photoNames, had }));
        resolve();
      };
    };
  }));
  await page.reload();
  await expectPhotos(page, 3);
  await expect(layout(page, "Grid")).toBeChecked();
  await kept(page, 4);
  await expect(page.locator("#kept-note")).not.toContainText("couldn’t");
});

for (const [how, times] of [["once, when the page is about to go", 1], ["always", 1e6]] as const)
  test(`photos are kept although reading their small copies fails ${how}`, async ({ page }) => {
    await page.route(/photo-worker/, async (route) => {
      const answer = await route.fetch({ maxRetries: 3 });
      await route.fulfill({ response: answer, headers: { ...answer.headers(), "cache-control": "no-store" }, body: `{
        const { arrayBuffer } = Blob.prototype;
        let left = ${times};
        Blob.prototype.arrayBuffer = function () { return this.type === "image/jpeg" && !(this instanceof File) && left-- > 0 ? Promise.reject(new DOMException("The I/O read operation failed.", "NotReadableError")) : arrayBuffer.call(this); };
      }\n${await answer.text()}` });
    });
    await page.reload();
    await choose(page, 2);
    await kept(page, 2);
    const smallCopies = () => read(page, `ask(all.objectStore("pictures").getAll()).then((all) => Promise.all(all.filter((one) => one instanceof Blob).map((one) => one.text()))).then((texts) => texts.filter((text) => text.includes('"hasSmall":true')).length)`);
    expect(await smallCopies()).toBe(times === 1 ? 2 : 0);
    await page.reload();
    await expectPhotos(page, 2);
    await kept(page, 2);
    await expect(page.locator("#kept-note")).not.toContainText("couldn’t");
  });

/** Adds photos while their files take long to store, and hides the tab before they are kept. */
async function addAndHide(page: Page, count: number, beforeItHears = async () => {}): Promise<void> {
  await choose(page, count);
  await expect.poll(() => read(page, `ask(all.objectStore("collages").count())`)).toBe(2); // The other one and this one.
  await beforeItHears();
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator("#keeping")).not.toHaveText("Kept on this device");
}
const slowPhotos = `{ const { setTimeout: later } = self; const { slice } = Blob.prototype;
  Blob.prototype.slice = function (...range) { const part = slice.apply(this, range); if (range[1] === 1) { const { arrayBuffer } = part; part.arrayBuffer = async () => { await new Promise((resolve) => later(resolve, 3000)); return arrayBuffer.call(part); }; } return part; }; }`;

for (const otherComes of ["never", "after", "before"])
  test(`photos added right before the tab is hidden: the next visit opens ${otherComes === "never" ? "them" : `the other tab, which came to the front ${otherComes} this one heard that it is hidden`}`, async ({ page, context }) => {
    await choose(page, 2);
    await kept(page, 2);
    await context.route(/keeping-worker/, async (route) => {
      const answer = await route.fetch({ maxRetries: 3 });
      await route.fulfill({ response: answer, headers: { ...answer.headers(), "cache-control": "no-store" }, body: `${slowPhotos}\n${await answer.text()}` });
    });
    const second = await context.newPage();
    await second.goto("/");
    const comeToFront = () => page.evaluate(() => void document.dispatchEvent(new Event("visibilitychange")));
    await addAndHide(second, 4, otherComes === "before" ? comeToFront : undefined);
    if (otherComes === "after") await comeToFront();
    await expect(second.locator("#keeping")).toHaveText("Kept on this device", { timeout: 100_000 });
    await context.unroute(/keeping-worker/);
    // Both are hidden when the browser quits.
    for (const each of [page, second]) {
      await each.evaluate(() => Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true }));
      await each.goto("about:blank");
      await each.close();
    }
    const next = await context.newPage();
    await next.goto("/");
    await expectPhotos(next, otherComes === "never" ? 4 : 2);
  });

const files = (page: Page, count: number) => generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `photo-${count}-${i}.jpg`, width: i % 2 ? 600 : 900, height: 700, color: ["#c02020", "#20a040", "#2050d0", "#e0b020"][i % 4]!, topColor: "#f4f0e0" })));

async function choose(page: Page, count: number): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await files(page, count));
  await expect(page.locator("#collage")).toBeVisible();
}

const expectPhotos = (page: Page, count: number) => expect(page.locator("#photo-count")).toHaveText(count === 1 ? "1 photo" : `${count} photos`, { timeout: 100_000 });

/** With their originals. */
async function kept(page: Page, count: number): Promise<void> {
  await expect.poll(() => fileCount(page), { timeout: 100_000 }).toBe(count);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 100_000 });
}

/** Of the original photos that are stored. */
const fileCount = (page: Page) => read(page, `ask(all.objectStore("originals").count())`);

/** Reads from what Quilto has stored. */
function read(page: Page, script: string): Promise<unknown> {
  return page.evaluate((script) => new Promise((resolve, reject) => {
    const opening = indexedDB.open("quilto");
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = async () => {
      const all = opening.result.transaction(["collages", "pictures", "originals"]);
      const ask = (request: IDBRequest) => new Promise((answer) => (request.onsuccess = () => answer(request.result)));
      const answer = await new Function("all", "ask", `return ${script}`)(all, ask);
      opening.result.close();
      resolve(answer);
    };
  }), script);
}

/** Until `letAnswer`. */
async function reloadWithoutAnswer(page: Page): Promise<void> {
  await page.route(/keeping-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response: answer, headers: { ...answer.headers(), "cache-control": "no-store" }, body: `{
      const { open } = IDBFactory.prototype;
      const goes = new Promise((resolve) => (new BroadcastChannel("storage answers").onmessage = resolve));
      IDBFactory.prototype.open = function (...args) {
        const request = {};
        goes.then(() => {
          const real = open.apply(this, args);
          for (const type of ["onupgradeneeded", "onsuccess", "onerror"]) real[type] = () => { request.result = real.result; request.error = real.error; request[type](); };
        });
        return request;
      };
    }\n${await answer.text()}` });
  });
  await page.reload();
  await expect(page.locator("#kept-note")).toContainText("The storage on this device doesn’t answer", { timeout: 100_000 });
}

const letAnswer = (page: Page) => page.evaluate(() => new BroadcastChannel("storage answers").postMessage(""));
