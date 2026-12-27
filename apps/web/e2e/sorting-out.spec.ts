import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { holdFaceFinder } from "./face-finder.ts";
import { generatePhotos, taken } from "./generated-photos.ts";
import type { PhotoSpec } from "./generated-photos.ts";
import type { PhotoFile } from "./generated-photos.ts";
import { kept } from "./kept.ts";
import { spread } from "./spread-pages.ts";

const note = (page: Page) => page.locator("#sorting-note");
const list = (page: Page) => page.locator("#photo-list");
const title = (page: Page) => page.locator("#all-photos-title");
const count = (page: Page) => page.locator("#photo-count");
const status = (page: Page) => page.locator("#status");
const look = (page: Page) => page.getByRole("button", { name: "Look through them" }).click();

/** The page is quiet for a while before it compares photos. */
const LATER = { timeout: 45_000 };

let pageErrors: Error[];
test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  await page.goto("/");
});
test.afterEach(() => expect(pageErrors).toEqual([]));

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

test("one line after adding leads to alike, blurry and dark photos, and one Undo brings back all that were removed", async ({ page }) => {
  test.slow();
  const files = await photosToSort(page);
  await add(page, files);
  await expect(note(page)).toContainText("2 photos look like others and could go.", LATER);
  await expect(count(page)).toHaveText("9 photos"); // Nothing goes by itself.

  await look(page);
  await expect(list(page)).toBeFocused();
  await expect(note(page)).toBeHidden();
  await expect(title(page)).toHaveText("Alike, blurry or dark");
  await expect(page.locator("#sorting-hint")).toBeVisible();
  for (const id of ["photo-order", "keep-ticked", "show-ticked", "tick-all"]) await expect(page.locator(`#${id}`)).toBeHidden();
  // The blurred one of the three that are alike isn't the best. The others are ticked, and what is only blurry or dark isn't.
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 2 photos");
  await page.keyboard.press("ArrowDown");
  await expect(status(page)).toHaveText(/^Photo 1 of 6: beach-\d\.jpg, the best of 3 alike/);
  await expect(status(page)).not.toContainText("beach-2");
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(/, 2 of 3 alike.*, ticked$/);
  await page.keyboard.press("End");
  await expect(status(page)).toHaveText(/^Photo 6 of 6: night\.jpg, very dark(?!.*ticked)/);
  await page.keyboard.press("ArrowUp");
  await expect(status(page)).toHaveText(/^Photo 4 of 6: soft-0\.jpg, blurry/);
  await page.keyboard.press("Space");
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 3 photos");

  await page.locator("#remove-ticked").click();
  await expect(count(page)).toHaveText("6 photos");
  await expect(title(page)).toBeVisible(); // Those that are only blurry or dark are still to be looked at.
  await page.locator("#removed button").click();
  await expect(count(page)).toHaveText("9 photos");
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 3 photos"); // As before.
  await page.locator("#all-photos-done").click();
  await expect(list(page)).toBeHidden();
  await expect(note(page)).toBeHidden();
});

test("after Done or Dismiss the line stays away for these photos, also after a reload, and comes back for new ones", async ({ page }) => {
  test.slow();
  const [first, second, ...others] = await photosToSort(page);
  await add(page, [first!, second!, ...others.slice(3, 6)]);
  await expect(note(page)).toContainText("1 photo looks like another one and could go.", LATER);
  await look(page);
  await page.locator("#all-photos-done").click();
  await expect(note(page)).toBeHidden();
  await expect(count(page)).toHaveText("5 photos");
  await kept(page);
  await page.reload();
  await expect(count(page)).toHaveText("5 photos", LATER);
  await expect(page.locator("#stage")).not.toHaveAttribute("data-photos-coming-back", LATER);
  // The way there is still in the list, and what is ticked there is a suggestion again.
  await page.locator("#show-all-photos").click();
  await page.locator("#sort-out").click(LATER); // It comes once the photos are compared.
  await expect(title(page)).toHaveText("Alike");
  await page.keyboard.press("Escape");
  await expect(title(page)).toHaveText("All photos");
  await expect(page.locator("#ticked-photos")).toBeHidden(); // As the list was before.
  await page.locator("#all-photos-done").click();
  await expect(note(page)).toBeHidden();

  await add(page, [others[0]!], 6);
  await expect(note(page)).toContainText("Some photos look blurry.", LATER);
  await page.locator("#dismiss-sorting-note").click();
  await expect(note(page)).toBeHidden();
});

