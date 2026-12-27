import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { adjusting } from "./adjusting.ts";
import { captionInk } from "./caption-ink.ts";
import { holdFaceFinder } from "./face-finder.ts";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoSpec } from "./generated-photos.ts";
import { edge, focusSize, letGo, nextFrame, ring, swipe } from "./picked-frame.ts";
import { kept } from "./kept.ts";

test.use({ actionTimeout: 15_000 });

/** For the search, a second in which nobody does anything, and drawing. */
const FACE_WAIT = { timeout: 30_000 };
/** Every fourth photo has three people side by side. */
const photos = Array.from({ length: 12 }, (_, i): PhotoSpec => {
  const photo = { name: `${i}.jpg`, color: `hsl(${i * 47} 45% 60%)` };
  if (i % 4 === 1) return { ...photo, width: 1200, height: 800, faces: [[1 / 6, 0.42, 0.065], [0.5, 0.42, 0.065], [5 / 6, 0.42, 0.065]] };
  return { ...photo, ...(i % 2 ? { width: 800, height: 600 } : { width: 600, height: 800 }), face: [0.5, 0.4, 0.12] };
});

const note = (page: Page) => page.locator("#everybody-note");
const round = (page: Page) => page.locator("#photo-round");
const undo = (page: Page) => page.getByRole("button", { name: "Undo" });

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  test.slow(); // Finding faces takes seconds.
  await page.goto("/");
  // These drawn photos look alike, and what is said about that goes first.
  await page.addStyleTag({ content: "#sorting-note { display: none; }" });
});
test.afterEach(() => expect(pageErrors).toEqual([]));

async function start(page: Page, preset: string, count = photos.length): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos.slice(0, count)));
  await expect(page.locator("#photo-count")).toHaveText(`${count} photos`, { timeout: 15_000 });
  await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await choosePreset(page, preset);
}

async function choosePreset(page: Page, name: string): Promise<void> {
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  await page.locator("#preset-strip").getByRole("radio", { name, exact: true }).click();
}

/** How many pixels of the faces' skin stickers and texts cover. */
async function skinCovered(page: Page): Promise<number> {
  await nextFrame(page);
  const seen = async (hasThings: boolean) => {
    await page.locator("#texts").evaluate((canvas: HTMLElement, hasThings) => (canvas.style.visibility = hasThings ? "" : "hidden"), hasThings);
    return pixelsIn(page, await page.locator("#stage").screenshot(), [138, 90, 60]);
  };
  const free = await seen(false);
  return free - (await seen(true));
}

/** Of the kept ones. */
function photosWithFaces(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("quilto");
      request.onsuccess = () => resolve(request.result);
    });
    const all = await new Promise<unknown[]>((resolve) => {
      const request = database.transaction("pictures").objectStore("pictures").getAll();
      request.onsuccess = () => resolve(request.result);
    });
    database.close();
    const texts = await Promise.all(all.map((picture) => (picture instanceof Blob ? picture.text() : "")));
    return texts.filter((text) => text.includes('"faces":[{')).length;
  });
}

/** The photos of the kept collage, those in wide places, and those of a shape as they are read. */
function keptPlaces(page: Page): Promise<{ photoIds: string[]; wide: string[]; inShape: string[] }> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("quilto");
      request.onsuccess = () => resolve(request.result);
    });
    const all = await new Promise<{ data: Blob }[]>((resolve) => {
      const request = database.transaction("collages").objectStore("collages").getAll();
      request.onsuccess = () => resolve(request.result);
    });
    database.close();
    const { photoIds, layout } = JSON.parse(await all[0]!.data.text()).choices as { photoIds: string[]; layout: { wide?: number[]; order?: number[]; kind: string } };
    const named = (indexes: readonly number[]) => indexes.map((i) => photoIds[i]!);
    return { photoIds, wide: named(layout.wide ?? []), inShape: layout.kind === "shape" ? named(layout.order ?? photoIds.map((_, i) => i)) : [] };
  });
}

/** The room that the kept collage leaves around its photos. */
function keptFit(page: Page): Promise<unknown> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("quilto");
      request.onsuccess = () => resolve(request.result);
    });
    const all = await new Promise<{ data: Blob }[]>((resolve) => {
      const request = database.transaction("collages").objectStore("collages").getAll();
      request.onsuccess = () => resolve(request.result);
    });
    database.close();
    const fit = /"fit":(\{[^}]*\})/.exec((await all[0]?.data.text()) ?? "");
    return fit ? JSON.parse(fit[1]!) : undefined;
  });
}

/** Necks and a chin can be below stickers. A hidden face or two have far more. */
const FEW = 150;

test("where every place has a face, the same line comes for a new sticker and makes it smaller, in one step", async ({ page }) => {
  // Nine people in each photo, in three rows.
  const faces = [1 / 6, 0.5, 5 / 6].flatMap((x) => [0.17, 0.5, 0.83].map((y) => [x, y, 0.065] as const));
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#a0c0e0", "#90b8a8", "#b0b8d8", "#a8b8c8"].map((color, i) => ({ name: `${i}.jpg`, width: 1200, height: 800, color, faces }))));
  await expect(page.locator("#photo-count")).toHaveText("4 photos", { timeout: 15_000 });
  await expect.poll(() => photosWithFaces(page), FACE_WAIT).toBe(4);
  await page.waitForTimeout(1500); // They are used after a quiet second.
  await page.locator("aside > details > summary", { hasText: "Stickers" }).click();
  await page.getByRole("button", { name: "Add star", exact: true }).click();
  const size = () => page.getByLabel("Sticker size").inputValue().then(Number);
  await ring(page); // The slider shows the sticker's size from the next frame on.
  const first = await size();
  await page.locator("[data-text=done]").click();
  const asks = page.locator("#covering-note");
  await expect(asks).toContainText("A sticker covers a face.");
  const covered = await skinCovered(page);
  expect(covered).toBeGreaterThan(FEW);
  await page.getByRole("button", { name: "Make smaller" }).click();
  await expect(asks).toBeHidden();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Make sticker smaller");
  expect(await skinCovered(page)).toBeLessThan(covered / 2);
  await page.locator("#sticker-list button").first().click();
  await expect.poll(size).toBeLessThan(first);
  await page.locator("[data-text=done]").click();
  await undo(page).click();
  await page.locator("#sticker-list button").first().click();
  await expect.poll(size).toBe(first);
  await page.locator("[data-text=done]").click();
  for (let i = 0; i < 3; i++) await page.locator("#shuffle").click();
  await page.waitForTimeout(400);
  await expect(asks).toBeHidden(); // It was asked about this one.
});

