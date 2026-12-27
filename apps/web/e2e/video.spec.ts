import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Download, Page } from "@playwright/test";
import { openFrames } from "./frames.ts";
import { generatePhotos } from "./generated-photos.ts";
import { showGroupOf } from "./preset-group.ts";

/** A very light and a very dark one, which Match photos changes most. */
const COLORS = ["#c83232", "#32a046", "#3250c8", "#f8f4d8", "#8c32b4", "#32a0a0", "#e07830", "#101014"];

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, COLORS.map((color, i) => ({ name: `${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("#status")).toContainText("Added", { timeout: 15_000 });
  // Few pixels, so that software makes it soon.
  await page.locator("#size-section > summary").click();
  await page.getByRole("radio", { name: "Your own" }).click();
  for (const [name, side] of [["Width", "2000"], ["Height", "500"]] as const) {
    await page.getByRole("textbox", { name }).fill(side);
    await page.keyboard.press("Enter");
  }
});

const openVideo = async (page: Page) => {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.locator("#export-kind").getByRole("radio", { name: "Video" }).click();
};

/** How a video differs from the saved picture at some of its moments. Both are made smaller by `smaller` before. */
async function differencesOf(page: Page, picture: Download, video: Download, smaller: number) {
  const [still, moving] = await Promise.all([picture, video].map(async (download) => (await readFile(await download.path())).toString("base64")));
  return page.evaluate(async ([still, moving, smaller]) => {
    const video = Object.assign(document.createElement("video"), { src: `data:video/mp4;base64,${moving}`, muted: true });
    const image = Object.assign(new Image(), { src: `data:image/png;base64,${still}` });
    await Promise.all([image.decode(), new Promise((resolve, reject) => Object.assign(video, { onloadeddata: resolve, onerror: () => reject(new Error(video.error?.message)) }))]);
    // Smaller, the drops of the spray even out. A pixel of the video has their mean less exactly than the picture.
    const [width, height] = [Math.round(video.videoWidth / smaller), Math.round(video.videoHeight / smaller)];
    const pixels = (source: CanvasImageSource) => {
      const context = new OffscreenCanvas(width, height).getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(source, 0, 0, width, height);
      return context.getImageData(0, 0, width, height).data;
    };
    const finished = pixels(image);
    /** The part of the pixels that differ clearly, and how much the others differ on average. */
    const differenceAt = async (second: number) => {
      await new Promise((resolve) => {
        video.requestVideoFrameCallback(() => resolve(undefined)); // Once it is painted, which can be after the seek.
        video.addEventListener("seeked", () => setTimeout(resolve, 2000), { once: true }); // The picture that is there already may not be painted again.
        video.currentTime = second;
      });
      const now = pixels(video);
      let [different, sum, same] = [0, 0, 0];
      for (let i = 0; i < now.length; i += 4) {
        const by = [0, 1, 2].map((channel) => Math.abs(now[i + channel]! - finished[i + channel]!));
        if (Math.max(...by) > 24) different++;
        else [sum, same] = [sum + by[0]! + by[1]! + by[2]!, same + 3];
      }
      const middle = (Math.round(0.615 * height) * width + Math.round(0.117 * width)) * 4;
      const firstPhoto = Math.max(...[0, 1, 2].map((channel) => Math.abs(now[middle + channel]! - finished[middle + channel]!)));
      return { different: different / (width * height), others: sum / same, firstPhoto };
    };
    return { width: video.videoWidth, height: video.videoHeight, seconds: video.duration, first: await differenceAt(0.01), start: await differenceAt(0.8), middle: await differenceAt(2.5), last: await differenceAt(4.2), end: await differenceAt(4.95) };
  }, [still, moving, smaller] as [string, string, number]);
}

const groups = { "Slow zoom": "Camera", Light: "Movement", "Trading places": "Movement" };
const openGroup = (page: Page, group: string) => page.locator("#video-look-group").getByRole("radio", { name: group }).click();
const chooseLook = async (page: Page, look: string) => {
  await openGroup(page, groups[look as keyof typeof groups] ?? "Arrive");
  await page.locator("#video-look").getByRole("radio", { name: look }).click();
};

for (const look of ["Fly in", "One by one", "Dealt out", "Turn over", "Slow zoom", "Light"]) for (const isRich of look === "Slow zoom" || look === "Light" ? [true] : look === "Fly in" ? [false, true] : [false]) test(`${look}${isRich ? " with all that lies around and over the photos" : ""} begins and ends as the saved picture, with movement in between, and nothing of it is loaded before`, async ({ page }) => {
  test.slow();
  if (isRich) test.setTimeout(300_000); // Software takes long for the pattern in each picture.
  if (isRich) {
    await page.locator("#text-section > summary").click();
    await page.locator("#add-title").click();
    await page.keyboard.type("SUMMER");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.locator("#sticker-section > summary").click();
    await page.getByRole("button", { name: "Add heart", exact: true }).click();
    await page.keyboard.press("Escape");
  }
  if (isRich) for (const [section, name] of [["collage-frame", "Mac window"], ["light", "Palm leaf"]] as const) {
    if (section === "collage-frame") await openFrames(page, "Whole collage");
    else await page.locator(`#${section}-section > summary`).click();
    await page.locator(`#${section}-kind`).getByRole("radio", { name, exact: true }).click();
    await expect(page.locator(`#${section}-summary`)).toHaveText(name, { timeout: 20_000 });
  }
  if (isRich) {
    await page.locator("#adjust-section > summary").click();
    // Room for the pattern, and a border that is seen in a picture this small.
    for (const [name, value] of [["Padding", "120"], ["Border", "30"]] as const) {
      await page.getByRole("textbox", { name: `${name} as a number` }).fill(value);
      await page.keyboard.press("Enter");
    }
    await page.locator("#background-section > summary, summary:has(#background-summary)").first().click();
    await page.getByRole("radio", { name: "Glow", exact: true }).click();
    await page.locator("aside label", { has: page.getByRole("radio", { name: "Two corners", exact: true }) }).first().click();
    await page.locator("#pattern-on-top > summary").click();
    await page.locator("#patterns-on-top label", { hasText: "Graffiti" }).click({ timeout: 20_000 }); // While all of them are drawn for the first time.
    await expect(page.locator("#pattern-on-top-controls")).toBeVisible();
    await page.locator("#photo-colors-section > summary").click();
    await page.getByRole("checkbox", { name: "Match photos" }).click();
  }
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  const [picture] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  await openVideo(page);
  await expect(page.locator("#video-note")).toHaveText("1080 × 270 pixels, about 6 MB, without sound.");
  await expect(page.locator("#export-scale")).toBeHidden();
  await chooseLook(page, look);
  await page.locator("#video-length").getByRole("radio", { name: "5 seconds" }).click();
  await expect(page.locator("#video-note")).toContainText("about 4 MB");
  expect(asked.filter((url) => url.includes("video"))).toEqual([]);
  const saving = page.waitForEvent("download", { timeout: 150_000 });
  await page.getByRole("button", { name: "Save video" }).click();
  await expect(page.locator("#saving")).toContainText("Making your video");
  await expect(page.locator("#saving")).toContainText("Keep Quilto open.");
  const video = await saving;
  expect(video.suggestedFilename()).toMatch(isRich ? /^SUMMER\.mp4$/ : /^Quilto video \d{4}-\d\d-\d\d\.mp4$/);
  await expect(page.locator("#saving-result")).toContainText("Your video is now in");

  const seen = await differencesOf(page, picture, video, isRich ? 4 : 1);
  // With the pattern, a slow device makes the smaller one.
  expect([[1080, 270], ...(isRich ? [[720, 180]] : [])]).toContainEqual([seen.width, seen.height]);
  expect(seen.seconds).toBeCloseTo(5, 1);
  if (look === "Light") {
    expect(seen.middle.different).toBeGreaterThan(1.3 * seen.last.different); // The shadow is elsewhere.
    expect(seen.middle.firstPhoto).toBeLessThan(10); // The photos aren't.
  } else expect(seen.start.different).toBeGreaterThan(isRich ? 0.1 : 0.2); // Photos are missing, or not all of them are in sight.
  expect(seen.start.different).toBeLessThan(0.9);
  if (!isRich) expect(seen.middle.different).toBeLessThan(seen.start.different); // The pattern is a little larger then, so each of its lines differs.
  for (const { different, others, firstPhoto } of [seen.first, seen.last, seen.end]) {
    // Of the spray some is left: 3 %. Without the sticker it is 7 %, without the shadow 15 %, and without the pattern half.
    expect(different).toBeLessThan(isRich ? 0.045 : 0.02);
    expect(others).toBeLessThan(isRich ? 5 : 3);
    if (isRich) expect(firstPhoto).toBeLessThan(10); // Unmatched, its color is another one.
  }
});

