import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

for (const round of [0, 1])
  test(`what takes the time ${round}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      const w = window as any;
      w.spent = {};
      for (const kind of ["CanvasRenderingContext2D", "OffscreenCanvasRenderingContext2D", "WebGL2RenderingContext", "OffscreenCanvas", "HTMLCanvasElement"]) {
        const prototype = w[kind].prototype;
        for (const name of Object.getOwnPropertyNames(prototype)) {
          const { value } = Object.getOwnPropertyDescriptor(prototype, name)!;
          if (typeof value !== "function" || name === "constructor") continue;
          prototype[name] = function (...args: unknown[]) {
            const started = performance.now();
            try {
              return value.apply(this, args);
            } finally {
              const took = performance.now() - started;
              const from = this.canvas?.isConnected ? " (page)" : "";
              const all = (w.spent[`${kind}.${name}${name === "getContext" ? ` ${args[0]}` : ""}${from}`] ??= { count: 0, total: 0, most: 0 });
              all.count++; all.total += took; all.most = Math.max(all.most, took);
            }
          };
        }
      }
      let last = performance.now();
      w.gaps = [];
      setInterval(() => { const now = performance.now(); if (now - last > 100) w.gaps.push(Math.round(now - last)); last = now; }, 5);
    });
    await page.goto("/");
    const colors = ["#c03030", "#30a050", "#3060d0", "#e0b030", "#8030c0", "#30b0b0"];
    const files = await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: i % 2 ? 900 : 1600, height: 1200, color, topColor: "#f0e8d8", noisy: true })));
    const report = async (what: string) => console.log(`${what}\n${await page.evaluate(() => {
      const w = window as any;
      const lines = Object.entries(w.spent).sort(([, a]: any, [, b]: any) => b.total - a.total).slice(0, 12).map(([name, { count, total, most }]: any) => `  ${Math.round(total)} ms, ${count} times, most ${Math.round(most)}: ${name}`);
      const gaps = w.gaps.splice(0);
      w.spent = {};
      return [`  page stood still: ${gaps.join(" ")} (sum ${gaps.reduce((sum: number, gap: number) => sum + gap, 0)})`, ...lines].join("\n");
    })}`);
    const drawn = async () => {
      const started = Date.now();
      await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 60_000 });
      return Date.now() - started;
    };
    await report("start");
    await page.locator("#choose-photos").setInputFiles(files);
    await expect(page.locator("#export")).toBeEnabled();
    const [previews] = [await drawn()];
    await report(`import, previews after ${previews} ms`);
    await page.locator("#shuffle").click();
    const started = Date.now();
    await page.locator("summary", { hasText: "Layout" }).click({ timeout: 30_000 });
    const click = Date.now() - started;
    const again = await drawn();
    await report(`shuffle, then a click took ${click} ms, previews after ${again} ms more`);
  });
