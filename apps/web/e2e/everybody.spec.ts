import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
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

test("where no place is better, the note says so, and Export leads to the photos too", async ({ page }) => {
  await start(page, "Beehive");
  await note(page).getByRole("button", { name: "Show everybody" }).click(FACE_WAIT);
  await expect(note(page)).toContainText("3 photos don’t show everybody. Another layout or size can have a better place.");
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

test("Shuffle leaves nobody out who could be shown", async ({ page }) => {
  await start(page, "Snapshots");
  await expect(note(page)).toContainText("show everybody", FACE_WAIT);
  for (let i = 0; i < 6; i++) {
    await page.getByRole("button", { name: "Shuffle" }).click();
    await expect(undo(page)).toHaveAttribute("title", "Undo: Shuffle");
    await page.waitForTimeout(900);
    if (await note(page).isHidden()) continue;
    await note(page).getByRole("button", { name: "Show everybody" }).click();
    await expect(note(page)).toContainText("Another layout or size"); // Shuffle did already what is possible.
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