test("ticks from before come back, locked photos are never suggested, and a tap only ticks", async ({ page }) => {
  test.slow();
  const files = await photosToSort(page);
  await add(page, files.slice(0, 2));
  await expect(note(page)).toBeVisible(LATER);
  await page.locator("#dismiss-sorting-note").click();
  for (const x of [0.25, 0.75]) {
    const { left, top, width, height } = await page.locator("#collage").evaluate((collage) => collage.getBoundingClientRect().toJSON() as DOMRect);
    await page.mouse.click(left + width * x, top + height / 2);
    await page.locator("#photo-toolbar").getByRole("button", { name: /^Lock/ }).click();
    await page.keyboard.press("Escape");
  }
  await page.locator("#show-all-photos").click();
  await page.locator("#sort-out").click();
  await expect(title(page)).toHaveText("Alike");
  await expect(page.locator("#ticked-photos")).toBeHidden();
  const { x, y } = (await list(page).boundingBox())!;
  await page.mouse.click(x + 100, y + 160);
  await expect(list(page)).toBeVisible();
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 1 photo");
  await page.keyboard.press("Escape");
  await expect(title(page)).toHaveText("All photos");
  await expect(page.locator("#ticked-photos")).toBeHidden();
});

test("the line stays when somebody turns out to be cut off, and that is said afterwards, but not over the list", async ({ page }) => {
  test.slow();
  const bringFaceFinder = await holdFaceFinder(page);
  const everybody = page.locator("#everybody-note");
  // Every fourth has three people side by side, who don't fit into the tiles.
  await add(page, await generatePhotos(page, Array.from({ length: 12 }, (_, i): PhotoSpec => {
    const photo = { name: `${i}.jpg`, color: `hsl(${i * 47} 45% 60%)` };
    if (i % 4 === 1) return { ...photo, width: 1200, height: 800, faces: [[1 / 6, 0.42, 0.065], [0.5, 0.42, 0.065], [5 / 6, 0.42, 0.065]] };
    return { ...photo, ...(i % 2 ? { width: 800, height: 600 } : { width: 600, height: 800 }), face: [0.5, 0.4, 0.12] };
  })));
  await page.locator("aside > details > summary", { hasText: "Size" }).click();
  await page.getByRole("radio", { name: "Story 9:16" }).click();
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 60_000 });
  await page.locator("#preset-groups").getByRole("radio", { name: "All", exact: true }).click();
  await page.locator("#preset-strip").getByRole("radio", { name: "Snapshots", exact: true }).click();
  await expect(note(page)).toBeVisible(LATER);
  bringFaceFinder();
  await expect.poll(() => photosWithFaces(page), { timeout: 40_000 }).toBe(12);
  await page.waitForTimeout(3_000); // They are used after a quiet second.
  await expect(note(page)).toBeVisible();
  await expect(everybody).toBeHidden();
  await look(page);
  await page.waitForTimeout(2_000);
  await expect(everybody).toBeHidden();
  await page.locator("#all-photos-done").click();
  await expect(everybody).toBeVisible();
});

test("a photo that somebody made large isn't ticked", async ({ page }) => {
  test.slow();
  await add(page, await photosToSort(page));
  await expect(note(page)).toBeVisible(LATER);
  for (let i = 0; i < 3; i++) { // The three that are alike.
    await page.locator("#show-all-photos").click(); // Each large one changes their order.
    await page.keyboard.press("Home");
    await expect(status(page)).toContainText("Photo 1 of 9");
    for (let at = 2; !(await status(page).textContent())!.includes(`beach-${i}.jpg`); at++) {
      await page.keyboard.press("ArrowRight");
      await expect(status(page)).toContainText(`Photo ${at} of 9`);
    }
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Make large" }).click();
    await page.keyboard.press("Escape");
  }
  await look(page);
  await expect(page.locator("#remove-ticked")).toBeHidden();
});

test("a photo with a caption isn't ticked", async ({ page }) => {
  test.slow();
  await add(page, (await photosToSort(page)).slice(0, 2));
  await expect(note(page)).toBeVisible(LATER);
  for (let i = 0; i < 2; i++) {
    await page.locator("#collage").focus();
    await page.keyboard.press("Enter");
    if (i === 1) await page.keyboard.press("ArrowRight");
    await page.locator("#photo-toolbar").getByRole("button", { name: "Caption" }).click();
    await page.locator("#caption-words").fill(`Beach ${i}`);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
  }
  await look(page);
  await expect(title(page)).toHaveText("Alike");
  await expect(page.locator("#remove-ticked")).toBeHidden();
  await expect(page.locator(".tick-group")).toBeHidden(); // Nothing of it may go.
});