test.describe("on a phone, once faces are found", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  const tab = (page: Page, name: string) => page.locator("#panel-choice").getByText(name, { exact: true }).tap();
  const shuffle = async (page: Page) => {
    await page.locator("#shuffle").evaluate((button: HTMLElement) => button.click());
    await nextFrame(page);
  };
  const placeOf = async (page: Page) => {
    await tab(page, "Stickers");
    await page.locator("#sticker-list button").first().tap();
    const [{ x, y }, collage] = [await ring(page), await edge(page)];
    await letGo(page);
    return [(x - collage.x) / collage.width, (y - collage.y) / collage.height].map((share) => Math.round(share * 1000) / 1000);
  };

  test.beforeEach(async ({ page }) => {
    // On these colors every face is found. One in each photo leaves room between them.
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos.filter(({ face }) => face).map((photo, i) => ({ ...photo, color: ["#a0c0e0", "#90b8a8", "#b0b8d8"][i % 3]! }))));
    await expect(page.locator("#photo-count")).toHaveText("9 photos", { timeout: 15_000 });
    await tab(page, "Settings");
    await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).tap();
    await page.getByRole("radio", { name: "Story 9:16" }).tap();
    await expect.poll(() => photosWithFaces(page), FACE_WAIT).toBe(9);
    await page.waitForTimeout(1500); // They are used after a quiet second.
    await page.locator("#keep-background").evaluate((box: HTMLElement) => box.click()); // Wood has the color of skin.
    await tab(page, "Stickers");
  });

  test("a sticker that nobody has moved keeps off faces after Shuffle, a preset and another layout, in the same step", async ({ page }) => {
    for (const name of ["Add star", "Add rose"]) {
      await page.getByRole("button", { name, exact: true }).tap();
      await letGo(page);
    }
    expect(await skinCovered(page)).toBeLessThan(FEW);
    const first = await placeOf(page);
    const moves = [
      ...Array.from({ length: 6 }, () => () => shuffle(page)),
      () => page.locator("#preset-strip ui-segmented-control-item").nth(2).evaluate((item: HTMLElement) => item.click()),
      ...['#layout [value="grid"]', '#layout [value="feature"]', '#large-at [value="center"]', '#large-at [value="corner"]'].map((item) => () => page.locator(item).evaluate((item: HTMLElement) => item.click())),
    ];
    let movedCount = 0;
    let before = first;
    for (const [i, move] of moves.entries()) {
      await move();
      expect(await skinCovered(page), `${i}`).toBeLessThan(FEW);
      const now = await placeOf(page);
      if (now.join() !== before.join()) movedCount++;
      before = now;
      await expect(page.locator("#covering-note")).toBeHidden();
    }
    expect(movedCount).toBeGreaterThan(0);
    for (const _ of moves) if ((await page.locator("#undo").getAttribute("title")) !== "Undo: Add sticker") await page.locator("#undo").tap();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add sticker");
    expect(await placeOf(page)).toEqual(first);
  });

  for (const order of ["text, stickers", "stickers, text"]) test(`photos that come under a text and stickers (${order}) give the text something behind it and the stickers other places, in one step`, async ({ page }) => {
    await tab(page, "Settings");
    await adjusting(page, "Padding").then(({ number }) => number.fill("140").then(() => number.press("Enter")));
    const adding = {
      text: async () => {
        await tab(page, "Text");
        await page.locator("#add-text").tap();
        await page.keyboard.type("With love");
        await page.locator("#text-looks").getByRole("radio", { name: "Magazine" }).evaluate((item: HTMLElement) => item.click());
        await page.locator("#stop-typing").evaluate((button: HTMLElement) => button.click());
        const [at, collage] = [await ring(page), await edge(page)];
        await swipe(page, at, { x: at.x, y: collage.y + at.height / 2 - 8 }); // To the edge of the collage. The first pixels only pick it up.
        await letGo(page);
      },
      stickers: async () => {
        await tab(page, "Stickers");
        for (const name of ["Add star", "Add rose"]) {
          await page.getByRole("button", { name, exact: true }).tap();
          await letGo(page);
        }
      },
    };
    for (const what of order.split(", ") as (keyof typeof adding)[]) await adding[what]();
    const kept = async () => {
      await page.waitForTimeout(KEPT_AFTER_MS);
      const [text] = JSON.parse(await photoOrder(page, "texts")) as { backing: { kind: string } }[];
      return { behindText: text!.backing.kind, stickers: await photoOrder(page, "stickers") };
    };
    const before = await kept();
    expect(before.behindText).toBe("none");
    const step = await page.locator("#undo").getAttribute("title");
    let movedCount = 0;
    for (const name of ["Spotlight", "Gallery", "Darkroom"]) {
      await page.locator("#preset-strip").getByRole("radio", { name, exact: true, includeHidden: true }).evaluate((item: HTMLElement) => item.click());
      await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Preset");
      expect(await skinCovered(page), name).toBeLessThan(FEW);
      const now = await kept();
      if (now.behindText !== "none" && now.stickers !== before.stickers) movedCount++;
      await page.locator("#undo").tap();
      await expect(page.locator("#undo")).toHaveAttribute("title", step!);
      expect(await kept(), name).toEqual(before);
    }
    expect(movedCount).toBeGreaterThan(0);
  });

  test("a sticker that somebody moved stays there, and one line offers to move it off a face, only once", async ({ page }) => {
    await page.getByRole("button", { name: "Add star", exact: true }).tap();
    const start = await ring(page);
    await swipe(page, start, { x: start.x + 21, y: start.y + 37 });
    await letGo(page);
    const put = await placeOf(page);
    const asks = page.locator("#covering-note");
    for (let i = 0; i < 25 && (await asks.isHidden()); i++) {
      await shuffle(page);
      await page.waitForTimeout(400); // Until the photos were looked at.
    }
    await expect(asks).toBeVisible();
    await expect(asks).toContainText("A sticker covers a face.");
    const covered = await skinCovered(page);
    await page.getByRole("button", { name: "Move it" }).tap();
    await expect(asks).toBeHidden();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move sticker");
    expect(await skinCovered(page)).toBeLessThanOrEqual(covered);
    await page.locator("#undo").tap();
    expect(await placeOf(page)).toEqual(put);
    for (let i = 0; i < 12; i++) {
      await shuffle(page);
      await expect(asks).toBeHidden();
    }
    expect(await placeOf(page)).toEqual(put);
  });

  test("after Move it, a sticker keeps off faces in the next looks as well", async ({ page }) => {
    await page.getByRole("button", { name: "Add star", exact: true }).tap();
    const start = await ring(page);
    await swipe(page, start, { x: start.x + 21, y: start.y + 37 });
    await letGo(page);
    const asks = page.locator("#covering-note");
    for (let i = 0; i < 25 && (await asks.isHidden()); i++) {
      await shuffle(page);
      await page.waitForTimeout(400); // Until the photos were looked at.
    }
    await page.getByRole("button", { name: "Move it" }).tap();
    await expect(asks).toBeHidden();
    const places = new Set<string>();
    for (let i = 0; i < 10; i++) {
      await shuffle(page);
      await page.waitForTimeout(400);
      places.add(JSON.stringify(await placeOf(page)));
      expect(await skinCovered(page), `${i}`).toBeLessThan(FEW);
    }
    expect(places.size).toBeGreaterThan(1);
  });

  test("a sticker with a name that somebody put on it stays below it, and both go off a face together", async ({ page }) => {
    await page.getByRole("button", { name: "Add star", exact: true }).tap();
    await focusSize(page);
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowRight"); // So that it covers a face sooner.
    const star = await ring(page);
    await letGo(page);
    await tab(page, "Text");
    await page.locator("#add-text").tap();
    await page.keyboard.type("Ann");
    await page.locator("#stop-typing").evaluate((button: HTMLElement) => button.click());
    await swipe(page, await ring(page), star);
    const name = await ring(page);
    expect(Math.hypot(name.x - star.x, name.y - star.y)).toBeLessThan(star.width / 2);
    await letGo(page);
    const both = async () => {
      const places = [await placeOf(page)];
      await tab(page, "Text");
      await page.locator("#text-list button").first().tap();
      const [{ x, y }, collage] = [await ring(page), await edge(page)];
      await letGo(page);
      return [...places, [(x - collage.x) / collage.width, (y - collage.y) / collage.height]].flat() as [number, number, number, number];
    };
    const put = await both();
    const asks = page.locator("#covering-note");
    const presets = page.locator("#preset-strip ui-segmented-control-item").filter({ hasNotText: /number|letter|initials|Monogram|name|Year|way|star|heart/i }); // A shape leaves room beside it, where a star covers nobody.
    for (let i = 0; i < 25 && (await asks.isHidden()); i++) {
      await (i % 2 ? shuffle(page) : presets.nth(i / 2 + 1).evaluate((item: HTMLElement) => item.click()));
      await page.waitForTimeout(400);
      const now = await both();
      for (const [j, at] of now.entries()) expect(at, `${i}`).toBeCloseTo(put[j]!, 2);
    }
    await expect(asks).toBeVisible();
    const covered = await skinCovered(page);
    await page.getByRole("button", { name: "Move it" }).tap();
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Move sticker");
    expect(await skinCovered(page)).toBeLessThanOrEqual(Math.max(covered, FEW));
    const moved = await both();
    expect(Math.hypot(moved[0] - put[0], moved[1] - put[1])).toBeGreaterThan(0.01);
    expect(moved[2] - moved[0]).toBeCloseTo(put[2] - put[0], 2);
    expect(moved[3] - moved[1]).toBeCloseTo(put[3] - put[1], 2);
    await page.locator("#undo").tap();
    for (const [j, at] of (await both()).entries()) expect(at).toBeCloseTo(put[j]!, 2);
  });

  test("a sticker that nobody has moved keeps off faces in another size, and when photos are added, once their faces are found", async ({ page }) => {
    await page.getByRole("button", { name: "Add star", exact: true }).tap();
    await letGo(page);
    const first = await placeOf(page);
    await tab(page, "Settings");
    const sizes = page.locator("#size ui-segmented-control-item");
    const names = await sizes.allTextContents();
    const [story, post] = ["Story 9:16", "Post 4:5"].map((name) => names.findIndex((one) => one.includes(name))) as [number, number];
    const choose = async (index: number) => {
      await sizes.nth(index).evaluate((item: HTMLElement) => item.click());
      expect(await skinCovered(page), `${index}`).toBeLessThan(index === post ? 40 : FEW); // Only there is a place without a face.
    };
    for (let i = 0; i < 5; i++) if (i !== story) await choose(i);
    await choose(story);
    expect(await placeOf(page)).toEqual(first);

    const more = Array.from({ length: 3 }, (_, i): PhotoSpec => ({ name: `more-${i}.jpg`, color: ["#a0c0e0", "#90b8a8"][i % 2]!, width: 600, height: 800, face: [0.5, 0.4, 0.12] }));
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, more));
    await expect(page.locator("#photo-count")).toHaveText("12 photos", { timeout: 15_000 });
    await expect.poll(() => photosWithFaces(page), FACE_WAIT).toBe(12);
    await page.waitForTimeout(1500);
    expect(await skinCovered(page)).toBeLessThan(40);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Add 3 photos");
    await page.locator("#undo").tap();
    expect(await placeOf(page)).toEqual(first);
  });

  test("a Shuffle that is undone at once moves no sticker", async ({ page }) => {
    await page.getByRole("button", { name: "Add star", exact: true }).tap();
    await focusSize(page);
    for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowRight");
    await letGo(page);
    const put = await placeOf(page);
    expect(await skinCovered(page)).toBeGreaterThan(FEW);
    await page.evaluate(() => {
      for (const id of ["shuffle", "undo"]) document.getElementById(id)!.click(); // Before the next picture.
    });
    expect(await placeOf(page)).toEqual(put);
    await expect(page.locator("#undo")).toHaveAttribute("title", "Undo: Resize sticker");
  });

  test("a title that goes onto the photos keeps off faces, and one that somebody had put there goes back", async ({ page }) => {
    await tab(page, "Text");
    await page.locator("#add-title").tap();
    await page.keyboard.type("What a night!");
    await page.locator("#stop-typing").evaluate((button: HTMLElement) => button.click());
    const at = (name: string) => page.getByRole("radio", { name, exact: true });
    for (const side of ["Top", "Bottom"]) {
      if (side === "Bottom") await at(side).tap();
      const step = await page.locator("#undo").getAttribute("title");
      await at("On the photos").tap();
      expect(await skinCovered(page), side).toBeLessThan(40);
      await page.locator("#undo").tap();
      await expect(page.locator("#undo")).toHaveAttribute("title", step!);
      await expect(at(side)).toBeChecked();
    }
    await at("On the photos").tap();
    const found = await ring(page);
    await swipe(page, found, { x: found.x + 15, y: found.y - 90 });
    const put = await ring(page);
    expect(Math.abs(put.y - found.y)).toBeGreaterThan(60);
    await at("Top").tap();
    await at("On the photos").tap();
    const back = await ring(page);
    expect(back.x).toBeCloseTo(put.x, 0);
    expect(back.y).toBeCloseTo(put.y, 0);
  });
});

