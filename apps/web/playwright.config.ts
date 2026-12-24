import { defineConfig, webkit } from "@playwright/test";
import { useOwnProfiles } from "./e2e/own-profile.ts";

const port = 4183;
/** "firefox" or "webkit" instead of Chromium. GitHub's workflow "Other browsers" sets it. */
const { QUILTO_BROWSER } = process.env as { QUILTO_BROWSER?: "firefox" | "webkit" };
if (QUILTO_BROWSER === "webkit") useOwnProfiles(webkit);

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  // Still one at a time, but lets --shard split a file.
  fullyParallel: true,
  timeout: 20_000,
  reporter: "list", // In CI too, so that its log says how long each test takes.
  forbidOnly: Boolean(process.env.CI),
  use: {
    actionTimeout: 5_000,
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1200, height: 800 },
    ...(QUILTO_BROWSER ? { browserName: QUILTO_BROWSER, screenshot: "only-on-failure", ...(QUILTO_BROWSER === "firefox" && { launchOptions: { firefoxUserPrefs: { "webgl.force-enabled": true, "webgl.enable-webgl2": true } } }) } : { launchOptions: { args: ["--enable-unsafe-swiftshader"] } }),
  },
  // The built app, so the worker is tested the way it ships.
  webServer: {
    command: `vite build --logLevel warn && vite preview --port ${port} --strictPort`,
    port,
    reuseExistingServer: false,
  },
});
