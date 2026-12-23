import { describe, expect, it } from "vitest";
import { fitView, keepCanvasInView, panView, photoIndexAt, placePhotos, zoomViewAt } from "../src/index.ts";
import type { Collage, Point, View } from "../src/index.ts";

const canvasPoint = (view: View, point: Point): Point => ({
  x: (point.x - view.offsetX) / view.scale,
  y: (point.y - view.offsetY) / view.scale,
});

describe("fitView", () => {
  it("centers the whole canvas inside the padding", () => {
    expect(fitView({ width: 2000, height: 1000 }, { width: 1040, height: 840 }, 20)).toEqual({ scale: 0.5, offsetX: 20, offsetY: 170 });
    expect(fitView({ width: 1000, height: 2000 }, { width: 840, height: 1040 }, 20)).toEqual({ scale: 0.5, offsetX: 170, offsetY: 20 });
  });

  it("keeps a positive, finite scale when there is no room", () => {
    for (const [canvas, viewport] of [[1000, 0], [1000, 30], [0, 500]] as const) {
      const view = fitView({ width: canvas, height: canvas }, { width: viewport, height: viewport }, 40);
      expect(view.scale).toBeGreaterThan(0);
      expect(Object.values(view).every(Number.isFinite)).toBe(true);
    }
  });

  it("treats a canvas side that is not a normal number as 0, and NaN padding as none", () => {
    const viewport = { width: 1200, height: 800 };
    for (const bad of [NaN, Infinity, -Infinity, 1e39, -5]) {
      expect(fitView({ width: bad, height: 400 }, viewport, 20)).toEqual(fitView({ width: 0, height: 400 }, viewport, 20));
      expect(fitView({ width: 400, height: bad }, viewport, 20)).toEqual(fitView({ width: 400, height: 0 }, viewport, 20));
      const view = fitView({ width: bad, height: bad }, viewport, 20);
      expect(view.scale).toBeGreaterThan(0);
      expect(Object.values(view).every(Number.isFinite)).toBe(true);
    }
    expect(fitView({ width: 400, height: 400 }, viewport, NaN)).toEqual(fitView({ width: 400, height: 400 }, viewport, 0));
  });
});

describe("zoomViewAt", () => {
  const limits = { min: 0.1, max: 8 };

  it("keeps the canvas point under the cursor, also when a limit cuts the zoom short", () => {
    const cursor = { x: 311, y: 97 };
    for (const factor of [1.1, 0.9, 1000, 0.0001]) {
      let view: View = { scale: 0.7, offsetX: -120, offsetY: 45 };
      const before = canvasPoint(view, cursor);
      for (let step = 0; step < 50; step++) {
        view = zoomViewAt(view, cursor, factor, limits);
        expect(view.scale).toBeGreaterThanOrEqual(limits.min);
        expect(view.scale).toBeLessThanOrEqual(limits.max);
        const after = canvasPoint(view, cursor);
        expect(after.x).toBeCloseTo(before.x, 6);
        expect(after.y).toBeCloseTo(before.y, 6);
      }
    }
  });

  it("does not move at a limit", () => {
    const view = { scale: 8, offsetX: 10, offsetY: 20 };
    expect(zoomViewAt(view, { x: 300, y: 200 }, 2, limits)).toEqual(view);
  });

  it("never moves the opposite way when the scale starts outside the limits", () => {
    const cursor = { x: 300, y: 200 };
    const far = fitView({ width: 20000, height: 20000 }, { width: 1200, height: 800 }, 40);
    expect(far.scale).toBeLessThan(limits.min);
    expect(zoomViewAt(far, cursor, 0.9, limits)).toEqual(far);
    expect(zoomViewAt(far, cursor, 1.1, limits).scale).toBeCloseTo(far.scale * 1.1, 9);

    const near = fitView({ width: 64, height: 64 }, { width: 1200, height: 800 }, 40);
    expect(near.scale).toBeGreaterThan(limits.max);
    expect(zoomViewAt(near, cursor, 1.1, limits)).toEqual(near);
    expect(zoomViewAt(near, cursor, 0.9, limits).scale).toBeCloseTo(near.scale * 0.9, 9);
  });
});

