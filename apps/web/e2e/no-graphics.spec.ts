import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";
import { changeRequests } from "./keeping-requests.ts";
import { resizeWindow } from "./window-size.ts";

test("without WebGL2 the page says what is missing, and the last collage is there once it is back", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "one.jpg", width: 300, height: 200, color: "teal" }]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");

  await page.addInitScript(() => {
    if (sessionStorage.getItem("has WebGL2")) return;
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === "webgl2" ? null : getContext.call(this, kind as "2d", ...(rest as []));
    } as typeof getContext;
  });
  await page.clock.install();
  await page.reload();
  const message = page.getByRole("alert").filter({ hasText: "Quilto can’t draw here" });
  await expect(message).toBeVisible();
  await page.clock.runFor(25_000); // Loading has ended, so nothing says that it takes long.
  await expect(page.getByText("Loading takes longer than usual.")).toBeHidden();
  await expect(page.locator("#opening")).toBeHidden();
  await expect(message).toContainText("hardware acceleration");
  await expect(message).toContainText("still kept");
  await expect(message).not.toContainText("computer"); // That is for the desktop app.
  await expect(page.getByRole("button")).toHaveText(["Try again"]);

  await page.getByRole("button", { name: "Try again" }).click();
  await expect(message).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem("has WebGL2", "yes"));
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expect(message).toBeHidden();
});

test("graphics that stop during work and don't come back are told, and a new try brings the collage back", async ({ page }) => {
  test.slow();
  await triedAlready(page);
  await page.goto("/");
  const stopGraphics = () => page.evaluate(() => {
    const lost = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    Object.assign(window, { bringGraphicsBack: () => lost.restoreContext() });
    lost.loseContext();
  });
  const bringGraphicsBack = () => page.evaluate(() => (window as unknown as { bringGraphicsBack(): void }).bringGraphicsBack());
  const message = page.getByRole("alert").filter({ hasText: "Your collage can’t be drawn now" });

  // On the start screen it stands alone, and there is no collage to speak of.
  await stopGraphics();
  const onStart = page.getByRole("alert").filter({ hasText: "Quilto can’t draw now" });
  await expect(onStart).toBeVisible();
  await expect(onStart).not.toContainText("collage");
  await expect(page.locator("#empty")).toBeHidden();
  await expect(onStart.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "one.jpg", width: 300, height: 200, color: "teal" }]));
  await expect(message).toBeVisible();
  await bringGraphicsBack();
  await expect(message).toBeHidden();
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");

  // Nothing is said about a short loss either.
  await stopGraphics();
  await page.waitForTimeout(500);
  await bringGraphicsBack();
  await page.waitForTimeout(4000);
  await expect(message).toBeHidden();

  await stopGraphics();
  await expect(message).toBeVisible();
  await expect(message).toContainText("Your collage is kept");
  await bringGraphicsBack();
  await expect(message).toBeHidden();

  await resizeWindow(page, { width: 320, height: 568 });
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter"); // The buttons of a photo don't cover it either.
  await expect(page.locator("#photo-toolbar")).toBeVisible();
  await stopGraphics();
  await expect(message.getByRole("button", { name: "Try again" })).toBeInViewport({ ratio: 1 });
  await message.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expect(page.locator("#collage")).toBeVisible();
  await expect(message).toBeHidden();
  await expect.poll(() => colorInMiddle(page)).toEqual([0, 128, 128]);
});

test("someone who stayed because not everything is kept yet can still try again later", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#empty")).toBeVisible();
  await changeRequests(page, () => {}); // Nothing is kept.
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "one.jpg", width: 300, height: 200, color: "teal" }]));
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await page.evaluate(() => document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext());
  const message = page.getByRole("alert").filter({ hasText: "Your collage can’t be drawn now" });
  await expect(message).toContainText("Not everything about your collage is kept yet");
  for (const stays of [true, true, false]) {
    const asked = page.waitForEvent("dialog");
    void message.getByRole("button", { name: "Try again" }).click().catch(() => {}); // It waits for the answer.
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await (stays ? dialog.dismiss() : dialog.accept());
    if (stays) await expect(message).toBeVisible();
  }
  await expect(page.locator("#empty")).toBeVisible();
  await expect(message).toBeHidden();
});

