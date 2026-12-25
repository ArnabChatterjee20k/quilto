import { test } from "@playwright/test";

const ways: Record<string, string> = {
  picture: `const next = () => new Promise((done) => { const p = new Image(); p.onload = p.onerror = () => done(); p.src = SRC; });`,
  overlapping: `const open = () => { const p = new Image(); const ready = new Promise((done) => (p.onload = p.onerror = done)); p.src = SRC; return ready; };
    let ahead = open(); const next = async () => { const now = ahead; await now; ahead = open(); };`,
  overlappingInCallback: `let ahead; const open = () => new Promise((done) => { const p = new Image(); p.onload = p.onerror = () => { ahead = open(); done(); }; p.src = SRC; });
    let left = 9; const o = open; ahead = o(); const next = () => { if (!left--) return; return ahead; };`,
  frame: `const next = () => new Promise((done) => { const f = document.createElement("iframe"); f.hidden = true; f.onload = () => { done(); queueMicrotask(() => f.remove()); }; f.srcdoc = ""; document.body.append(f); });`,
  message: `const next = () => new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = () => done(); c.port2.postMessage(0); });`,
};
test("which way holds back load", async ({ page }) => {
  for (const [name, way] of Object.entries(ways)) {
    if (name === "overlappingInCallback") continue;
    await page.route(`**/${name}.js`, (r) => r.fulfill({ contentType: "text/javascript", body: `const SRC = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA="; ${way}
      const busy = () => { const end = performance.now() + 30; while (performance.now() < end); };
      let timers = 0; const t = setInterval(() => timers++, 1);
      for (let i = 0; i < 3; i++) { busy(); await next(); } busy(); clearInterval(t); log.push("ready after " + timers + " timers");` }));
    await page.route(`**/${name}.html`, (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><body><script>log = []; addEventListener("load", () => log.push("load"))</script><script type="module" src="/${name}.js"></script>` }));
    for (let i = 0; i < 3; i++) {
      await page.goto(`/${name}.html`);
      await page.waitForTimeout(500);
      console.log("WAY", name, await page.evaluate(() => (window as unknown as { log: string[] }).log.join(" | ")));
    }
  }
});
