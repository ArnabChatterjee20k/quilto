import { expect, it } from "vitest";
import { arrangementFrom, photoIndexAt, placeLayout, placePhotos, placeTiles, tileAt } from "../src/index.ts";
import type { CanvasSize, Collage, Layout, Photo } from "../src/index.ts";
import { partOfAllowedTime } from "./timing.ts";

const canvases = [{ width: 1500, height: 1500 }, { width: 1800, height: 1200 }, { width: 1080, height: 1920 }, { width: 3000, height: 600 }];
const noZoom = { scale: 1, offsetX: 0, offsetY: 0 };

const scatter = (canvas: CanvasSize, margin = 0, layout: Layout = { kind: "scatter" }): Collage => ({
  canvas, layout, gap: 0, margin, cornerRadius: 0, background: [1, 1, 1, 1],
});

const usualShapes = [4 / 3, 3 / 4, 3 / 2, 2 / 3, 1, 4 / 3, 3 / 4, 16 / 9];

/** Repeatable photos in common shapes, or in the given ones. */
function photos(count: number, seed = 1, shapes = usualShapes): Photo[] {
  let state = seed;
  return Array.from({ length: count }, (_, i) => {
    state = (state * 48271) % 2147483647;
    return { id: String(i), width: 3000 * shapes[state % shapes.length]!, height: 3000 };
  });
}

/** How much of each photo's frame is seen, and the part of the area inside the margin that shows no photo. */
function seen(input: readonly Photo[], collage: Collage): { shares: number[]; empty: number } {
  const { placements, angles } = placeLayout(input, collage);
  const { canvas: { width, height }, margin } = collage;
  const step = Math.sqrt((width * height) / 10_000);
  const shares = input.map(() => 0);
  let empty = 0;
  for (let x = margin + step / 2; x < width - margin; x += step)
    for (let y = margin + step / 2; y < height - margin; y += step) {
      const index = photoIndexAt(placements, noZoom, { x, y }, angles);
      if (index < 0) empty++;
      else shares[index]! += (step * step) / (placements[index * 4 + 2]! * placements[index * 4 + 3]!);
    }
  return { shares, empty };
}

it("covers the whole area inside the margin and hides no photo", () => {
  for (const canvas of canvases)
    for (const count of [2, 3, 4, 6, 9, 14, 23, 40])
      for (const shapes of [usualShapes, [3 / 4, 2 / 3, 9 / 16], [3 / 2], [3, 1 / 3, 1], [3, 2.5, 1 / 3, 0.4]])
        for (const margin of [0, 60]) {
          const { shares, empty } = seen(photos(count, count, shapes), scatter(canvas, margin));
          const label = `${count} photos, ${canvas.width}x${canvas.height}, margin ${margin}`;
          expect(empty, label).toBe(0);
          expect(Math.min(...shares), label).toBeGreaterThan(0.55);
        }
});

it("shows a single photo as a whole print, turned, with all corners on the canvas and little cropped", () => {
  for (const canvas of canvases)
    for (const shape of [1 / 3, 9 / 16, 2 / 3, 1, 3 / 2, 16 / 9, 3])
      for (const margin of [0, 60]) {
        const { placements, angles } = placeLayout([{ id: "0", width: 3000 * shape, height: 3000 }], scatter(canvas, margin));
        const [x, y, width, height] = placements as unknown as [number, number, number, number];
        const turn = (angles[0]! * Math.PI) / 180;
        const label = `${shape.toFixed(2)} on ${canvas.width}x${canvas.height}, margin ${margin}`;
        expect(Math.abs(angles[0]!), label).toBeGreaterThan(2);
        const reach = [[width, height], [height, width]].map(([along, across]) => (along! * Math.cos(turn) + across! * Math.abs(Math.sin(turn))) / 2) as [number, number];
        const room = [canvas.width / 2 - margin, canvas.height / 2 - margin] as const;
        expect(x + width / 2, label).toBeCloseTo(canvas.width / 2, 2);
        expect(y + height / 2, label).toBeCloseTo(canvas.height / 2, 2);
        // As large as fits, with a little room left for the shadow.
        expect(Math.max(reach[0] / room[0], reach[1] / room[1]), label).toBeCloseTo(0.92, 3);
        expect(Math.max(width / height / shape, (shape * height) / width), label).toBeLessThan(1.251);
      }
});