test("a caption goes off a face as soon as that is found, on screen and in the saved picture, unless it is wanted there", async ({ page }) => {
  const bringFaceFinder = await holdFaceFinder(page);
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "mia.jpg", color: "#a0c0e0", width: 600, height: 800, face: [0.5, 0.62, 0.4] }]));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  const mouthOnScreen = async () => mouthIn(page, await page.locator("#stage").screenshot());
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.locator("#photo-toolbar").getByRole("button", { name: "Caption", exact: true }).click();
  await page.keyboard.type("Mia at the sea in summer");
  await page.keyboard.press("Escape");
  const before = (await captionInk(page))!;

  bringFaceFinder();
  const moved = async () => {
    const { x, y } = (await captionInk(page))!;
    return Math.hypot(x - before.x, y - before.y);
  };
  await expect.poll(moved, FACE_WAIT).toBeGreaterThan(50);
  const [whole, saved] = [await mouthOnScreen(), await mouthIn(page, await savedPicture(page))];
  expect(whole).toBeGreaterThan(200);

  await page.getByRole("radio", { name: "Bottom" }).click();
  await expect.poll(moved).toBeLessThan(1);
  expect(await mouthOnScreen()).toBeLessThan(whole * 0.96);
  expect(await mouthIn(page, await savedPicture(page))).toBeLessThan(saved * 0.96);
});

test("a caption stands beside a face that is as high as its photo, on screen and in the saved picture", async ({ page }) => {
  const bringFaceFinder = await holdFaceFinder(page);
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "mia.jpg", color: "#a0c0e0", width: 900, height: 600, face: [0.45, 0.5, 0.42] }]));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.locator("#photo-toolbar").getByRole("button", { name: "Caption", exact: true }).click();
  await page.keyboard.type("Mia");
  await page.keyboard.press("Escape");
  const before = (await captionInk(page))!;
  bringFaceFinder();
  const fromMiddle = async () => Math.abs((await captionInk(page))!.x - before.x);
  await expect.poll(fromMiddle, FACE_WAIT).toBeGreaterThan(150);
  expect((await captionInk(page))!.y).toBeCloseTo(before.y, 0);

  // Below the middle of the photo is no white but that of the caption.
  const whiteAt = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const [from, to, row] = [0.1, 0.9, 0.85].map((part, i) => Math.round(part * (i < 2 ? bitmap.width : bitmap.height))) as [number, number, number];
    const { data } = context.getImageData(from, row, to - from, 1);
    return Array.from({ length: to - from }, (_, x) => (x + from) / bitmap.width).filter((_, x) => Math.min(data[x * 4]!, data[x * 4 + 1]!, data[x * 4 + 2]!) > 250);
  }, (await savedPicture(page)).toString("base64"));
  expect(whiteAt.length).toBeGreaterThan(10);
  expect(Math.min(...whiteAt.map((x) => Math.abs(x - 0.5)))).toBeGreaterThan(0.2);
});

/** How many pixels are as red as a mouth. */
function mouthIn(page: Page, picture: Buffer): Promise<number> {
  return page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! > 130 && data[i + 1]! < 78 && data[i + 2]! < 78) count++;
    return count;
  }, picture.toString("base64"));
}

/** Of nearly this color. */
function pixelsIn(page: Page, picture: Buffer, color: readonly [number, number, number]): Promise<number> {
  return page.evaluate(async ({ base64, color }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (color.every((part, j) => Math.abs(part - data[i + j]!) < 14)) count++;
    return count;
  }, { base64: picture.toString("base64"), color });
}

async function savedPicture(page: Page): Promise<Buffer> {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  await page.locator("#dismiss-saving-result").click(); // The collage makes room for this message.
  return readFile(await download.path());
}

test("Show everybody takes a caption along with its photo", async ({ page }) => {
  await start(page, "Snapshots");
  await page.locator("#text-section > summary").click();
  const lookAtThem = note(page).getByRole("button", { name: "Look at them" });
  await expect(lookAtThem).toBeVisible(FACE_WAIT);
  const zoom = page.locator("#zoom-level");
  const fitted = (await zoom.textContent())!;
  await lookAtThem.click();
  const status = page.locator("#status");
  await expect(status).toHaveText(/^Photo \d+ of 12: \d+\.jpg$/);
  const [, name] = (await status.textContent())!.split(": ");
  await page.getByLabel("Caption of this photo").fill("Lena");
  await page.keyboard.press("Escape");
  const before = (await captionInk(page))!;
  await round(page).getByRole("button", { name: "Show everybody" }).click();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Show everybody");
  await expect(zoom).toHaveText(fitted); // A frame after the buttons below it are gone, the collage gets larger again.
  const caption = (await captionInk(page))!;
  expect(Math.hypot(caption.x - before.x, caption.y - before.y)).toBeGreaterThan(5);
  await page.mouse.click(caption.x, caption.y);
  await expect(status).toHaveText(new RegExp(`: ${name}, “Lena”$`));
});

