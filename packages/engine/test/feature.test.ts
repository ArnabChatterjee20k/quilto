import { describe, expect, it } from "vitest";
import { largeSizeLimits, largeSizesFor, placePhotos } from "../src/index.ts";
import type { CanvasSize, Collage, Layout, Photo } from "../src/index.ts";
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

/** With a title that takes this part of the height at the top. */
function place(input: readonly Photo[], canvas: CanvasSize, layout: Layout, title = 0) {
  const placements = placePhotos(input, { canvas, layout, ...(title > 0 && { titleRoom: { side: "top", height: title * canvas.height } }), gap: 0, margin: 0, cornerRadius: 0, background: [1, 1, 1, 1] });
  return input.map((photo, i) => {
    const [x, y, width, height] = placements.slice(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const stretch = width / height / (photo.width / photo.height);
    return { x, y, width, height, area: (width * height) / (canvas.width * canvas.height), heightLost: Math.max(0, 1 - 1 / stretch), widthLost: Math.max(0, 1 - stretch) };
  });
}

const collageOf = (canvas: CanvasSize, layout: Layout): Collage => ({ canvas, layout, gap: 0, margin: 0, cornerRadius: 0, background: [1, 1, 1, 1] });

function largeSizes(input: readonly Photo[], collage: Collage) {
  const search = largeSizesFor(input, collage);
  let part = search.next();
  while (!part.done) part = search.next();
  return part.value;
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

it("feature leaves a landscape photo whole on a very tall canvas", () => {
  for (const at of ["corner", "center"] as const)
    for (const count of [13, 30, 60]) {
      const large = place(photos(count, 16 / 9), { width: 300, height: 3000 }, { kind: "feature", at })[0]!;
      expect(Math.max(large.widthLost, large.heightLost), `${count} photos, ${at}`).toBeLessThan(0.15);
    }
});

it("feature does not cut the head off an upright photo next to a landscape one on a banner", () => {
  const input = [3 / 4, 3 / 2].map((ratio, i) => ({ id: String(i), width: ratio * 3000, height: 3000 }));
  expect(place(input, { width: 3000, height: 600 }, centered)[0]!.heightLost).toBeLessThan(0.25);
});

describe.each(["corner", "center"] as const)("feature with several large photos at the %s", (at) => {
  const layoutOf = (large?: number): Layout => ({ kind: "feature", at, ...(large === undefined ? {} : { large }) });
  const uncut = ({ heightLost, widthLost }: { heightLost: number; widthLost: number }) => Math.max(heightLost, widthLost);

  it("makes exactly those larger than all others, side by side, and cuts little off them", () => {
    for (const canvas of canvases)
      for (const count of [6, 7, 9, 12, 18, 24, 40, 60, 300])
        for (let large = 2; large <= Math.min(6, Math.floor(count / 3)); large++)
          for (let seed = 1; seed <= 2; seed++) {
            const placed = place(photos(count, 3 / 4, seed * 1000 + large), canvas, layoutOf(large));
            const label = `${large} of ${count} photos, seed ${seed}, ${canvas.width}x${canvas.height}`;
            const favourites = placed.slice(0, large), others = placed.slice(large);
            const smallest = Math.min(...favourites.map(({ area }) => area));
            expect(smallest / Math.max(...others.map(({ area }) => area)), label).toBeGreaterThan(count < 18 ? 1.1 : 1.4);
            expect(Math.max(...favourites.map(uncut)), label).toBeLessThan(0.35);
            // They fill the smallest rectangle around them, so no other photo is between them.
            const [left, top] = [Math.min(...favourites.map(({ x }) => x)), Math.min(...favourites.map(({ y }) => y))];
            const [right, bottom] = [Math.max(...favourites.map(({ x, width }) => x + width)), Math.max(...favourites.map(({ y, height }) => y + height))];
            const block = ((right - left) * (bottom - top)) / (canvas.width * canvas.height);
            expect(favourites.reduce((sum, { area }) => sum + area, 0) / block, label).toBeCloseTo(1, 3);
            expect(block, label).toBeLessThan(0.86);
            expect(placed.reduce((sum, { area }) => sum + area, 0), label).toBeCloseTo(1, 3);
          }
  });

  it("allows up to six and a third of the photos, whatever the number is", () => {
    const [few, many] = [photos(11, 1), photos(40, 1)];
    for (const tooMany of [4, 6, 1000, Infinity]) expect(place(few, canvases[1]!, layoutOf(tooMany))).toEqual(place(few, canvases[1]!, layoutOf(3)));
    expect(place(many, canvases[1]!, layoutOf(7))).toEqual(place(many, canvases[1]!, layoutOf(6)));
    for (const one of [1, 0, -3, 1.9, NaN]) expect(place(many, canvases[1]!, layoutOf(one)), String(one)).toEqual(place(many, canvases[1]!, layoutOf()));
    for (const count of [1, 2, 5]) expect(place(photos(count, 1), canvases[1]!, layoutOf(4))).toEqual(place(photos(count, 1), canvases[1]!, layoutOf()));
  });

  it("places photos of any shape and size", () => {
    const odd = [[1, 5000], [9000, 100], [0, 0], [NaN, 3], [1, 1], [5000, 1]].map(([width, height], i) => ({ id: String(i), width: width!, height: height! }));
    for (const canvas of [...canvases, { width: 4000, height: 100 }, { width: 100, height: 4000 }])
      for (const large of [2, 3, 6])
        for (const count of [18, 90]) {
          const placed = place([...odd, ...photos(count, 1)], canvas, layoutOf(large));
          for (const { x, y, width, height } of placed) {
            expect(Math.min(width, height)).toBeGreaterThan(0);
            expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
            expect(x + width).toBeLessThan(canvas.width + 0.1);
            expect(y + height).toBeLessThan(canvas.height + 0.1);
          }
        }
  });

  it("is as fast as with one", () => {
    for (const count of [30, 200, 1000]) {
      const input = photos(count, 3 / 4);
      expect(partOfAllowedTime(25, 6, () => place(input, canvases[1]!, layoutOf(6))), `${count} photos`).toBeLessThan(1);
    }
  });
});

/** Pairs of the first `large` photos that share a part of an edge, and not only a corner. */
function touchingPairs(placed: readonly { x: number; y: number; width: number; height: number }[], large: number): number {
  let pairs = 0;
  for (let i = 0; i < large; i++)
    for (let j = 0; j < i; j++) {
      const [one, other] = [placed[i]!, placed[j]!];
      const across = Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x);
      const down = Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y);
      if (Math.min(across, down) > -0.1 && Math.max(across, down) > 1) pairs++;
    }
  return pairs;
}