test("a video of a preset on a surface has the surface, the shadows of the prints and the small things", async ({ page }) => {
  test.setTimeout(300_000); // Without a graphics card, a surface takes seconds.
  await showGroupOf(page, "Dark walnut");
  await page.locator("#preset-strip").getByRole("radio", { name: "Dark walnut", exact: true }).click();
  await expect(page.locator("#sticker-summary")).toHaveText("2 stickers");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  const [picture] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  await openVideo(page);
  await chooseLook(page, "Slow zoom");
  await page.locator("#video-length").getByRole("radio", { name: "5 seconds" }).click();
  const [video] = await Promise.all([page.waitForEvent("download", { timeout: 150_000 }), page.getByRole("button", { name: "Save video" }).click()]);
  const seen = await differencesOf(page, picture, video, 2);
  expect(seen.start.different).toBeGreaterThan(0.1);
  for (const { different, others } of [seen.first, seen.last, seen.end]) {
    expect(different).toBeLessThan(0.012); // Without the small things it is 1.6 %, and with them 0.8 %.
    expect(others).toBeLessThan(4);
  }
});

test("a tour of many photos goes close and still has the surface, from one drawing that isn't too large", async ({ page }) => {
  test.setTimeout(400_000);
  await page.evaluate(() => {
    const asked = Object.assign(window, { sides: [] as number[] }).sides;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: any, options?: any) {
      if (message?.background?.kind === "surface") asked.push(message.side);
      return post.call(this, message, options);
    };
  });
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 52 }, (_, i) => ({ name: `more-${i}.jpg`, width: 640, height: 480, color: COLORS[i % COLORS.length]! }))));
  await expect(page.locator("#status")).toContainText("Added 52", { timeout: 30_000 });
  await showGroupOf(page, "Dark walnut");
  await page.locator("#preset-strip").getByRole("radio", { name: "Dark walnut", exact: true }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  const [picture] = await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  await openVideo(page);
  await openGroup(page, "Camera");
  await page.locator("#video-look").getByRole("radio", { name: "Tour" }).click();
  await page.locator("#video-length").getByRole("radio", { name: "5 seconds" }).click();
  const [video] = await Promise.all([page.waitForEvent("download", { timeout: 250_000 }), page.getByRole("button", { name: "Save video" }).click()]);
  const seen = await differencesOf(page, picture, video, 2);
  expect(seen.middle.different).toBeGreaterThan(0.1);
  expect(seen.last.different).toBeLessThan(0.12); // The edges of so many small prints make 7 %. A black desk would be 40 %.
  expect(seen.last.others).toBeLessThan(4);
  expect(Math.max(...await page.evaluate(() => (window as unknown as { sides: number[] }).sides))).toBe(4096); // It comes closer than that is sharp.
});

