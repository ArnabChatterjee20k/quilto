import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname } from "node:path";
import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".woff2": "font/woff2" };
test("versions in turns", async ({ browser }) => {
  test.setTimeout(1_500_000);
  const names = readdirSync("/tmp/dists").sort();
  const servers = await Promise.all(names.map(async (name) => {
    const server = createServer(async ({ url }, response) => {
      const path = new URL(url!, "http://localhost").pathname;
      const file = await readFile(`/tmp/dists/${name}${path === "/" ? "/index.html" : path}`).catch(() => undefined);
      response.writeHead(file ? 200 : 404, { "content-type": types[path === "/" ? ".html" : extname(path)] ?? "application/octet-stream" }).end(file);
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    return server;
  }));
  for (let round = 0; round < 4; round++) for (const [i, name] of names.entries()) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(() => {
      const seen: { at: number; what: string }[] = [];
      Object.assign(window, { seen });
      let last = performance.now();
      setInterval(() => { const now = performance.now(); if (now - last > 400) seen.push({ at: Math.round(last), what: `still ${Math.round(now - last)}` }); last = now; }, 20);
      const time = (owner: object, name: string) => {
        const before = (owner as Record<string, (...all: unknown[]) => unknown>)[name]!;
        (owner as Record<string, unknown>)[name] = function (this: unknown, ...all: unknown[]) {
          const start = performance.now();
          try { return before.apply(this, all); } finally { const took = performance.now() - start; if (took > 150) seen.push({ at: Math.round(start), what: `${name} ${Math.round(took)}` }); }
        };
      };
      time(HTMLCanvasElement.prototype, "getContext");
      for (const name of ["getProgramParameter", "getParameter", "getExtension", "readPixels", "getError", "clientWaitSync", "getUniformLocation", "checkFramebufferStatus"]) time(WebGL2RenderingContext.prototype, name);
      let count = "";
      const look = () => { const now = document.querySelector("#photo-count")?.textContent ?? ""; if (now !== count) seen.push({ at: Math.round(performance.now()), what: `count ${now}` }); count = now; };
      new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
    });
    const page = await context.newPage();
    await page.goto(`http://localhost:${(servers[i]!.address() as AddressInfo).port}/`);
    await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, ["#c03030", "#30a050"].map((color, i) => ({ name: `${i}.jpg`, width: 600, height: 400, color }))));
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 60_000 });
    await page.waitForTimeout(3000);
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText("2 photos", { timeout: 100_000 });
    await page.waitForTimeout(5000);
    console.log("PROBE", round, name, await page.evaluate(() => {
      const extension = document.createElement("canvas").getContext("webgl2")!.getExtension("KHR_parallel_shader_compile");
      return `${extension ? "parallel" : "no parallel"} ${(window as unknown as { seen: { at: number; what: string }[] }).seen.map(({ at, what }) => `${at} ${what}`).join(" | ")}`;
    }));
    await context.close();
  }
  for (const server of servers) server.close();
});