test("photos come back with the background, texts and sharper copies when the graphics stop, also in the middle of an import and a drag, and undo goes on", async ({ page }) => {
  test.slow();
  await page.goto("/?stats");
  const colors = ["#d02020", "#2050d0", "#20a040", "#d0a020"];
  const photos = (from: number, count: number) => generatePhotos(page, Array.from({ length: count }, (_, i) => ({ name: `${from + i}.jpg`, width: 900, height: 700, color: colors[i % 4]! })));
  await page.locator("#choose-photos").setInputFiles(await photos(0, 4));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.evaluate(() => {
    const lost = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    Object.assign(window, {
      async restartGraphics() {
        lost.loseContext();
        await new Promise((resolve) => setTimeout(resolve, 100));
        lost.restoreContext();
      },
    });
  });
  const restartGraphics = () => page.evaluate(() => (window as unknown as { restartGraphics(): Promise<void> }).restartGraphics());
  const picture = () => page.locator("#collage").screenshot().then((taken) => taken.toString("base64"));
  const sharp = () => page.evaluate(() => window.rendererStats().sharperCopyCount);
  await expect.poll(sharp).toBe(4);
  const before = await picture();
  await restartGraphics();
  await expect.poll(sharp).toBe(4);
  await expect.poll(async () => (await picture()) === before).toBe(true);

  // During a drag of one photo onto another.
  const box = (await page.locator("#collage").boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.35);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.65, { steps: 5 });
  await restartGraphics();
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "Undo" }).first()).toBeEnabled();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Escape"); // The photo is still picked.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur()); // The focus has a ring.
  await page.mouse.move(5, 5);
  await expect.poll(async () => (await picture()) === before, { timeout: 15_000 }).toBe(true);

  // During an import.
  await page.locator("#choose-photos").setInputFiles(await photos(4, 30));
  await restartGraphics();
  await expect(page.locator("#photo-count")).toHaveText("34 photos");
  await expect.poll(() => page.evaluate(() => window.rendererStats().thumbnailCount), { timeout: 30_000 }).toBe(34);
  await expect(page.locator("#import-progress")).toBeHidden();
  await page.keyboard.press("Control+z");
  await expect(page.locator("#photo-count")).toHaveText("4 photos");
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect.poll(async () => (await picture()) === before, { timeout: 15_000 }).toBe(true);
});

test("when the browser's graphics process stops, no canvas shows the browser's sad face", { tag: "@alone" }, async ({ playwright, browserName, baseURL }) => {
  test.skip(browserName !== "chromium", "The sad face is Chromium's.");
  test.slow();
  // Its own browser, because one whose graphics stopped a few times gives pages none any more.
  const browser = await playwright.chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 780 } });
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#d02020", "#2050d0"].map((color, i) => ({ name: `${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 20_000 });
  await page.evaluate(() => {
    const seen = { lost: 0, longestShowing: 0 };
    const lostSince = new Map<HTMLCanvasElement, number>();
    Object.assign(window, { seen });
    setInterval(() => {
      for (const canvas of document.querySelectorAll<HTMLCanvasElement>("#preset-strip canvas, #collage")) {
        const context = canvas.id === "collage" ? canvas.getContext("webgl2")! : canvas.getContext("2d")!;
        if (!context.isContextLost()) {
          lostSince.delete(canvas);
          continue;
        }
        seen.lost++;
        if (!lostSince.has(canvas)) lostSince.set(canvas, performance.now());
        if (getComputedStyle(canvas).objectPosition === "50% 50%") seen.longestShowing = Math.max(seen.longestShowing, performance.now() - lostSince.get(canvas)!);
      }
    }, 5);
  });
  const session = await browser.newBrowserCDPSession();
  await session.send("Browser.crashGpuProcess" as "Browser.close"); // Not in its list of types.
  const seen = () => page.evaluate(() => (window as unknown as { seen: { lost: number; longestShowing: number } }).seen);
  await expect.poll(async () => (await seen()).lost).toBeGreaterThan(20);
  await expect(page.locator("canvas[data-is-lost]")).toHaveCount(0, { timeout: 15_000 });
  expect((await seen()).longestShowing).toBeLessThan(100); // The canvas says it a moment before the event does.
  await expect.poll(() => colorInMiddle(page), { timeout: 15_000 }).not.toEqual([32, 32, 32]);
  await browser.close();
});