const sizes = [-100, -60, -31, 0, 31, 60, 100];
const areaOf = (placed: readonly { area: number }[], large: number) => placed.slice(0, large).reduce((sum, { area }) => sum + area, 0);
const contrastOf = (placed: readonly { area: number }[], large: number) =>
  Math.min(...placed.slice(0, large).map(({ area }) => area)) / Math.max(...placed.slice(large).map(({ area }) => area));

describe.each(["corner", "center", "spread"] as const)("size of the large photos, %s", (at) => {
  const layoutOf = (large: number, size?: number): Layout => ({ kind: "feature", at, large, ...(size !== undefined && { size }) });

  it("keeps every large photo clearly larger than every other one at every size", () => {
    for (const canvas of canvases)
      for (const count of [24, 60, 300])
        for (const large of [1, 2, 6])
          for (const size of sizes) {
            const placed = place(photos(count, 3 / 4, count + large), canvas, layoutOf(large, size));
            expect(contrastOf(placed, large), `${large} of ${count}, size ${size}, ${canvas.width}x${canvas.height}`).toBeGreaterThan(count < 40 ? 1.25 : 1.45);
          }
  });

  it("makes them smaller and larger than usual", () => {
    for (const canvas of canvases)
      for (const count of [60, 300])
        for (const large of [1, 3, 5]) {
          const input = photos(count, 3 / 4, count + large);
          const [least, usual, most] = [largeSizeLimits.min, 0, largeSizeLimits.max].map((size) => areaOf(place(input, canvas, layoutOf(large, size)), large)) as [number, number, number];
          const label = `${large} of ${count}, ${canvas.width}x${canvas.height}`;
          expect(least, label).toBeLessThan(usual * (count === 60 ? 0.95 : 0.8));
          expect(most, label).toBeGreaterThan(usual * 0.98);
        }
  });

  it("is the usual size with 0, and never beyond its ends", () => {
    for (const count of [2, 7, 24, 90]) {
      const at = (size?: number) => place(photos(count, 1), canvases[1]!, layoutOf(2, size));
      for (const none of [0, -0, NaN]) expect(at(none)).toEqual(at());
      for (const size of [1000, Infinity]) expect(at(size)).toEqual(at(largeSizeLimits.max));
      for (const size of [-1000, -Infinity]) expect(at(size)).toEqual(at(largeSizeLimits.min));
    }
  });

  it("places photos of any shape and size", () => {
    const odd = [[1, 5000], [9000, 100], [0, 0], [NaN, 3], [1, 1], [5000, 1]].map(([width, height], i) => ({ id: String(i), width: width!, height: height! }));
    for (const canvas of [canvases[0]!, { width: 4000, height: 100 }, { width: 100, height: 4000 }])
      for (const large of [2, 6])
        for (const size of [-100, 0, 100])
          for (const input of [odd.slice(0, 1), odd.slice(0, 2), odd, [...odd, ...photos(12, 1)], [...odd, ...photos(90, 1)], [...odd, ...photos(300, 1)]]) {
            const placed = place(input, canvas, layoutOf(large, size));
            const label = `${input.length} photos, ${large} large, size ${size}, ${canvas.width}x${canvas.height}`;
            expect(placed.reduce((sum, { area }) => sum + area, 0), label).toBeCloseTo(1, 3);
            for (const { x, y, width, height } of placed) {
              expect(Math.min(width, height), label).toBeGreaterThan(0);
              expect(Math.min(x, y), label).toBeGreaterThanOrEqual(0);
              expect(x + width, label).toBeLessThan(canvas.width + 0.1);
              expect(y + height, label).toBeLessThan(canvas.height + 0.1);
            }
          }
  });

  it.each([24, 31, 38, 45, 52, 59, 66, 73, 80])("never makes them smaller on the way up, or larger on the way down, from one step to the next, with %i photos", (count) => {
    for (let large = at === "spread" ? 2 : 1; large <= 6; large++) {
      const input = photos(count, 3 / 4, count + large);
      const canvas = canvases[(count + large) % canvases.length]!;
      let before = 0;
      for (let size: number = largeSizeLimits.min; size <= largeSizeLimits.max; size++) {
        const part = areaOf(place(input, canvas, layoutOf(large, size)), large);
        if (part < before * (1 - 1e-6)) expect.fail(`${large} of ${count} at size ${size}, ${canvas.width}x${canvas.height}: ${part} after ${before}`);
        before = part;
      }
    }
  });

  it("doesn't do that with swapped photos either", () => {
    for (const [count, large] of [[26, 4], [45, 3], [46, 5], [70, 6]] as const) {
      const input = photos(count, 3 / 4, count);
      // Each one is in the other's place.
      const swap = (one: number, other: number) => {
        const [first, second] = [input[one]!, input[other]!];
        input[one] = { ...second, placeShape: first.width / first.height };
        input[other] = { ...first, placeShape: second.width / second.height };
      };
      swap(0, count - 1);
      swap(2, count - 3);
      let before = 0;
      for (let size: number = largeSizeLimits.min; size <= largeSizeLimits.max; size++) {
        const part = areaOf(place(input, canvases[count % 4]!, layoutOf(large, size)), large);
        expect(part, `${large} of ${count} at size ${size}`).toBeGreaterThanOrEqual(before * (1 - 1e-6));
        before = part;
      }
    }
  });

  it("is the same whichever way the slider came", () => {
    for (const count of [24, 60, 150]) {
      const input = photos(count, 1);
      const alone = (size: number) => {
        place(photos(3, 1), canvases[1]!, layoutOf(1, 10)); // Another collage in between, so that nothing is left of this one.
        return place(input, canvases[1]!, layoutOf(4, size));
      };
      const expected = [-100, -40, 30, 100].map(alone);
      const dragged = [-100, -40, 30, 100].map((size) => place(input, canvases[1]!, layoutOf(4, size)));
      expect(dragged).toEqual(expected);
    }
  });

  /** What the slider goes through: the large photos' part of the canvas at every step there is. */
  const partsOf = (input: readonly Photo[], canvas: CanvasSize, large: number) => {
    const { min, max } = largeSizes(input, collageOf(canvas, layoutOf(large)));
    return { min, max, parts: Array.from({ length: max - min + 1 }, (_, i) => areaOf(place(input, canvas, layoutOf(large, min + i)), large)) };
  };

  it("changes them in every fifth of the slider, without a large jump", () => {
    let jumps = 0, sizes = 0;
    for (const canvas of canvases.slice(1))
      for (const [count, larges] of [[9, [1, 3]], [24, [1, 4]], [60, [1, 6]], [300, [1, 4]], [1000, [6]]] as const)
        for (const large of larges) {
          if (at === "spread" && large === 1) continue;
          const { min, max, parts } = partsOf(photos(count, 3 / 4, count + large), canvas, large);
          const label = `${large} of ${count}, ${canvas.width}x${canvas.height}`;
          expect(min, label).toBeGreaterThanOrEqual(largeSizeLimits.min);
          expect(max, label).toBeLessThanOrEqual(largeSizeLimits.max);
          for (let step = 20; step < parts.length; step += 20) expect(parts[step]! / parts[step - 20]!, `${label}, size ${min + step}`).toBeGreaterThan(1.04);
          for (let step = 1; step < parts.length; step++) {
            const growth = parts[step]! / parts[step - 1]!;
            expect(growth, `${label}, size ${min + step}`).toBeLessThan(count < 100 ? 1.6 : at === "spread" ? 1.4 : 1.3);
            if (growth > 1) sizes++;
            if (growth > 1.26) jumps++;
          }
          if (count >= 60) expect(max - min, label).toBeGreaterThanOrEqual(60);
          // Beyond its ends there is nothing more.
          expect(areaOf(place(photos(count, 3 / 4, count + large), canvas, layoutOf(large, largeSizeLimits.max)), large)).toBe(parts.at(-1));
          expect(areaOf(place(photos(count, 3 / 4, count + large), canvas, layoutOf(large, largeSizeLimits.min)), large)).toBe(parts[0]);
        }
    expect(jumps / sizes).toBeLessThan(0.05);
  });

  it("has no other sizes with one photo, or in other layouts", () => {
    const sizesFor = (count: number, layout: Layout) => largeSizes(photos(count, 1), { ...collageOf(canvases[0]!, layout), gap: 5, margin: 5 });
    for (const count of [0, 1]) expect(sizesFor(count, layoutOf(1))).toEqual({ min: 0, max: 0 });
    expect(sizesFor(40, { kind: "justified", rows: "auto" })).toEqual({ min: 0, max: 0 });
  });

  it("follows the slider with any number of photos, after all sizes were found once", () => {
    for (const [count, large] of [[24, 6], [36, 6], [60, 4], [1000, 6]] as const) {
      const input = photos(count, 3 / 4);
      const canvas = canvases[1]!;
      place(input, canvas, layoutOf(large, 1));
      expect(partOfAllowedTime(25, 9, (run) => place(input, canvas, layoutOf(large, run * 25 - 100))), `${large} of ${count}`).toBeLessThan(1);
    }
  });

  it("shows the first step soon, also before any size was found", () => {
    for (const [count, layout] of [[24, layoutOf(3, 20)], [60, layoutOf(3, 20)], [1000, layoutOf(3, 20)], [1000, { kind: "feature", at: "center", size: 20 }]] as const) {
      const inputs = Array.from({ length: 9 }, (_, i) => photos(count, 3 / 4, i + 101));
      expect(partOfAllowedTime(50, 9, (run) => place(inputs[run]!, canvases[1]!, layout)), `${count} photos`).toBeLessThan(1);
    }
  });

  it.runIf(at === "spread")("shows the first step soon also with large photos among few others, once the usual size is there", () => {
    for (const [count, large] of [[36, 6], [30, 5], [18, 6]] as const) {
      const inputs = Array.from({ length: 9 }, (_, i) => photos(count, 3 / 4, i + 101));
      for (const input of inputs) place(input, canvases[1]!, layoutOf(large));
      expect(partOfAllowedTime(40, 9, (run) => place(inputs[run]!, canvases[1]!, layoutOf(large, 20))), `${large} of ${count}`).toBeLessThan(1);
    }
  });

  it("still knows its sizes after the previews of all presets were drawn", () => {
    const input = photos(1000, 3 / 4);
    const collage = collageOf(canvases[1]!, layoutOf(1));
    const expected = largeSizes(input, collage);
    for (let i = 0; i < 40; i++) place(photos(12, 3 / 4), { width: 1200 + i * 10, height: 1200 }, layoutOf(1, -40));
    expect(largeSizesFor(input, collage).next()).toEqual({ done: true, value: expected });
  });

  it("finds its sizes in short parts, and a layout in between uses them and finds the rest", () => {
    for (const [count, large] of [[24, 6], [36, 6], [60, 4], [1000, 6]] as const) {
      const collage = collageOf(canvases[1]!, layoutOf(large));
      const searches = [1, 2, 3].map((seed) => largeSizesFor(photos(count, 3 / 4, seed), collage));
      for (let [i, isDone] = [0, false]; !isDone; i++) expect(partOfAllowedTime(10, 3, (run) => {
        isDone = searches[run]!.next().done!;
      }), `part ${i} for ${large} of ${count}`).toBeLessThan(5);

      const input = photos(count, 3 / 4);
      const expected = largeSizes(input, collage);
      const atEnd = place(input, collage.canvas, layoutOf(large, largeSizeLimits.max));
      for (let i = 0; i < 60; i++) largeSizes(photos(3, 1 + i / 100), collage); // So that nothing is left of this one.
      const search = largeSizesFor(input, collage);
      for (let parts = 0; parts < 3; parts++) expect(search.next().done).toBe(false);
      expect(place(input, collage.canvas, layoutOf(large, largeSizeLimits.max))).toEqual(atEnd);
      expect(search.next()).toEqual({ done: true, value: expected });
    }
  });
});