test("one button of a group ticks all that may go, and takes the ticks away again", async ({ page }) => {
  test.slow();
  await add(page, await photosToSort(page));
  await expect(note(page)).toBeVisible(LATER);
  await look(page);
  const button = (of: string) => page.getByRole("button", { name: of }), remove = page.locator("#remove-ticked");
  await expect(remove).toHaveAccessibleName("Remove 2 photos");
  await button("Tick all, blurry").click();
  await expect(remove).toHaveAccessibleName("Remove 4 photos");
  await expect(status(page)).toHaveText("Ticked: 2 photos of this group. 4 photos ticked");
  await button("Tick all, very dark").click();
  await button("Untick all, alike").click();
  await expect(remove).toHaveAccessibleName("Remove 3 photos");
  await button("Tick all but the best, alike").click();
  await expect(remove).toHaveAccessibleName("Remove 5 photos");

  // With the keyboard, Tab leads from a photo to the button of its group.
  await page.keyboard.press("End");
  await expect(status(page)).toContainText("night.jpg");
  await page.keyboard.press("Tab"); // The one that shows it large.
  await page.keyboard.press("Tab");
  await expect(button("Untick all, very dark")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button("Tick all, very dark")).toBeFocused();
  await expect(remove).toHaveAccessibleName("Remove 4 photos");
  await button("Tick all, very dark").click();

  await remove.click();
  await expect(count(page)).toHaveText("4 photos"); // The best one and three of other things.
  await page.locator("#undo").click();
  await expect(count(page)).toHaveText("9 photos");
});

test("one line and one list are for the photos of all pages, and removing them is one step", async ({ page }) => {
  test.slow();
  const [beach0, beach1, soft0, , , ...others] = await photosToSort(page);
  const hills = await generatePhotos(page, [0, 0.003].map((x, i) => ({ width: 900, height: 600, name: `hill-${i}.jpg`, color: "#c02020", scene: { place: 3, x } })));
  await add(page, [beach0!, beach1!, others[0]!, ...hills, soft0!].map((file, i) => taken(file, `2026:07:1${i < 3 ? 1 : 5} 1${i}:00:00`)));
  await expect(note(page)).toContainText("2 photos look like others and could go.", LATER);
  await spread(page, 2);
  await expect(note(page)).toContainText("2 photos on 2 pages look like others and could go.", LATER);
  // It stays on another page.
  await page.locator("#page-strip li button").nth(1).click();
  await expect(page.locator("#page-strip li button").nth(1)).toHaveAttribute("aria-current", /./);
  await expect(note(page)).toBeVisible();
  await look(page);
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 2 photos");
  await page.keyboard.press("End");
  await expect(status(page)).toHaveText(/^Photo 5 of 5: soft-0\.jpg, blurry.*, page 2/);
  await page.locator("#remove-ticked").click();
  await page.locator("#all-photos-done").click();
  await expect(note(page)).toBeHidden();
  await expect(count(page)).toContainText("2 of 4 photos"); // From both pages.
  await page.locator("#undo").click();
  await expect(count(page)).toContainText("3 of 6 photos");
  await page.locator("#show-all-photos").click();
  await page.locator("#sort-out").click(LATER);
  await expect(status(page)).toHaveText("5 photos, in 3 groups");
});

test("once the best one is gone, one of those left stays out of the group's button", async ({ page }) => {
  await add(page, (await photosToSort(page)).filter(({ name }) => name.startsWith("beach"))); // All alike.
  await expect(note(page)).toBeVisible(LATER);
  await look(page);
  await page.getByRole("button", { name: "Untick all" }).click();
  await page.keyboard.press("Home");
  await expect(status(page)).toContainText("the best of 3 alike");
  await page.keyboard.press("Space");
  await page.locator("#remove-ticked").click();
  await expect(count(page)).toHaveText("2 photos");
  await page.getByRole("button", { name: "Tick all but the best" }).click();
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 1 photo");
  // Also when the best one is back, with its tick.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(count(page)).toHaveText("3 photos");
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 2 photos");
  await page.getByRole("button", { name: "Tick all but the best" }).click();
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 2 photos");
  await page.keyboard.press("Home");
  await expect(status(page)).toHaveText(/the best of 3 alike(?!.*ticked)/);
});

