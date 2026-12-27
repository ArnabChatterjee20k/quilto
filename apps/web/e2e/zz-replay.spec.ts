import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { holdFaceFinder } from "./face-finder.ts";
import { generatePhotos, taken } from "./generated-photos.ts";
import { colors, pagesOf, spread, start } from "./spread-pages.ts";

for (let run = 0; run < 10; run++) test(`whole run ${run}`, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.evaluate(() => document.addEventListener("click", (e) => { const t = e.target as HTMLElement; ((window as any).hits ??= []).push(`${Math.round(performance.now())} ${t.tagName}#${t.id} ${t.closest("label")?.textContent?.trim() ?? ""} ${e.clientX},${e.clientY}`); }, { capture: true }));
  const lines = Buffer.from(await page.evaluate(async () => {
    const context = new OffscreenCanvas(1500, 1000).getContext("2d")!;
    context.fillStyle = "#cfe0ea";
    context.fillRect(0, 0, 1500, 1000);
    context.lineWidth = 9;
    for (let x = -1000; x < 1500; x += 40) {
      context.moveTo(x, 0);
      context.lineTo(x + 1000, 1000);
    }
    context.stroke();
    const bytes = new Uint8Array(await (await context.canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 })).arrayBuffer());
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
  }), "base64");
  const drawn = [0, 1, 2, 3].map((i) => ({ name: `${i}.jpg`, mimeType: "image/jpeg", buffer: lines }));
  await page.setInputFiles("#choose-photos", drawn.map((photo, i) => taken(photo, `2026:07:1${i >> 1} 1${i}:00:00`)));
  await expect(page.locator("#export")).toBeEnabled();
  await spread(page, 2);
  const canvas = page.locator("#collage"), goOn = page.getByRole("button", { name: "Continue on next page" });
  const press = async (x: number) => {
    const { x: left, y, width, height } = (await canvas.boundingBox())!;
    await page.mouse.click(left + width * x, y + height / 2);
  };
  await expect(goOn).toBeHidden();
  await press(0.5);
  await goOn.click();
  await expect(goOn).toHaveAttribute("aria-pressed", "true");
  const save = async () => {
    await page.locator("#export").click();
    await page.getByRole("radio", { name: "PNG" }).click();
    await page.getByRole("radio", { name: "This page", exact: true }).click();
    const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#save-picture").click()]);
    return (await readFile(await file.path())).toString("base64");
  };
  const first = await save();
  await pagesOf(page).nth(1).click();
  await expect(goOn).toBeHidden(); // It is the last page.
  await expect(page.locator("#photo-count")).toHaveText("Page 2 of 2, 2 of 4 photos");
  const second = await save();
  const steps = await page.evaluate(async (files) => {
    const [first, second] = await Promise.all(files.map(async (file) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${file}`)).blob());
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context;
    })) as [OffscreenCanvasRenderingContext2D, OffscreenCanvasRenderingContext2D];
    const { width, height } = first.canvas;
    const column = (context: OffscreenCanvasRenderingContext2D, x: number) => context.getImageData(x, height * 0.2, 1, height * 0.6).data;
    const step = (one: Uint8ClampedArray, other: Uint8ClampedArray) => one.reduce((sum, value, i) => sum + Math.abs(value - other[i]!), 0) / one.length;
    return { over: step(column(first, width - 1), column(second, 0)), inside: step(column(first, width - 2), column(first, width - 1)), three: step(column(first, width - 3), column(second, 0)) };
  }, [first, second]);
  expect(steps.inside).toBeGreaterThan(0.2); // There is something to see.
  expect(steps.over).toBeLessThan(steps.inside * 1.6);
  expect(steps.over).toBeLessThan(steps.three);
  // A press on the half that comes over opens the page it belongs to, with the photo picked.
  await press(0.25);
  await expect(page.locator("#photo-count")).toHaveText("Page 1 of 2, 2 of 4 photos");
  await expect(goOn).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#picked-ring")).toBeVisible();
  await page.locator("#undo").click();
  await expect(goOn).toHaveAttribute("aria-pressed", "false");
  await page.locator("#preset-strip").getByRole("radio", { name: "Sweetheart", exact: true }).click();
  await press(0.5);
  await page.waitForTimeout(1500);
  const state = await page.evaluate(() => JSON.stringify({ hint: document.querySelector("#continue-hint")!.textContent, go: !(document.querySelector("#continue-photo") as HTMLElement).hidden, toolbar: !(document.querySelector("#photo-toolbar") as HTMLElement).hidden, preset: document.querySelector("#preset-strip input:checked, #preset-strip [aria-checked=true]")?.closest("label")?.textContent?.trim() ?? document.querySelector("#preset-strip [data-checked]")?.textContent, status: document.querySelector("#status")!.textContent, hits: (window as any).hits.slice(-5) }));
  console.log("SAYS", run, state);

});