test("the preview is the collage from the start, says when it takes long, and keeps its picture while another look comes", async ({ page }) => {
  test.slow();
  await page.locator("#light-section > summary").click();
  await page.locator("#light-group").getByRole("radio", { name: "Windows" }).click();
  await page.locator("#light-kind").getByRole("radio", { name: "Window", exact: true }).click();
  await expect(page.locator("#light-and-shadow")).not.toHaveAttribute("data-coarse", { timeout: 20_000 });
  await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  await page.keyboard.type("SUMMER");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Zoom in" }).click(); // The preview still shows all of it.
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    // The graphics finish nothing for the preview until the test lets them.
    const held = Object.assign(window, { isHeld: true, empty: 0, seen: 0 });
    const wait = WebGL2RenderingContext.prototype.clientWaitSync;
    WebGL2RenderingContext.prototype.clientWaitSync = function (...given) {
      return held.isHeld ? this.TIMEOUT_EXPIRED : wait.apply(this, given);
    };
    const canvas = document.querySelector<HTMLCanvasElement>("#video-preview canvas")!;
    const small = new OffscreenCanvas(9, 9).getContext("2d", { willReadFrequently: true })!;
    const look = () => {
      if (canvas.checkVisibility()) {
        held.seen++;
        small.drawImage(canvas, 0, 0, 9, 9);
        if (small.getImageData(0, 0, 9, 9).data.every((value, i) => i % 4 === 3 || value === 0) || Math.abs(canvas.width / canvas.height - 4) > 0.2) held.empty++;
      }
      requestAnimationFrame(look);
    };
    look();
  });
  const counted = () => page.evaluate(() => { const { empty, seen } = window as unknown as Record<"empty" | "seen", number>; return { empty, seen: seen > 0 }; });
  const colors = () => page.locator("#video-preview canvas").evaluate((canvas: HTMLCanvasElement) => {
    const context = new OffscreenCanvas(48, 12).getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(canvas, 0, 0, 48, 12);
    return [...context.getImageData(0, 0, 48, 12).data];
  });
  await openVideo(page);
  const note = page.getByText("Preparing the preview");
  await expect(note).toBeVisible();
  const still = await colors();
  await chooseLook(page, "Slow zoom");
  await expect(note).toBeHidden(); // It waits anew.
  await expect(note).toBeVisible();
  expect(await colors()).toEqual(still);
  expect(await counted()).toEqual({ empty: 0, seen: true });
  await page.emulateMedia({ reducedMotion: "reduce" }); // So that it stops at the video's first picture.
  await page.evaluate(() => Object.assign(window, { isHeld: false }));
  await expect(note).toBeHidden({ timeout: 60_000 });
  const first = await colors();
  expect(first.reduce((sum, value, i) => sum + Math.abs(value - still[i]!), 0) / first.length).toBeLessThan(3);
  expect(await counted()).toEqual({ empty: 0, seen: true });
});

