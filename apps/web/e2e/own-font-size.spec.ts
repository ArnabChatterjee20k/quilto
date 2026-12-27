import { chromium, expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { openRow } from "./export-rows.ts";
import { openFrames } from "./frames.ts";
import { generatePhotos } from "./generated-photos.ts";

const USUAL = 16; // What browsers have when nobody changed it.
const sizes = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 800 }];

/** A browser in whose settings somebody chose this size of letters. */
async function inBrowserWith(fontSize: number, size: { width: number; height: number }, use: (page: Page) => Promise<void>): Promise<void> {
  const { baseURL, launchOptions } = test.info().project.use;
  const browser = await chromium.launch({ ...launchOptions, args: [...(launchOptions?.args ?? []), `--blink-settings=defaultFontSize=${fontSize}`] });
  try {
    const isPhone = size.width < 600;
    const page = await browser.newPage({ ...(baseURL ? { baseURL } : {}), viewport: size, isMobile: isPhone, hasTouch: isPhone });
    page.setDefaultTimeout(20_000);
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    await page.goto("/");
    await use(page);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}

async function addPhotos(page: Page): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c55", "#5a5", "#55c", "#cc5"].map((color, i) => ({ name: `${i}.jpg`, width: i % 2 ? 800 : 600, height: 600, color }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
}