test("a note says who is missing, leads there, and one undo step shows everybody", async ({ page }) => {
  await start(page, "Snapshots");
  await expect(note(page)).toContainText("3 photos don’t show everybody.", FACE_WAIT);
  await page.getByRole("button", { name: "Look at them" }).click();
  await expect(page.locator("#picked-ring")).toBeVisible();
  await expect(note(page)).toBeHidden();
  const next = page.locator("#next-in-round");
  await expect(next).toHaveText("Next photo, 2 of 3");
  await next.click();
  await expect(next).toHaveText("Next photo, 3 of 3");
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset"); // Looking changes nothing.

  await round(page).getByRole("button", { name: "Show everybody" }).click();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Show everybody");
  await expect(page.locator("#status")).toHaveText("Everybody is shown now");
  await expect(round(page)).toBeHidden();
  await expect(page.locator("#picked-ring")).toBeHidden();
  await page.waitForTimeout(600); // The next look at the photos.
  await expect(note(page)).toBeHidden();

  await undo(page).click();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");
  await expect(note(page)).toContainText("3 photos don’t show everybody.");
  await note(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(note(page)).toBeHidden();
  await choosePreset(page, "Classic"); // Another photo is cut there. The two widest groups get wide places.
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");
  await page.waitForTimeout(900);
  await expect(note(page)).toBeHidden();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.locator("#faces-note")).toHaveText("1 photo doesn’t show everybody.");
  await page.keyboard.press("Escape");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "later.jpg", color: "#405060", width: 600, height: 800 }]));
  await expect(note(page)).toContainText("show everybody.", FACE_WAIT);
});

test("when a photo is removed, the others only close the gap in a heart, and the same groups stay wide in a grid", async ({ page }) => {
  await start(page, "Classic");
  await expect.poll(() => photosWithFaces(page), FACE_WAIT).toBe(photos.length);
  /** With the keyboard, the one that is so many steps from the first. Gives its id. */
  const remove = async (steps: number) => {
    const { photoIds } = await keptPlaces(page);
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    for (let i = 0; i < steps; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await keptPlaces(page)).photoIds.length).toBe(photoIds.length - 1);
    const left = (await keptPlaces(page)).photoIds;
    return photoIds.find((id) => !left.includes(id))!;
  };
  await choosePreset(page, "Snapshots");
  await choosePreset(page, "Classic"); // Now with the faces.
  await expect.poll(async () => (await keptPlaces(page)).wide.length).toBe(2);
  const { wide, photoIds } = await keptPlaces(page);
  expect(wide).not.toContain(await remove(photoIds.findIndex((id) => !wide.includes(id))));
  await expect.poll(async () => (await keptPlaces(page)).wide).toEqual(wide);

  await choosePreset(page, "Sweetheart");
  await expect.poll(async () => (await keptPlaces(page)).inShape.length).toBe(11);
  const { inShape } = await keptPlaces(page);
  const gone = await remove(1);
  const left = inShape.filter((id) => id !== gone);
  expect((await keptPlaces(page)).inShape).toEqual(left);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("10 photos", { timeout: 15_000 });
  await page.waitForTimeout(1500); // Looking at the faces again, and keeping.
  expect((await keptPlaces(page)).inShape).toEqual(left);
});

test("a group that a removed photo would cut in a heart trades places with one other, and one Undo brings all back", async ({ page }) => {
  const people = [0.12, 0.5, 0.88].map((x) => [x, 0.3, 0.065] as const);
  const groups = Array.from({ length: 24 }, (_, i): PhotoSpec => ({ name: `${i}.jpg`, color: `hsl(${i * 47} 45% 60%)`, width: 1200, height: 800, ...(i % 2 && { faces: people }) }));
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, groups));
  await expect.poll(() => photosWithFaces(page), { timeout: 60_000 }).toBe(12);
  await choosePreset(page, "Classic");
  await choosePreset(page, "Sweetheart");
  await expect.poll(async () => (await keptPlaces(page)).inShape.length).toBe(24);
  const { inShape } = await keptPlaces(page);
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await keptPlaces(page)).inShape.length).toBe(23);
  await page.waitForTimeout(1000); // Looking for a place, and keeping.
  const now = (await keptPlaces(page)).inShape, left = inShape.filter((id) => now.includes(id));
  expect(now.filter((id, i) => id !== left[i])).toHaveLength(2);
  await expect(note(page)).toBeHidden();
  await undo(page).click();
  await expect.poll(async () => (await keptPlaces(page)).inShape).toEqual(inShape);
});

test("a photo that is removed before the faces are found keeps nobody from being placed in a heart", async ({ page }) => {
  test.slow();
  const bringFaceFinder = await holdFaceFinder(page);
  const people = [0.12, 0.5, 0.88].map((x) => [x, 0.3, 0.065] as const);
  const groups = Array.from({ length: 24 }, (_, i): PhotoSpec => ({ name: `${i}.jpg`, color: `hsl(${i * 47} 45% 60%)`, width: 1200, height: 800, ...(i % 2 && { faces: people }) }));
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, groups));
  await expect(page.locator("#photo-count")).toHaveText("24 photos", { timeout: 15_000 });
  await choosePreset(page, "Sweetheart");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Delete");
  await expect(page.locator("#photo-count")).toHaveText("23 photos");
  const before = (await placesKept(page)) as unknown;
  bringFaceFinder();
  await expect.poll(() => photosWithFaces(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(11);
  await expect.poll(() => placesKept(page), { timeout: 20_000 }).not.toEqual(before);
  await page.waitForTimeout(2000);
  await expect(note(page)).toBeHidden();
  await expect(undo(page)).toHaveAttribute("title", /^Undo: Remove/);
});

test("after Show everybody, no preset asks again, and each shows everybody it can in its own step", async ({ page }) => {
  await start(page, "Snapshots");
  await expect(note(page)).toContainText("3 photos", FACE_WAIT);
  await note(page).getByRole("button", { name: "Show everybody" }).click();
  await expect(page.locator("#status")).toHaveText("Everybody is shown now");
  const missing = async () => {
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await expect(page.getByRole("button", { name: "Save image" })).toBeVisible();
    const text = await page.locator("#faces-note").textContent();
    await page.keyboard.press("Escape");
    return text;
  };
  for (const name of ["Centerpiece", "Beehive"]) { // Hexagons are too narrow for three people.
    await choosePreset(page, name);
    await page.waitForTimeout(900);
    await expect(note(page), name).toBeHidden();
    await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");
    expect(await missing(), name).toBe(name === "Beehive" ? "3 photos don’t show everybody." : "");
  }
});

/** The photos in the collage's order, or where they are in Freeform, as that is kept. */
function photoOrder(page: Page, what: "photoIds" | "layout" | "arrangement" | "stickers" | "texts" = "photoIds"): Promise<string> {
  return page.evaluate(async (what) => {
    const database = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open("quilto");
      request.onsuccess = () => resolve(request.result);
    });
    const [collage] = await new Promise<{ data: Blob }[]>((resolve) => {
      const request = database.transaction("collages").objectStore("collages").getAll();
      request.onsuccess = () => resolve(request.result);
    });
    database.close();
    return JSON.stringify(JSON.parse(await collage!.data.text()).choices[what]);
  }, what);
}

/** Once they are kept in another order than before. */
async function newOrder(page: Page, before: string): Promise<string> {
  await expect.poll(() => photoOrder(page)).not.toBe(before);
  return photoOrder(page);
}
/** A change is kept by then. */
const KEPT_AFTER_MS = 1500;

/** With the keyboard: the first photo and the one after it. */
async function swapFirstTwo(page: Page): Promise<void> {
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.locator("#photo-toolbar").getByRole("button", { name: "Swap" }).press("Enter");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(undo(page)).toHaveAttribute("title", "Undo: Swap photos");
  await page.keyboard.press("Escape");
}

