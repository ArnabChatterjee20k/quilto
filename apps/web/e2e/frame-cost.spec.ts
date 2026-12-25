import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const inFrame = () => {
      if (window !== top) return;
      const Old = Worker;
      window.Worker = class {
        constructor(url: string | URL, options?: WorkerOptions) {
          if (!String(url).includes("keeping")) return new Old(url, options) as never;
          const target = new EventTarget() as any;
          const frame = document.createElement("iframe");
          frame.hidden = true;
          frame.srcdoc = "<!doctype html><title>keeping</title>";
          const waiting: unknown[] = [];
          let isReady = false;
          const give = (data: unknown) => frame.contentWindow!.dispatchEvent(new (frame.contentWindow as any).MessageEvent("message", { data }));
          target.postMessage = (data: unknown) => { const copy = structuredClone(data); isReady ? setTimeout(() => give(copy)) : waiting.push(copy); };
          target.terminate = () => frame.remove();
          target.addEventListener("message", (event: MessageEvent) => target.onmessage?.(event));
          target.addEventListener("error", (event: Event) => target.onerror?.(event));
          frame.addEventListener("load", () => {
            const inside = frame.contentWindow as any;
            inside.postMessage = (data: unknown, options?: StructuredSerializeOptions) => {
              const copy = structuredClone(data, options);
              setTimeout(() => target.dispatchEvent(new MessageEvent("message", { data: copy })));
            };
            const script = inside.document.createElement("script");
            script.type = "module";
            script.src = String(new URL(url, location.href));
            script.onload = () => { isReady = true; waiting.splice(0).forEach(give); };
            script.onerror = () => console.log("FRAME failed");
            inside.document.head.append(script);
          }, { once: true });
          document.documentElement.append(frame);
          return target;
        }
      } as never;
    };

for (let round = 0; round < 8; round++)
  test(`cost ${round}`, async ({ playwright, baseURL, browserName }) => {
    test.setTimeout(500_000);
    const where = round % 2 ? "frame" : "worker";
    const context = await playwright[browserName].launchPersistentContext(await mkdtemp(join(tmpdir(), "quilto-cost-")), { baseURL: baseURL! });
    const page = await context.newPage();
    if (where === "frame") await page.addInitScript(inFrame);
    await page.addInitScript(() => {
      if (window !== top) return;
      const gaps: number[] = [];
      Object.assign(window, { gaps });
      let last = performance.now();
      const next = (now: number) => { gaps.push(now - last); last = now; requestAnimationFrame(next); };
      requestAnimationFrame(next);
    });
    const report = async (what: string, began: number) => {
      const said = await page.evaluate(() => {
        const gaps = (window as any).gaps.splice(0).sort((a: number, b: number) => b - a) as number[];
        const sum = (from: number) => Math.round(gaps.filter((gap) => gap > from).reduce((a, b) => a + b, 0));
        return `${gaps.length} frames, longest ${gaps.slice(0, 4).map(Math.round).join(", ")} ms, over 50 ms: ${gaps.filter((gap) => gap > 50).length} with ${sum(50)} ms together`;
      });
      console.log(`COST ${where} ${what}: ${((Date.now() - began) / 1000).toFixed(1)} s, ${said}`);
    };
    await page.goto("/");
    const files = await generatePhotos(page, Array.from({ length: 300 }, (_, i) => ({ name: `${i}.jpg`, width: 1600, height: 1200, color: ["#c03030", "#30a050", "#3060d0"][i % 3]!, topColor: `#${(0x100000 + i * 4099).toString(16)}` })));
    await page.waitForTimeout(1000);
    await page.evaluate(() => void (window as any).gaps.splice(0));
    let began = Date.now();
    await page.locator("#choose-photos").setInputFiles(files);
    await expect(page.locator("#photo-count")).toHaveText("300 photos", { timeout: 60_000 });
    await expect(page.locator("#keeping")).toHaveText("Kept on this device", { timeout: 200_000 });
    await report("adding 300", began);
    began = Date.now();
    await page.reload();
    await expect(page.locator("#photo-count")).toHaveText("300 photos", { timeout: 60_000 });
    await page.waitForTimeout(5000);
    await report("opening them again, with 5 s", began);
    began = Date.now();
    for (const next of ["Mosaic", "Grid", "Rows", "Mosaic", "Grid", "Rows"]) {
      await page.getByRole("radio", { name: next, exact: true }).click();
      await page.waitForTimeout(700);
    }
    await report("6 clicks", began);
    await context.close();
  });