/** Words that are cut off, and buttons that reach out of the window. What a row or a page scrolls to doesn't count. */
const faults = (page: Page) => page.evaluate(() => {
  const found = new Set<string>();
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const hides = (value: string) => value === "hidden" || value === "clip";
  while (words.nextNode()) {
    const text = words.currentNode as Text, holder = text.parentElement!;
    if (!text.data.trim() || holder.closest("script, style, .visually-hidden, textarea") || !holder.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(text);
    const place = range.getBoundingClientRect();
    if (place.width < 2) continue;
    for (let around: HTMLElement | null = holder; around; around = around.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(around);
      const box = around.getBoundingClientRect();
      if (box.width < 3) break; // Only for screen readers.
      const isButton = around.matches("button, summary, ui-segmented-control-item"), isLast = around === document.body;
      const sideways = Math.max(box.left - place.left, place.right - box.right), down = Math.max(box.top - place.top, place.bottom - box.bottom);
      if ((hides(overflowX) || isButton || isLast) && sideways > 1 || (hides(overflowY) || isButton) && down > 3) {
        found.add(`"${text.data.trim()}" is cut by ${around.id ? `#${around.id}` : around.localName}`);
        break;
      }
      if (/auto|scroll/.test(overflowX + overflowY)) break;
    }
  }
  if (document.documentElement.scrollWidth > innerWidth) found.add("The page is wider than the window");
  return [...found];
});

async function panel(page: Page, name: string): Promise<void> {
  const choice = page.locator("#panel-choice").getByRole("radio", { name });
  if (await choice.isVisible()) await choice.click();
}

const letterSize = (page: Page, selector: string) => page.locator(selector).first().evaluate((element) => parseFloat(getComputedStyle(element).fontSize));

for (const size of sizes) for (const [percent, grown] of [[100, 1], [150, 1.5], [200, 1.5]] as const)
  test(`at ${size.width}x${size.height} with letters at ${percent} %, they have the size from the browser's settings and none is cut off`, async () => {
    test.setTimeout(120_000);
    await inBrowserWith((USUAL * percent) / 100, size, async (page) => {
      expect.soft(await faults(page), "at the start").toEqual([]);
      const say = (text: string) => page.locator("#before-start").evaluate((place, text) => (place.textContent = text), text);
      await say("Quilto couldn’t be loaded completely. Check your connection, then load the page again and choose your files once more.");
      expect.soft(await faults(page), "when the start fails").toEqual([]);
      await say("");
      expect(await letterSize(page, "#empty .choices button")).toBeCloseTo(17 * grown, 1);
      await addPhotos(page);
      expect.soft(await faults(page), "with photos").toEqual([]);

      const offer = page.locator("#offered-title");
      await page.locator("#preset-groups").getByRole("radio", { name: "All", exact: true }).click(); // The suggestions come at some time.
      for (const name of ["Birthday", "Holidays"]) {
        await page.locator("#preset-strip").getByRole("radio", { name, exact: true }).click();
        await expect(offer).toBeVisible();
        expect.soft((await faults(page)).filter((fault) => fault.includes("title") || fault.includes(name)), `with a title offered for ${name}`).toEqual([]);
        await expect(page.locator("#preset-strip [data-checked]")).toBeInViewport({ ratio: 0.9 });
        if (name === "Birthday") await offer.click();
      }
      for (let i = 0; i < 3; i++) await page.keyboard.press("Control+z");

      await panel(page, "Settings");
      const sections = page.locator("aside > details:visible");
      for (let i = 0; i < (await sections.count()); i++) {
        const section = sections.nth(i);
        if (!(await section.evaluate((details: HTMLDetailsElement) => details.open))) await section.locator("> summary").click();
        for (const adjust of await section.locator("details.adjust:visible").all()) await adjust.evaluate((details: HTMLDetailsElement) => (details.open = true));
        expect.soft(await faults(page), (await section.getAttribute("id")) ?? "a section").toEqual([]);
      }
      for (const part of (await page.locator("#panel-choice").isVisible()) ? ["Filters", "Effects", "Fine-tune"] : []) {
        await panel(page, "Filters");
        if (part !== "Filters") await page.locator("#photo-colors-section .adjust > summary", { hasText: part }).click();
        expect.soft(await faults(page), part).toEqual([]);
        await expect.soft(page.locator("#panel-choice").getByRole("radio", { name: "Stickers" }), part).toBeInViewport({ ratio: 1 });
      }
      expect(await letterSize(page, "#preset-groups ui-segmented-control-item")).toBeCloseTo(14 * grown, 1);
      expect(await letterSize(page, "#photo-colors-section .row span")).toBeCloseTo(15 * grown, 1);

      await panel(page, "Text");
      await page.locator("#text-section").evaluate((section: HTMLDetailsElement) => (section.open = true));
      await page.locator("#add-text").click();
      await page.locator("#text-words").fill("Our summer");
      expect.soft(await faults(page), "with a text picked").toEqual([]);
      expect(await letterSize(page, "#text-looks ui-segmented-control-item")).toBeCloseTo(13 * grown, 1);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      await panel(page, "Settings");
      await page.locator("#show-all-photos").click();
      await expect(page.locator("#all-photos")).toBeVisible();
      expect.soft(await faults(page), "in All photos").toEqual([]);
      await page.keyboard.press("Escape");
      await page.locator("#export").click();
      await expect(page.locator("#save-picture")).toBeVisible();
      await expect.soft(page.locator("#save-picture")).toBeInViewport({ ratio: 1 });
      expect.soft(await faults(page), "in Export").toEqual([]);
      for (const row of ["export-file", "collage-file"] as const) await openRow(page, row);
      await expect.soft(page.locator("#save-picture")).toBeInViewport({ ratio: 1 });
      expect.soft(await faults(page), "in Export, with its rows open").toEqual([]);
      expect(await letterSize(page, "#save-picture")).toBeCloseTo(15 * grown, 1);
      await page.locator("#export-kind").getByRole("radio", { name: "Video" }).click();
      for (const group of ["Arrive", "Camera", "Movement"]) {
        await page.locator("#video-look-group").getByRole("radio", { name: group }).click();
        expect.soft(await faults(page), `the looks of a video, ${group}`).toEqual([]);
        const last = page.locator("#video-look ui-segmented-control-item:visible").last();
        await last.scrollIntoViewIfNeeded();
        await expect.soft(last).toBeInViewport({ ratio: 1 });
        // The name and the reason inside their tile.
        expect.soft(await page.locator("#video-look ui-segmented-control-item:visible").evaluateAll((tiles) => tiles.filter((tile) => tile.scrollWidth > tile.clientWidth + 1 || tile.scrollHeight > tile.clientHeight + 1).map(({ textContent }) => textContent)), group).toEqual([]);
        await page.screenshot({ path: test.info().outputPath(`${group}.png`) });
      }
    });
  });

test("the sliders of Adjust stay long enough for a finger with large letters", async () => {
  test.setTimeout(120_000);
  for (const size of sizes) await inBrowserWith(USUAL * 2, size, async (page) => {
    await addPhotos(page);
    await panel(page, "Settings");
    await page.locator("#adjust-section > summary").click();
    await page.getByLabel("Border as a number").fill("12.5");
    await page.keyboard.press("Enter");
    await expect(page.locator("#show-frame-color")).toBeVisible();
    for (const track of await page.locator(".adjusted ui-slider-control").all()) expect((await track.boundingBox())!.width).toBeGreaterThan(90);
    expect(await page.locator(".adjusted input[aria-label]:visible").evaluateAll((inputs) => (inputs as HTMLInputElement[]).filter((input) => input.scrollWidth > input.clientWidth).map(({ value }) => value))).toEqual([]);
    expect((await faults(page)).filter((fault) => !fault.endsWith("#adjust-summary"))).toEqual([]); // What was changed is first there, and only the rest is cut off.
  });
});

test("the progress of adding photos and the bar for cropping have room for large letters on a phone", async () => {
  test.setTimeout(240_000);
  for (const percent of [100, 150, 200]) await inBrowserWith((USUAL * percent) / 100, sizes[0]!, async (page) => {
    await addPhotos(page);
    for (const [width, height] of [[320, 568], [390, 844], [667, 375]] as const) {
      const label = `${width}x${height} with letters at ${percent} %`;
      await page.setViewportSize({ width, height });
      const progress = await page.evaluate(async () => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); // The next frame hides the progress again.
        const [bar, count, note] = ["import-progress", "import-count", "everybody-note"].map((id) => document.getElementById(id)!) as [HTMLElement, HTMLElement, HTMLElement];
        count.textContent = "1,000 of\u00a01,200";
        count.dataset.doing = "Adding";
        bar.hidden = note.hidden = false; // The note was left open before.
        const range = document.createRange();
        range.setStart(count.firstChild!, 0);
        range.setEnd(count.firstChild!, 5);
        const [done, zoom, whole] = [range.getBoundingClientRect(), document.getElementById("zoom")!.getBoundingClientRect(), bar.getBoundingClientRect()];
        const room = bar.querySelector(".row")!.getBoundingClientRect();
        bar.hidden = note.hidden = true;
        return { isBeside: zoom.width > 0 && whole.right <= zoom.left && whole.left >= 0, isInSight: done.left >= room.left - 1 && done.right <= room.right + 1 && done.top >= room.top - 3 && done.bottom <= room.bottom + 3 };
      });
      expect.soft(progress, label).toEqual({ isBeside: true, isInSight: true });

      await page.locator("#collage").focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("#photo-toolbar")).toBeVisible();
      await page.locator("[data-photo=crop]").click();
      await expect(page.locator("#crop-toolbar")).toBeVisible();
      const [spaceAfterDone, slider] = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        return [box("#crop-toolbar").right - box("#crop-done").right, box("#crop-toolbar ui-slider-control").width];
      });
      expect.soft(spaceAfterDone, `space after Done, ${label}`).toBeGreaterThanOrEqual(6);
      expect.soft(slider, `the slider, ${label}`).toBeGreaterThanOrEqual(60);
      expect.soft(await faults(page), `while cropping, ${label}`).toEqual([]);
      await page.locator("#crop-done").click();
      await expect(page.locator("#crop-toolbar")).toBeHidden();
      await page.keyboard.press("Escape");
      await expect(page.locator("#photo-toolbar")).toBeHidden();
    }
  });
});