/** The order once a preset with this name is chosen and kept. */
async function orderWith(page: Page, preset: string): Promise<string> {
  await choosePreset(page, preset);
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");
  await page.waitForTimeout(KEPT_AFTER_MS);
  return photoOrder(page);
}

test("photos swapped by hand after Show everybody stay there in the next preset, until that is undone", async ({ page }) => {
  await start(page, "Snapshots");
  await expect(note(page)).toContainText("3 photos", FACE_WAIT);
  const before = await photoOrder(page);
  await note(page).getByRole("button", { name: "Show everybody" }).click();
  const everybodyShown = await newOrder(page, before);
  await swapFirstTwo(page);
  const swapped = await newOrder(page, everybodyShown);
  expect(await orderWith(page, "Centerpiece")).toBe(swapped);
  await expect(note(page)).toBeVisible(); // It can be answered again.
  await undo(page).click();
  await undo(page).click();
  expect(await orderWith(page, "Centerpiece")).not.toBe(everybodyShown); // It swaps photos for everybody again.
});

test("after Dismiss, a preset swaps no photos, also when everybody was wanted before", async ({ page }) => {
  await start(page, "Beehive");
  await expect(note(page)).toContainText("3 photos", FACE_WAIT);
  await note(page).getByRole("button", { name: "Show everybody" }).click();
  await expect(note(page)).toContainText("The Rows layout shows everybody.");
  await note(page).getByRole("button", { name: "Dismiss" }).click();
  const dismissed = await photoOrder(page);
  expect(await orderWith(page, "Snapshots")).toBe(dismissed);
});

test("with Keep layout on, a preset moves no photo, also in Freeform and when everybody is wanted", async ({ page }) => {
  await start(page, "Beehive");
  await expect(note(page)).toContainText("3 photos", FACE_WAIT);
  await note(page).getByRole("button", { name: "Show everybody" }).click(); // Nothing can be swapped here.
  await expect(note(page)).toContainText("The Rows layout shows everybody.");
  await page.locator("aside > details > summary", { hasText: "Layout" }).click();
  await page.getByRole("radio", { name: "Scatter", exact: true }).click(); // Here it can, but only presets do it by themselves.
  await page.locator("#keep-layout").click();
  await page.waitForTimeout(KEPT_AFTER_MS);
  const before = await photoOrder(page);
  expect(await orderWith(page, "Classic")).toBe(before);

  await page.getByRole("radio", { name: "Freeform" }).click();
  await swapFirstTwo(page);
  await page.waitForTimeout(KEPT_AFTER_MS);
  const places = await photoOrder(page, "arrangement");
  await choosePreset(page, "Gallery");
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");
  await page.waitForTimeout(KEPT_AFTER_MS);
  expect(await photoOrder(page, "arrangement")).toBe(places);
});

test("Show everybody lets stickers that nobody has moved follow in the same step, and the note still knows what is left", async ({ page }) => {
  await start(page, "Snapshots");
  await expect(note(page)).toContainText("3 photos", FACE_WAIT);
  await page.locator("#sticker-section > summary").click();
  for (const name of ["Add star", "Add rose", "Add star", "Add rose"]) await page.getByRole("button", { name, exact: true }).click();
  await page.keyboard.press("Escape");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight"); // A group. It is left where it is cut.
  await expect(page.locator("#status")).toContainText("Photo 2 of 12");
  await page.locator("#photo-toolbar").getByRole("button", { name: "Lock" }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(KEPT_AFTER_MS);
  const before = await photoOrder(page, "stickers");
  await note(page).getByRole("button", { name: "Show everybody" }).click();
  await expect(note(page)).toContainText("1 photo doesn’t show everybody. It is locked. The Rows layout shows everybody.");
  await page.waitForTimeout(KEPT_AFTER_MS);
  expect(await photoOrder(page, "stickers")).not.toBe(before);
  await expect(undo(page)).toHaveAttribute("title", "Undo: Show everybody");
  await note(page).getByRole("button", { name: "Use Rows" }).click();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Rows layout");
  await undo(page).click();
  await undo(page).click();
  await page.waitForTimeout(KEPT_AFTER_MS);
  expect(await photoOrder(page, "stickers")).toBe(before);
});

test("where no place is better, the note names a layout that shows everybody, and Export leads to the photos too", async ({ page }) => {
  await start(page, "Beehive");
  await expect(note(page)).toContainText("3 photos", FACE_WAIT); // Every face is found.
  await note(page).getByRole("button", { name: "Show everybody" }).click();
  await expect(note(page)).toContainText("3 photos don’t show everybody. The Rows layout shows everybody.");
  await expect(note(page).getByRole("button", { name: "Show everybody" })).toBeHidden();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");

  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.locator("#faces-note")).toHaveText("3 photos don’t show everybody.");
  await page.getByRole("button", { name: "See who is missing" }).click();
  await expect(page.locator("#picked-ring")).toBeVisible();
  await expect(page.locator("#next-in-round")).toHaveText("Next photo, 2 of 3");
  await round(page).getByRole("button", { name: "Dismiss" }).click();
  await page.keyboard.press("Escape");

  await choosePreset(page, "Gallery");
  await expect(note(page)).toBeHidden();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save image" })).toBeVisible();
  await expect(page.locator("#faces-note")).toHaveText("");
  await expect(page.getByRole("button", { name: "See who is missing" })).toBeHidden();
});

test("one press takes the layout that shows everybody, and locked photos are named when they are in the way", async ({ page }) => {
  await start(page, "Beehive");
  await expect(note(page)).toContainText("3 photos", FACE_WAIT); // Every face is found.
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight"); // The first group.
  await expect(page.locator("#status")).toContainText("Photo 2 of 12");
  await page.locator("#photo-toolbar").getByRole("button", { name: "Lock" }).click();
  await page.keyboard.press("Escape");
  await note(page).getByRole("button", { name: "Show everybody" }).click();
  await expect(note(page)).toContainText("3 photos don’t show everybody. 1 of them is locked. The Rows layout shows everybody.");
  await note(page).getByRole("button", { name: "Use Rows" }).click();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Rows layout");
  await expect(note(page)).toBeHidden();
  await page.waitForTimeout(600); // The next look at the photos.
  await expect(note(page)).toBeHidden();
  await undo(page).click();
  await expect(note(page)).toContainText("The Rows layout shows everybody.");
});

test("the first press on Use Rows counts after a new sticker too", async ({ page }) => {
  await start(page, "Beehive");
  await expect(note(page)).toContainText("3 photos", FACE_WAIT);
  await note(page).getByRole("button", { name: "Show everybody" }).click();
  await expect(note(page).getByRole("button", { name: "Use Rows" })).toBeVisible();
  await page.locator("#sticker-section > summary").click();
  await page.getByRole("button", { name: "Add star", exact: true }).click();
  await page.locator("[data-text=done]").click();
  await page.waitForTimeout(600); // The next look at the photos.
  await note(page).getByRole("button", { name: "Use Rows" }).click();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Rows layout");
  await expect(note(page)).toBeHidden();
});

test("a sticker goes off a face that is only found after Shuffle, in the same step", async ({ page }) => {
  const find = await holdFaceFinder(page);
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos.filter(({ face }) => face).map((photo) => ({ ...photo, color: "#a0c0e0" }))));
  await expect(page.locator("#photo-count")).toHaveText("9 photos", { timeout: 15_000 });
  await page.getByRole("checkbox", { name: "Keep background" }).click(); // Wood has the color of skin.
  await page.locator("#sticker-section > summary").click();
  await page.getByRole("button", { name: "Add star", exact: true }).click();
  await page.locator("[data-text=done]").click();
  const covered = () => skinCovered(page);
  for (let i = 0; i < 40 && (await covered()) < 700; i++) await page.getByRole("button", { name: "Shuffle" }).click();
  const before = await covered();
  expect(before).toBeGreaterThanOrEqual(700);
  find();
  await expect.poll(covered, FACE_WAIT).toBeLessThan(before / 2);
  await expect(undo(page)).toHaveAttribute("title", "Undo: Shuffle");
});