for (const reads of ["the preview", "a carried photo"])
  test(`${reads} isn't empty while the program for the first shape is built`, async ({ page }) => {
    test.setTimeout(90_000);
    page.setDefaultTimeout(30_000); // Who reads the picture waits for the program, and software needs long for it.
    // It is never done, however long the page waits beside it.
    await page.addInitScript(() => {
      const { getExtension, getProgramParameter } = WebGL2RenderingContext.prototype;
      const COMPLETION_STATUS_KHR = 0x91b1;
      WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
        return name === "KHR_parallel_shader_compile" ? { COMPLETION_STATUS_KHR } : getExtension.call(this, name);
      } as typeof getExtension;
      WebGL2RenderingContext.prototype.getProgramParameter = function (program, name) {
        if (name !== COMPLETION_STATUS_KHR) return getProgramParameter.call(this, program, name);
        const isHeld = this.getAttachedShaders(program)!.some((shader) => this.getShaderSource(shader)!.includes("#define SHAPED"));
        if (isHeld) document.documentElement.dataset.held = "";
        return !isHeld;
      };
    });
    const colorCount = (canvas: string) => page.locator(canvas).evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      const colors = new Set<string>();
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255 && Math.min(...data.slice(i, i + 3)) < 200) colors.add([...data.slice(i, i + 3)].map((value) => value >> 5).join());
      return colors.size;
    });
    await page.reload();
    await expect(page.locator("#photo-count")).toContainText("8 photos", { timeout: 15_000 });
    await page.locator("#layout").getByRole("radio", { name: "Shape", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-held", "", { timeout: 30_000 });
    if (reads === "the preview") {
      await openVideo(page);
      await expect(page.locator("#video-preview canvas")).toBeVisible();
      expect(await colorCount("#video-preview canvas")).toBeGreaterThan(5);
    } else {
      const box = (await page.locator("#collage").boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20, { steps: 4 });
      await expect(page.locator("#carried-photo")).toBeVisible();
      expect(await colorCount("#carried-photo")).toBeGreaterThan(0);
      await page.keyboard.press("Escape");
      await page.mouse.up();
    }
  });

