import { defineConfig } from "@playwright/test";

const port = 4183;

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1200, height: 800 },
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  // The built app, so the worker is tested the way it ships.
  webServer: {
    command: `npx vite build --logLevel warn && npx vite preview --port ${port} --strictPort`,
    port,
    reuseExistingServer: false,
  },
});
