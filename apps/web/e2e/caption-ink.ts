import type { Page } from "@playwright/test";

/** The middle and size of everything drawn for captions, in CSS pixels of the page. */
export function captionInk(page: Page): Promise<{ x: number; y: number; width: number; height: number } | undefined> {
  return page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    const canvas = document.querySelector<HTMLCanvasElement>("#captions")!;
    const { data, width, height } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let [left, right, top, bottom] = [width, -1, height, -1];
    for (let i = 3, at = 0; i < data.length; i += 4, at++) {
      if (data[i]! < 128) continue;
      [left, right] = [Math.min(left, at % width), Math.max(right, (at % width) + 1)];
      [top, bottom] = [Math.min(top, Math.floor(at / width)), Math.floor(at / width) + 1];
    }
    if (right < 0) return undefined;
    const { x, y, width: shown } = canvas.getBoundingClientRect(); // Also when it is moved along.
    const scale = shown / width;
    return { x: x + ((left + right) / 2) * scale, y: y + ((top + bottom) / 2) * scale, width: (right - left) * scale, height: (bottom - top) * scale };
  });
}
