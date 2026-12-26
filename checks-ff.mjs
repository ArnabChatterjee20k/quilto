import { firefox as chromium } from "playwright";
import { createServer } from "vite";
const root = `${process.cwd()}/packages/renderer/test/browser`;
const server = await createServer({ root, configFile: false, logLevel: "error", cacheDir: "/tmp/vite-look", server: { host: "127.0.0.1", port: 0, fs: { allow: [process.cwd()] } } });
await server.listen(); const b = await chromium.launch();
try { const p = await b.newPage(); p.setDefaultTimeout(0); await p.goto(server.resolvedUrls.local[0]);
  for (const line of await p.evaluate(async (want) => { const { backgroundChecks } = await import("/backgrounds.ts"); const out = []; for (const [n, f] of Object.entries(backgroundChecks)) if (new RegExp(want).test(n)) { const t = performance.now(); try { await f(); out.push("ok   " + n + " " + Math.round(performance.now() - t)); } catch (e) { out.push("FAIL " + n + " " + e.stack.slice(0, 400)); } } return out; }, process.argv[2])) console.log(line);
} finally { await b.close(); await server.close(); }
