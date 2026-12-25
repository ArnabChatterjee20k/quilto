import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

// What holds up the page while the previews are drawn: is it what was asked of the graphics after the fence?
for (const round of [1, 2, 3]) for (const way of ["as it is", "new", "no previews"])
  test(`${way}, ${round}`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.addInitScript((way) => {
      const w = window as any;
      Object.assign(w, { reads: [], gaps: [], slow: [], way });
      const isQuiet = false;
      const gl = WebGL2RenderingContext.prototype as any;
      const { getBufferSubData, clientWaitSync, fenceSync, flush } = gl;
      const counts = { draws: 0, uploads: 0 };
      const atFence = new WeakMap<object, { draws: number; uploads: number; own?: object }>();
      let lastFence: { draws: number; uploads: number } | undefined;
      for (const name of Object.getOwnPropertyNames(gl)) {
        const old = Object.getOwnPropertyDescriptor(gl, name)?.value;
        if (typeof old !== "function" || name === "constructor") continue;
        const kind = /^draw|^clear$|^blit/.test(name) ? "draws" : /^(tex|compressedTex|copyTex|buffer).*(Image|Data|Storage)|^generateMipmap/.test(name) ? "uploads" : undefined;
        gl[name] = function (...input: any[]) {
          if (kind) counts[kind]++;
          const started = performance.now();
          const answer = old.apply(this, input);
          const ms = performance.now() - started;
          if (ms > 30 && name !== "getBufferSubData") w.slow.push([started, `${name} ${Math.round(ms)}`]);
          return answer;
        };
      }
      if (way.endsWith("asks")) {
        const { getQueryParameter } = gl;
        gl.getQueryParameter = function (query: object, what: number) { return what === this.QUERY_RESULT_AVAILABLE ? false : getQueryParameter.call(this, query, what); };
      }
      // Everything else that could wait, and everything of the app that runs.
      const timed = <T extends (...input: any[]) => any>(name: string, old: T) => function (this: any, ...input: any[]) {
        const started = performance.now();
        try { return old.apply(this, input); } finally { const ms = performance.now() - started; if (ms > 30) w.slow.push([started, `${name} ${Math.round(ms)}`]); }
      };
      for (const type of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D, OffscreenCanvas, HTMLCanvasElement, ImageBitmap, Element, HTMLElement, Worker, MessagePort, Blob, CSSStyleDeclaration].filter(Boolean) as any[])
        for (const name of Object.getOwnPropertyNames(type.prototype)) {
          const { value, set, get, configurable, enumerable } = Object.getOwnPropertyDescriptor(type.prototype, name)!;
          if (!configurable || name === "constructor") continue;
          const label = `${type.name}.${name}`;
          if (typeof value === "function") type.prototype[name] = timed(label, value);
          else if (get) Object.defineProperty(type.prototype, name, { configurable, enumerable, get: timed(`${label} read`, get), ...(set && { set: timed(`${label} set`, set) }) });
        }
      for (const name of ["requestAnimationFrame", "setTimeout", "queueMicrotask", "createImageBitmap", "getComputedStyle"]) {
        const old = w[name];
        w[name] = name === "createImageBitmap" || name === "getComputedStyle" ? timed(name, old.bind(window)) : (callback: any, ...rest: any[]) => old.call(window, timed(`(${name})`, callback), ...rest);
      }
      const { addEventListener } = EventTarget.prototype, listeners = new WeakMap<object, any>();
      EventTarget.prototype.addEventListener = function (type: string, listener: any, ...rest: any[]) {
        if (typeof listener === "function" && !listeners.has(listener)) listeners.set(listener, timed(`(on ${type})`, listener));
        return addEventListener.call(this, type, listeners.get(listener) ?? listener, ...rest);
      };
      const { removeEventListener } = EventTarget.prototype;
      EventTarget.prototype.removeEventListener = function (type: string, listener: any, ...rest: any[]) { return removeEventListener.call(this, type, listeners.get(listener) ?? listener, ...rest); };
      for (const type of [Worker, MessagePort]) {
        const { set, get } = Object.getOwnPropertyDescriptor(type.prototype, "onmessage")!;
        Object.defineProperty(type.prototype, "onmessage", { configurable: true, get, set(f) { set!.call(this, f && timed(`(${type.name} message)`, f)); } });
      }
      gl.fenceSync = function (...input: any[]) {
        const sync = fenceSync.apply(this, input);
        atFence.set(sync, { ...counts });
        return sync;
      };
      gl.clientWaitSync = function (sync: object, ...rest: unknown[]) {
        const answer = clientWaitSync.call(this, sync, ...rest);
        if (answer === this.TIMEOUT_EXPIRED) return answer;
        const known = atFence.get(sync)!;
        lastFence = known;
        if (!isQuiet) return answer;
        if (known.draws !== counts.draws || known.uploads !== counts.uploads) {
          Object.assign(known, counts, { own: fenceSync.call(this, this.SYNC_GPU_COMMANDS_COMPLETE, 0) });
          flush.call(this);
          return this.TIMEOUT_EXPIRED;
        }
        return known.own ? clientWaitSync.call(this, known.own, 0, 0) : answer;
      };
      gl.getBufferSubData = function (...input: any[]) {
        const since = lastFence ? [counts.draws - lastFence.draws, counts.uploads - lastFence.uploads] : [-1, -1];
        const started = performance.now();
        getBufferSubData.apply(this, input);
        w.reads.push([Math.round(performance.now() - started), ...since]);
      };
      let last = performance.now();
      setInterval(() => { const now = performance.now(); if (now - last > 50) w.gaps.push([last, now - last]); last = now; }, 5);
    }, way);
    await page.goto("/");
    await page.waitForTimeout(4000);
    const colors = ["#c03030", "#30a050", "#3060d0", "#e0b030", "#8030c0", "#30b0b0"];
    const files = await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: i % 2 ? 900 : 1600, height: 1200, color, topColor: "#f0e8d8", noisy: true })));
    const report = async (what: string, ready: number) => console.log(`${way}, ${what}: ready after ${ready} ms; ${await page.evaluate(() => {
      const w = window as any;
      const say = (all: number[]) => `${all.length}, sum ${Math.round(all.reduce((sum, one) => sum + one, 0))}, most ${Math.round(Math.max(0, ...all))}`;
      const reads = w.reads.splice(0) as number[][], gaps = w.gaps.splice(0) as [number, number][], slow = w.slow.splice(0) as [number, string][];
      return `reads ${say(reads.map(([ms]) => ms!))}; STOOD STILL ${say(gaps.map(([, ms]) => ms))}\n${gaps.filter(([, ms]) => ms > 100).map(([at, ms]) => `    ${Math.round(at)}: ${Math.round(ms)} ms: ${slow.filter(([then]) => then >= at - 5 && then < at + ms).map(([, what]) => what).join(", ") || "nothing of the app"}`).join("\n")}`;
    })}`);
    const many = await generatePhotos(page, Array.from({ length: 100 }, (_, i) => ({ name: `many ${i}.jpg`, width: 1200, height: 900, color: colors[i % 6]!, topColor: "#f0e8d8" })));
    const ready = async (from: number) => {
      await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 90_000 });
      return Date.now() - from;
    };
    await report("start", 0);
    let from = Date.now();
    await page.locator("#choose-photos").setInputFiles(files);
    await expect(page.locator("#export")).toBeEnabled({ timeout: 60_000 });
    await report("import", await ready(from));
    for (const turn of [1, 2, 3]) {
      from = Date.now();
      await page.locator("#shuffle").click({ timeout: 60_000 });
      const started = Date.now();
      await page.locator("summary", { hasText: "Layout" }).click({ timeout: 60_000 });
      const click = Date.now() - started;
      await report(`shuffle ${turn}, click after ${click} ms`, await ready(from));
    }
    await page.locator("#new-collage").click({ timeout: 60_000 }).catch(() => {});
    await page.reload();
    await page.waitForTimeout(4000);
    await report("reloaded", 0);
    await page.evaluate(() => {
      const w = window as any, { putImageData } = CanvasRenderingContext2D.prototype;
      w.previews = [];
      CanvasRenderingContext2D.prototype.putImageData = function (...input: any[]) { w.previews.push(Math.round(performance.now() - w.from)); return (putImageData as any).apply(this, input); };
      w.from = performance.now();
    });
    from = Date.now();
    await page.locator("#choose-photos").setInputFiles(many);
    await expect(page.locator("#status")).toContainText("Added", { timeout: 120_000 });
    const added = Date.now() - from;
    await report(`100 more, added after ${added}`, await ready(from));
    console.log(`${way}, 100 more, previews at ${await page.evaluate(() => (window as any).previews.join(" "))}`);
  });
