import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "@playwright/test";
import type { BrowserContext, BrowserType, Page } from "@playwright/test";

/** Makes the tests for Chromium work in Firefox and WebKit. Those that need what only Chromium has are skipped. */
export function fitTestsTo(browserType: BrowserType): void {
  const launch = browserType.launch.bind(browserType);
  browserType.launch = async (options) => {
    const browser = await launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (ofTest) => {
      // Playwright's own contexts are private windows, in which WebKit can't store files.
      const context = browserType.name() === "webkit"
        ? await browserType.launchPersistentContext(await mkdtemp(join(tmpdir(), "quilto-test-")), { ...options, ...ofTest })
        : await newContext(ofTest?.isMobile ? { ...ofTest, isMobile: false } : ofTest); // Firefox has no phone mode, only touch.
      if (browserType.name() === "webkit") {
        context.on("page", reachButtonsWithTab);
        await emptyPrivateFolder(context, ofTest?.baseURL);
        if (ofTest?.hasTouch) await context.addInitScript(() => Object.defineProperty(navigator, "maxTouchPoints", { value: 5 })); // As on an iPhone. Here it says 0.
      }
      // The tests read the choices as a file, but in WebKit they are bytes.
      await context.addInitScript(() => Object.assign(Uint8Array.prototype, { text: async function (this: Uint8Array) { return new TextDecoder().decode(this); } }));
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

/** On a Mac, Tab alone passes the buttons by, unless the person has set it otherwise. Option and Tab together don't. */
function reachButtonsWithTab({ keyboard }: Page): void {
  const press = keyboard.press.bind(keyboard);
  keyboard.press = (key, options) => press(key.replace(/^(Shift\+)?Tab$/, "Alt+$&"), options);
}