for (const alike of [2, 3]) test(`of ${alike} alike photos one stays when the best one is removed in the large view`, async ({ page }) => {
  const files = await photosToSort(page);
  await add(page, [...files.filter(({ name }) => name.startsWith("beach")).slice(0, alike), ...files.filter(({ name }) => name === "night.jpg")]);
  await expect(note(page)).toBeVisible(LATER);
  await look(page);
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName(alike === 2 ? "Remove 1 photo" : "Remove 2 photos");
  await page.keyboard.press("Home");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator("#photo-look")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(count(page)).toHaveText(`${alike} photos`);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Tick all, very dark" }).click();
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName(alike === 2 ? "Remove 1 photo" : "Remove 2 photos");
  await page.locator("#remove-ticked").click();
  await expect(count(page)).toHaveText("1 photo");
});

test("after an arrow key on a group's button, Space ticks the photo that was read out", async ({ page }) => {
  await add(page, await photosToSort(page));
  await expect(note(page)).toBeVisible(LATER);
  await look(page);
  await page.keyboard.press("End");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Tick all, very dark" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(status(page)).toContainText("soft-0.jpg, blurry");
  await page.keyboard.press("Space");
  await expect(status(page)).toContainText("Ticked: soft-0.jpg");
});

test("one photo of somebody leaves the group of the same view when its face is found while that is open", async ({ page }) => {
  test.slow();
  const bringFaceFinder = await holdFaceFinder(page), size = { width: 1200, height: 800, color: "#2050d0" };
  await add(page, await generatePhotos(page, [
    ...[0, 0.001, 0.002, 0.003].map((x, i): PhotoSpec => ({ ...size, name: `view-${i}.jpg`, scene: { place: 5, x } })),
    { ...size, name: "anna.jpg", scene: { place: 5, x: 0.0015 }, faces: [[0.2, 0.4, 0.05]] },
  ]));
  await expect(note(page)).toBeVisible(LATER); // All are compared, and the line has waited long enough for faces.
  await page.locator("#show-all-photos").click();
  await page.locator("#sort-out").click();
  await expect(list(page)).toHaveAttribute("aria-label", /^5 photos/);
  await expect(page.locator("#ticked-photos")).toBeHidden();
  bringFaceFinder();
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 3 photos", LATER); // As when the groups are opened afterwards.
  await expect(list(page)).toHaveAttribute("aria-label", /^4 photos/);
});

test("nothing is ticked until faces are found, nor where the people are others", async ({ page }) => {
  test.slow();
  const bringFaceFinder = await holdFaceFinder(page);
  const size = { width: 1200, height: 800 }, two = [[0.2, 0.4, 0.05], [0.8, 0.4, 0.05]] as const;
  await add(page, await generatePhotos(page, [
    ...[0, 0.01].map((x, i): PhotoSpec => ({ ...size, name: `same-${i}.jpg`, color: "#e0b020", scene: { place: 1, x }, faces: two.map(([across, down, large]) => [across + x, down, large] as const) })),
    { ...size, name: "taller-0.jpg", color: "#2050d0", scene: { place: 5 }, faces: two }, { ...size, name: "taller-1.jpg", color: "#2050d0", scene: { place: 5 }, faces: [two[0], [0.8, 0.27, 0.05]] },
  ]));
  await page.locator("#show-all-photos").click();
  await page.locator("#sort-out").click(LATER);
  await expect(title(page)).toHaveText("Alike");
  await expect(page.locator("#ticked-photos")).toBeHidden();
  await page.keyboard.press("Home");
  await expect(status(page)).toContainText("the best of 2 alike. Still comparing, nothing is ticked yet");

  bringFaceFinder();
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 1 photo", LATER);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Home");
  await expect(status(page)).toContainText(/Photo 1 of 4: same-\d.jpg, (the best|1) of 2 alike(, File|, ticked|$)/);
  // Its photos may be compared a moment later. Each key says again which one it is at.
  await expect.poll(async () => {
    await page.keyboard.press("Home");
    await expect(status(page)).toContainText("Photo 1 of 4");
    for (let at = 2; at <= 3; at++) {
      await page.keyboard.press("ArrowRight");
      await expect(status(page)).toContainText(`Photo ${at} of 4`);
    }
    return status(page).textContent();
  }, LATER).toContain("the best of 2 alike. Maybe different people, so nothing is ticked");
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 1 photo");
  await page.getByRole("button", { name: "Tick all but the best, alike, group 2" }).click();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toContainText("the best of 2 alike. Maybe different people");
  await expect(status(page)).not.toContainText("nothing is ticked");
});

