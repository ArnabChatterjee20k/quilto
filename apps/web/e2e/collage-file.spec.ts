import { createHash, randomFillSync } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { packCollageFile, readCollageFile } from "../src/collage-file.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { KEPT_FORMAT, PAGES_FORMAT } from "../src/kept-collage.ts";
import { packPicture, unpackPicture } from "../src/kept-files.ts";
import { spreadByDate } from "../src/page-changes.ts";
import { withPageOpen } from "../src/pages.ts";
import { adjusting } from "./adjusting.ts";
import { beforeWorker } from "./before-worker.ts";
import { generatePhotos } from "./generated-photos.ts";
import { changeRequests } from "./keeping-requests.ts";
import { dropLateAnswers } from "./late-answers.ts";
import { kept } from "./kept.ts";
import { pagesOf, spread, start } from "./spread-pages.ts";

const colors = ["#c02020", "#20a040", "#2050d0"];

/** What the desktop app gives the page. `givenFile` is one that was opened outside of it. */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete window.showSaveFilePicker; // Nobody can answer it here.
    window.takeCollageFile = async () => {
      const bytes = (window as unknown as { givenFile?: number[] | "unreadable" }).givenFile;
      delete (window as unknown as { givenFile?: number[] }).givenFile;
      if (bytes === "unreadable") throw new Error("gone");
      return bytes && { name: "Lake days.quilto", size: bytes.length, read: async (start, end) => new Uint8Array(bytes.slice(start, end)).buffer };
    };
  });
  await page.goto("/");
});
test.afterEach(dropLateAnswers);

test("a collage saved as a file opens again with everything, and once more without a second copy", async ({ page }) => {
  test.slow();
  await addPhotos(page, 3);
  await page.getByRole("radio", { name: "Freeform" }).click();
  await page.locator("#collage").focus();
  for (const key of ["Enter", "Shift+ArrowDown", "Shift+ArrowDown", "Escape", "Escape"]) await page.keyboard.press(key);
  await page.locator("aside summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "Image", exact: true }).click();
  await page.locator("#background-file").setInputFiles((await generatePhotos(page, [{ name: "behind.jpg", width: 900, height: 600, color: "#305080" }]))[0]!);
  await expect(page.locator("#background-summary")).toHaveText("Your image");
  await kept(page);
  const summaries = await page.locator("aside .summary").allTextContents();
  const originals = await storedOriginals(page);
  const file = await saveFile(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Your collage file is now in Downloads. Later changes stay on this device until you save the file again.");

  // From another collage, on a device that never had this one.
  await deleteAll(page);
  await addPhotos(page, 1, "other");
  await kept(page);
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
  expect(await page.locator("aside .summary").allTextContents()).toEqual(summaries);
  await expect(page.locator("#kept-note")).toBeHidden();
  await kept(page);
  expect((await storedOriginals(page)).filter((each) => originals.includes(each)).sort()).toEqual([...originals].sort());
  await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), exportNow(page)]);

  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#status")).toHaveText("This collage is open already");
  await page.getByRole("button", { name: "New collage" }).click();
  await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(2); // The other one was kept first.
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
  await page.getByRole("button", { name: "New collage" }).click();
  await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(2);
});

test("letters from an older Quilto stay as they are, until a tap on their marked preset brings what it shows, with one Undo back", async ({ page }) => {
  test.slow();
  await addPhotos(page, 6);
  const preset = page.locator("#preset-strip").getByRole("radio", { name: "Paper number", exact: true });
  await preset.click();
  await kept(page);
  const bytes = await readFile(await saveFile(page));
  const textEnd = 12 + bytes.readUInt32LE(8);
  const content = JSON.parse(bytes.subarray(12, textEnd).toString()) as { collage: { choices: CollageChoices } };
  const choices = { ...content.collage.choices, size: "Story 9:16", layout: { kind: "shape", form: "letters", words: "MAMA" } };
  const [text, length] = [Buffer.from(JSON.stringify({ ...content, collage: { ...content.collage, places: undefined, choices } })), Buffer.alloc(4)];
  length.writeUInt32LE(text.length);
  await deleteAll(page);
  await page.locator("#choose-collage-file").setInputFiles({ name: "older.quilto", mimeType: "", buffer: Buffer.concat([bytes.subarray(0, 8), length, text, bytes.subarray(textEnd)]) });
  await expect(page.locator("#photo-count")).toHaveText("6 photos", { timeout: 20_000 });
  await expect(preset).toBeChecked();
  const layout = () => page.evaluate(async () => {
    const opening = indexedDB.open("quilto");
    await new Promise((resolve) => (opening.onsuccess = resolve));
    const asked = opening.result.transaction("collages").objectStore("collages").getAll();
    await new Promise((resolve) => (asked.onsuccess = resolve));
    opening.result.close();
    return (JSON.parse(await new Response((asked.result as { data: Blob }[]).at(-1)!.data).text()) as { choices: { layout: Record<string, unknown> } }).choices.layout;
  });
  const field = page.getByLabel("Your number or letters");
  await preset.click();
  await expect(field).not.toBeFocused();
  await expect.poll(layout, { timeout: 20_000 }).toMatchObject({ words: "MAMA", isTall: true, isNeat: true });
  await expect(preset).toBeChecked();
  await page.waitForTimeout(1100); // The next tap is one of its own.
  await preset.click();
  await expect(field).toBeFocused();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(async () => Object.keys(await layout()), { timeout: 20_000 }).not.toContain("isTall");
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
});

test("no photo of the pages that aren't open is lost: from a file, after a change and a reload, and when the open page loses its own", async ({ page }) => {
  test.slow();
  await addPhotos(page, 6);
  await kept(page);
  const originals = (await storedOriginals(page)).sort();
  const bytes = await readFile(await saveFile(page));
  const textEnd = 12 + bytes.readUInt32LE(8);
  const content = JSON.parse(bytes.subarray(12, textEnd).toString()) as { collage: { choices: CollageChoices; format: number; places?: unknown } };
  const choices = withPageOpen(spreadByDate(content.collage.choices, 3, (id) => Number(id.slice(6))), 1);
  const [text, length] = [Buffer.from(JSON.stringify({ ...content, collage: { ...content.collage, places: undefined, choices, format: PAGES_FORMAT } })), Buffer.alloc(4)];
  length.writeUInt32LE(text.length);
  await deleteAll(page);
  await page.locator("#choose-collage-file").setInputFiles({ name: "pages.quilto", mimeType: "", buffer: Buffer.concat([bytes.subarray(0, 8), length, text, bytes.subarray(textEnd)]) });
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 3, 2 of 6 photos", { timeout: 20_000 });
  await kept(page);
  await page.getByRole("radio", { name: "Honeycomb", exact: true }).click();
  await kept(page);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 3, 2 of 6 photos", { timeout: 20_000 });
  await expect(page.getByRole("radio", { name: "Honeycomb", exact: true })).toBeChecked();
  expect((await storedOriginals(page)).sort()).toEqual(originals);
  expect((await ask<string[]>(page, "getAllKeys", "pictures")).filter(([, id]) => id?.startsWith("photo-"))).toHaveLength(6);

  // The open page can lose its photos without the others.
  await page.locator("#collage").focus();
  for (const key of ["Enter", "Delete", "Enter", "Delete"]) await page.keyboard.press(key);
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 3, 0 of 4 photos");
  await page.waitForTimeout(600);
  await page.reload();
  // The two that were removed go once nothing can bring them back.
  await expect.poll(async () => (await ask<string[]>(page, "getAllKeys", "pictures")).filter(([, id]) => id?.startsWith("photo-")).length, { timeout: 20_000 }).toBe(4);
  expect((await storedOriginals(page)).every((each) => originals.includes(each))).toBe(true);
  expect(await storedOriginals(page)).toHaveLength(4);
});