describe("the slider for the size of the large photos", () => {
  /** The longest way on it that changes nothing, and how much the large photos grow at most in one step. */
  const slide = (input: readonly Photo[], canvas: CanvasSize, layout: Layout & { readonly kind: "feature" }, large: number) => {
    const { min, max } = largeSizes(input, collageOf(canvas, layout));
    let same = 0, longest = 0, growth = 1, before = 0;
    for (let size = min; size <= max; size++) {
      const part = areaOf(place(input, canvas, { ...layout, size }), large);
      if (size > min) {
        expect(part, `size ${size}`).toBeGreaterThanOrEqual(before * (1 - 1e-6));
        same = part > before * (1 + 1e-6) ? 0 : same + 1;
        longest = Math.max(longest, same);
        growth = Math.max(growth, part / before);
      }
      before = part;
    }
    return { longest, growth };
  };

  it("has no long way on which nothing changes where a row of small photos would be tiny", () => {
    const { longest } = slide(photos(121, 3 / 4, 7919 + 121), { width: 1000, height: 4000 }, { kind: "feature", at: "spread", large: 6 }, 6);
    expect(longest).toBeLessThan(25);
  });

  it("has none either after another photo took the place of the large one", () => {
    for (const [at, count, seed, canvas] of [["corner", 14, 2, 1], ["corner", 7, 2, 2], ["center", 14, 1, 1], ["center", 7, 1, 2], ["center", 14, 2, 2], ["center", 7, 2, 3]] as const) {
      const input = photos(count, 3 / 4, seed * 7919 + count);
      const [first, last] = [input[0]!, input[count - 1]!];
      [input[0], input[count - 1]] = [{ ...last, placeShape: first.width / first.height }, { ...first, placeShape: last.width / last.height }];
      expect(slide(input, canvases[canvas]!, { kind: "feature", at }, 1).longest, `${at}, ${count} photos, seed ${seed}`).toBeLessThan(30);
    }
  });

  it("looks harder for a size in between before the large photos jump", () => {
    for (const [count, large, seed, canvas, most] of [[14, 1, 2, { width: 2000, height: 2000 }, 1.55], [21, 3, 2, { width: 2000, height: 2000 }, 1.45], [100, 3, 1, { width: 1000, height: 4000 }, 1.5], [60, 1, 1, { width: 1000, height: 4000 }, 2]] as const)
      expect(slide(photos(count, 3 / 4, seed * 7919 + count), canvas, { kind: "feature", at: "center", large }, large).growth, `${large} of ${count}`).toBeLessThan(most);
  });
});