it("shows most of the height of every photo, although it is cropped and partly covered", () => {
  const shapes = [4 / 3, 3 / 4, 3 / 2, 2 / 3, 1, 1, 3 / 4, 16 / 9, 9 / 16];
  for (const [counts, limit] of [[[5, 7, 8, 10, 12], 0.47], [[13, 16, 20, 24], 0.42], [[36, 60], 0.36]] as const) {
    let most = { lost: 0, label: "" };
    for (const canvas of canvases.slice(0, 3))
      for (const count of counts)
        for (let seed = 1; seed <= 8; seed++) {
          const input = photos(count, seed, shapes);
          const { placements, angles } = placeLayout(input, scatter(canvas));
          input.forEach((photo, i) => {
            const [left, top, width, height] = placements.slice(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
            const turn = (angles[i]! * Math.PI) / 180;
            // Three lines down the photo, where a face would be.
            let shown = 0;
            for (const across of [-0.2, 0, 0.2])
              for (let down = -0.4875; down < 0.5; down += 0.025) {
                const x = left + width / 2 + across * width * Math.cos(turn) - down * height * Math.sin(turn);
                const y = top + height / 2 + across * width * Math.sin(turn) + down * height * Math.cos(turn);
                if (x >= 0 && x <= canvas.width && y >= 0 && y <= canvas.height && photoIndexAt(placements, noZoom, { x, y }, angles) === i) shown++;
              }
            const wholeHeight = Math.max(height, (width * photo.height) / photo.width);
            const lost = 1 - ((shown / 120) * height) / wholeHeight;
            if (lost > most.lost) most = { lost, label: `photo ${i} of ${count}, seed ${seed}, ${canvas.width}x${canvas.height}` };
          });
        }
    expect(most.lost, most.label).toBeLessThan(limit);
  }
});

it("turns every photo a little, both ways", () => {
  for (const canvas of canvases) {
    const angles = [...placeLayout(photos(60), scatter(canvas)).angles];
    for (const angle of angles) {
      expect(Math.abs(angle)).toBeGreaterThan(1.5);
      expect(Math.abs(angle)).toBeLessThanOrEqual(6);
    }
    expect(angles.filter((angle) => angle > 0).length / 60).toBeGreaterThan(0.3);
    expect(angles.filter((angle) => angle < 0).length / 60).toBeGreaterThan(0.3);
  }
});

it("turns two to four photos clearly, and not all the same way", () => {
  for (const canvas of canvases.slice(0, 3))
    for (const count of [2, 3, 4])
      for (const shapes of [usualShapes, [3 / 2, 4 / 3], [3 / 4, 2 / 3]])
        for (let seed = 1; seed <= 5; seed++) {
          const angles = [...placeLayout(photos(count, seed, shapes), scatter(canvas)).angles];
          const label = `${count} photos, seed ${seed}, ${canvas.width}x${canvas.height}`;
          expect(Math.min(...angles.map(Math.abs)), label).toBeGreaterThan(1.99);
          expect(Math.min(...angles) < 0 && Math.max(...angles) > 0, label).toBe(true);
        }
});

it("lets only corners hang over the area", () => {
  for (const canvas of canvases)
    for (const count of [2, 9, 40]) {
      const { placements, angles } = placeLayout(photos(count), scatter(canvas));
      angles.forEach((angle, i) => {
        const [x, y, width, height] = placements.slice(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
        const turn = Math.abs(angle * Math.PI) / 180;
        // Where the middles of its four edges are.
        const across = (width / 2) * Math.cos(turn);
        const down = (height / 2) * Math.cos(turn);
        const over = Math.max(across - (x + width / 2), x + width / 2 + across - canvas.width, down - (y + height / 2), y + height / 2 + down - canvas.height);
        expect(over / Math.min(width, height), `${count} photos`).toBeLessThan(0.13);
      });
    }
});

it("is the same every time, and mostly stays when a photo is added", () => {
  for (const canvas of canvases) {
    // A turn depends on the photo, not on how many there are. Only a new flat neighbor may limit it.
    const alike = photos(40, 1, [3 / 4]);
    for (let count = 12; count < 40; count++) {
      const before = placeLayout(alike.slice(0, count), scatter(canvas)).angles;
      const after = placeLayout(alike.slice(0, count + 1), scatter(canvas)).angles;
      expect(before.filter((angle, i) => Math.abs(angle - after[i]!) < 0.5).length / count).toBeGreaterThan(0.8);
    }
    expect(placeLayout(photos(23), scatter(canvas))).toEqual(placeLayout(photos(23), scatter(canvas)));
    const input = photos(60);
    let stayed = 0, all = 0;
    for (let count = 12; count < 60; count++) {
      const before = placePhotos(input.slice(0, count), scatter(canvas));
      const after = placePhotos(input.slice(0, count + 1), scatter(canvas));
      for (let i = 0; i < count; i++, all++)
        if (Math.hypot((after[i * 4]! - before[i * 4]!) / canvas.width, (after[i * 4 + 1]! - before[i * 4 + 1]!) / canvas.height) < 0.05) stayed++;
    }
    expect(stayed / all, `${canvas.width}x${canvas.height}`).toBeGreaterThan(0.6);
  }
});

it("swaps two photos of one shape by their place in the order, and leaves the others", () => {
  const input = photos(12).map((photo) => ({ ...photo, width: 2000 }));
  const swapped = input.with(2, input[7]!).with(7, input[2]!);
  const { placements, angles, photoIds } = placeLayout(swapped, scatter(canvases[0]!));
  expect(placements).toEqual(placeLayout(input, scatter(canvases[0]!)).placements);
  expect(angles).toEqual(placeLayout(input, scatter(canvases[0]!)).angles);
  expect([photoIds[2], photoIds[7]]).toEqual(["7", "2"]);
});

it("is what Freeform starts from, turned photos included", () => {
  const input = photos(12);
  const canvas = canvases[1]!;
  const { photoIds, placements, angles } = placeLayout(input, scatter(canvas));
  const arrangement = arrangementFrom(input, placements, canvas, angles);
  const tiles = placeTiles(arrangement, canvas);
  expect(tiles.photoIds).toEqual(photoIds);
  expect(tiles.angles).toEqual(angles);
  tiles.placements.forEach((value, i) => expect(value).toBeCloseTo(placements[i]!, 2));
  // Both find the same photo under the pointer.
  for (let x = 7; x < canvas.width; x += 31)
    for (let y = 7; y < canvas.height; y += 31) {
      const index = photoIndexAt(placements, noZoom, { x, y }, angles);
      expect(photoIds[index]).toBe(tileAt(arrangement, canvas, noZoom, { x, y }));
    }
});

it("stays usable for broken photos, extreme canvases and unusable lengths", () => {
  const broken = [[0, 0], [NaN, 100], [Infinity, 10], [1, 5000], [5000, 1], [400, 300]].map(([width, height], i) => ({ id: String(i), width: width!, height: height! }));
  for (const canvas of [canvases[0]!, { width: 20000, height: 100 }, { width: 100, height: 20000 }])
    for (const input of [broken, broken.slice(0, 1), photos(3), photos(200)]) {
      const { placements, angles } = placeLayout(input, scatter(canvas, 5));
      expect([...placements, ...angles].every(Number.isFinite)).toBe(true);
      input.forEach((_, i) => {
        // Turning makes no photo much larger than its place.
        expect(placements[i * 4 + 2]!).toBeLessThan(canvas.width * 1.4);
        expect(placements[i * 4 + 3]!).toBeLessThan(canvas.height * 1.4);
      });
      if (input.length > 1 && input.length < 10) expect(seen(input, scatter(canvas, 5)).empty).toBe(0);
    }
  for (const bad of [0, -10, NaN, Infinity]) {
    const { placements, angles } = placeLayout(photos(9), scatter({ width: bad, height: 500 }, bad));
    expect([...placements, ...angles].every(Number.isFinite)).toBe(true);
  }
  expect(placeLayout([], scatter(canvases[0]!))).toEqual({ photoIds: [], placements: new Float32Array(), angles: new Float32Array() });
});

it("placeLayout leaves the photos of every other layout straight", () => {
  const input = photos(7);
  for (const layout of [{ kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" }, { kind: "feature", at: "corner" }] as const) {
    const { placements, angles, photoIds } = placeLayout(input, scatter(canvases[0]!, 0, layout));
    expect(placements).toEqual(placePhotos(input, scatter(canvases[0]!, 0, layout)));
    expect(angles).toEqual(new Float32Array(7));
    expect(photoIds).toEqual(input.map(({ id }) => id));
  }
});

it("places 1,000 photos far inside one frame", () => {
  const input = photos(1000);
  expect(partOfAllowedTime(10, 10, (run) => placeLayout(input, scatter(canvases[1]!, run)))).toBeLessThan(1);
});

it("does not line up photos of one shape in rows", () => {
  for (const [ratio, canvas] of [[3 / 2, canvases[0]!], [3 / 4, canvases[1]!], [1, canvases[0]!]] as const)
    for (const count of [30, 60]) {
      const { placements } = placeLayout(photos(count, 1, [ratio]), scatter(canvas));
      const boxes = Array.from({ length: count }, (_, i) => ({ x: placements[i * 4]! + placements[i * 4 + 2]! / 2, y: placements[i * 4 + 1]! + placements[i * 4 + 3]! / 2, width: placements[i * 4 + 2]!, height: placements[i * 4 + 3]! }));
      // How far the middle of each photo is above or below the closest one in the next column, in photo heights.
      const steps = boxes.flatMap((box) => {
        const beside = boxes.filter((other) => other.x > box.x + box.width * 0.5 && other.x < box.x + box.width * 1.4);
        return beside.length > 0 ? [Math.min(...beside.map((other) => Math.abs(other.y - box.y))) / box.height] : [];
      }).sort((a, b) => a - b);
      expect(steps[steps.length >> 1], `${count} of ${ratio.toFixed(2)}`).toBeGreaterThan(0.17);
    }
});

it("shifts photos a little from the middle, and not always the way they are turned", () => {
  const input = photos(400, 1, [3 / 4]);
  const { placements, angles } = placeLayout(input, scatter(canvases[1]!));
  // Photos of one column have their middles in one line unless they are shifted.
  const middles = [...angles].map((_, i) => placements[i * 4]! + placements[i * 4 + 2]! / 2);
  const width = placements[2]!;
  const shifts = middles.map((middle) => {
    const column = middles.filter((other) => Math.abs(other - middle) < width * 0.3).sort((a, b) => a - b);
    return middle - (column[0]! + column.at(-1)!) / 2;
  });
  expect(Math.max(...shifts) / width).toBeGreaterThan(0.01);
  const sameWay = shifts.filter((shift, i) => Math.sign(shift) === Math.sign(angles[i]!)).length / shifts.length;
  expect(sameWay).toBeGreaterThan(0.3);
  expect(sameWay).toBeLessThan(0.7);
});