test("a collage file opens when it is dropped, and when the program was started with it", async ({ page }) => {
  test.slow();
  await addPhotos(page, 2);
  await kept(page);
  const bytes = [...await readFile(await saveFile(page))];
  await deleteAll(page);
  const drop = (name: string) => page.evaluate(({ bytes, name }) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([new Uint8Array(bytes)], name));
    // As in WebKit, for a file that isn't on the disk.
    DataTransferItem.prototype.webkitGetAsEntry = () => ({
      isFile: true, isDirectory: false, name,
      file: (_onFile: unknown, onError: (error: DOMException) => void) => onError(new DOMException("Path does not exist", "NotFoundError")),
    }) as unknown as FileSystemEntry;
    document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  }, { bytes, name });
  await drop("Lake days.QUILTO");
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });

  await deleteAll(page);
  await page.addInitScript((bytes) => {
    if (sessionStorage.getItem("was-given")) return;
    sessionStorage.setItem("was-given", "yes");
    Object.assign(window, { givenFile: bytes });
  }, bytes);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });

  // While it runs, the program calls the page.
  await deleteAll(page);
  await page.evaluate((bytes) => {
    Object.assign(window, { givenFile: bytes });
    window.openCollageFile!();
  }, bytes);
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await page.evaluate(() => {
    Object.assign(window, { givenFile: "unreadable" });
    window.openCollageFile!();
  });
  await expect(page.locator("#open-file-text")).toHaveText("It can’t be read now. It may have been moved, deleted or changed.");
});

test("every photo of a file that is read in several parts is kept whole, also at the edges of a part", async ({ page }) => {
  test.slow();
  const PART_BYTES = 4 * 1024 * 1024; // As in `keeping-worker.ts`.
  /** With what is known about each photo. The first pair fills a part exactly, and the second is a byte too large for one. */
  const sizes = [PART_BYTES, PART_BYTES + 1, 1e6, PART_BYTES - 1e6, 1e6, PART_BYTES - 1e6 + 1, 9e6, 3e5, 4e5, 5e5, 2 * PART_BYTES, 1e5];
  const files = await generatePhotos(page, sizes.map((_, i) => ({ name: `photo-${i}.jpg`, width: 300, height: 200, color: `hsl(${i * 30} 60% 50%)` })));
  await page.locator("#choose-photos").setInputFiles(files);
  await expect(page.locator("#photo-count")).toHaveText("12 photos");
  await kept(page);
  const saved = await readFile(await saveFile(page));
  const read = async (start: number, end: number) => new Uint8Array(saved.subarray(start, end)).buffer;
  const { collage, pictures } = await readCollageFile(saved.length, read);
  const enlarged = await Promise.all(pictures.map(async ({ id, start, pictureBytes, originalBytes }, i) => {
    const known = (await unpackPicture(new Blob([await read(start, start + pictureBytes)])))!;
    const pack = (fileSize: number) => packPicture({ ...known, fileSize });
    let size = sizes[i]! - pack(sizes[i]!).size;
    while (pack(size).size + size !== sizes[i]) size += Math.sign(sizes[i]! - pack(size).size - size);
    const bytes = randomFillSync(new Uint8Array(size)); // What comes after the end of a JPEG doesn't matter.
    bytes.set(saved.subarray(start + pictureBytes, start + pictureBytes + originalBytes));
    return { id, picture: pack(size), original: new File([bytes], "", { type: "image/jpeg", lastModified: 1000 + i }), hash: createHash("sha256").update(bytes).digest("hex") };
  }));
  const file = test.info().outputPath("parts.quilto");
  await writeFile(file, new Uint8Array(await packCollageFile({ ...collage, format: KEPT_FORMAT, changedAt: 5 }, enlarged).arrayBuffer()));

  await deleteAll(page);
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#photo-count")).toHaveText("12 photos", { timeout: 30_000 });
  await expect(page.locator("#kept-note")).toBeHidden();
  for (const isReloaded of [false, true]) {
    if (isReloaded) await page.reload();
    const found = await page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve) => {
        const opening = indexedDB.open("quilto");
        opening.onsuccess = () => resolve(opening.result);
      });
      const all = <T,>(name: "getAll" | "getAllKeys") => new Promise<T[]>((resolve) => {
        const asking = database.transaction("originals").objectStore("originals")[name as "getAll"]();
        asking.onsuccess = () => resolve(asking.result);
      });
      const [keys, originals] = [await all<string[]>("getAllKeys"), await all<File>("getAll")];
      database.close();
      const hashes: Record<string, string> = {};
      for (const [i, original] of originals.entries()) {
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", await original.arrayBuffer()));
        hashes[keys[i]![1]!] = [...hash].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      }
      return hashes;
    });
    expect(found).toEqual(Object.fromEntries(enlarged.map(({ id, hash }) => [id, hash])));
  }
});

test("a damaged, foreign or too large file gets one sentence, and the open collage stays", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    window.roomToKeep = async () => Number(sessionStorage.getItem("room") ?? 1e9);
  });
  await page.reload();
  await addPhotos(page, 2);
  await kept(page);
  const good = await readFile(await saveFile(page));
  await deleteAll(page);
  await addPhotos(page, 1, "mine");
  await kept(page);
  const before = await storedKeys(page);
  const text = page.locator("#open-file-text");
  const expectProblem = async (buffer: Buffer, words: string) => {
    await page.locator("#choose-collage-file").setInputFiles({ name: "Lake.quilto", mimeType: "", buffer });
    await expect(text).toHaveText(words);
    await expect(page.locator("#open-file-title")).toHaveText("Lake can’t be opened");
    await page.getByRole("button", { name: "OK" }).click();
    await expect(text).toBeHidden();
  };
  await expectProblem(good.subarray(0, good.length - 1), "It is damaged, or a part of it is missing.");
  await expectProblem(Buffer.from("not a collage at all"), "It is no collage that was saved with Quilto.");
  await expectProblem(Buffer.concat([Buffer.from("QUILTO2\n"), good.subarray(8)]), "It was saved with a newer Quilto. Update Quilto to open it.");
  await page.evaluate(() => sessionStorage.setItem("room", "1000"));
  await expectProblem(good, "There isn’t enough room on this device: it needs 1 MB. Free some space, then open it again.");
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  expect(await storedKeys(page)).toEqual(before);
});