test("what somebody unticked stays so when the groups are opened again", async ({ page }) => {
  test.slow();
  await add(page, (await photosToSort(page)).slice(0, 4)); // Three are alike.
  await expect(note(page)).toBeVisible(LATER);
  await look(page);
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 2 photos");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 1 photo");
  // The other one is removed and comes back, so for a while they are another group.
  await page.locator("#remove-ticked").click();
  await page.locator("#all-photos-done").click();
  await page.locator("#undo").click();
  await page.locator("#show-all-photos").click();
  await page.locator("#sort-out").click();
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 1 photo");
  for (let i = 0; i < 2; i++) {
    await page.locator("#all-photos-done").click();
    await page.locator("#show-all-photos").click();
    await page.locator("#sort-out").click();
    await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 1 photo");
  }
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toContainText(/2 of 3 alike(?!.*ticked)/);
});

test("alike photos that are found only once the list is open come into it", async ({ page }) => {
  test.slow();
  const compare = await holdComparing(page);
  await add(page, await photosToSort(page));
  await page.locator("#show-all-photos").click();
  await page.locator("#sort-out").click(LATER);
  await expect(title(page)).toHaveText("Blurry or dark");
  await expect(page.locator("#sorting-hint")).toContainText("Still comparing");
  compare();
  await expect(title(page)).toContainText("alike", LATER);
  await expect(page.locator("#sorting-hint")).toContainText("only a suggestion");
  await expect(page.locator("#remove-ticked")).toHaveAccessibleName("Remove 2 photos", LATER);
  await expect(list(page)).toBeFocused();
});

test("the title says only what is still there once blurry photos turned out to be alike", async ({ page }) => {
  test.slow();
  const compare = await holdComparing(page), [sharp, , , blurred, , ...others] = await photosToSort(page);
  await add(page, [sharp!, blurred!, others[0]!, others[1]!]);
  await page.locator("#show-all-photos").click();
  await page.locator("#sort-out").click(LATER);
  await expect(title(page)).toHaveText("Blurry");
  compare();
  await expect(title(page)).toHaveText("Alike", LATER);
  await expect(page.locator(".tick-group")).toHaveCount(1);
});

test("the photo that all others form isn't ticked", async ({ page }) => {
  test.slow();
  await add(page, (await photosToSort(page)).slice(0, 4)); // Three are alike.
  await expect(note(page)).toBeVisible(LATER);
  await look(page);
  const ticked = page.locator("#remove-ticked");
  await expect(ticked).toHaveAccessibleName("Remove 2 photos");
  await page.locator("#all-photos-done").click();
  await page.locator("#layout").getByRole("radio", { name: "Photomosaic" }).click();
  const pictures = page.locator("#photomosaic").locator("input[name=formed-photo]");
  let alike = 0;
  for (let i = 0; i < 4; i++) {
    const picture = pictures.nth(i), name = (await picture.getAttribute("aria-label"))!;
    if (!name.startsWith("beach")) continue;
    alike++;
    await picture.click();
    await page.locator("#show-all-photos").click();
    await page.locator("#sort-out").click();
    await expect(ticked).toHaveAccessibleName("Remove 2 photos");
    await page.keyboard.press("Home");
    await expect(status(page)).toContainText(`${name}, the best of 3 alike`);
    await page.locator("#all-photos-done").click();
  }
  expect(alike).toBe(3);
});

test("photos of other things bring no line", async ({ page }) => {
  const others = await generatePhotos(page, Array.from({ length: 8 }, (_, i) => ({ name: `${i}.jpg`, width: 900, height: 600, color: "#4080c0", scene: { place: i + 20 } })));
  await page.evaluate(() => {
    const shown = ((window as unknown as { linesShown: number }).linesShown = 0);
    new MutationObserver(() => (window as unknown as { linesShown: number }).linesShown++).observe(document.querySelector("#sorting-note")!, { attributes: true });
    return shown;
  });
  await add(page, others);
  await page.waitForTimeout(12_000); // Long enough to compare them.
  await expect(note(page)).toBeHidden();
  await page.locator("#show-all-photos").click();
  await expect(page.locator("#sort-out")).toBeHidden();
});