test("nothing moves when faces are found or a kept collage opens", async ({ page }) => {
  const bringFaceFinder = await holdFaceFinder(page);
  await start(page, "Snapshots");
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");
  await page.waitForTimeout(2_000);
  await expect(note(page)).toBeHidden(); // Nobody knows of the faces yet.
  bringFaceFinder();
  await expect(note(page)).toContainText("3 photos", FACE_WAIT);
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");

  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("12 photos", { timeout: 15_000 });
  await expect(note(page)).toContainText("3 photos", FACE_WAIT); // The same ones are cut as before.
  await expect(undo(page)).toBeDisabled();
});

for (const isChanged of [false, true])
  test(isChanged ? "photos stay where they are when their faces are found after a change" : "the first photos get the places of a tap on the marked preset once their faces are found, without a step", async ({ page }) => {
    const bringFaceFinder = await holdFaceFinder(page);
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "portrait.jpg", width: 900, height: 1200, color: "hsl(200 45% 60%)", face: [0.5, 0.3, 0.2] }]));
    await expect(page.locator("#photo-count")).toHaveText("1 photo", { timeout: 15_000 });
    if (isChanged) {
      await choosePreset(page, "Gallery");
      await page.locator("aside > details > summary", { hasText: /^\s*Size/ }).click();
      await page.getByRole("radio", { name: "Square" }).click();
    }
    await page.waitForTimeout(1000);
    expect(await keptFit(page)).toBeUndefined();
    bringFaceFinder();
    await expect.poll(() => photosWithFaces(page), FACE_WAIT).toBe(1);
    if (isChanged) {
      await page.waitForTimeout(3000);
      return expect(await keptFit(page)).toBeUndefined();
    }
    await expect.poll(() => keptFit(page), FACE_WAIT).toBeDefined();
    await expect(undo(page)).toHaveAttribute("title", "Undo: Add 1 photo");
    const found = await keptFit(page);
    await choosePreset(page, "Gallery");
    await page.waitForTimeout(1500);
    expect(await keptFit(page)).toEqual(found);
  });

test("a preset that is chosen before the faces are found gives the same as afterwards, whatever was chosen before it", async ({ page }) => {
  const bringFaceFinder = await holdFaceFinder(page);
  await start(page, "Bright star");
  const layout = async () => {
    await page.waitForTimeout(1500); // A change is written half a second later.
    return photoOrder(page, "layout");
  };
  const early = await layout();
  bringFaceFinder();
  await expect.poll(() => photosWithFaces(page), FACE_WAIT).toBe(12);
  await expect.poll(() => photoOrder(page, "layout"), FACE_WAIT).not.toBe(early);
  await expect(undo(page)).toHaveAttribute("title", "Undo: Preset");
  const found = await layout();
  await choosePreset(page, "Bright star");
  expect(await layout()).toBe(found);
  await choosePreset(page, "Gallery");
  await choosePreset(page, "Bright star");
  expect(await layout()).toBe(found);

  await choosePreset(page, "Classic");
  const calm = await layout();
  expect(calm).toContain('"wide"');
  await choosePreset(page, "Classic");
  expect(await layout()).toBe(calm);
});

test("the first three photos, one with a face near its edge, move once, without a step, to the places of a tap on the marked preset", async ({ page }) => {
  const bringFaceFinder = await holdFaceFinder(page);
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [
    { name: "edge.jpg", width: 900, height: 1200, color: "hsl(200 45% 60%)", face: [0.5, 0.14, 0.13] },
    { name: "wide.jpg", width: 1200, height: 800, color: "hsl(30 45% 60%)", face: [0.5, 0.4, 0.1] },
    { name: "wide too.jpg", width: 1200, height: 800, color: "hsl(110 45% 60%)", face: [0.5, 0.4, 0.15] },
  ]));
  await expect(page.locator("#photo-count")).toHaveText("3 photos", { timeout: 15_000 });
  await page.waitForTimeout(1000);
  expect(await keptFit(page)).toBeUndefined();
  bringFaceFinder();
  await expect.poll(() => photosWithFaces(page), FACE_WAIT).toBe(3);
  await expect.poll(() => keptFit(page), FACE_WAIT).toBeDefined();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Add 3 photos");
  await expect(note(page)).toBeHidden(); // It would say that somebody is cut.
  const found = await keptFit(page);
  await page.waitForTimeout(3000);
  expect(await keptFit(page)).toEqual(found);
  await choosePreset(page, "Gallery");
  await page.waitForTimeout(1500);
  expect(await keptFit(page)).toEqual(found);
  await expect(note(page)).toBeHidden();
});

test("in a number, faces that are found while it is written bring their photos to better places, and what is still cut is said", async ({ page }) => {
  const bringFaceFinder = await holdFaceFinder(page);
  await start(page, "Big number");
  await page.locator("#change-letters").click();
  await page.keyboard.type("2026");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("6"); // The same number again.
  await page.locator("#shape-words").fill("2026 "); // And with something that isn't drawn.
  await page.waitForTimeout(2_000);
  await expect(note(page)).toBeHidden();
  bringFaceFinder();
  await expect(note(page)).toContainText(/\b[1-7] photos don’t show everybody\./, FACE_WAIT); // Without moving any, 9.
  await expect(page.locator("#shape-words")).toBeFocused(); // The person can go on writing.
  await expect(undo(page)).toHaveAttribute("title", /^Undo: (Edit letters|Preset)$/);
});

for (const [what, doIt] of [
  ["a photo was locked", async (page: Page) => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Lock place" }).click();
    await page.locator("[data-photo=done]").click();
  }],
  ["two photos were swapped", async (page: Page) => {
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.locator("[data-photo=swap]").press("Enter");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(undo(page)).toHaveAttribute("title", "Undo: Swap photos");
    await page.locator("[data-photo=done]").click();
  }],
  ["a kept collage was opened", async (page: Page) => {
    await placesKept(page);
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText("12 photos", { timeout: 15_000 });
  }],
] as const) test(`in a number, all photos stay where they are when faces are found after ${what}`, async ({ page }) => {
  const bringFaceFinder = await holdFaceFinder(page);
  await start(page, "Big number");
  await page.locator("#change-letters").click();
  await page.keyboard.type("2026");
  await page.keyboard.press("Enter");
  await doIt(page);
  const before = await placesKept(page);
  bringFaceFinder();
  await expect(note(page)).toContainText("show everybody.", FACE_WAIT);
  await page.waitForTimeout(1_000);
  expect(await placesKept(page)).toEqual(before);
});

/** What says which photo is where. */
async function placesKept(page: Page) {
  await kept(page, 1000);
  return page.evaluate(async () => {
    const ask = <Value>(request: IDBRequest<Value>) => new Promise<Value>((resolve) => (request.onsuccess = () => resolve(request.result)));
    const database = await ask(indexedDB.open("quilto"));
    const [collage] = await ask(database.transaction("collages").objectStore("collages").getAll()) as [{ data: Blob }];
    database.close();
    const { photoIds, layout, placesTaken, lockedPhotoIds } = JSON.parse(await collage.data.text()).choices;
    return { photoIds, layout, placesTaken, lockedPhotoIds };
  });
}

test("a sticker over a face is said although nobody answered who is cut off, and that comes back afterwards", async ({ page }) => {
  await start(page, "Snapshots");
  await expect(note(page)).toContainText("3 photos", FACE_WAIT);
  await page.locator("aside > details > summary", { hasText: "Stickers" }).click();
  await page.getByRole("button", { name: "Add star", exact: true }).click();
  await focusSize(page);
  await page.keyboard.press("End");
  const { x, y } = await ring(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y + 12, { steps: 4 }); // Put there by the person.
  await page.mouse.up();
  await page.locator("[data-text=done]").click();
  await expect(page.locator("#text-toolbar")).toBeHidden(); // It hides the messages.

  const asks = page.locator("#covering-note");
  for (const preset of ["Gallery", "Snapshots"]) {
    await choosePreset(page, preset);
    await page.waitForTimeout(1_500); // Both have looked by then.
  }
  await expect(asks).toBeVisible();
  await expect(asks).toContainText("A sticker covers a face.");
  await expect(note(page)).toBeHidden();
  await asks.getByRole("button", { name: "Dismiss" }).click();
  await expect(asks).toBeHidden();
  await expect(note(page)).toContainText("3 photos");
  await choosePreset(page, "Gallery");
  await choosePreset(page, "Snapshots");
  await expect(note(page)).toContainText("3 photos");
  await expect(asks).toBeHidden();
});