test("nothing of a collage is left when opening it is canceled", async ({ page }) => {
  test.slow();
  await addLargePhotos(page, 3);
  await kept(page);
  const file = await saveFile(page);
  await deleteAll(page);
  await changeRequests(page, (message, send) => { // The third photo takes its time.
    const all = top as unknown as { partCount?: number; goOn?: () => void };
    if (message.task === "tell part" && message.part && (all.partCount = (all.partCount ?? 0) + 1) > 4) all.goOn = send;
    else send();
  });
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#open-file-title")).toHaveText(/^Opening .+…$/);
  await page.waitForFunction(() => "goOn" in window);
  expect((await storedKeys(page)).length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.evaluate(() => (window as unknown as { goOn(): void }).goOn());
  await expect.poll(() => storedKeys(page)).toEqual([]);
  await expect(page.getByRole("button", { name: "Choose photos" })).toBeVisible();
});

test("nothing of a collage is left when Cancel is pressed while its last photo is read", async ({ page }) => {
  test.slow();
  await addLargePhotos(page, 3);
  await kept(page);
  const file = await saveFile(page);
  await deleteAll(page);
  await page.evaluate(() => {
    const slice = Blob.prototype.slice;
    Blob.prototype.slice = function (start, end) {
      if (this instanceof File && end === this.size) {
        document.querySelector<HTMLElement>("#stop-opening-file")!.click();
        Object.assign(window, { wasCanceled: true });
      }
      return slice.call(this, start, end);
    };
  });
  await page.locator("#choose-collage-file").setInputFiles(file);
  await page.waitForFunction(() => "wasCanceled" in window);
  await expect.poll(() => storedKeys(page)).toEqual([]);
  await expect(page.locator("#open-file-title")).toBeHidden();
  await expect(page.locator("#kept-collages")).toBeHidden();
});

test("a collage of which no photo can be shown isn't opened, and one with a single good photo is", async ({ page }) => {
  test.slow();
  await addPhotos(page, 2);
  await kept(page);
  const good = await readFile(await saveFile(page));
  const picturesStart = 12 + good.readUInt32LE(8);
  const { pictures } = JSON.parse(good.subarray(12, picturesStart).toString()) as { pictures: { pictureBytes: number; originalBytes: number }[] };
  await deleteAll(page);
  await addPhotos(page, 1, "mine");
  await kept(page);
  const before = await storedKeys(page);
  const open = (buffer: Buffer) => page.locator("#choose-collage-file").setInputFiles({ name: "Lake.quilto", mimeType: "", buffer });
  await open(Buffer.from(good).fill(0, picturesStart));
  await expect(page.locator("#open-file-text")).toHaveText("It is damaged, or a part of it is missing.");
  await page.getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  expect(await storedKeys(page)).toEqual(before);

  // Only the original of the last photo is good. The other one counts until it was tried.
  await open(Buffer.from(good).fill(0, picturesStart, good.length - pictures[1]!.originalBytes));
  await expect(page.locator("#kept-note")).toContainText("1 photo can’t be shown now.", { timeout: 20_000 });
  await expect(page.locator("#kept-note li")).toHaveText(["photo-0.jpg"]);
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
});

test("the open collage is kept whole before a file opens, also right after a change", async ({ page }) => {
  test.slow();
  await addPhotos(page, 1);
  await kept(page);
  const file = await saveFile(page);
  await page.addInitScript(() => {
    const isAnswered = new Promise((resolve) => Object.assign(window, { tellRoom: resolve }));
    window.roomToKeep = () => isAnswered.then(() => 1e9); // Until then, no photo is kept whole.
  });
  await deleteAll(page);
  await addPhotos(page, 3, "mine");
  const margin = () => page.locator("#margin").evaluate((slider) => (slider as HTMLElement & { value: number }).value);
  await (await adjusting(page, "Padding")).slider.press("End");
  expect(await margin()).toBe(140);
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#leave-title")).toHaveText("Keeping your photos…");
  await expect(page.locator("#open-file-title")).toBeHidden(); // Nothing of the file is copied yet.
  await page.evaluate(() => (window as unknown as { tellRoom(): void }).tellRoom());
  await expect(page.locator("#photo-count")).toHaveText("1 photo", { timeout: 20_000 });
  await page.evaluate(() => (window as unknown as { tellRoom(): void }).tellRoom()); // The page started again.
  await page.getByRole("button", { name: "New collage" }).click();
  await page.locator("#kept-collages button", { hasText: "3 photos" }).click();
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
  await expect.poll(margin).toBe(140);
  expect(await storedOriginals(page)).toHaveLength(4);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
});

test("a file that is opened while another collage is copied opens, and the copy is in the list", async ({ page }) => {
  test.slow();
  await page.route(/keeping-worker/, async (route) => {
    const answer = await route.fetch({ maxRetries: 3 });
    // Every original takes two seconds, which only a copy asks for.
    await route.fulfill({ response: answer, headers: { ...answer.headers(), "cache-control": "no-store" }, body: `{
      const { arrayBuffer } = Blob.prototype;
      Blob.prototype.arrayBuffer = async function () {
        if (this.size === 1) await new Promise((resolve) => setTimeout(resolve, 2000));
        return arrayBuffer.call(this);
      };
    }\n${await answer.text()}` });
  });
  await page.reload();
  await addPhotos(page, 1);
  await kept(page);
  const file = await saveFile(page);
  await deleteAll(page);
  await addPhotos(page, 3, "mine");
  await kept(page);
  await page.getByRole("button", { name: "New collage" }).click();
  await page.getByRole("button", { name: /^Make a copy of/ }).click();
  await expect(page.locator("#kept-collages li")).toContainText("Copying…");
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#photo-count")).toHaveText("1 photo", { timeout: 30_000 });
  await kept(page);
  await page.getByRole("button", { name: "New collage" }).click();
  await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(3);
});

test.describe("while the storage doesn't answer", () => {
  /** Beside a kept collage of 3 photos, gives a file with 1 photo and what the page is told by. */
  async function openSlowly(page: Page): Promise<{ file: string; tell: (what: "answer" | "break") => Promise<void> }> {
    test.slow();
    await addPhotos(page, 1);
    await kept(page);
    const file = await saveFile(page);
    await deleteAll(page);
    await addPhotos(page, 3, "mine");
    await kept(page);
    await page.route(/keeping-worker/, async (route) => {
      const answer = await route.fetch({ maxRetries: 3 });
      await route.fulfill({ response: answer, headers: { ...answer.headers(), "cache-control": "no-store" }, body: `{
        const { open } = IDBFactory.prototype;
        const goes = new Promise((resolve) => (new BroadcastChannel("storage").onmessage = ({ data }) => {
          if (data === "answer") resolve();
          else setTimeout(() => { throw new Error("It breaks"); });
        }));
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
    return { file, tell: (what) => page.evaluate((what) => new BroadcastChannel("storage").postMessage(what), what) };
  }
  const title = (page: Page) => page.locator("#open-file-title");

  for (const how of ["chosen", "opened with a double click"])
    test(`a file that is ${how} waits, and opens as soon as it answers`, async ({ page }) => {
      const { file, tell } = await openSlowly(page);
      if (how !== "chosen") await page.addInitScript((bytes) => {
        if (sessionStorage.getItem("wasGiven")) return;
        sessionStorage.setItem("wasGiven", "yes");
        Object.assign(window, { givenFile: bytes });
      }, [...await readFile(file)]);
      await page.reload();
      if (how === "chosen") await page.locator("#choose-collage-file").setInputFiles(file);
      await expect(title(page)).toHaveText("Waiting to open this file…", { timeout: 15_000 });
      await expect(page.locator("#open-file-text")).toHaveText("It opens as soon as the storage on this device answers.");
      await tell("answer");
      await page.unroute(/keeping-worker/);
      await expect(page.locator("#photo-count")).toHaveText("1 photo", { timeout: 30_000 });
      await expect(title(page)).toBeHidden();
      await kept(page);
      await page.getByRole("button", { name: "New collage" }).click();
      await expect(page.locator("#kept-collages li")).toContainText(["3 photos", "1 photo"]);
    });

  test("a file whose waiting is canceled doesn't open, and one says so when the storage breaks", async ({ page }) => {
    const { file, tell } = await openSlowly(page);
    await page.reload();
    await page.locator("#choose-collage-file").setInputFiles(file);
    await expect(title(page)).toHaveText("Waiting to open this file…", { timeout: 15_000 });
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(title(page)).toBeHidden();
    await tell("answer");
    await expect(page.locator("#kept-collages li")).toContainText(["3 photos"]);
    await page.waitForTimeout(1000);
    await expect(title(page)).toBeHidden();
    expect(await storedOriginals(page)).toHaveLength(3);

    await page.reload();
    await page.locator("#choose-collage-file").setInputFiles(file);
    await expect(title(page)).toHaveText("Waiting to open this file…", { timeout: 15_000 });
    await tell("break");
    await expect(title(page)).toHaveText(`${basename(file, ".quilto")} can’t be opened`);
    await expect(page.locator("#open-file-text")).toContainText("Close Quilto and open it again.");
  });
});

test("the file of the open collage takes the place of one that is still being opened", async ({ page }) => {
  test.slow();
  await addPhotos(page, 2, "other");
  await kept(page);
  const other = [...await readFile(await saveFile(page))];
  await deleteAll(page);
  await addPhotos(page, 1);
  await kept(page);
  const open = [...await readFile(await saveFile(page))];
  const give = (bytes: number[], isSlow: boolean) => page.evaluate(([bytes, isSlow]) => {
    window.takeCollageFile = async () => ({ name: "Lake days.quilto", size: bytes.length, read: async (start, end) => {
      if (isSlow && document.querySelector("#open-file-text")!.textContent === "Its photos are copied to this device.") await new Promise((resolve) => setTimeout(resolve, 5000));
      return new Uint8Array(bytes.slice(start, end)).buffer;
    } });
    window.openCollageFile!();
  }, [bytes, isSlow] as const);
  await give(other, true);
  await expect(page.locator("#open-file-title")).toHaveText("Opening Lake days…");
  await expect(page.locator("#open-file-text")).toHaveText("Its photos are copied to this device.");
  await give(open, false);
  await expect(page.locator("#status")).toHaveText("This collage is open already", { timeout: 20_000 });
  await expect(page.locator("#open-file-title")).toBeHidden();
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  expect(await storedOriginals(page)).toHaveLength(1);
});

test("once a collage was saved as a file, it says when the file has an earlier state", async ({ page }) => {
  test.slow();
  const keeping = page.locator("#keeping");
  const saveButton = page.locator("#save-collage-file");
  const inDialog = async (text: string) => {
    await page.getByRole("button", { name: "Export" }).click();
    await expect(saveButton).toHaveText(text);
    await expect(page.locator("#collage-file-is-earlier")).toBeVisible({ visible: text !== "Save as a file…" });
    await page.keyboard.press("Escape");
    await expect(saveButton).toBeHidden();
  };
  const change = async () => (await adjusting(page, "Padding")).slider.press("ArrowRight");
  const later = /Later changes stay on this device until you save the file again\./;
  await addPhotos(page, 2);
  await kept(page);
  await expect(page.locator("#keeping-where")).toHaveText("Quilto keeps the collage, only on this device. A private or incognito window forgets it when you close it.");
  await inDialog("Save as a file…");
  const file = await saveFile(page);
  await kept(page);
  await expect(page.locator("#keeping-where")).toContainText(later);
  await inDialog("Save as a file…");
  await change();
  await expect(keeping).toHaveText("Kept on this device, not in your file");
  await page.reload();
  await expect(keeping).toHaveText("Kept on this device, not in your file", { timeout: 20_000 });
  await inDialog("Save the changes to a file…");
  await page.getByRole("button", { name: "Export" }).click();
  await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), saveButton.click()]);
  await kept(page);
  await page.reload();
  await kept(page);
  await inDialog("Save as a file…");

  // The same after opening it elsewhere, but a copy of it is in no file.
  await deleteAll(page);
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await kept(page);
  await expect(page.locator("#keeping-where")).toContainText(later);
  await page.getByRole("button", { name: "New collage" }).click();
  await page.getByRole("button", { name: /^Make a copy of/ }).click();
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await kept(page);
  await expect(page.locator("#keeping-where")).not.toContainText(later);
});

test("a start with a file names it at once, and a program is asked for the place before the file is made", async ({ page }) => {
  test.slow();
  await addPhotos(page, 1);
  await kept(page);
  const file = [...await readFile(await saveFile(page))];
  await page.route(/keeping-worker/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000)); // The page isn't ready before.
    await route.continue();
  });
  await page.addInitScript((bytes) => {
    if (sessionStorage.getItem("wasGiven")) return;
    sessionStorage.setItem("wasGiven", "yes");
    Object.assign(window, { givenFile: bytes });
  }, file);
  await page.reload({ waitUntil: "commit" });
  await expect(page.locator("#open-file-title")).toHaveText("Opening Lake days…");
  expect(await page.evaluate(() => document.body.hasAttribute("data-opening"))).toBe(true);
  await expect(page.locator("#photo-count")).toHaveText("1 photo", { timeout: 20_000 });

  await page.evaluate(() => {
    window.saveFile = async (file) => {
      Object.assign(window, { wasSavingWhenAsked: !document.querySelector<HTMLElement>("#saving")!.hidden });
      const made = await (file as () => Promise<Blob | undefined>)();
      return made ? "Trips" : undefined;
    };
  });
  await page.getByRole("button", { name: "Export" }).click();
  await page.locator("#save-collage-file").click();
  await expect(page.locator("#saving-result-text")).toContainText("Your collage file is now in Trips.");
  expect(await page.evaluate(() => (window as unknown as { wasSavingWhenAsked: boolean }).wasSavingWhenAsked)).toBe(false);
});

test("a long file name stays inside the window that opens it, and Cancel in sight", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await changeRequests(page, (message, send) => {
    if (message.task !== "check file") send(); // Never answered, so the window stays.
  });
  const name = "Sommerferien_am_See_2026_mit_Oma_".repeat(6);
  await page.locator("#choose-collage-file").setInputFiles({ name: `${name}.quilto`, mimeType: "", buffer: Buffer.alloc(1000) });
  await expect(page.locator("#open-file-title")).toHaveText(`Opening ${name}…`);
  expect(await page.locator("#open-file-title").evaluate((title) => title.scrollWidth <= title.clientWidth)).toBe(true);
  await expect(page.locator("#stop-opening-file")).toBeInViewport({ ratio: 1 });

  // A press beside it doesn't stop it, unlike Escape.
  await page.mouse.click(5, 5);
  await page.waitForTimeout(300);
  await expect(page.locator("#open-file-title")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#open-file-title")).toBeHidden();
});

test("a file with many photos opens in a browser that keeps them on the disk", async ({ page, browser, baseURL, launchOptions }, testInfo) => {
  // Chromium crashed while it kept photos that it was still putting together, and only with a profile on the disk.
  const COUNT = 200;
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "photo.jpg", width: 1600, height: 1200, color: "#2050d0", noisy: true }]));
  await kept(page);
  const one = await readFile(await saveFile(page));
  const picturesStart = 12 + one.readUInt32LE(8);
  const { collage, pictures } = JSON.parse(one.subarray(12, picturesStart).toString()) as { collage: { choices: object; places?: object }; pictures: { id: string }[] };
  const ids = Array.from({ length: COUNT }, (_, i) => `photo-${i + 1}`);
  const text = Buffer.from(JSON.stringify({
    collage: { ...collage, places: undefined, photoNames: ids, choices: { ...collage.choices, photoIds: ids } },
    pictures: ids.map((id) => ({ ...pictures[0], id })),
  }));
  const start = Buffer.concat([one.subarray(0, 12), text]);
  start.writeUInt32LE(text.length, 8);
  const context = await browser.browserType().launchPersistentContext(testInfo.outputPath("profile"), launchOptions);
  try {
    const onDisk = await context.newPage();
    await onDisk.addInitScript(({ start, picture, count }) => {
      if (sessionStorage.getItem("wasGiven")) return;
      sessionStorage.setItem("wasGiven", "yes");
      const bytesOf = (text: string) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
      window.takeCollageFile = async () => {
        const file = new Blob([bytesOf(start), ...Array<Blob>(count).fill(new Blob([bytesOf(picture)]))]);
        return { name: "Many.quilto", size: file.size, read: (start, end) => file.slice(start, end).arrayBuffer() };
      };
    }, { start: start.toString("base64"), picture: one.subarray(picturesStart).toString("base64"), count: COUNT });
    await onDisk.goto(baseURL!);
    await expect(onDisk.locator("#photo-count")).toHaveText(`${COUNT} photos`, { timeout: 60_000 });
  } finally {
    await context.close();
  }
});

test("in WebKit, a collage from a file is kept as bytes like any other", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "vendor", { get: () => "Apple Computer, Inc." }));
  await page.reload();
  await addPhotos(page, 2);
  await kept(page);
  const file = await saveFile(page);
  await deleteAll(page);
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  expect(await page.evaluate(() => new Promise((resolve) => {
    const opening = indexedDB.open("quilto");
    opening.onsuccess = () => {
      const asked = opening.result.transaction("collages").objectStore("collages").getAll();
      asked.onsuccess = () => {
        opening.result.close();
        resolve(asked.result.map(({ data }: { data: unknown }) => data instanceof Uint8Array));
      };
    };
  }))).toEqual([true]);
});

test("the page only gives bytes of a collage file to be kept, because WebKit stores the whole file for a part of it", async ({ page }) => {
  await addPhotos(page, 2);
  await kept(page);
  const file = await saveFile(page);
  await deleteAll(page);
  await changeRequests(page, (message, send) => {
    if (message.task === "tell part") top!.sessionStorage.setItem("parts", `${top!.sessionStorage.getItem("parts") ?? ""}${String(message.part) === "[object ArrayBuffer]" ? "bytes " : "other "}`);
    send();
  });
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  expect(await page.evaluate(() => sessionStorage.getItem("parts"))).toMatch(/^(bytes ){3}$/); // The start, the text, and the photos.
});

test("a photo that is kept with the bytes of another file counts as missing, and its collage file brings it back", async ({ page }) => {
  test.slow();
  await addPhotos(page, 2);
  await kept(page);
  const originals = await storedOriginals(page);
  const file = await saveFile(page);
  // As WebKit did it: with the whole collage file.
  await page.evaluate(async (bytes) => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const opening = indexedDB.open("quilto");
      opening.onsuccess = () => resolve(opening.result);
    });
    await new Promise<void>((resolve) => {
      const changing = database.transaction("originals", "readwrite");
      const all = changing.objectStore("originals").openCursor();
      all.onsuccess = () => all.result?.update(new File([new Uint8Array(bytes)], "", { type: "image/jpeg" }));
      changing.oncomplete = () => resolve();
    });
    database.close();
  }, [...await readFile(file)]);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await expect(page.locator("#kept-note")).toContainText("Of 1 photo only a small copy is here");

  // It says so before a good file is replaced, and what is saved is no broken photo.
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.locator("#collage-file-size")).toContainText("Of 1 photo it has only a small copy.");
  await page.keyboard.press("Escape");
  const poorFile = await saveFile(page);
  await expect(page.locator("#saving-result-text")).toContainText("Of photo-0.jpg it has only a small copy");
  expect((await readFile(poorFile)).length).toBeLessThan((await readFile(file)).length);

  // The good file is not taken for this collage.
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#kept-note")).toBeHidden({ timeout: 20_000 });
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await kept(page);
  const now = await storedOriginals(page);
  for (const original of originals) expect(now).toContain(original);
});

test("before and after saving, the image behind counts among the small copies", async ({ page }) => {
  await addPhotos(page, 2);
  await page.locator("aside summary", { hasText: "Background" }).click();
  await page.getByRole("radio", { name: "Image", exact: true }).click();
  await page.locator("#background-file").setInputFiles((await generatePhotos(page, [{ name: "behind.jpg", width: 900, height: 600, color: "#305080" }]))[0]!);
  await expect(page.locator("#background-summary")).toHaveText("Your image");
  await kept(page);
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const opening = indexedDB.open("quilto");
      opening.onsuccess = () => resolve(opening.result);
    });
    await new Promise<void>((resolve) => {
      const changing = database.transaction("originals", "readwrite");
      changing.objectStore("originals").clear();
      changing.oncomplete = () => resolve();
    });
    database.close();
  });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("2 photos");
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.locator("#collage-file-size")).toContainText("Of 3 photos it has only a small copy.");
  await page.keyboard.press("Escape");
  await saveFile(page);
  await expect(page.locator("#saving-result-text")).toContainText("Of 3 photos it has only a small copy");
});

test("a file with originals of a wrong length opens with small copies, and once more without a second copy", async ({ page }) => {
  test.slow();
  await addPhotos(page, 2);
  await kept(page);
  const good = await readFile(await saveFile(page));
  const textEnd = 12 + good.readUInt32LE(8);
  const content = JSON.parse(good.subarray(12, textEnd).toString()) as { pictures: { originalBytes: number }[] };
  const extra = Buffer.alloc(5000);
  content.pictures.at(-1)!.originalBytes += extra.length; // As files were that were saved from a damaged collage.
  const text = Buffer.from(JSON.stringify(content));
  const start = Buffer.from(good.subarray(0, 12));
  start.writeUInt32LE(text.length, 8);
  const buffer = Buffer.concat([start, text, good.subarray(textEnd), extra]);
  await deleteAll(page);
  const open = () => page.locator("#choose-collage-file").setInputFiles({ name: "Lake.quilto", mimeType: "", buffer });
  await open();
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await expect(page.locator("#keeping-where")).toContainText("Only a small copy of 1 photo is kept.");
  await open();
  await expect(page.locator("#status")).toHaveText("This collage is open already");
  await page.getByRole("button", { name: "New collage" }).click();
  await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(1);
  await open();
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await page.getByRole("button", { name: "New collage" }).click();
  await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(1);
});

test("photos whose files were moved are named, and come back as small copies", async ({ page }, testInfo) => {
  test.slow();
  await page.addInitScript(() => {
    window.roomToKeep = async () => 0; // So that the app has no whole copy of its own.
  });
  await page.reload();
  const paths = await Promise.all((await photos(page, 2, "lake")).map(async ({ name, buffer }) => {
    const path = testInfo.outputPath(name);
    await writeFile(path, buffer);
    return path;
  }));
  await page.locator("#choose-photos").setInputFiles(paths);
  await expect(page.locator("#status")).toHaveText("Added 2 photos", { timeout: 20_000 });
  await expect(page.locator("#kept-note")).toContainText("There isn’t enough room");
  await rm(paths[1]!);
  const file = await saveFile(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Your collage file is now in Downloads. Of lake-1.jpg it has only a small copy, because the file can’t be read now.");
  await deleteAll(page);
  await page.addInitScript(() => {
    window.roomToKeep = async () => 1e9;
  });
  await page.reload();
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  await expect(page.locator("#keeping-where")).toContainText("Only a small copy of 1 photo is kept.");
});

test("photos that haven't arrived are named, and their places stay for the same files", async ({ page }, testInfo) => {
  test.slow();
  await page.addInitScript(() => {
    const { slice } = Blob.prototype;
    Blob.prototype.slice = function (start, end, type) {
      const part = slice.call(this, start, end, type);
      if (this instanceof File && /^lake-[13]/.test(this.name) && !sessionStorage.isDriveBack) part.arrayBuffer = () => new Promise(() => {});
      return part;
    };
  });
  await page.clock.install();
  await page.reload();
  const paths = await Promise.all((await photos(page, 5, "lake")).map(async ({ name, buffer }) => {
    const path = testInfo.outputPath(name);
    await writeFile(path, buffer);
    return path;
  }));
  await page.locator("#choose-photos").setInputFiles(paths);
  await expect(page.locator("#import-count")).toHaveText("3 of 5", { timeout: 40_000 });
  await page.clock.fastForward(30_000); // Only now, so that a slow computer has time for the others.
  await expect(page.locator("#skipped-summary")).toContainText("2 photos haven’t arrived yet", { timeout: 20_000 });
  await page.waitForTimeout(1500); // `kept` waits until nothing would be lost, which isn't so yet.
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
  const willMiss = async (count: number, words: string) => {
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.locator("#collage-file-size")).toHaveText(new RegExp(`^The file has about [\\d.]+ [kKM]B\\.${words}$`));
    await page.keyboard.press("Escape");
    await expect(page.locator("#photo-count")).toHaveText(`${count} photos`);
  };
  await willMiss(3, " 2 photos won’t be in it, because they haven’t arrived yet\\.");
  await expectOpenByItself(page);
  const file = await saveFile(page);
  await expect(page.locator("#saving-result-text")).toHaveText("Your collage file is now in Downloads. 2 photos are not in this file, because they haven’t arrived yet.");
  await page.locator("#saving-result summary").click();
  await expect(page.locator("#saving-result li")).toHaveText(["lake-1.jpg", "lake-3.jpg"]);

  // The kept collage loses their places when the page goes. The file has them, also in the same browser.
  const note = page.locator("#kept-note-text");
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#status")).toHaveText("This collage is open already");
  await page.reload();
  await expect(note).toContainText("2 photos couldn’t be brought back.");
  await expect(page.locator("#keeping")).toHaveText("Kept on this device, not in your file");
  const inList = page.locator("#kept-collages li:not(.coming)");
  for (const isFirst of [true, false]) {
    if (!isFirst) {
      await page.getByRole("button", { name: "New collage" }).click();
      await expect(inList).toHaveCount(2);
    }
    await page.locator("#choose-collage-file").setInputFiles(file);
    await expect(note).toContainText("2 photos are not here, because they hadn’t arrived when the collage was saved.", { timeout: 20_000 });
    await expect(page.locator("#kept-note li")).toHaveText(["lake-1.jpg", "lake-3.jpg"]);
    await kept(page);
  }

  await deleteAll(page);
  await page.locator("#choose-collage-file").setInputFiles(file);
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
  await expect(note).toContainText("2 photos are not here, because they hadn’t arrived when the collage was saved. Add the same files again, and they take their places.");
  await expect(page.locator("#kept-note li")).toHaveText(["lake-1.jpg", "lake-3.jpg"]);
  await kept(page);
  const again = await saveFile(page);
  await expect(page.locator("#saving-result-text")).toContainText("2 photos are not in this file, because they haven’t arrived yet.");
  await page.reload();
  await expect(note).toContainText("2 photos are not here");
  await page.evaluate(() => (sessionStorage.isDriveBack = "yes"));
  await willMiss(3, " 2 photos won’t be in it, because they haven’t arrived yet\\.");
  await page.locator("#choose-photos").setInputFiles(paths[3]!);
  await expect(note).toHaveText("1 photo is complete again. 1 photo is still not here.");
  await willMiss(4, " 1 photo won’t be in it, because it hasn’t arrived yet\\.");
  await page.locator("#choose-photos").setInputFiles(paths[1]!);
  await expect(page.locator("#photo-count")).toHaveText("5 photos", { timeout: 20_000 });
  await willMiss(5, "");
  await kept(page);
  const whole = await saveFile(page);
  await expect(page.locator("#saving-result-text")).toContainText("Later changes stay on this device");
  const inFile = async (path: string) => {
    const bytes = await readFile(path);
    return readCollageFile(bytes.length, async (start, end) => new Uint8Array(bytes.subarray(start, end)).buffer);
  };
  const names = ["lake-0.jpg", "lake-1.jpg", "lake-2.jpg", "lake-3.jpg", "lake-4.jpg"];
  for (const each of [file, again, whole]) expect((await inFile(each)).collage.photoNames).toEqual(names);
  expect((await inFile(again)).pictures.map(({ originalBytes }) => originalBytes > 0)).toEqual([true, false, true, false, true]);
  expect((await inFile(whole)).pictures.every(({ originalBytes }) => originalBytes > 0)).toBe(true);
});

test("while Export is open, it follows photos that arrive, and the file has them", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    const { slice, arrayBuffer } = Blob.prototype;
    const isHere = (name: string) => new Promise<void>((resolve) => addEventListener(`here ${name}`, () => resolve(), { once: true }));
    const waits = new Map(["lake-1.jpg", "lake-3.jpg"].map((name) => [name, isHere(name)]));
    Blob.prototype.slice = function (start, end, type) {
      const part = slice.call(this, start, end, type);
      const wait = this instanceof File ? waits.get(this.name) : undefined;
      if (wait) part.arrayBuffer = () => wait.then(() => arrayBuffer.call(part));
      return part;
    };
  });
  await page.clock.install();
  await page.reload();
  await page.locator("#choose-photos").setInputFiles(await photos(page, 5, "lake"));
  await expect(page.locator("#import-count")).toHaveText("3 of 5", { timeout: 40_000 });
  await page.clock.fastForward(30_000);
  await expect(page.locator("#skipped-summary")).toContainText("2 photos haven’t arrived yet", { timeout: 20_000 });
  await page.getByRole("button", { name: "Export" }).click();
  const size = page.locator("#collage-file-size");
  await expect(size).toContainText("2 photos won’t be in it, because they haven’t arrived yet.");
  const arrive = (name: string) => page.evaluate((file) => dispatchEvent(new Event(`here ${file}`)), name);
  await arrive("lake-1.jpg");
  await expect(size).toHaveText(/^The file has about [\d.]+ [kKM]B\. 1 photo won’t be in it, because it hasn’t arrived yet\.$/, { timeout: 20_000 });
  await arrive("lake-3.jpg");
  await expect(size).toHaveText(/^The file has about [\d.]+ [kKM]B\.$/, { timeout: 20_000 });
  await expect(page.locator("#save-collage-file")).toBeVisible();
  await page.keyboard.press("Escape");
  await kept(page);
  const bytes = await readFile(await saveFile(page));
  const { collage, pictures } = await readCollageFile(bytes.length, async (start, end) => new Uint8Array(bytes.subarray(start, end)).buffer);
  expect(collage.photoNames).toHaveLength(5);
  expect(pictures.every(({ originalBytes }) => originalBytes > 0)).toBe(true);
});

test.describe("in a browser", () => {
  let page: Page;
  test.beforeEach(async ({ browser, baseURL }) => {
    page = await browser.newPage();
    await page.goto(baseURL!);
  });
  test.afterEach(() => page.close());

  /** Every place that the person chooses is in the browser's private files. */
  const givePlaces = (how: "works" | "is full" | "is slow" | "changed their mind") => page.evaluate((how) => {
    window.showSaveFilePicker = async ({ suggestedName }) => {
      if (how === "changed their mind") throw new DOMException("", "AbortError");
      const folder = await navigator.storage.getDirectory();
      const handle = await folder.getFileHandle(suggestedName, { create: true });
      handle.remove ??= () => folder.removeEntry(suggestedName); // WebKit has none, but it can't ask for a place either.
      const { createWritable } = handle;
      handle.createWritable = async () => {
        const writing = await createWritable.call(handle);
        const { write } = writing;
        writing.write = async (part) => {
          if (how === "is full") throw new DOMException("", "QuotaExceededError");
          await write.call(writing, part);
          if (how === "is slow") await new Promise((resolve) => Object.assign(window, { goOn: resolve }));
        };
        return writing;
      };
      return handle;
    };
  }, how);
  const chosenFiles = () => page.evaluate(async () => {
    const folder = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemFileHandle> };
    const files: { name: string; bytes: number[] }[] = [];
    for await (const handle of folder.values()) {
      const file = await handle.getFile().catch(() => undefined); // It can be removed just now.
      if (file) files.push({ name: handle.name, bytes: [...new Uint8Array(await file.arrayBuffer())] });
    }
    return files;
  });
  const save = async () => {
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("button", { name: "Save as a file…" }).click();
  };
  const news = () => page.locator("#saving-result-text");

  test("a collage goes to the file that was chosen, and opens with the button for photos", async () => {
    test.slow();
    await addPhotos(page, 3);
    await kept(page);
    await givePlaces("changed their mind");
    await save();
    await expect(page.getByRole("button", { name: "Save as a file…" })).toBeVisible(); // The dialog is as it was.
    await expect(page.locator("#collage-file-size")).toHaveText("The file has about 1 MB.");
    await page.keyboard.press("Escape");
    await givePlaces("works");
    await save();
    await expect(news()).toHaveText(/^Your collage file is saved as “Quilto \d{4}-\d\d-\d\d\.quilto”\. Later changes stay/);
    const [file] = await chosenFiles();
    expect(await chosenFiles()).toHaveLength(1);

    await deleteAll(page);
    const chosen = { name: file!.name, mimeType: "", buffer: Buffer.from(file!.bytes) };
    await page.locator("#choose-photos").setInputFiles(chosen);
    await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 20_000 });
    await kept(page);

    // A damaged one leaves the open collage alone.
    await page.locator("#choose-photos").setInputFiles({ ...chosen, buffer: chosen.buffer.subarray(0, -1) });
    await expect(page.locator("#open-file-text")).toHaveText("It is damaged, or a part of it is missing.");
    await page.getByRole("button", { name: "OK" }).click();
    await page.locator("#choose-photos").setInputFiles({ ...chosen, buffer: Buffer.concat([Buffer.from("QUILTO2\n"), chosen.buffer.subarray(8)]) });
    await expect(page.locator("#open-file-text")).toHaveText("It was saved with a newer Quilto. Load this page again to open it.");
    await expect(page.locator("#photo-count")).toHaveText("3 photos");
  });

  test("where the name of the file has no ending, the message says to add it", async () => {
    await addPhotos(page, 1);
    await givePlaces("works");
    await page.evaluate(() => {
      const { showSaveFilePicker } = window;
      window.showSaveFilePicker = (options) => showSaveFilePicker!({ ...options, suggestedName: "Lake for Anna" });
    });
    await save();
    await expect(news()).toContainText("Your collage file is saved as “Lake for Anna”. Add .quilto to its name, so that it can be opened again.");
  });

  test("nothing is left of a collage file when saving is canceled, or when the disk is full", async () => {
    await addPhotos(page, 2);
    await givePlaces("is slow");
    await save();
    await page.waitForFunction(() => "goOn" in window);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("#saving")).toBeHidden();
    await page.evaluate(() => (window as unknown as { goOn(): void }).goOn());
    await expect.poll(chosenFiles).toEqual([]);
    // The browser empties a file as soon as it is chosen, and the page can't know whether there was one.
    await expect(news()).toHaveText("Nothing was saved. If you chose an existing file, it is gone, so save again.");

    await givePlaces("is full");
    await save();
    await expect(news()).toHaveText("Nothing was saved. There isn’t enough free space on this device: the file needs 1 MB. Free some space, then try again. If you chose an existing file, it is gone.");
    await expect.poll(chosenFiles).toEqual([]);

    // The browser can still hold the file for a moment.
    await page.evaluate(() => {
      const { showSaveFilePicker } = window;
      window.showSaveFilePicker = async (options) => {
        const handle = await showSaveFilePicker!(options);
        const remove = handle.remove!.bind(handle);
        let tries = 0;
        handle.remove = async () => {
          if (++tries < 3) throw new DOMException("", "NoModificationAllowedError");
          await remove();
        };
        return handle;
      };
    });
    await save();
    await expect.poll(async () => (await chosenFiles()).length).toBe(1);
    await expect(news()).toContainText("There isn’t enough free space on this device");
    await expect.poll(chosenFiles).toEqual([]);
  });

  test("saving again right after Cancel gives the collage as it is now, and leaves nothing of the first file", async () => {
    // The answer to the first save comes only after the second save has asked.
    await page.addInitScript(() => {
      for (const { prototype } of [Worker, MessagePort]) {
        const { get, set } = Object.getOwnPropertyDescriptor(prototype, "onmessage")!;
        Object.defineProperty(prototype, "onmessage", {
          get,
          set(this: Worker | MessagePort, listener: (event: MessageEvent) => void) {
            set!.call(this, (event: MessageEvent) => {
              if (event.data?.packed && !("sendHeld" in window)) Object.assign(window, { sendHeld: () => listener.call(this, event) });
              else listener.call(this, event);
            });
          },
        });
      }
    });
    await page.reload();
    await changeRequests(page, (message, send) => {
      send();
      if (message.task === "pack collage") setTimeout(() => (top as unknown as { sendHeld?: () => void }).sendHeld?.());
    });
    await addPhotos(page, 2);
    await kept(page);
    await givePlaces("works");
    await save();
    await expect(page.locator("#saving")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(chosenFiles).toEqual([]); // While the first file is still being put together.
    await (await adjusting(page, "Padding")).slider.press("End");
    await save();
    await expect(news()).toContainText("Your collage file is saved as");
    const [file] = await chosenFiles();
    const bytes = Buffer.from(file!.bytes);
    const { collage } = JSON.parse(bytes.subarray(12, 12 + bytes.readUInt32LE(8)).toString()) as { collage: { choices: object } };
    expect(JSON.stringify(collage.choices)).toMatch(/"margin":140\b/);
  });

  test("where no place can be chosen, it goes to Downloads through the private files, and can be shared", async () => {
    test.slow();
    await page.evaluate(() => {
      delete window.showSaveFilePicker;
      navigator.canShare = () => true;
      navigator.share = async ({ files } = {}) => {
        if (!("isRefused" in window)) {
          Object.assign(window, { isRefused: true });
          throw new DOMException("", "NotAllowedError");
        }
        Object.assign(window, { shared: [files![0]!.name, files![0]!.size] });
      };
    });
    await addPhotos(page, 2);
    await kept(page);
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), save()]);
    const { length } = await readFile(await download.path());
    await expect(news()).toHaveText("Your collage file is now in Downloads. Later changes stay on this device until you save the file again.");
    expect((await chosenFiles()).map(({ bytes }) => bytes.length)).toEqual([length]);
    const share = page.getByRole("button", { name: "Share", exact: true });
    await share.click();
    await expect(news()).toHaveText("Sharing didn’t work, but it is now in Downloads.");
    await expect(share).toBeHidden();

    await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), save()]);
    await share.click();
    await expect(page.locator("#status")).toHaveText("Shared");
    expect(await page.evaluate(() => (window as unknown as { shared: unknown }).shared)).toEqual([download.suggestedFilename(), length]);
    await page.evaluate(() => {
      StorageManager.prototype.estimate = async () => ({ usage: 0, quota: 1000 });
    });
    await expectOpenByItself(page);
    await page.getByRole("button", { name: "Export" }).click();
    await expect(page.locator("#collage-file-size")).toHaveText("The file has about 1 MB. This device hasn’t enough room for it now.");
    await page.getByRole("button", { name: "Save as a file…" }).click();
    await expect(news()).toContainText("There isn’t enough free space on this device: the file needs 1 MB.");
  });

  test("without private files it is saved all the same", async () => {
    await page.evaluate(() => {
      delete window.showSaveFilePicker;
    });
    await beforeWorker(page, "collage-file-worker", `StorageManager.prototype.getDirectory = () => Promise.reject(new DOMException("", "SecurityError"));`);
    await addPhotos(page, 2);
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), save()]);
    const path = `${await download.path()}.quilto`;
    await download.saveAs(path);
    await deleteAll(page);
    await page.keyboard.press("Control+o"); // The browser's own dialog doesn't come.
    await page.locator("#choose-collage-file").setInputFiles(path);
    await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 20_000 });
  });
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
  test("photos are chosen from photos alone, and any file can be a collage", async ({ page }) => {
    await expect(page.locator("#choose-photos")).toHaveAttribute("accept", "image/*");
    await expect(page.locator("#choose-collage-file")).toHaveAttribute("accept", "");
    const button = page.getByRole("button", { name: "Open a collage file" });
    await expect(button).toBeInViewport({ ratio: 1 });
    const [choosing] = await Promise.all([page.waitForEvent("filechooser"), button.tap()]);
    await choosing.setFiles({ name: "from a friend", mimeType: "", buffer: Buffer.from("hello") });
    await expect(page.locator("#open-file-text")).toHaveText("It is no collage that was saved with Quilto.");
  });
});

const photos = (page: Page, count: number, name = "photo") => generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${name}-${i}.jpg`, width: i % 2 ? 600 : 900, height: 700, color: colors[i]!, topColor: "#f4f0e0" })));

test("when a photo that goes on on the next page can't be read, that page counts only its own photos", async ({ page }) => {
  test.slow();
  await start(page, [2, 2]);
  await spread(page, 2);
  const canvas = page.locator("#collage");
  const pick = async (part: number) => {
    const { x, y, width, height } = (await canvas.boundingBox())!;
    await page.mouse.click(x + width * part, y + height / 2);
  };
  await pick(0.45);
  const name = /: (day-0-\d\.jpg)/.exec(await page.locator("#status").textContent() ?? "")![1]!;
  await page.getByRole("button", { name: "Continue on next page" }).click();
  await kept(page);
  const file = await readFile(await saveFile(page));
  let at = 12 + file.readUInt32LE(8);
  const { pictures } = JSON.parse(file.subarray(12, at).toString()) as { pictures: { pictureBytes: number; originalBytes: number }[] };
  for (const [i, { pictureBytes, originalBytes }] of pictures.entries()) {
    if (i === Number(name[6])) file.fill(0, at, at + pictureBytes + originalBytes);
    at += pictureBytes + originalBytes;
  }
  await deleteAll(page);
  await page.locator("#choose-collage-file").setInputFiles({ name: "Lake.quilto", mimeType: "", buffer: file });
  await expect(page.locator("#kept-note li")).toHaveText([name], { timeout: 20_000 });
  await pagesOf(page).nth(1).click();
  await canvas.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#status")).toContainText("Photo 1 of 2");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#status")).toContainText("Photo 2 of 2");
});

async function addPhotos(page: Page, count: number, name?: string): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await photos(page, count, name));
  await expect(page.locator("#status")).toHaveText(count === 1 ? "Added 1 photo" : `Added ${count} photos`, { timeout: 20_000 });
}

/** Each is read alone from a collage file. */
async function addLargePhotos(page: Page, count: number): Promise<void> {
  const files = (await photos(page, count)).map((photo) => ({ ...photo, buffer: Buffer.concat([photo.buffer, Buffer.alloc(3_000_000)]) }));
  await page.locator("#choose-photos").setInputFiles(files);
  await expect(page.locator("#photo-count")).toHaveText(`${count} photos`, { timeout: 20_000 });
}

/** On a phone, where Export has the collage file in a row that is closed as long as nothing is wrong. */
async function expectOpenByItself(page: Page): Promise<void> {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 664 });
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.locator("#save-collage-file")).toBeVisible();
  await expect(page.locator("#export-format")).toBeHidden(); // Nothing is wrong with that.
  await page.keyboard.press("Escape");
  await page.setViewportSize(size);
}

