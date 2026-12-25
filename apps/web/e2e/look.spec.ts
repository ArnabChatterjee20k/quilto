import { readFile, writeFile } from "node:fs/promises";
import { test } from "@playwright/test";
import { generatePhotos } from "./generated-photos.ts";

const fixtures = new URL("./look-faces.json", import.meta.url).pathname;
const specs = [
  ...[1, 5].map((i) => ({ name: `three-${i}`, color: `hsl(${i * 47} 45% 60%)`, width: 1200, height: 800, faces: [[1 / 6, 0.42, 0.065], [0.5, 0.42, 0.065], [5 / 6, 0.42, 0.065]] as const })),
  ...[0, 2, 3].map((i) => ({ name: `one-${i}`, color: `hsl(${i * 47} 45% 60%)`, ...(i % 2 ? { width: 800, height: 600 } : { width: 600, height: 800 }), face: [0.5, 0.4, 0.12] as const })),
  { name: "mia", color: "#a0c0e0", width: 600, height: 800, face: [0.5, 0.62, 0.4] as const },
];

test("faces", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  const own = (await generatePhotos(page, specs)).map(({ name, buffer }) => [name, buffer.toString("base64")] as const);
  if (process.env.WRITE) await writeFile(fixtures, JSON.stringify(own));
  const html = await (await page.request.get("/")).text();
  const main = await (await page.request.get(/src="([^"]+index[^"]+)"/.exec(html)![1]!)).text();
  const worker = /assets\/face-worker[^"'`]+js/.exec(main)?.[0] ?? process.env.WORKER!;
  for (const [kind, pictures] of [["drawn here", own], ["drawn in Chromium", JSON.parse(await readFile(fixtures, "utf8"))]] as const) {
    const found = await page.evaluate(async ({ pictures, worker }) => {
      const finder = new Worker(`/${worker}`, { type: "module" });
      const lines: string[] = [];
      for (const [name, base64] of pictures) {
        const picture = await (await fetch(`data:image/jpeg;base64,${base64}`)).blob();
        const answer = new Promise<{ faces?: { x: number; y: number; width: number }[] }>((resolve) => (finder.onmessage = ({ data }) => resolve(data)));
        finder.postMessage({ photoId: name, picture });
        const { faces } = await answer;
        lines.push(`${name}: ${faces ? faces.map((f) => [f.x, f.y, f.width].map((n) => n.toFixed(3)).join("/")).join(" ") || "none" : "failed"}`);
      }
      return lines;
    }, { pictures: pictures as [string, string][], worker });
    console.log("LOOK faces", kind, JSON.stringify(found, null, 1));
  }
});

test("what one page leaves in its private folder", async ({ page }) => {
  test.setTimeout(240_000);
  const names = () => page.evaluate(async () => {
    const found: string[] = [];
    for await (const name of ((await navigator.storage.getDirectory()) as unknown as { keys(): AsyncIterable<string> }).keys()) found.push(name);
    return found;
  });
  await page.goto("/");
  console.log("LOOK folder at the start", JSON.stringify(await names()));
  await page.locator("#choose-photos").setInputFiles(await generatePhotos(page, specs));
  await page.locator("#status").filter({ hasText: "Added" }).waitFor();
  for (let i = 0; i < 3; i++) {
    await page.getByRole("button", { name: "Export" }).click();
    await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save image" }).click()]);
    await page.waitForTimeout(1500);
    console.log("LOOK folder after save", i + 1, JSON.stringify(await names()));
  }
  await page.waitForTimeout(80_000);
  console.log("LOOK folder 80 s later", JSON.stringify(await names()));
  await page.getByRole("button", { name: "Export" }).click();
  await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save image" }).click()]);
  await page.waitForTimeout(12_000);
  await page.reload();
  await page.waitForTimeout(5000);
  console.log("LOOK folder after a save, 12 s and a reload", JSON.stringify(await names()));
});