/** What the preview shows, and whether that changes within a second. */
async function previewMoves(page: Page): Promise<boolean> {
  return page.locator("#video-preview canvas").evaluate(async (canvas: HTMLCanvasElement) => {
    const first = canvas.toDataURL();
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (canvas.toDataURL() !== first) return true;
    }
    return false;
  });
}

test("a title can be read in the whole video while the photos come", async ({ page }) => {
  test.slow();
  await page.locator("#text-section > summary").click();
  await page.locator("#add-title").click();
  await page.keyboard.type("SUMMER");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await openVideo(page);
  await expect.poll(() => previewMoves(page), { timeout: 60_000 }).toBe(true);
  await chooseLook(page, "One by one");
  // Pictures of longer than one round.
  const seen = await page.locator("#video-preview canvas").evaluate(async (canvas: HTMLCanvasElement) => {
    const { width, height } = canvas, context = canvas.getContext("2d")!;
    const pictures: Uint8ClampedArray[] = [];
    for (const until = performance.now() + 12_000; performance.now() < until; ) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      pictures.push(context.getImageData(0, 0, width, height).data);
    }
    // The title is in a strip of its own above the photos, so its letters end where a row has one color again.
    const plain = Array.from({ length: height }, (_, row) => {
      const from = row * width * 4;
      return pictures[0]!.slice(from, from + width * 4).every((value, i) => Math.abs(value - pictures[0]![from + (i % 4)]!) < 8);
    });
    const top = plain.indexOf(false), bottom = plain.indexOf(true, top);
    const differing = (from: number, to: number) => Math.max(...pictures.map((picture) => {
      let count = 0;
      for (let i = from * width * 4; i < to * width * 4; i += 4) if (Math.abs(picture[i]! - pictures[0]![i]!) > 24) count++;
      return count / width / (to - from);
    }));
    return { top, letters: bottom - top, title: differing(0, bottom), photos: differing(bottom, height) };
  });
  expect(seen.top).toBeGreaterThan(0);
  expect(seen.letters).toBeGreaterThan(5);
  expect(seen.title).toBe(0);
  expect(seen.photos).toBeGreaterThan(0.05);
});

test("the preview moves with each look, and rests once the dialog is closed", async ({ page }) => {
  await openVideo(page);
  const canvas = page.locator("#video-preview canvas");
  await expect.poll(() => canvas.evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.height)).toBeCloseTo(4, 0);
  for (const look of ["Slow zoom", "One by one", "Turn over", "Trading places", "Fly in"]) {
    await chooseLook(page, look);
    await expect.poll(() => previewMoves(page), { message: look, timeout: 15_000 }).toBe(true); // The pictures of the presets can come first.
  }
  await page.keyboard.press("Escape");
  await expect(page.locator("#video-preview")).toBeHidden();
  await page.waitForTimeout(500); // The last one can still be on its way.
  expect(await previewMoves(page)).toBe(false);
});