for (const pixelRatio of [1, 1.25, 1.5, 2.625])
  test(`what is drawn is as sharp as a screen with ${pixelRatio} pixels per point, whatever the size of the letters`, async () => {
    test.setTimeout(120_000);
    const { baseURL, launchOptions } = test.info().project.use;
    // With `deviceScaleFactor`, the page would still be laid out for a usual screen.
    const browser = await chromium.launch({ ...launchOptions, args: [...(launchOptions?.args ?? []), `--force-device-scale-factor=${pixelRatio}`, "--window-size=900,700"] });
    try {
      const page = await (await browser.newContext({ viewport: null, ...(baseURL ? { baseURL } : {}) })).newPage();
      page.setDefaultTimeout(20_000);
      await page.goto("/");
      await addPhotos(page);
      expect(await page.evaluate(() => devicePixelRatio)).toBe(pixelRatio);
      let endedWithin = 0;
      for (const letters of [16, 17, 18, 19, 22, 24]) for (const more of [0, 0.016, 0.3, 0.5, 0.77]) {
        const label = `letters of ${letters} px, ${more} px lower`;
        const sizes = await page.evaluate(async ([letters, more]) => {
          const frames = async (count: number) => { for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame); };
          document.documentElement.style.fontSize = `${letters}px`;
          document.querySelector("header")!.style.marginBottom = `${more}px`;
          await frames(3);
          // Lines of one pixel turn grey when they are stretched. On a canvas of the same size, because the app draws on its own ones.
          const collage = document.querySelector<HTMLCanvasElement>("#collage")!;
          document.querySelector("#lines")?.remove();
          const lines = document.createElement("canvas");
          lines.id = "lines";
          const { width, height, top } = collage.getBoundingClientRect();
          lines.style.cssText = `position: absolute; inset: 0; z-index: 9; width: var(--drawn-width, 100%); height: var(--drawn-height, 100%)`;
          [lines.width, lines.height] = [collage.width, collage.height];
          const context = lines.getContext("2d")!;
          for (let x = 0; x < 24; x++) for (let y = x % 2; y < lines.height; y += 2) context.fillRect(x, y, 1, 1);
          for (let x = 0; x < 24; x++) for (let y = 1 - (x % 2); y < lines.height; y += 2) context.clearRect(x, y, 1, 1);
          context.globalCompositeOperation = "destination-over";
          context.fillStyle = "#fff";
          context.fillRect(0, 0, 24, lines.height);
          collage.after(lines);
          const own = lines.getBoundingClientRect();
          if (own.width !== width || own.height !== height || own.top !== top) throw new Error("They aren’t where the collage is");
          await frames(2);
          const stage = document.querySelector("#stage")!.getBoundingClientRect();
          return { drawn: [collage.width, collage.height], shown: [width * devicePixelRatio, height * devicePixelRatio], top: Math.round(top * devicePixelRatio), stage: stage.height * devicePixelRatio };
        }, [letters, more] as const);
        if (Math.abs(sizes.stage - Math.round(sizes.stage)) > 0.01) endedWithin++;
        sizes.shown.forEach((side, i) => expect(side, label).toBeCloseTo(sizes.drawn[i]!, 2));
        const picture = (await page.screenshot()).toString("base64");
        const grey = await page.evaluate(async ([picture, from, height]) => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
          const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
          context.drawImage(image, 0, 0);
          const { data } = context.getImageData(4, from + 4, 16, height - 8);
          return data.filter((value, i) => i % 4 === 0 && value > 8 && value < 247).length;
        }, [picture, sizes.top, sizes.drawn[1]!] as const);
        expect(grey, `grey pixels with ${label}`).toBe(0);
      }
      expect(endedWithin, "cases in which the room ends within a pixel").toBeGreaterThan(5);
    } finally {
      await browser.close();
    }
  });

