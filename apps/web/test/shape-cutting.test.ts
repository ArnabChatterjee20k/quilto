import { expect, it } from "vitest";
import { figuresOf, outsideFigures } from "@quilto/engine";
import { collageFrom, startingChoices } from "../src/collage-choices.ts";
import { cutToShape } from "../src/shape-cutting.ts";

const figures = figuresOf(collageFrom({ ...startingChoices, layout: { kind: "shape", form: "letters", words: "A♥8" } }, 12))!;

/** A canvas that is all white, and how many of its pixels were read. */
function whiteCanvas(width: number, height: number) {
  const alpha = new Uint8ClampedArray(width * height).fill(255);
  let looks = 0;
  const context = {
    canvas: { width, height },
    getImageData(x: number, y: number, across: number, down: number) {
      looks += across * down;
      const data = new Uint8ClampedArray(across * down * 4);
      for (let i = 0; i < across * down; i++) data[i * 4 + 3] = alpha[(y + Math.floor(i / across)) * width + x + (i % across)]!;
      return { data, width: across, height: down };
    },
    putImageData({ data, width: across }: ImageData, x: number, y: number) {
      for (let i = 0; i < data.length / 4; i++) alpha[(y + Math.floor(i / across)) * width + x + (i % across)] = data[i * 4 + 3]!;
    },
  };
  return { context: context as unknown as OffscreenCanvasRenderingContext2D, alpha, looks: () => looks };
}

it("leaves exactly what is inside, at any place, size and frame width", () => {
  for (const [left, top, scale, inset] of [[0, 0, 0.2, 0], [150, 40, 0.5, 6], [-20, -13, 0.1, 1.5]] as const) {
    const [width, height] = [483, 317];
    const { context, alpha } = whiteCanvas(width, height);
    cutToShape(context, left, top, { figures, scale, inset });
    let [wrong, kept] = [0, 0];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const outside = outsideFigures(figures, (left + x + 0.5) / scale, (top + y + 0.5) / scale) * scale + inset;
      const expected = Math.min(1, Math.max(0, 0.5 - outside)) * 255;
      if (Math.abs(alpha[y * width + x]! - expected) > 1) wrong++;
      if (expected > 0) kept++;
    }
    expect(wrong).toBe(0);
    expect(kept).toBeGreaterThan(1000);
    expect(kept).toBeLessThan(width * height);
  }
});

it("doesn't look at the pixels of a photo far inside", () => {
  const { context, looks } = whiteCanvas(40, 40);
  const inside = { x: 0, y: 0 };
  for (let x = 0; x < 2400; x += 10) for (let y = 0; y < 1600; y += 10) if (outsideFigures(figures, x, y) < outsideFigures(figures, inside.x, inside.y)) Object.assign(inside, { x, y });
  cutToShape(context, inside.x - 20, inside.y - 20, { figures, scale: 1, inset: 0 });
  expect(looks()).toBe(0);
});