test("Shuffle leaves nobody out who could be shown", async ({ page }) => {
  await start(page, "Snapshots");
  await expect(note(page)).toContainText("show everybody", FACE_WAIT);
  for (let i = 0; i < 6; i++) {
    await page.getByRole("button", { name: "Shuffle" }).click();
    await expect(undo(page)).toHaveAttribute("title", "Undo: Shuffle");
    await page.waitForTimeout(900);
    if (await note(page).isHidden()) continue;
    await note(page).getByRole("button", { name: "Show everybody" }).click();
    await expect(note(page)).toContainText(/shows everybody\.|Another layout or size/); // Shuffle did already what is possible.
    await expect(undo(page)).toHaveAttribute("title", "Undo: Shuffle");
  }
});

test("in Freeform, photos trade their places in one step too", async ({ page }) => {
  await start(page, "Snapshots");
  await expect(note(page)).toContainText("3 photos", FACE_WAIT);
  await page.locator("aside > details > summary", { hasText: "Layout" }).click();
  await page.getByRole("radio", { name: "Freeform" }).click();
  await expect(undo(page)).not.toHaveAttribute("title", "Undo: Preset");
  await expect(note(page)).toContainText("3 photos");
  await note(page).getByRole("button", { name: "Show everybody" }).click();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Show everybody");
  await expect(page.locator("#status")).toHaveText(/^(1 photo doesn’t show|Everybody is shown)/); // Places keep their shapes here, so one can be left.
});

test("on a small phone, the note and the way through the photos fit, also held sideways", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos));
  await expect(page.locator("#photo-count")).toHaveText("12 photos", { timeout: 15_000 });
  await choosePreset(page, "Beehive");
  await expect(note(page)).toBeVisible(FACE_WAIT);
  const fits = (selector: string) => page.locator(selector).evaluate((row) => [row, ...row.children].every((part) => {
    const { left, right } = part.getBoundingClientRect();
    return left >= row.getBoundingClientRect().left && right <= Math.min(innerWidth, row.getBoundingClientRect().right);
  }));
  expect(await fits("#everybody-note")).toBe(true);
  // Held sideways, both leave the collage free, with all buttons in one line.
  await page.setViewportSize({ width: 568, height: 320 });
  const lines = (selector: string) => page.locator(`${selector} > button:visible`).evaluateAll((buttons) => new Set(buttons.map((button) => Math.round(button.getBoundingClientRect().top))).size);
  const isAbove = async (selector: string) => {
    const [note, collage] = await Promise.all([page.locator(selector).boundingBox(), page.evaluate(() => {
      const { transform, height } = document.querySelector<HTMLElement>("#collage-edge")!.style; // Has the collage's place, although it isn't shown.
      return document.querySelector("#stage")!.getBoundingClientRect().top + new DOMMatrix(transform).f + parseFloat(height);
    })]);
    return collage <= note!.y;
  };
  await expect.poll(() => isAbove("#everybody-note")).toBe(true);
  expect([await lines("#everybody-note"), await fits("#everybody-note")]).toEqual([1, true]);
  for (const width of [667, 700, 740]) { // The buttons get larger as soon as there is room.
    await page.setViewportSize({ width, height: 375 });
    await expect.poll(() => isAbove("#everybody-note")).toBe(true);
    expect([await lines("#everybody-note"), await fits("#everybody-note")], `${width}`).toEqual([1, true]);
  }
  await page.setViewportSize({ width: 568, height: 320 });
  await page.locator("#look-at-cut").click();
  await expect(round(page)).toBeVisible();
  await expect(page.locator("#next-in-round")).toBeVisible();
  await expect.poll(() => isAbove("#photo-round")).toBe(true);
  expect([await lines("#photo-round"), await fits("#photo-round")]).toEqual([1, true]);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await fits("#photo-round")).toBe(true);
});

test("on a phone, the buttons stay while the note about people waits behind the one about the kept collage", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos));
  await choosePreset(page, "Beehive");
  await expect(note(page)).toBeVisible(FACE_WAIT);
  await expect(page.locator("#zoom")).toBeHidden(); // It takes their place.
  await expect.poll(async () => (await placesKept(page)).layout.kind, { timeout: 20_000 }).toBe("honeycomb"); // "Kept on this device" can still be about the photos alone.
  const next = await page.context().newPage();
  await next.setViewportSize({ width: 390, height: 844 });
  await page.close();
  await next.goto("/");
  await expect(next.locator("#kept-note")).toContainText("Your last collage is back.", { timeout: 20_000 });
  await expect(note(next)).toHaveJSProperty("hidden", false, FACE_WAIT);
  await expect(next.locator("#kept-note")).toBeVisible();
  await expect(note(next)).toBeHidden();
  await expect(next.locator("#zoom")).toBeVisible();
  await expect(next.locator("#collage-facts")).toBeVisible();
  await next.screenshot({ path: test.info().outputPath("back.png") });
  await next.locator("#dismiss-kept-note").click();
  await expect(note(next)).toBeVisible();
  await expect(next.locator("#zoom")).toBeHidden();
});

test("on a phone, another look shows the whole collage again, and the note leaves room for Fit", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos));
  await expect(page.locator("#photo-count")).toHaveText("12 photos", { timeout: 15_000 });
  const zoom = page.locator("#zoom-level");
  const stage = (await page.locator("#stage").boundingBox())!;
  const zoomIn = async () => {
    const before = await zoom.textContent();
    await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 3);
    await page.keyboard.down("Control");
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
    await page.keyboard.up("Control");
    await expect(zoom).not.toHaveText(before!);
    await expect.poll(isWhole).toBe(false);
  };
  const isWhole = () => page.evaluate(() => {
    const [collage, stage] = ["#collage-edge", "#stage"].map((id) => {
      const { transform, width, height } = document.querySelector<HTMLElement>(id)!.style;
      const { e: x, f: y } = new DOMMatrix(transform);
      const { clientWidth, clientHeight } = document.querySelector(id)!;
      return { x, y, right: x + (parseFloat(width) || clientWidth), bottom: y + (parseFloat(height) || clientHeight) };
    }) as [Record<"x" | "y" | "right" | "bottom", number>, Record<"x" | "y" | "right" | "bottom", number>];
    return collage.x >= 0 && collage.y >= 0 && collage.right <= stage.right && collage.bottom <= stage.bottom;
  });

  await zoomIn();
  await choosePreset(page, "Beehive");
  await expect.poll(isWhole).toBe(true);
  await expect(note(page)).toBeVisible(FACE_WAIT);
  await zoomIn();
  const fit = page.locator("#zoom").getByRole("button", { name: "Fit" });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await fit.click({ trial: true });
    const [message, buttons] = [(await note(page).boundingBox())!, (await page.locator("#zoom").boundingBox())!];
    expect(message.y + message.height).toBeLessThanOrEqual(buttons.y);
  }
  await fit.click();
  await expect.poll(isWhole).toBe(true);

  await zoomIn();
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect.poll(isWhole).toBe(true);

  // Whoever is at one photo stays there.
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await zoomIn();
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(undo(page)).toHaveAttribute("title", "Undo: Shuffle");
  await page.waitForTimeout(300);
  expect(await isWhole()).toBe(false);
});