test("the buttons of a picked text or sticker, and of a crop, are in sight on a small phone held sideways", async () => {
  test.setTimeout(240_000);
  for (const percent of [100, 150, 200]) await inBrowserWith((USUAL * percent) / 100, sizes[0]!, async (page) => {
    await addPhotos(page);
    await page.setViewportSize({ width: 480, height: 320 });
    const label = `with letters at ${percent} %`;
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    await page.locator("[data-photo=crop]").click();
    await expect(page.locator("#crop-done")).toBeInViewport({ ratio: 1 });
    const [note, stage] = await Promise.all(["#crop-note", "#stage"].map((id) => page.locator(id).boundingBox()));
    expect.soft(note!.x, `the note about cropping, ${label}`).toBeGreaterThanOrEqual(stage!.x);
    expect.soft(note!.x + note!.width, `the note about cropping, ${label}`).toBeLessThanOrEqual(stage!.x + stage!.width);
    const inBar = (bar: string) => page.locator(bar).evaluate((bar) => {
      const { left, right } = bar.getBoundingClientRect();
      const stage = document.getElementById("stage")!.getBoundingClientRect();
      return left >= stage.left && right <= stage.right && [...bar.querySelectorAll("button, ui-slider-control")].every((part) => {
        const box = part.getBoundingClientRect();
        return box.width >= 40 && box.left >= left && box.right <= right - 4;
      });
    });
    expect.soft(await inBar("#crop-toolbar"), `the crop, ${label}`).toBe(true);
    await page.locator("#crop-done").click();
    await page.keyboard.press("Escape");

    await page.locator("#text-section > summary").click();
    await page.locator("#add-title").click();
    await page.keyboard.type("Mira turns 40");
    await page.keyboard.press("Escape");
    await expect(page.locator("#text-toolbar")).toBeVisible();
    for (const words of ["Edit text", "Write on it", "Edit sticker"]) {
      await page.locator("[data-text=edit]").evaluate((button, words) => (button.textContent = words), words);
      expect.soft(await inBar("#text-toolbar"), `${words}, ${label}`).toBe(true);
    }
    await page.locator("[data-text=done]").click();
    await expect(page.locator("#text-toolbar")).toBeHidden();
  });
});

