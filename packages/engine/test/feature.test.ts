import { describe, expect, it } from "vitest";
import { placePhotos } from "../src/index.ts";
import type { CanvasSize, Layout, Photo } from "../src/index.ts";
import { partOfAllowedTime } from "./timing.ts";

/** How many times as large as another one a small photo may be. */
const MOST_UNLIKE = 8;
const canvases = [{ width: 2000, height: 2000 }, { width: 3000, height: 2000 }, { width: 1920, height: 1080 }, { width: 1080, height: 1920 }];
const counts = [2, 3, 4, 5, 7, 10, 12, 13, 24, 60, 200, 1000];

/** Repeatable photos in common shapes. The first one has the given shape. */
function photos(count: number, first: number, seed = 1): Photo[] {
  const shapes = [4 / 3, 3 / 4, 3 / 2, 2 / 3, 1, 4 / 3, 3 / 4, 16 / 9];
  let state = seed;
  return Array.from({ length: count }, (_, i) => {
    state = (state * 48271) % 2147483647;
    return { id: String(i), width: 3000 * (i === 0 ? first : shapes[state % shapes.length]!), height: 3000 };
  });
}

function place(input: readonly Photo[], canvas: CanvasSize, layout: Layout) {
  const placements = placePhotos(input, { canvas, layout, gap: 0, margin: 0, cornerRadius: 0, background: [1, 1, 1, 1] });
  return input.map((photo, i) => {
    const [x, y, width, height] = placements.slice(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const stretch = width / height / (photo.width / photo.height);
    return { x, y, width, height, area: (width * height) / (canvas.width * canvas.height), heightLost: Math.max(0, 1 - 1 / stretch), widthLost: Math.max(0, 1 - stretch) };
  });
}

const at90 = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length * 0.9)]!;

describe.each(["corner", "center"] as const)("feature at the %s", (at) => {
  const layout: Layout = { kind: "feature", at };

  it("makes the first photo by far the largest, or as wide as the canvas", () => {
    for (const canvas of canvases)
      for (const count of counts)
        for (const first of [2 / 3, 3 / 4, 1, 3 / 2, 3]) {
          const [large, ...others] = place(photos(count, first), canvas, layout);
          const next = Math.max(...others.map(({ area }) => area));
          const label = `${count} photos, first ${first.toFixed(2)}, ${canvas.width}x${canvas.height}`;
          if (count <= 4) continue;
          // A panorama on a tall canvas cannot get larger without losing its sides.
          if (first === 3 && canvas.width < canvas.height) {
            expect(large!.width, label).toBeCloseTo(canvas.width, 1);
            continue;
          }
          expect(large!.area / next, label).toBeGreaterThan(1.3);
          expect(large!.area, label).toBeGreaterThan(0.25);
          if (count > 12) expect(large!.area / next, label).toBeGreaterThan(2);
        }
  });

  it("keeps nearly all of the large photo", () => {
    for (const canvas of canvases)
      for (const count of counts.filter((count) => count > 4))
        for (const first of [2 / 3, 3 / 4, 1, 3 / 2, 3]) {
          const large = place(photos(count, first), canvas, layout)[0]!;
          expect(Math.max(large.heightLost, large.widthLost), `${count} photos, first ${first.toFixed(2)}`).toBeLessThan(0.3);
        }
  });

  it("cuts heads less than rows do", () => {
    for (const [fewest, most] of [[2, 4], [5, 12], [13, 30]] as const) {
      const lost = (layout: Layout) => {
        const all: number[] = [];
        for (const canvas of canvases)
          for (let count = fewest; count <= most; count += fewest === 13 ? 3 : 1)
            for (let seed = 1; seed <= 2; seed++)
              all.push(...place(photos(count, seed % 2 ? 3 / 4 : 3 / 2, seed * 1000), canvas, layout).map(({ heightLost }) => heightLost));
        return at90(all);
      };
      // From 13 photos on, both lose little.
      expect(lost(layout), `${fewest} to ${most} photos`).toBeLessThan(lost({ kind: "justified", rows: "auto" }) + (fewest === 13 ? 0.05 : 0));
    }
  });

  it("shows another photo large when it becomes the first", () => {
    const input = photos(9, 1);
    const [first, second, ...rest] = input as [Photo, Photo, ...Photo[]];
    const areas = place([second, first, ...rest], canvases[1]!, layout).map(({ area }) => area);
    expect(areas[0]).toBe(Math.max(...areas));
  });

  it("keeps the large photo in place when photos are added to many", () => {
    for (const canvas of canvases) {
      let moves = 0;
      let before: { x: number; y: number } | undefined;
      const input = photos(60, 3 / 4);
      for (let count = 13; count <= 60; count++) {
        const { x, y, width, height } = place(input.slice(0, count), canvas, layout)[0]!;
        const middle = { x: (x + width / 2) / canvas.width, y: (y + height / 2) / canvas.height };
        if (before && Math.hypot(middle.x - before.x, middle.y - before.y) > 0.1) moves++;
        before = middle;
      }
      expect(moves).toBeLessThan(3);
    }
  });

  it("is fast for every number of photos", () => {
    for (const count of [12, 200, 1000]) {
      const input = photos(count, 3 / 4);
      const part = partOfAllowedTime(25, 6, () => place(input, canvases[1]!, layout));
      expect(part, `${count} photos`).toBeLessThan(1);
    }
  });
});

