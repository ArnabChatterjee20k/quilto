import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { captionInk } from "./caption-ink.ts";
import { holdFaceFinder } from "./face-finder.ts";
import { generatePhotos } from "./generated-photos.ts";
import type { PhotoSpec } from "./generated-photos.ts";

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
test.beforeEach(({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  test.slow(); // Finding faces takes seconds.
  return page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

async function start(page: Page, preset: string, count = photos.length): Promise<void> {
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, photos.slice(0, count)));
  await expect(page.locator("#photo-count")).toHaveText(`${count} photos`, { timeout: 15_000 });
  await page.locator("aside > details > summary", { hasText: "Size" }).click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await choosePreset(page, preset);
}

async function choosePreset(page: Page, name: string): Promise<void> {
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  await page.locator("#preset-strip").getByRole("radio", { name, exact: true }).click();
}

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
  await choosePreset(page, "Classic"); // Another photo is cut there as well.
  await expect(note(page)).toContainText("3 photos don’t show everybody.");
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
  await expect(note(page)).toContainText(/\b[1-6] photos don’t show everybody\./, FACE_WAIT); // Without moving any, 9.
  await expect(page.locator("#shape-words")).toBeFocused(); // The person can go on writing.
  await expect(undo(page)).toHaveAttribute("title", /^Undo: (Edit letters|Preset)$/);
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
  await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 20_000 });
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
  await expect(chosen("Beehive")).toBeChecked();
  await expect(presets).toBeHidden();
  await expect(note(page)).toBeVisible();
  await expect(page.locator("#collage")).toBeFocused();
});