it.each([["corner", 2.4], ["center", 2.4], ["spread", 2.1]] as const)("four large photos of 300 at the %s leave the others large enough on a poster of 50 x 70 cm", (at, least) => {
  for (let seed = 1; seed <= 6; seed++) {
    const placements = placePhotos(photos(300, 3 / 4, seed * 77), { canvas: { width: 5000, height: 7000 }, layout: { kind: "feature", at, large: 4, size: largeSizeLimits.min }, gap: 10, margin: 160, cornerRadius: 0, background: [1, 1, 1, 1] });
    const heights = Array.from({ length: 296 }, (_, i) => placements[(i + 4) * 4 + 3]! / 100).sort((one, other) => one - other);
    expect(heights[0], `seed ${seed}`).toBeGreaterThan(least);
    expect(heights[29], `nine of ten, seed ${seed}`).toBeGreaterThan(2.45);
  }
});

describe("spread large photos", () => {
  const layoutOf = (large: number, size = 0): Layout => ({ kind: "feature", at: "spread", large, size });

  it("don't touch when there are others to put between them", () => {
    for (const [count, larges] of [[8, [2]], [12, [2, 3]], [18, [2, 3, 4]], [24, [2, 3, 4, 5]], [40, [2, 4, 6]], [60, [2, 5, 6]], [300, [2, 3, 6]]] as const)
      for (const [i, large] of larges.entries())
        for (const canvas of [canvases[i % 4]!, canvases[(i + 2) % 4]!])
          for (const size of [-100, 0, 100])
            expect(touchingPairs(place(photos(count, 3 / 4, count + large), canvas, layoutOf(large, size)), large), `${large} of ${count}, size ${size}, ${canvas.width}x${canvas.height}`).toBe(0);
  });

  it("hardly ever touch with three others for each, and mostly don't with two", () => {
    // Sometimes every arrangement that keeps them apart cuts a photo by more than a third, or leaves a large one hardly larger than another.
    for (const [others, most] of [[3, 0.05], [2, 0.36]] as const) {
      let touching = 0, all = 0;
      for (const canvas of [...canvases, { width: 2000, height: 3000 }])
        for (const large of [2, 3, 4, 5])
          for (const seed of [1, 2]) {
            all++;
            if (touchingPairs(place(photos(large * (others + 1), 4 / 3, seed * 7919 + large), canvas, layoutOf(large)), large) > 0) touching++;
          }
      expect(touching / all, `${others} others for each`).toBeLessThan(most);
    }
    // Only the corners of the large ones meet here.
    const alike = Array.from({ length: 12 }, (_, i) => ({ id: String(i), width: 4000, height: 3000 }));
    expect(touchingPairs(place(alike, { width: 2000, height: 3000 }, layoutOf(4)), 4)).toBe(0);
  });

  it("leave no row of the others tiny, at any size", () => {
    for (const [count, large] of [[60, 6], [100, 3], [100, 6], [191, 6]] as const)
      for (const canvas of canvases)
        for (const seed of [1, 2, 3]) {
          const input = photos(count, 3 / 4, seed * 7919 + count);
          for (let size: number = largeSizeLimits.min; size <= largeSizeLimits.max; size += 20) {
            const lengths = place(input, canvas, layoutOf(large, size)).slice(large).map(({ area }) => Math.sqrt(area)).sort((a, b) => a - b);
            expect(lengths[0]! / lengths[lengths.length >> 1]!, `${large} of ${count}, size ${size}, ${canvas.width}x${canvas.height}, seed ${seed}`).toBeGreaterThan(0.5);
          }
        }
  });

  it("keep their other sizes where the slider ends before a row gets tiny, as kept collages have them", () => {
    const input = photos(100, 3 / 4, 3 * 7919 + 100);
    expect(largeSizes(input, collageOf(canvases[1]!, layoutOf(6)))).toEqual({ min: -40, max: 83 });
    [0.2892, 0.3379, 0.5362, 0.6155, 0.6155].forEach((part, i) => expect(areaOf(place(input, canvases[1]!, layoutOf(6, (i + 1) * 20)), 6)).toBeCloseTo(part, 3));
  });

  it("are all over the canvas", () => {
    for (const canvas of canvases)
      for (const count of [24, 60, 300]) {
        const placed = place(photos(count, 3 / 4, count), canvas, layoutOf(4)).slice(0, 4);
        const parts = placed.map(({ x, y, width, height }) => `${x + width / 2 > canvas.width / 2} ${y + height / 2 > canvas.height / 2}`);
        // One in each quarter, or in a row on a wide canvas.
        const along = canvas.width >= canvas.height ? placed.map(({ x, width }) => (x + width / 2) / canvas.width) : placed.map(({ y, height }) => (y + height / 2) / canvas.height);
        expect(new Set(parts).size === 4 || Math.max(...along) - Math.min(...along) > 0.55, `${count} photos, ${canvas.width}x${canvas.height}`).toBe(true);
        for (const half of [along.filter((middle) => middle < 0.5), along.filter((middle) => middle >= 0.5)]) expect(half.length, `${count} photos`).toBe(2);
      }
  });

  it("have others on all four sides among many", () => {
    for (const canvas of canvases)
      for (const { x, y, width, height } of place(photos(300, 3 / 4), canvas, layoutOf(4)).slice(0, 4)) {
        expect(Math.min(x, y)).toBeGreaterThan(1);
        expect(x + width).toBeLessThan(canvas.width - 1);
        expect(y + height).toBeLessThan(canvas.height - 1);
      }
  });

  it("are in the same places every time", () => {
    for (const count of [9, 24, 90]) expect(place(photos(count, 1), canvases[1]!, layoutOf(3))).toEqual(place(photos(count, 1), canvases[1]!, layoutOf(3)));
  });

  it("are like in the middle when there is only one", () => {
    for (const count of [1, 2, 5, 30]) expect(place(photos(count, 1), canvases[1]!, layoutOf(1))).toEqual(place(photos(count, 1), canvases[1]!, { kind: "feature", at: "center" }));
  });

  it("lose little, also among few", () => {
    const lost: number[] = [];
    for (const canvas of canvases)
      for (const count of [9, 12, 18, 24, 40, 60])
        for (const large of [2, 3]) lost.push(...place(photos(count, 3 / 4, count + large), canvas, layoutOf(large)).map(({ heightLost, widthLost }) => Math.max(heightLost, widthLost)));
    expect(at90(lost)).toBeLessThan(0.4);
  });

  it("cut no other photo by more than a third, at any size and with any title", () => {
    for (const [i, canvas] of [...canvases, { width: 1200, height: 1500 }].entries())
      for (const count of [13, 18, 25, 31, 60])
        for (let large = 2 + (i % 2); large <= Math.min(6, Math.floor(count / 3)); large += 2) {
          const input = photos(count, 3 / 4, count * 7 + large);
          for (const [size, title] of [[-100, 0], [0, 0], [100, 0], [0, 0.1], [0, 0.2]] as const) {
            const others = place(input, canvas, layoutOf(large, size), title).slice(large);
            const lost = Math.max(...others.map(({ heightLost, widthLost }) => Math.max(heightLost, widthLost)));
            expect(lost, `${large} of ${count}, size ${size}, title ${title}, ${canvas.width}x${canvas.height}`).toBeLessThan(0.345);
          }
        }
  });

  it("stay where they are when a title is added", () => {
    let stays = 0, all = 0;
    for (const canvas of canvases)
      for (const count of [13, 25, 60])
        for (let large = 2; large <= Math.min(6, Math.floor(count / 3)); large += 2) {
          const input = photos(count, 3 / 4, count * 7 + large);
          const middles = (title: number) => place(input, canvas, layoutOf(large), title)
            .map(({ x, y, width, height }) => [(x + width / 2) / canvas.width, (y + height / 2 - title * canvas.height) / (1 - title) / canvas.height] as const);
          const before = middles(0);
          for (const title of [0.05, 0.15]) {
            all++;
            const after = middles(title);
            if (before.every(([x, y], i) => Math.hypot(after[i]![0] - x, after[i]![1] - y) < 0.12)) stays++;
          }
        }
    expect(stays / all).toBeGreaterThan(0.9);
  });

  it("never get smaller, not even one of them, towards the larger end", () => {
    for (const canvas of canvases)
      for (const count of [18, 25, 31, 60])
        for (const large of [2, 4, 6]) {
          const input = photos(count, 3 / 4, count * 7 + large);
          let before: readonly number[] = [];
          for (let size: number = largeSizeLimits.min; size <= largeSizeLimits.max; size += 5) {
            const now = place(input, canvas, layoutOf(large, size)).slice(0, large).map(({ area }) => area);
            before.forEach((area, i) => expect(now[i], `${large} of ${count}, photo ${i}, size ${size}, ${canvas.width}x${canvas.height}`).toBeGreaterThan(area * 0.985));
            before = now;
          }
        }
  });
});