test("a large photo and the own colors of one photo are there again after the graphics stopped", async ({ page }) => {
  await page.goto("/?stats");
  const colors = ["#d02020", "#2050d0", "#20a040", "#d0a020", "#8020c0", "#20b0b0"];
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: 640, height: 480, color }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.locator("#collage").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Make large" }).click();
  await page.locator("#photo-toolbar [data-photo=colors]").click();
  await page.locator("#filter-groups").getByRole("radio", { name: "Black and white" }).click({ timeout: 20_000 });
  await page.locator("#photo-looks").getByRole("radio", { name: "Black and white", exact: true }).click();
  await page.locator("#collage").focus();
  await page.keyboard.press("Escape");
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  const picture = () => page.locator("#collage").screenshot().then((taken) => taken.toString("base64"));
  const sharp = () => page.evaluate(() => window.rendererStats().sharperCopyCount);
  await expect.poll(sharp).toBe(4); // The small tiles need none.
  await expect(page.locator("#photo-note")).toBeHidden({ timeout: 15_000 }); // It lies over the collage.
  const before = await picture();
  await page.evaluate(async () => {
    const lost = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    lost.loseContext();
    await new Promise((resolve) => setTimeout(resolve, 100));
    lost.restoreContext();
  });
  await expect.poll(sharp).toBe(4);
  await expect.poll(async () => (await picture()) === before).toBe(true);
});

test("when the graphics memory is full, the page says how many photos stay grey, and they come once others are gone", async ({ page }) => {
  test.slow();
  // Room for 256 thumbnails.
  await page.addInitScript(() => {
    const { texStorage3D, getError } = WebGL2RenderingContext.prototype;
    let used = 0, isOut = false;
    WebGL2RenderingContext.prototype.texStorage3D = function (...options) {
      if (used > 0) return void (isOut = true);
      used = 1;
      texStorage3D.apply(this, options);
    };
    WebGL2RenderingContext.prototype.getError = function () {
      if (!isOut) return getError.call(this);
      isOut = false;
      return this.OUT_OF_MEMORY;
    };
  });
  await page.goto("/?stats");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 260 }, (_, i) => ({ name: `${i}.jpg`, width: 30, height: 20, color: "teal" }))));
  const message = page.locator("#without-room");
  await expect(message).toContainText("so 4 photos show as grey tiles. They stay in the collage and in what you export.", { timeout: 60_000 });
  await expect(page.locator("#photo-count")).toHaveText("260 photos");
  await expect(page.locator("#export")).toBeEnabled();

  const collage = (await page.locator("#collage").boundingBox())!;
  for (const left of [259, 258, 257, 256, 255]) {
    await page.mouse.click(collage.x + collage.width / 2, collage.y + collage.height * 0.35);
    await expect(page.locator("#photo-toolbar")).toBeVisible();
    await page.keyboard.press("Delete");
    await expect(page.locator("#photo-count")).toHaveText(`${left} photos`);
  }
  await page.keyboard.press("Escape");
  await expect(message).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.rendererStats().thumbnailCount), { timeout: 15_000 }).toBe(256); // One is kept for undo.
});