test("Light can be chosen once the collage has light and shadow, and then only the shadow moves", async ({ page }) => {
  test.setTimeout(240_000); // Three kinds.
  await openVideo(page);
  const light = page.locator("#video-look").getByRole("radio", { name: "Light" });
  await openGroup(page, "Movement");
  await expect(light).toBeDisabled();
  await expect(light).toContainText("First add Light and shadow");
  await page.keyboard.press("Escape");
  await page.locator("#light-section > summary").click();
  await page.locator("#light-kind").getByRole("radio", { name: "Palm leaf" }).click();
  await expect(page.locator("#light-summary")).toHaveText("Palm leaf", { timeout: 20_000 });
  await openVideo(page);
  await chooseLook(page, "Light");
  await expect(page.locator("#video-look-note")).toHaveText("Light: only light and shadow move.");
  await expect.poll(() => previewMoves(page), { timeout: 60_000 }).toBe(true);
  await page.keyboard.press("Escape");
  await page.locator("#light-group").getByRole("radio", { name: "Light", exact: true }).click();
  for (const name of ["Water", "Fairy lights"]) {
    await page.locator("#light-kind").getByRole("radio", { name }).click();
    await expect(page.locator("#light-summary")).toHaveText(name, { timeout: 20_000 });
    await openVideo(page);
    await expect(light).toBeChecked();
    await expect.poll(() => previewMoves(page), { message: name, timeout: 60_000 }).toBe(true);
    await page.keyboard.press("Escape");
  }
  await page.locator("#light-kind").getByRole("radio", { name: "None" }).click();
  await openVideo(page);
  await expect(page.locator("#video-look").getByRole("radio", { name: "Fly in" })).toBeChecked();
  await openGroup(page, "Movement");
  await expect(light).toBeDisabled();
});

/** Whether the small picture of a look changes within two seconds. */
const tileMoves = (page: Page, look: string) => page.locator("#video-look").getByRole("radio", { name: look }).locator("canvas").evaluate(async (canvas: HTMLCanvasElement) => {
  const first = canvas.toDataURL();
  for (let i = 0; i < 20; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (canvas.toDataURL() !== first) return true;
  }
  return false;
});

test("the looks are tiles in three groups that move only while they are in sight, and the arrow keys go through them", async ({ page }) => {
  test.slow();
  await openVideo(page);
  const tile = (name: string) => page.locator("#video-look").getByRole("radio", { name });
  await expect(tile("Fly in")).toBeInViewport();
  await expect(tile("Turn over")).not.toBeInViewport();
  await expect(tile("Tour")).toBeHidden();
  await expect.poll(() => tileMoves(page, "Fly in"), { timeout: 20_000 }).toBe(true);
  expect(await tileMoves(page, "Turn over")).toBe(false);
  const strip = page.locator("#video-look");
  await expect(strip).toHaveAttribute("data-more");
  await strip.hover();
  await page.mouse.wheel(0, 2000);
  await expect(tile("Turn over")).toBeInViewport({ ratio: 1 });
  await expect(strip).not.toHaveAttribute("data-more");
  const height = () => page.locator("#video-look").evaluate((strip) => strip.clientHeight);
  const before = await height();
  await tile("Fly in").click();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  await expect(tile("Turn over")).toBeChecked();
  await expect(tile("Turn over")).toBeInViewport();
  await expect(page.locator("#video-look-note")).toHaveText("Turn over: photos turn over like cards.");
  await expect.poll(() => tileMoves(page, "Turn over"), { timeout: 20_000 }).toBe(true);
  await page.keyboard.press("ArrowRight");
  await expect(tile("Fly in")).toBeChecked(); // Not one of another group.
  for (const group of ["Camera", "Movement"]) {
    await openGroup(page, group);
    expect(await height()).toBe(before); // Nothing below them moves.
  }
  await tile("Trading places").click();
  await page.keyboard.press("Escape");
  await openVideo(page);
  await expect(page.locator("#video-look-group").getByRole("radio", { name: "Movement" })).toBeChecked();
  await expect(tile("Trading places")).toBeChecked();
});