for (const width of [320, 390])
  test.describe(`${width} px wide`, () => {
    test.use({ viewport: { width, height: 700 }, hasTouch: true, isMobile: true });

    test("on a phone, everything fits and a finger ticks and looks closer", async ({ page }) => {
      test.slow();
      await add(page, (await photosToSort(page)).slice(0, 5));
      await expect(note(page)).toBeVisible(LATER);
      expect(await page.evaluate(() => [...document.querySelectorAll("#sorting-note button")].every((button) => button.getBoundingClientRect().height >= 44))).toBe(true);
      await page.getByRole("button", { name: "Look through them" }).tap();
      await expect(title(page)).toBeVisible();
      const buttons = await page.locator("#all-photos-bar button:visible").evaluateAll((all) => all.map((button) => button.getBoundingClientRect()).map(({ left, right }) => [left, right]));
      for (const [left, right] of buttons) {
        expect(left).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(width);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const before = await page.locator("#remove-ticked").getAttribute("aria-label");
      await page.waitForTimeout(500);
      const { x, y } = (await list(page).boundingBox())!;
      const hint = (await page.locator("#sorting-hint").boundingBox())!;
      await page.touchscreen.tap(x + 40, y + hint.height + 8 + 64 + 35); // The best one.
      await expect(page.locator("#remove-ticked")).not.toHaveAttribute("aria-label", before!);
    });
  });

/** Alike photos are looked for only after the returned function was called. */
async function holdComparing(page: Page): Promise<() => void> {
  let compare = () => {};
  const untilAsked = new Promise<void>((resolve) => (compare = resolve));
  await page.context().route(/alike-worker/, async (route) => {
    await untilAsked;
    await route.continue().catch(() => {});
  });
  return () => compare();
}

async function add(page: Page, files: readonly PhotoFile[], all = files.length): Promise<void> {
  await page.locator("#choose-photos").setInputFiles([...files]);
  await expect(count(page)).toHaveText(`${all} photos`);
  await expect(status(page)).toHaveText(/^Added \d+ photo/, { timeout: 20_000 });
}

/** Three of a beach, where the last is blurred, one blurred one of something else, another one, one in the dark, and three of other things. */
async function photosToSort(page: Page): Promise<PhotoFile[]> {
  const size = { width: 900, height: 600, color: "#e0b020" };
  const [beach0, beach1, soft, night, ...others] = await generatePhotos(page, [
    { ...size, name: "beach-0.jpg", scene: { place: 1 } }, { ...size, name: "beach-1.jpg", scene: { place: 1, x: 0.01 } }, { ...size, name: "soft-0.jpg", color: "#2050d0", scene: { place: 5 } }, { ...size, name: "night.jpg", color: "#20a040", scene: { place: 9 } },
    ...[12, 13, 14].map((place) => ({ ...size, color: "#8020c0", name: `other-${place}.jpg`, scene: { place } })),
  ]);
  const soft1 = (await generatePhotos(page, [{ ...size, name: "soft-1.jpg", color: "#c02020", scene: { place: 7 } }]))[0]!;
  return [beach0!, beach1!, await changed(page, soft!, 12, 0), await changed(page, { ...beach0!, name: "beach-2.jpg" }, 12, 0), await changed(page, soft1, 12, 0), others[0]!, others[1]!, others[2]!, await changed(page, night!, 0, 0.96)];
}

/** The same photo out of focus by so many pixels, or with this part of its light gone. */
async function changed(page: Page, { name, mimeType, buffer }: PhotoFile, blur: number, darker: number): Promise<PhotoFile> {
  const base64 = await page.evaluate(async ([picture, blur, darker]) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))]));
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
    const context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0); // Without it, the blurred one would have dark edges.
    context.filter = `blur(${blur}px)`;
    context.drawImage(bitmap, 0, 0);
    context.filter = "none";
    context.fillStyle = `rgb(0 0 0 / ${darker})`;
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.9).split(",")[1]!;
  }, [buffer.toString("base64"), blur, darker] as const);
  return { name, mimeType, buffer: Buffer.from(base64, "base64") };
}
