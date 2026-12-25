import base from "./playwright.config.ts";
export default { ...base, timeout: 60_000, retries: 0, use: { ...base.use, actionTimeout: 20_000, baseURL: "http://localhost:4386" }, webServer: { command: `npx vite preview --outDir ${process.env.OUT} --port 4386 --strictPort`, port: 4386, reuseExistingServer: false } };