it("panView moves by screen pixels", () => {
  expect(panView({ scale: 2, offsetX: 1, offsetY: 2 }, 10, -5)).toEqual({ scale: 2, offsetX: 11, offsetY: -3 });
});

describe("keepCanvasInView", () => {
  const viewport = { width: 1200, height: 800 };
  const visible = (offset: number, size: number, viewportSide: number) =>
    Math.min(viewportSide, offset + size) - Math.max(0, offset);

  it("keeps a quarter of the viewport covered, or a small canvas whole, wherever the view was moved", () => {
    for (const canvas of [{ width: 2160, height: 2160 }, { width: 3840, height: 2160 }, { width: 10, height: 20000 }])
      for (const scale of [0.01, 0.37, 1, 8])
        for (const offsetX of [-1e9, -500, 0, 700, 1e9])
          for (const offsetY of [-1e9, -500, 0, 700, 1e9]) {
            const view = keepCanvasInView({ scale, offsetX, offsetY }, canvas, viewport, 1 / 4);
            expect(view.scale).toBe(scale);
            expect(visible(view.offsetX, canvas.width * scale, 1200)).toBeGreaterThanOrEqual(Math.min(300, canvas.width * scale) - 1e-6);
            expect(visible(view.offsetY, canvas.height * scale, 800)).toBeGreaterThanOrEqual(Math.min(200, canvas.height * scale) - 1e-6);
            expect(keepCanvasInView(view, canvas, viewport, 1 / 4)).toEqual(view);
          }
  });

  it("leaves a view alone while enough of the canvas shows", () => {
    const view = { scale: 0.5, offsetX: 899, offsetY: -299 };
    expect(keepCanvasInView(view, { width: 2000, height: 1000 }, viewport, 1 / 4)).toEqual(view);
    expect(keepCanvasInView(panView(view, 5, -5), { width: 2000, height: 1000 }, viewport, 1 / 4)).toEqual({ scale: 0.5, offsetX: 900, offsetY: -300 });
  });
});

describe("photoIndexAt", () => {
  const collage: Collage = {
    canvas: { width: 1200, height: 900 }, layout: { kind: "grid", columns: 4 },
    margin: 20, gap: 10, cornerRadius: 0, background: [0, 0, 0, 1],
  };
  const placements = placePhotos(Array.from({ length: 11 }, (_, i) => ({ id: String(i), width: 1, height: 1 })), collage);
  const view = { scale: 0.37, offsetX: 55, offsetY: -12 };
  const at = (x: number, y: number) =>
    photoIndexAt(placements, view, { x: x * view.scale + view.offsetX, y: y * view.scale + view.offsetY });

  it("finds each photo at its center, and none in the gaps, margin or outside", () => {
    for (let i = 0; i < 11; i++) {
      const [x, y, width, height] = placements.slice(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      expect(at(x + width / 2, y + height / 2)).toBe(i);
      expect(at(x + width + 5, y + height / 2)).toBe(-1);
      expect(at(x + width / 2, y + height + 5)).toBe(-1);
    }
    expect(at(10, 10)).toBe(-1);
    expect(at(-50, 400)).toBe(-1);
    expect(at(5000, 400)).toBe(-1);
  });

  it("returns the topmost of overlapping photos, and -1 for none", () => {
    const identity = { scale: 1, offsetX: 0, offsetY: 0 };
    expect(photoIndexAt(new Float32Array([0, 0, 10, 10, 5, 5, 10, 10]), identity, { x: 7, y: 7 })).toBe(1);
    expect(photoIndexAt(new Float32Array(), identity, { x: 7, y: 7 })).toBe(-1);
  });
});