test("two people low in an upright photo get room below their faces in a wide place", async ({ page }) => {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "two.jpg", width: 900, height: 1200, color: "#7fa3b8", faces: [[0.3, 0.62, 0.1], [0.68, 0.6, 0.1]] }]));
  await expect(page.locator("#photo-count")).toHaveText("1 photo", { timeout: 15_000 });
  await choosePreset(page, "Classic");
  /** How far down the collage the lowest skin of the faces is, from 0 to 1. Their necks count, too. */
  const lowestSkin = async () => {
    const picture = (await page.locator("#collage").screenshot()).toString("base64");
    return page.evaluate(async (picture) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      for (let i = data.length - 4; i >= 0; i -= 4) if (Math.hypot(data[i]! - 138, data[i + 1]! - 90, data[i + 2]! - 60) < 12) return i / data.length;
      return 0;
    }, picture);
  };
  await expect.poll(lowestSkin, FACE_WAIT).toBeGreaterThan(0.5);
  await expect.poll(lowestSkin, FACE_WAIT).toBeLessThan(0.8);

  // One that was kept before there was this room looks as it did, with the faces lower.
  const older = (await lowestSkin()) + 0.03;
  const makeOlder = () => page.evaluate(async () => {
    const ask = <Answer>(request: IDBRequest<Answer>) => new Promise<Answer>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const database = await ask(indexedDB.open("quilto"));
    const store = () => database.transaction("collages", "readwrite").objectStore("collages");
    const [id] = await ask(store().getAllKeys());
    const kept = id === undefined ? undefined : await ask(store().get(id)) as { data: Blob };
    const { choices, ...rest } = kept ? JSON.parse(await kept.data.text()) as { choices: Record<string, unknown> } : { choices: {} };
    const isNew = choices.hasRoomBelowFaces === true && choices.presetId === "classic";
    delete choices.hasRoomBelowFaces;
    if (isNew) await ask(store().put({ ...kept, data: new Blob([JSON.stringify({ ...rest, choices })]) }, id));
    database.close();
    return isNew;
  });
  await expect.poll(makeOlder, FACE_WAIT).toBe(true);
  await page.reload();
  await expect(page.locator("#photo-count")).toHaveText("1 photo", { timeout: 15_000 });
  await expect.poll(lowestSkin, FACE_WAIT).toBeGreaterThan(older);
  await page.waitForTimeout(1500); // The faces may still be looked for.
  expect(await lowestSkin()).toBeGreaterThan(older);
});

test("on a low window, the note leaves the presets to the keyboard, and the focus is never lost", async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos));
  await expect(page.locator("#photo-count")).toHaveText("12 photos", { timeout: 15_000 });
  const presets = page.locator("#preset-strip");
  const chosen = (name: string) => presets.getByRole("radio", { name, exact: true });
  await expect(presets).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  await chosen("Beehive").focus();
  await page.keyboard.press("Space");
  await expect(chosen("Beehive")).toBeChecked();
  await expect(note(page)).toBeVisible(FACE_WAIT);
  await expect(chosen("Beehive")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(chosen("Beehive")).not.toBeChecked();
  await expect(presets.locator(":focus")).toBeChecked();

  // After a click, the note takes the place of the presets. The arrow keys move the collage then.
  await chosen("Beehive").click();
  await expect(presets.getByRole("radio", { name: "Beehive", exact: true, includeHidden: true })).toBeChecked(); // The presets can be hidden by now.
  await expect(presets).toBeHidden();
  await expect(note(page)).toBeVisible();
  await expect(page.locator("#collage")).toBeFocused();
});

test.describe("RV", () => {
  const people = [0.12, 0.5, 0.88].map((x) => [x, 0.3, 0.065] as const);
  const specs = (count: number, from = 0) => Array.from({ length: count }, (_, k): PhotoSpec => { const i = k + from; return { name: `${i}.jpg`, color: `hsl(${i * 47} 45% 60%)`, width: 1200, height: 800, ...(i % 2 && { faces: people }) }; });
  const order = async (page: Page) => (await keptPlaces(page)).inShape;
  const remove = async (page: Page, right = 0) => {
    const n = parseInt((await page.locator("#photo-count").textContent())!);
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    for (let i = 0; i < right; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Delete");
    await expect(page.locator("#photo-count")).toHaveText(`${n - 1} photos`);
    await page.keyboard.press("Escape");
  };
  const press = async (page: Page, name: string) => { await page.getByRole("button", { name, exact: true }).first().click(); };
  const color = (page: Page) => page.evaluate(() => { const s = [...document.querySelectorAll<HTMLElement>("aside > details")].find((d) => d.querySelector("summary")!.textContent!.includes("Background"))! as HTMLDetailsElement; s.open = true; });
  const scenarios: Record<string, (page: Page, faces: () => Promise<void>, log: (what: string) => Promise<void>) => Promise<void>> = {
    async remove(page, faces, log) { await remove(page); await log("removed"); await faces(); await log("faces"); await press(page, "Undo"); await log("undone"); await press(page, "Redo"); await log("redone"); await remove(page, 3); await log("another removed"); },
    async twice(page, faces, log) { await remove(page); await remove(page, 4); await log("removed 2"); await faces(); await log("faces"); },
    async undone(page, faces, log) { await remove(page); await press(page, "Undo"); await log("undone"); await faces(); await log("faces"); },
    async undoneOther(page, faces, log) { await remove(page); await press(page, "Undo"); await remove(page, 2); await log("other removed"); await faces(); await log("faces"); },
    async changed(page, faces, log) { await remove(page); await color(page); await page.getByRole("radio", { name: "None", exact: true }).click(); await log("removed, background"); await faces(); await log("faces"); },
    async changedFirst(page, faces, log) { await color(page); await page.getByRole("radio", { name: "None", exact: true }).click(); await log("background only"); await faces(); await log("faces"); },
    async reload(page, faces, log) { await remove(page); await log("removed"); await page.reload(); await expect(page.locator("#photo-count")).toHaveText("23 photos"); await faces(); await log("faces after reload"); await remove(page, 2); await log("another removed"); },
    async locked(page, faces, log) { await page.locator("#collage").focus(); await page.keyboard.press("Enter"); await page.locator("#photo-toolbar [data-photo=lock]").press("Enter"); await page.keyboard.press("Escape"); await remove(page, 3); await log("locked, removed"); await faces(); await log("faces"); },
    async swapped(page, faces, log) { await swapFirstTwo(page); await log("swapped"); await remove(page, 1); await log("partner removed"); await faces(); await log("faces"); await remove(page, 5); await log("another removed"); },
  };
  for (const [name, run] of Object.entries(scenarios)) test(`RV ${name}`, async ({ page }) => {
    test.setTimeout(280_000);
    const bring = await holdFaceFinder(page);
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, specs(24)));
    await expect(page.locator("#photo-count")).toHaveText("24 photos", { timeout: 60_000 });
    await choosePreset(page, "Sweetheart");
    let last: string[] = [];
    const log = async (what: string) => {
      await page.waitForTimeout(3500);
      await kept(page, 1000);
      const now = await order(page), left = last.filter((id) => now.includes(id)), both = now.filter((id) => last.includes(id));
      console.log(`RV ${name} | ${what}: ${now.length} photos, ${last.length ? `${both.filter((id, i) => left[i] !== id).length} moved` : ""}, note: ${await note(page).isVisible() ? (await note(page).innerText()).replace(/\s+/g, " ").slice(0, 70) : "-"} | taken ${JSON.stringify((await placesKept(page) as any).placesTaken).length > 2}`);
      last = now;
    };
    await log("start");
    await run(page, async () => { bring(); await expect.poll(() => photosWithFaces(page), { timeout: 90_000 }).toBeGreaterThanOrEqual(11); }, log);
  });
  test("RV several goes", async ({ page }) => {
    test.setTimeout(280_000);
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, specs(12)));
    await expect(page.locator("#photo-count")).toHaveText("12 photos", { timeout: 60_000 });
    await choosePreset(page, "Sweetheart");
    await expect.poll(() => photosWithFaces(page), { timeout: 90_000 }).toBeGreaterThanOrEqual(6);
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, specs(48, 12)));
    await expect(page.locator("#photo-count")).toHaveText("60 photos", { timeout: 60_000 });
    const had: number[] = [];
    for (let i = 0; i < 3; i++) { had.push(await photosWithFaces(page)); await remove(page, i * 3); }
    had.push(await photosWithFaces(page));
    await expect.poll(() => photosWithFaces(page), { timeout: 120_000 }).toBeGreaterThanOrEqual(28);
    await page.waitForTimeout(5000);
    console.log("RV goes", had, "note:", await note(page).isVisible() ? await note(page).innerText() : "-", (await order(page)).length);
  });
});
