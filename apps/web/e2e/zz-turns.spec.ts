import { test } from "@playwright/test";

test("turns", async ({ page }) => {
  await page.addInitScript(() => {
    const log: string[] = [];
    Object.assign(window, { log });
    const { define } = CustomElementRegistry.prototype;
    const start = performance.now();
    const say = (what: string) => log.push(`${what} ${Math.round(performance.now() - start)}`);
    CustomElementRegistry.prototype.define = function (name, ...how) {
      if (["ui-segmented-control", "ui-slider", "ui-color-picker"].includes(name)) {
        say(name);
        setTimeout(() => say(`  timeout of ${name}`));
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => say(`  message of ${name}`);
        port2.postMessage(0);
      }
      define.call(this, name, ...how);
    };
    addEventListener("load", () => say("load"));
  });
  for (let i = 0; i < 4; i++) {
    await page.goto("/");
    await page.waitForTimeout(1500);
    console.log("TURNS\n" + (await page.evaluate(() => (window as unknown as { log: string[] }).log.join("\n"))));
  }
});