test("messages have room for large letters on a small phone", async () => {
  test.setTimeout(120_000);
  await inBrowserWith(24, sizes[0]!, async (page) => {
    await addPhotos(page);
    for (const [id, words] of Object.entries({
      skipped: "3 files aren’t photos that this browser can read.", "added-twice": "12 photos look the same as others.", "kept-note": "4 photos of this collage couldn’t be found any more.",
      "new-version": undefined, "without-room": "This device has no graphics memory left, so 312 photos stay grey in the collage and in what you export.", "everybody-note": "3 people are cut off in 2 photos.", "mosaic-failed": undefined,
    })) {
      await page.evaluate(([id, words]) => {
        for (const message of document.querySelectorAll<HTMLElement>(".message, #mosaic-failed")) message.hidden = message.id !== id;
        if (words) document.querySelector(`#${id} > span`)!.textContent = words;
        for (const button of document.querySelectorAll<HTMLElement>(`#${id} button`)) button.textContent ||= "Show them";
      }, [id, words] as const);
      await expect(page.locator(`#${id}`)).toBeVisible();
      expect.soft(await faults(page), id).toEqual([]);
      // Not a narrow column next to the buttons.
      expect.soft((await page.locator(`#${id} > span`).first().boundingBox())?.width, id).toBeGreaterThan(200);
      const [message, stage] = await Promise.all([page.locator(`#${id}`).boundingBox(), page.locator("#stage").boundingBox()]);
      expect.soft(message!.y, id).toBeGreaterThanOrEqual(stage!.y);
    }
  });
});

