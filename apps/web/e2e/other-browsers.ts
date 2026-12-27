import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "@playwright/test";
import type { BrowserContext, BrowserType, Page, Route } from "@playwright/test";

/** Makes the tests for Chromium work in Firefox and WebKit. Those that need what only Chromium has are skipped. */
export function fitTestsTo(browserType: BrowserType): void {
  const launch = browserType.launch.bind(browserType);
  browserType.launch = async (options) => {
    if (browserType.name() === "firefox") options = { ...options, firefoxUserPrefs: { "webgl.force-enabled": true, "webgl.out-of-process": false, "gfx.webrender.software": true, "widget.dmabuf.force-enabled": false } };
    const browser = await launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (ofTest) => {
      // Playwright's own contexts are private windows, in which WebKit can't store files.
      const context = browserType.name() === "webkit"
        ? await browserType.launchPersistentContext(await mkdtemp(join(tmpdir(), "quilto-test-")), { ...options, ...ofTest })
        : await newContext(ofTest?.isMobile ? { ...ofTest, isMobile: false } : ofTest); // Firefox has no phone mode, only touch.
      if (browserType.name() === "webkit") {
        if (typeof ofTest?.storageState === "object") await context.setStorageState(ofTest.storageState); // It isn't an option of those.
        context.on("page", pressAsOnMac);
        context.on("page", withoutCanceledRequests);
        await context.route(/\.woff2/, withoutCache);
        await emptyPrivateFolder(context, ofTest?.baseURL);
        // Playwright adds the options of the test only while it opens the browser, and doesn't tell them anywhere else.
        if ((context as BrowserContext & { _options?: { hasTouch?: boolean } })._options?.hasTouch) await context.addInitScript(() => Object.defineProperty(navigator, "maxTouchPoints", { value: 5 })); // As on an iPhone. Here it says 0.
      }
      // The tests read the choices as a file, but in WebKit they are bytes.
      await context.addInitScript(() => Object.assign(Uint8Array.prototype, { text: async function (this: Uint8Array) { return new TextDecoder().decode(this); } }));
      context.on("page", (page: Page) => page.on("console", (line) => /^DIAG|small|decode|rror/.test(line.text()) && console.log(line.text().slice(0, 400))));
      await context.addInitScript(() => {
        const say = (...all: unknown[]) => console.log("DIAG " + Math.round(performance.now()) + " " + all.map((one) => (typeof one === "string" ? one : JSON.stringify(one))).join(" "));
        for (const kind of ["openchange", "ui-openchange"]) addEventListener(kind, (event) => { const e = event as CustomEvent; say(kind, (e.target as Element).id, { value: e.detail?.value, reason: e.detail?.reason, by: e.detail?.event?.type, active: document.activeElement?.id }); }, true);
        for (const kind of ["pointerdown"]) addEventListener(kind, (event) => say(kind, (event.target as Element).id || (event.target as Element).nodeName || "window"), true);
        const { postMessage } = Worker.prototype;
        const names = new WeakMap<Worker, true>();
        Worker.prototype.postMessage = function (this: Worker, message: { task?: string; request?: { task?: string } }, ...rest: never[]) {
          if (!names.has(this)) { names.set(this, true); this.addEventListener("message", ({ data }: MessageEvent) => { if (data?.state) say("STATE", data.state); }); }
          if (message?.task) say("task", message.task);
          postMessage.call(this, message, ...rest);
        };
        let before = "";
        setInterval(() => { const now = [...document.querySelectorAll<HTMLElement>("#stage > .message, #keeping")].filter((one) => one.offsetParent).map((one) => `${one.id}: ${one.innerText.replace(/\n/g, " / ")}`).join(" || "); if (now !== before) say("SHOWN", (before = now)); }, 100);
      });
      context.newCDPSession = async () => {
        test.skip(true, "Only Chromium can be told to do this");
        throw new Error("It goes on after a skip");
      };
      return context;
    };
    return browser;
  };
}

/** On a Mac, the private files of a page are the same ones in each new profile of Playwright's WebKit, so those of the last test are still there. */
async function emptyPrivateFolder(context: BrowserContext, baseURL = "http://localhost:4183"): Promise<void> {
  const page = await context.newPage();
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  await page.goto(baseURL);
  await page.evaluate(async () => {
    const folder = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    const names: string[] = [];
    for await (const name of folder.keys()) names.push(name);
    for (const name of names) await folder.removeEntry(name).catch(() => {}); // The last test can still have it open.
  });
  await page.close();
}

/** WebKit tells of requests that end because the page is left, as if they were errors of the page. */
function withoutCanceledRequests(page: Page): void {
  const on = page.on.bind(page) as (kind: string, listen: (what: never) => void) => Page;
  page.on = ((kind: string, listen: (what: unknown) => void) =>
    on(kind, kind !== "pageerror" ? listen : (error: Error) => void (error.message.endsWith("due to access control checks.") || listen(error)))) as Page["on"];
}

/** WebKit keeps fonts for the next tests too, and then doesn't ask for them again when a test holds them back. */
async function withoutCache(route: Route): Promise<void> {
  try {
    const response = await route.fetch({ maxRetries: 3 });
    await route.fulfill({ response, headers: { ...response.headers(), "cache-control": "no-store" } });
  } catch {} // The test ended meanwhile. In one that goes on, the font is missing.
}

/**
 * On a Mac, Tab alone passes the buttons by, unless the person has set it otherwise. Option and Tab together don't. In a field,
 * Command does what Ctrl does elsewhere, and Home doesn't move the caret.
 */
function pressAsOnMac(page: Page): void {
  const { keyboard } = page;
  const onMac = async (key: string) => {
    if (/^(Shift\+)?Tab$/.test(key)) return `Alt+${key}`;
    if (!["Home", "End", "Control+a"].includes(key)) return key;
    const isInField = await page.evaluate(() => document.activeElement?.matches("input:not([type]), input[type=text], textarea") ?? false);
    return !isInField ? key : key === "Control+a" ? "Meta+a" : key === "Home" ? "Meta+ArrowLeft" : "Meta+ArrowRight";
  };
  const press = keyboard.press.bind(keyboard);
  keyboard.press = async (key, options) => press(await onMac(key), options);
}
