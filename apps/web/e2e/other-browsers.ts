import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "@playwright/test";
import type { BrowserType } from "@playwright/test";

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