test("graphics that stop while a collage is left or another one opens bring back only the photos of the open one", async ({ page }) => {
  test.slow();
  // Stops them before the kept collage is there, and brings them back while it opens.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("stops-while-opening")) return;
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...options: unknown[]) {
      const context = Reflect.apply(getContext, this, options);
      if (this.id !== "collage" || document.body.dataset.stoppedAt) return context;
      const lost = (context as WebGL2RenderingContext).getExtension("WEBGL_lose_context")!;
      document.body.dataset.stoppedAt = document.querySelector("#photo-count")!.textContent || "before any photo";
      this.addEventListener("webglcontextlost", () => setTimeout(() => lost.restoreContext(), 100), { once: true }); // Before the event it isn't allowed.
      setTimeout(() => lost.loseContext());
      return context;
    } as typeof getContext;
  });
  const addOne = async (color: string) => {
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: `${color}.jpg`, width: 300, height: 200, color }]));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  };
  const restartGraphics = () => page.evaluate(async () => {
    const lost = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    lost.loseContext();
    await new Promise((resolve) => setTimeout(resolve, 100));
    lost.restoreContext();
  });
  const [teal, maroon] = [[0, 128, 128], [128, 0, 0]];
  await page.goto("/");
  await addOne("teal");
  await page.locator("#new-collage").click();
  await expect(page.locator("#kept-collages li:not(.coming)")).toHaveCount(1);
  await addOne("maroon");
  await restartGraphics();
  await expect.poll(() => colorInMiddle(page)).toEqual(maroon);

  await page.evaluate(() => {
    document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
    sessionStorage.setItem("stops-while-opening", "yes");
  });
  await page.locator("#new-collage").click();
  await page.locator("#kept-collages li", { hasText: "1 photo" }).last().getByRole("button").first().click(); // The first collage.
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expect(page.locator("body")).toHaveAttribute("data-stopped-at", "before any photo");
  await expect.poll(() => colorInMiddle(page)).toEqual(teal);
  await restartGraphics();
  await expect.poll(() => colorInMiddle(page)).toEqual(teal);
});

test("the list of all photos is there again after the graphics stopped, and the message covers it until then", async ({ page }) => {
  test.slow();
  await triedAlready(page);
  await page.goto("/");
  const colors = ["#d02020", "#2050d0", "#20a040", "#d0a020"];
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, Array.from({ length: 40 }, (_, i) => ({ name: `${i}.jpg`, width: 640, height: 480, color: colors[i % 4]! }))));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await page.locator("#show-all-photos").click();
  await page.locator("#photo-list").evaluate((list) => {
    list.scrollTo(0, 200);
    (document.activeElement as HTMLElement).blur();
  });
  const picture = () => page.locator("#stage").screenshot().then((taken) => taken.toString("base64"));
  let before = "";
  await expect.poll(async () => before === (before = await picture()), { intervals: [1000] }).toBe(true);
  await page.evaluate(() => {
    const lost = document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
    Object.assign(window, { bringGraphicsBack: () => lost.restoreContext() });
    lost.loseContext();
  });
  const message = page.getByRole("alert").filter({ hasText: "Your collage can’t be drawn now" });
  await expect(message).toBeVisible();
  await message.getByRole("button", { name: "Try again" }).hover(); // Nothing lies over it.
  await expect(message.getByRole("button", { name: "Try again" })).toHaveCSS("background-color", "rgb(255, 156, 125)");
  expect(await message.evaluate((element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return [[left + 30, top + 30], [right - 30, top + 30], [left + 30, bottom - 30]].every(([x, y]) => element.contains(document.elementFromPoint(x!, y!)));
  })).toBe(true);
  await page.evaluate(() => (window as unknown as { bringGraphicsBack(): void }).bringGraphicsBack());
  await expect(message).toBeHidden();
  await expect.poll(async () => (await picture()) === before, { timeout: 15_000 }).toBe(true);
  await page.locator("#all-photos-done").click();
  await expect.poll(() => colorInMiddle(page)).not.toEqual([32, 32, 32]);
});