it("feature puts the large photo at the top left or in the middle", () => {
  for (const canvas of canvases)
    for (const count of counts.filter((count) => count > 12)) {
      const input = photos(count, 3 / 4);
      const corner = place(input, canvas, { kind: "feature", at: "corner" })[0]!;
      expect([corner.x, corner.y]).toEqual([0, 0]);
      const center = place(input, canvas, { kind: "feature", at: "center" })[0]!;
      expect(center.x + center.width / 2).toBeCloseTo(canvas.width / 2, 1);
      expect(center.y + center.height / 2).toBeCloseTo(canvas.height / 2, 1);
    }
});

const isInMiddle = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }, canvas: CanvasSize) =>
  Math.abs(x + width / 2 - canvas.width / 2) < 1 && Math.abs(y + height / 2 - canvas.height / 2) < 1;
const centered: Layout = { kind: "feature", at: "center" };

it("feature in the middle is in the middle in most collages of 5 to 12 photos, and moves there only once", () => {
  let inMiddle = 0, all = 0;
  for (const canvas of canvases)
    for (const first of [3 / 4, 1, 3 / 2])
      for (let seed = 1; seed <= 2; seed++) {
        const input = photos(14, first, seed * 1000);
        let changes = 0, before = false;
        for (let count = 2; count <= 14; count++) {
          const now = isInMiddle(place(input.slice(0, count), canvas, centered)[0]!, canvas);
          if (now !== before) changes++;
          before = now;
          if (count < 5 || count > 12) continue;
          all++;
          if (now) inMiddle++;
        }
        expect(changes, `first ${first.toFixed(2)}, seed ${seed}`).toBe(1);
      }
  expect(inMiddle / all).toBeGreaterThan(0.65);
});

it("feature in the middle goes to the corner where the middle would spoil photos", () => {
  // Above and below a landscape photo on a square, two pairs of upright photos would lose half their height.
  const input = [3 / 2, 2 / 3, 2 / 3, 2 / 3, 2 / 3].map((ratio, i) => ({ id: String(i), width: ratio * 3000, height: 3000 }));
  const canvas = canvases[0]!;
  expect(place(input, canvas, centered)).toEqual(place(input, canvas, { kind: "feature", at: "corner" }));
});

it("feature never makes the first of two photos of one shape the smaller one", () => {
  for (const canvas of [...canvases, { width: 1200, height: 1500 }, { width: 3000, height: 1000 }])
    for (const ratio of [9 / 16, 2 / 3, 3 / 4, 1, 4 / 3, 3 / 2, 16 / 9]) {
      const input = [0, 1].map((i) => ({ id: String(i), width: ratio * 3000, height: 3000 }));
      const [first, second] = place(input, canvas, centered);
      expect(first!.area, `${ratio.toFixed(2)} on ${canvas.width}x${canvas.height}`).toBeGreaterThan(second!.area);
    }
});

it.each([["corner", 0.33], ["center", 0.36]] as const)("feature at the %s cuts no photo much, keeps the others alike in size, and makes no slivers", (at, most) => {
  for (const canvas of canvases)
    for (const count of [13, 16, 20, 27, 40, 60])
      for (const first of [3 / 4, 3 / 2])
        for (let seed = 1; seed <= 3; seed++) {
          const others = place(photos(count, first, seed * 1000), canvas, { kind: "feature", at }).slice(1);
          const label = `${count} photos, first ${first}, seed ${seed}, ${canvas.width}x${canvas.height}`;
          expect(Math.max(...others.map(({ heightLost }) => heightLost)), label).toBeLessThan(most);
          const areas = others.map(({ area }) => area);
          expect(Math.max(...areas) / Math.min(...areas), label).toBeLessThan(MOST_UNLIKE);
          expect(Math.max(...others.map(({ width, height }) => Math.max(width / height, height / width))), label).toBeLessThan(3);
        }
});

it("feature does not cut the head off an upright photo next to a landscape one on a banner", () => {
  const input = [3 / 4, 3 / 2].map((ratio, i) => ({ id: String(i), width: ratio * 3000, height: 3000 }));
  expect(place(input, { width: 3000, height: 600 }, centered)[0]!.heightLost).toBeLessThan(0.25);
});
