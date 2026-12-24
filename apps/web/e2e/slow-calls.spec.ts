import { expect, test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

// How long reading a small picture back holds up the page, in several ways, in the app and alone.
test("ways to read back, alone", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  console.log(await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const WIDTH = 160, HEIGHT = 120, lines: string[] = [];
    for (const usage of ["STREAM_READ", "DYNAMIC_READ", "STATIC_READ", "STREAM_COPY"] as const)
      for (const [name, prepare] of [
        ["fence", async () => {}],
        ["fence, then 100 ms", () => wait(100)],
        ["fence, while it draws on", async () => {}],
      ] as const) {
        const canvas = new OffscreenCanvas(1600, 1200);
        const gl = canvas.getContext("webgl2")!;
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, WIDTH, HEIGHT);
        const framebuffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        const read: number[] = [], fenced: number[] = [];
        for (let i = 0; i < 8; i++) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
          gl.clearColor(i / 8, 0.5, 0.25, 1);
          gl.clear(gl.COLOR_BUFFER_BIT);
          const buffer = gl.createBuffer();
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
          gl.bufferData(gl.PIXEL_PACK_BUFFER, WIDTH * HEIGHT * 4, gl[usage]);
          gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, 0);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
          gl.flush();
          const from = performance.now();
          while (gl.clientWaitSync(done, 0, 0) === gl.TIMEOUT_EXPIRED) {
            if (name.includes("draws")) {
              gl.bindFramebuffer(gl.FRAMEBUFFER, null);
              gl.clear(gl.COLOR_BUFFER_BIT);
            }
            await frame();
          }
          fenced.push(performance.now() - from);
          await prepare();
          const bytes = new Uint8Array(WIDTH * HEIGHT * 4);
          const started = performance.now();
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
          gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, bytes);
          read.push(performance.now() - started);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
          gl.deleteBuffer(buffer);
        }
        lines.push(`${usage}, ${name}: read ${read.map((ms) => ms.toFixed(1)).join(" ")} | fence ${fenced.map(Math.round).join(" ")}`);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    return lines.join("\n");
  }));
});

for (const [round, way] of ["as it is", "100 ms after the fence", "as it is", "100 ms after the fence", "directly"].entries())
  test(`in the app, ${way}, ${round}`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.addInitScript((way) => {
      const w = window as any;
      Object.assign(w, { reads: [], fences: [], gaps: [] });
      const gl = WebGL2RenderingContext.prototype as any;
      const { getBufferSubData, clientWaitSync, readPixels, bufferData } = gl;
      const signaled = new WeakMap<object, number>();
      const direct = new WeakMap<object, Uint8Array>();
      gl.clientWaitSync = function (sync: object, ...rest: unknown[]) {
        const answer = clientWaitSync.call(this, sync, ...rest);
        if (answer === this.TIMEOUT_EXPIRED || way !== "100 ms after the fence") return answer;
        const at = signaled.get(sync) ?? performance.now();
        signaled.set(sync, at);
        return performance.now() - at >= 100 ? answer : this.TIMEOUT_EXPIRED;
      };
      gl.readPixels = function (...input: any[]) {
        if (way !== "directly" || input[6] !== 0) return readPixels.apply(this, input);
        const buffer = this.getParameter(this.PIXEL_PACK_BUFFER_BINDING);
        const bytes = new Uint8Array(input[2] * input[3] * 4);
        const started = performance.now();
        this.bindBuffer(this.PIXEL_PACK_BUFFER, null);
        readPixels.call(this, ...input.slice(0, 6), bytes);
        this.bindBuffer(this.PIXEL_PACK_BUFFER, buffer);
        w.reads.push(performance.now() - started);
        direct.set(buffer, bytes);
      };
      gl.getBufferSubData = function (target: number, offset: number, into: Uint8Array) {
        const known = direct.get(this.getParameter(this.PIXEL_PACK_BUFFER_BINDING));
        if (known) return into.set(known);
        const started = performance.now();
        getBufferSubData.call(this, target, offset, into);
        w.reads.push(performance.now() - started);
      };
      let last = performance.now();
      setInterval(() => { const now = performance.now(); if (now - last > 50) w.gaps.push(now - last); last = now; }, 5);
    }, way);
    await page.goto("/");
    const colors = ["#c03030", "#30a050", "#3060d0", "#e0b030", "#8030c0", "#30b0b0"];
    const files = await generatePhotos(page, colors.map((color, i) => ({ name: `${i}.jpg`, width: i % 2 ? 900 : 1600, height: 1200, color, topColor: "#f0e8d8", noisy: true })));
    const report = async (what: string) => console.log(`${way}, ${what}: ${await page.evaluate(() => {
      const w = window as any;
      const say = (all: number[]) => `${all.length}, sum ${Math.round(all.reduce((sum, one) => sum + one, 0))}, most ${Math.round(Math.max(0, ...all))}`;
      return `reads ${say(w.reads.splice(0))}; stood still over 50 ms ${say(w.gaps.splice(0))}`;
    })}`);
    await report("start");
    await page.locator("#choose-photos").setInputFiles(files);
    await expect(page.locator("#export")).toBeEnabled();
    await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 90_000 });
    await report("import");
    for (const turn of [1, 2, 3]) {
      await page.locator("#shuffle").click({ timeout: 60_000 });
      const started = Date.now();
      await page.locator("summary", { hasText: "Layout" }).click({ timeout: 60_000 });
      const click = Date.now() - started;
      await expect(page.locator("#preset-strip")).toHaveAttribute("aria-busy", "false", { timeout: 90_000 });
      await report(`shuffle ${turn}, click after ${click} ms`);
    }
  });