test("with one of two graphics chips failing the other one draws, and refused graphics are asked for again until they work", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, settings?: WebGLContextAttributes) {
      const refused = sessionStorage.getItem("refused");
      if (kind !== "webgl2" || !refused || (refused === "strong" && settings?.powerPreference !== "high-performance")) return getContext.call(this, kind as "2d", settings as never);
      this.dispatchEvent(new WebGLContextEvent("webglcontextcreationerror", { statusMessage: "The graphics process crashed too often." }));
      return null;
    } as typeof getContext;
  });
  await page.goto("/");
  await page.evaluate(() => sessionStorage.setItem("refused", "strong"));
  await page.reload();
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "one.jpg", width: 300, height: 200, color: "teal" }]));
  await expect.poll(() => colorInMiddle(page)).toEqual([0, 128, 128]);
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");

  await page.evaluate(() => sessionStorage.setItem("refused", "all"));
  await page.reload();
  const message = page.getByRole("alert").filter({ hasText: "Quilto can’t draw here" });
  await expect(message).toContainText("The reason given: The graphics process crashed too often.");
  await page.evaluate(() => sessionStorage.removeItem("refused"));
  await expect(message).toBeHidden({ timeout: 25_000 });
  await expect.poll(() => colorInMiddle(page)).toEqual([0, 128, 128]);
});

test("after the graphics failed they get nothing to do ahead of time, and the page can say what they did", async ({ page }) => {
  test.slow();
  await triedAlready(page);
  await page.addInitScript(() => {
    const { getContext } = HTMLCanvasElement.prototype, { linkProgram } = WebGL2RenderingContext.prototype;
    const seen = { programs: 0, power: "" };
    Object.assign(window, { seen });
    WebGL2RenderingContext.prototype.linkProgram = function (program) {
      if ((this.canvas as HTMLCanvasElement).id === "collage") seen.programs++;
      linkProgram.call(this, program);
    };
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, settings?: WebGLContextAttributes) {
      if (kind === "webgl2" && sessionStorage.getItem("refused")) return null;
      if (this.id === "collage" && settings?.powerPreference) seen.power ||= settings.powerPreference;
      return getContext.call(this, kind as "2d", settings as never);
    } as typeof getContext;
  });
  const seen = () => page.evaluate(() => (window as unknown as { seen: { programs: number; power: string } }).seen);
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "one.jpg", width: 300, height: 200, color: "teal" }]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  await expect.poll(async () => (await seen()).programs, { timeout: 30_000 }).toBeGreaterThan(8);
  expect((await seen()).power).toBe("high-performance");

  await page.evaluate(() => document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext());
  await page.getByRole("alert").filter({ hasText: "Your collage can’t be drawn now" }).getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => colorInMiddle(page)).toEqual([0, 128, 128]);
  await page.waitForTimeout(8000); // Long enough to have begun with what may come.
  const careful = await seen();
  expect(careful.power).toBe("low-power");
  expect(careful.programs).toBeLessThan(5);

  await page.evaluate(() => sessionStorage.setItem("refused", "yes"));
  await page.reload();
  await expect(page.locator("#graphics-reason")).toHaveText(/^They failed \d+ s after the start, .*1 photos, background solid\.$/);
});

test("a kept collage whose graphics don't come back opens again on its own, but not over and over", async ({ page }) => {
  test.slow();
  await page.goto("/");
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, [{ name: "one.jpg", width: 300, height: 200, color: "teal" }]));
  await expect(page.locator("#keeping")).toHaveText("Kept on this device");
  const stop = () => page.evaluate(() => document.querySelector<HTMLCanvasElement>("#collage")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext());
  const message = page.getByRole("alert").filter({ hasText: "Your collage can’t be drawn now" });

  const opened = page.waitForEvent("load");
  await stop();
  await opened;
  await expect(page.locator("#photo-count")).toHaveText("1 photo");
  await expect.poll(() => colorInMiddle(page)).toEqual([0, 128, 128]);
  await expect(message).toBeHidden();

  await stop();
  await expect(message).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(message).toBeVisible();
});

/** So that the page tells it at once, and doesn't open again on its own first. */
const triedAlready = (page: Page) => page.addInitScript(() => sessionStorage.setItem("graphics-tried", String(Date.now())));

/** Rounded, because JPEG changes colors a little. */
const colorInMiddle = (page: Page) => page.locator("#collage").screenshot().then((picture) => page.evaluate(async (base64) => {
  const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
  const context = new OffscreenCanvas(1, 1).getContext("2d")!;
  context.drawImage(bitmap, bitmap.width / 2, bitmap.height / 2, 1, 1, 0, 0, 1, 1);
  return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((value) => Math.round(value / 16) * 16);
}, picture.toString("base64")));