test("with less movement, the tiles stand still and show all photos", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openVideo(page);
  const canvas = page.locator("#video-look").getByRole("radio", { name: "Dropped" }).locator("canvas");
  /** Of its 8 photos, without the last, which is nearly black. */
  const colored = () => canvas.evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext("2d")!, scale = canvas.width / 96;
    return [[21, 14], [49, 14], [76, 14], [24, 36], [69, 36], [14, 58], [43, 58]].filter(([x, y]) => Math.max(...context.getImageData(x! * scale, y! * scale, 1, 1).data.slice(0, 3)) > 60).length;
  });
  await expect.poll(colored, { timeout: 20_000 }).toBe(7);
  expect(await tileMoves(page, "Dropped")).toBe(false);
});

test("a look that would show photos outside of a heart says why it can't be chosen, and gives way to Fly in", async ({ page }) => {
  await openVideo(page);
  await chooseLook(page, "Dealt out");
  await page.keyboard.press("Escape");
  await page.locator("#preset-strip").getByRole("radio", { name: "Sweetheart", exact: true }).click();
  await openVideo(page);
  const tile = (name: string) => page.locator("#video-look").getByRole("radio", { name });
  await expect(tile("Fly in")).toBeChecked();
  await expect(tile("Dealt out")).toBeDisabled();
  await expect(tile("Dealt out")).toContainText("Not for photos in a shape");
  await expect(tile("Dropped")).toBeEnabled();
});

test("an effect with its own color has that color in the video", async ({ page }) => {
  test.slow();
  await page.locator("#photo-colors-section > summary").click();
  await page.locator("#photo-effects").getByRole("radio", { name: "Pink light" }).check({ force: true });
  const savedIn = async (color: string) => {
    await page.locator("#effect-colors").getByRole("radio", { name: color, exact: true }).check({ force: true });
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("radio", { name: "PNG" }).click();
    const [picture] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: "Save image" }).click()]);
    return (await readFile(await picture.path())).toString("base64");
  };
  const pictures = [await savedIn("Its own color"), await savedIn("Blue")];
  await openVideo(page);
  await page.locator("#video-length").getByRole("radio", { name: "5 seconds" }).click();
  const saving = page.waitForEvent("download", { timeout: 150_000 });
  await page.getByRole("button", { name: "Save video" }).click();
  const file = (await readFile(await (await saving).path())).toString("base64");
  /** Where its last picture lies between the two: 0 is the first, 1 the second. */
  const place = await page.evaluate(async ([file, ...pictures]) => {
    const video = Object.assign(document.createElement("video"), { src: `data:video/mp4;base64,${file}`, muted: true });
    await new Promise((resolve) => (video.onloadeddata = resolve));
    await new Promise((resolve) => {
      video.requestVideoFrameCallback(() => resolve(undefined));
      video.addEventListener("seeked", () => setTimeout(resolve, 2000), { once: true }); // It may be painted before the seek ends, and then not again.
      video.currentTime = 4.5;
    });
    const pixels = (source: CanvasImageSource) => {
      const context = new OffscreenCanvas(108, 27).getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(source, 0, 0, 108, 27);
      return context.getImageData(0, 0, 108, 27).data;
    };
    const last = pixels(video);
    const [first, second] = await Promise.all(pictures.map(async (picture) => {
      const image = Object.assign(new Image(), { src: `data:image/png;base64,${picture}` });
      await image.decode();
      return pixels(image);
    }));
    let [along, whole] = [0, 0];
    last.forEach((value, i) => {
      const apart = second![i]! - first![i]!;
      along += (value - first![i]!) * apart;
      whole += apart ** 2;
    });
    return along / whole;
  }, [file, ...pictures]);
  expect(place).toBeGreaterThan(0.7);
  expect(place).toBeLessThan(1.3);
});

