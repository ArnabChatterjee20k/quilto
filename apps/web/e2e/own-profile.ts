import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserType } from "@playwright/test";

/** Gives every test a new profile on the disk. Playwright's own ones are private windows, in which WebKit stores no files. */
export function useOwnProfiles(browserType: BrowserType): void {
  const launch = browserType.launch.bind(browserType);
  browserType.launch = async (options) => {
    const browser = await launch(options);
    browser.newContext = async (ofTest) => browserType.launchPersistentContext(await mkdtemp(join(tmpdir(), "quilto-test-")), { ...options, ...ofTest });
    return browser;
  };
}