/** Gives the path of the file. */
async function saveFile(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Export" }).click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.getByRole("button", { name: "Save as a file…" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^Quilto \d{4}-\d\d-\d\d\.quilto$/);
  const path = `${await download.path()}.quilto`;
  await download.saveAs(path);
  return path;
}

async function exportNow(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("button", { name: "Save image" }).click();
}

/** As on a device that never had a collage. */
async function deleteAll(page: Page): Promise<void> {
  await page.goto("/licenses/yunet.txt");
  await page.evaluate(() => new Promise((resolve, reject) => {
    const deleting = indexedDB.deleteDatabase("quilto");
    deleting.onsuccess = resolve;
    deleting.onerror = reject;
  }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Choose photos" })).toBeVisible();
}

const ask = <Answer>(page: Page, name: "getAll" | "getAllKeys", store: string) => page.evaluate(async ({ name, store }) => {
  const database = await new Promise<IDBDatabase>((resolve) => {
    const opening = indexedDB.open("quilto");
    opening.onsuccess = () => resolve(opening.result);
  });
  const found = await new Promise<unknown[]>((resolve) => {
    const asking = database.transaction(store).objectStore(store)[name as "getAll"]();
    asking.onsuccess = () => resolve(asking.result);
  });
  database.close();
  return Promise.all(found.map(async (each) => (each instanceof File ? `${each.type} ${each.lastModified} ${await each.text()}` : each)));
}, { name, store }) as Promise<Answer[]>;

const storedOriginals = (page: Page) => ask<string>(page, "getAll", "originals");
/** Without the small picture that the list of kept collages shows, which is drawn whenever a collage is left. */
const storedKeys = async (page: Page) => (await Promise.all(["collages", "pictures", "originals"].map((store) => ask<string | string[]>(page, "getAllKeys", store))))
  .flat().filter((key) => key[0] !== "collage picture");