test("for people who want less motion, the preview is the finished collage", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openVideo(page);
  const colors = () => page.locator("#video-preview canvas").evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, canvas.height / 2, canvas.width, 1);
    return new Set(Array.from({ length: canvas.width }, (_, i) => [0, 1, 2].map((channel) => Math.round(data[i * 4 + channel]! / 40)).join())).size;
  });
  await expect.poll(colors).toBeGreaterThan(8); // All eight photos and the background.
  expect(await previewMoves(page)).toBe(false);
});

test("the preview has the colors of the saved picture, with matched photos on a glow", async ({ page }) => {
  test.slow();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("summary:has(#background-summary)").click();
  await page.getByRole("radio", { name: "Glow", exact: true }).click();
  await page.locator("aside label", { has: page.getByRole("radio", { name: "Two corners", exact: true }) }).first().click();
  await page.locator("#photo-colors-section > summary").click();
  await page.getByRole("checkbox", { name: "Match photos" }).click();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: "PNG" }).click();
  const [picture] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("button", { name: "Save image" }).click()]);
  const saved = (await readFile(await picture.path())).toString("base64");
  await openVideo(page);
  /** In the middle of the first photo and in two corners. */
  const furthestApart = () => page.locator("#video-preview canvas").evaluate(async (canvas: HTMLCanvasElement, saved) => {
    const image = Object.assign(new Image(), { src: `data:image/png;base64,${saved}` });
    await image.decode();
    const colorsOf = (source: CanvasImageSource) => {
      const context = new OffscreenCanvas(108, 27).getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(source, 0, 0, 108, 27);
      return [[8, 13], [2, 2], [105, 24]].flatMap(([x, y]) => [...context.getImageData(x!, y!, 1, 1).data.subarray(0, 3)]);
    };
    const expected = colorsOf(image);
    return Math.max(...colorsOf(canvas).map((value, i) => Math.abs(value - expected[i]!)));
  }, saved);
  await expect.poll(furthestApart, { timeout: 15_000 }).toBeLessThan(10); // Unmatched it is 21.
});

test("a video that is canceled leaves nothing, and the choice is there again", async ({ page }) => {
  await openVideo(page);
  await page.getByRole("button", { name: "Save video" }).click();
  await expect(page.locator("#saving")).toContainText("Making your video");
  await page.locator("#cancel-saving").click();
  await expect(page.locator("#saving")).toBeHidden();
  await expect(page.locator("#saving-result")).toBeHidden();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save video" })).toBeVisible();
  await page.locator("#export-kind").getByRole("radio", { name: "Picture" }).click();
  await expect(page.getByRole("button", { name: "Save image" })).toBeVisible();
  await expect(page.locator("#export-scale")).toBeVisible();
});

test("where the browser can't make videos, there is no choice", async ({ page }) => {
  await page.evaluate(() => (VideoEncoder.isConfigSupported = async (config) => ({ supported: false, config })));
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save image" })).toBeVisible();
  await expect(page.locator("#export-kind")).toBeHidden();
});

test("a video that nothing goes on with ends with words after a while, and Cancel works until then", async ({ page }) => {
  test.setTimeout(150_000); // A clock of 95 seconds is moved step by step, which took 54 of 60 seconds on GitHub.
  await page.route(/video-worker/, (route) => route.fulfill({ contentType: "text/javascript", body: "addEventListener('message', () => { postMessage({ progress: 0.1 }); setTimeout(() => { while (true); }, 200); });" }));
  await page.clock.install();
  const save = async () => {
    await openVideo(page);
    await page.getByRole("button", { name: "Save video" }).click();
    await expect(page.locator("#saving-percent")).toHaveText("10%");
  };
  await save();
  await page.locator("#cancel-saving").click();
  await expect(page.locator("#saving")).toBeHidden();
  await save();
  await page.clock.runFor(60_000);
  await expect(page.locator("#saving")).toBeVisible();
  await page.clock.runFor(35_000);
  await expect(page.locator("#saving-result")).toContainText("Nothing was saved. This device couldn’t make the video.");
  await expect(page.locator("#saving")).toBeHidden();
});