for (const size of [sizes[0]!, sizes[1]!])
  for (const percent of [100, 200])
    test(`at ${size.width}x${size.height} with letters at ${percent} %, the longest message about files is there as a whole, above its buttons`, async () => {
      await inBrowserWith((USUAL * percent) / 100, size, async (page) => {
        await addPhotos(page);
        await page.locator("#choose-photos").setInputFiles(["a", "b"].map((name) => ({ name: `${name}.txt`, mimeType: "text/plain", buffer: Buffer.from("words") })));
        const summary = page.locator("#skipped-summary");
        await expect(summary).toHaveText("2 files aren’t photos");
        const long = "12 photos couldn’t be opened, 3 folders couldn’t be read, and 14 files aren’t photos. 110 photos haven’t arrived yet.";
        await summary.evaluate((summary, long) => (summary.textContent = long), long);
        expect(await summary.evaluate((summary) => {
          const words = document.createRange();
          words.selectNodeContents(summary);
          const [{ bottom, top }, buttons] = [words.getBoundingClientRect(), document.getElementById("dismiss-skipped")!.getBoundingClientRect()];
          return { isWhole: summary.scrollHeight <= summary.clientHeight + 1, isApart: bottom <= buttons.top, isInSight: top >= document.getElementById("stage")!.getBoundingClientRect().top };
        })).toEqual({ isWhole: true, isApart: true, isInSight: true });
        await page.screenshot({ path: test.info().outputPath("message.png") });
        // Longer than any phone has room for: what is left can be scrolled to, and is never beside the buttons.
        await summary.evaluate((summary, long) => (summary.textContent = `${long} `.repeat(4)), long);
        expect(await summary.evaluate((summary) => {
          summary.scrollTop = 1e4;
          return summary.scrollTop > 0 && summary.getBoundingClientRect().bottom <= document.getElementById("dismiss-skipped")!.getBoundingClientRect().top;
        })).toBe(true);
      });
    });

test("the collage doesn't change with the size of the letters", async () => {
  test.setTimeout(120_000);
  const saved: Buffer[] = [];
  for (const fontSize of [USUAL, 32]) await inBrowserWith(fontSize, sizes[2]!, async (page) => {
    await addPhotos(page);
    await page.locator("#text-section > summary").click();
    await page.locator("#add-title").click();
    await page.keyboard.type("Mira turns 40");
    await page.evaluate(() => delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker);
    await page.locator("#export").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
    saved.push(await readFile(await download.path()));
  });
  expect(saved[0]!.length).toBeGreaterThan(1000);
  expect(saved[0]!.equals(saved[1]!)).toBe(true);
});

for (const size of [{ width: 320, height: 568 }, { width: 480, height: 320 }])
  test(`with large letters at ${size.width}x${size.height}, nothing in Export reaches over the window's edge`, async () => {
    for (const percent of [130, 150, 200])
      await inBrowserWith((USUAL * percent) / 100, size, async (page) => {
        await addPhotos(page);
        await page.locator("#export").click();
        for (const canShare of [false, true]) {
          if (canShare) for (const row of ["export-file", "collage-file"] as const) await openRow(page, row);
          expect(await page.locator("#export-dialog ui-dialog-content").evaluate((dialog, canShare) => {
            document.getElementById("share-picture")!.hidden = !canShare;
            document.getElementById("go-to-note")!.hidden = false; // As when there is more to read.
            const { left, right } = dialog.getBoundingClientRect();
            const isOutside = (box: DOMRect) => box.width > 0 && (box.left < left || box.right > right);
            const words = (part: Element) => {
              const range = document.createRange();
              range.selectNodeContents(part);
              return range.getBoundingClientRect();
            };
            return [...dialog.querySelectorAll("button, span, strong, ui-segmented-control-item")].filter((part) => isOutside(part.getBoundingClientRect()) || isOutside(words(part))).map((part) => part.id || part.textContent);
          }, canShare), `${percent} %`).toEqual([]);
        }
      });
  });

test("with letters twice as large on a small phone, the way to the border of photo frames ends where its slider is in sight", async () => {
  await inBrowserWith(2 * USUAL, sizes[0]!, async (page) => {
    await addPhotos(page);
    await openFrames(page, "Each photo");
    await page.locator("#frame").getByRole("radio", { name: "Print" }).tap();
    await page.locator("#to-border").tap();
    await expect(page.locator("#frame-width-row [type=range]")).toBeFocused();
    await page.waitForTimeout(500); // Time for what scrolls after the section has opened.
    await expect(page.locator("#frame-width-row")).toBeInViewport({ ratio: 0.99 });
  });
});
