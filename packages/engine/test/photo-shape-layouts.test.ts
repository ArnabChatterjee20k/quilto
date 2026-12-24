import { describe, expect, it } from "vitest";
import { placePhotos } from "../src/index.ts";
import type { CanvasSize, Collage, Layout, Photo } from "../src/index.ts";
import { partOfAllowedTime } from "./timing.ts";

interface Rect { x: number; y: number; width: number; height: number }

const collage = (canvas: CanvasSize, layout: Layout, gap = 0, margin = 0): Collage => ({
  canvas, layout, gap, margin, cornerRadius: 0, background: [1, 1, 1, 1],
});

/** Repeatable photos in common camera and phone shapes. */
function photos(count: number, seed = 1): Photo[] {
  const shapes = [4 / 3, 3 / 4, 3 / 2, 4 / 3, 2 / 3, 1, 3 / 4, 9 / 16, 16 / 9, 4 / 3];
  let state = seed;
  return Array.from({ length: count }, (_, i) => {
    state = (state * 48271) % 2147483647;
    return { id: String(i), width: 3000 * shapes[state % shapes.length]!, height: 3000 };
  });
}

function place(input: readonly Photo[], settings: Collage): Rect[] {
  const placements = placePhotos(input, settings);
  expect(placements).toHaveLength(input.length * 4);
  return input.map((_, i) => ({
    x: placements[i * 4]!, y: placements[i * 4 + 1]!, width: placements[i * 4 + 2]!, height: placements[i * 4 + 3]!,
  }));
}

/**
 * Cuts the area at a gap that runs all the way across, again and again, until every piece is one
 * photo that fills it exactly. That only works without holes, overlaps, uneven gaps or loose edges.
 */
function expectFilled(rects: Rect[], area: Rect, gap: number, tolerance: number): void {
  const pending = [{ rects, area }];
  while (pending.length > 0) {
    const piece = pending.pop()!;
    if (piece.rects.length === 1) {
      const rect = piece.rects[0]!;
      if (!(rect.width > 0 && rect.height > 0)) expect.fail(`empty rectangle ${JSON.stringify(rect)}`);
      for (const side of ["x", "y", "width", "height"] as const)
        if (!(Math.abs(rect[side] - piece.area[side]) <= tolerance))
          expect.fail(`${JSON.stringify(rect)} should fill ${JSON.stringify(piece.area)}`);
      continue;
    }
    const parts = cutAtGaps(piece.rects, piece.area, "x", "width", gap, tolerance)
      ?? cutAtGaps(piece.rects, piece.area, "y", "height", gap, tolerance);
    if (!parts) return expect.fail(`no clean cut through ${piece.rects.length} photos in ${JSON.stringify(piece.area)}`);
    pending.push(...parts);
  }
}

function cutAtGaps(rects: Rect[], area: Rect, start: "x" | "y", length: "width" | "height", gap: number, tolerance: number) {
  const sorted = [...rects].sort((a, b) => a[start] - b[start]);
  const parts: { rects: Rect[]; area: Rect }[] = [];
  let from = 0;
  let partStart = area[start];
  let end = -Infinity;
  sorted.forEach((rect, i) => {
    if (i > from && rect[start] >= end + gap - tolerance) {
      parts.push({ rects: sorted.slice(from, i), area: { ...area, [start]: partStart, [length]: end - partStart } });
      from = i;
      partStart = end + gap;
    }
    end = Math.max(end, rect[start] + rect[length]);
  });
  if (from === 0) return null;
  parts.push({ rects: sorted.slice(from), area: { ...area, [start]: partStart, [length]: area[start] + area[length] - partStart } });
  return parts;
}

const inside = (canvas: CanvasSize, margin: number): Rect => ({
  x: margin, y: margin, width: canvas.width - margin * 2, height: canvas.height - margin * 2,
});

/** The part of each photo that is cut off, 0 to 1, smallest first. */
function crops(input: readonly Photo[], rects: readonly Rect[]): number[] {
  return rects
    .map((rect, i) => {
      const stretch = rect.width / rect.height / (input[i]!.width / input[i]!.height);
      return 1 - Math.min(stretch, 1 / stretch);
    })
    .sort((a, b) => a - b);
}

const thinnest = (rects: readonly Rect[]) =>
  rects.reduce((most, { width, height }) => Math.max(most, width / height, height / width), 0);

const square = { width: 2000, height: 2000 };
const wide = { width: 1920, height: 1080 };
const tall = { width: 1080, height: 1920 };
const extreme = [{ width: 20000, height: 100 }, { width: 100, height: 20000 }];
const counts = [1, 2, 3, 4, 5, 7, 8, 9, 13, 23, 97, 200, 1000, 5000];
const autoLayouts: Layout[] = [{ kind: "justified", rows: "auto" }, { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 1 }, { kind: "feature", at: "corner" }];
const layouts: Layout[] = [
  ...autoLayouts,
  ...[1, 3, 32, 9999].flatMap((count): Layout[] => [{ kind: "justified", rows: count }, { kind: "masonry", columns: count }]),
  { kind: "mosaic", seed: 2 }, { kind: "mosaic", seed: -7.5 }, { kind: "mosaic", seed: NaN },
  { kind: "feature", at: "center" },
];
const brokenPhotos: Photo[] = [
  [0, 0], [NaN, 100], [100, NaN], [-4, 3], [Infinity, 10], [10, Infinity], [Infinity, Infinity], [1, 5000], [5000, 1], [1e-300, 1e300], [400, 300],
].map(([width, height], i) => ({ id: String(i), width: width!, height: height! }));

describe.each(["justified", "masonry", "mosaic", "feature"] as const)("%s", (kind) => {
  const ofKind = layouts.filter((layout) => layout.kind === kind);
  const auto = autoLayouts.find((layout) => layout.kind === kind)!;

  it("fills the canvas inside the margin with one gap everywhere", () => {
    for (const canvas of [square, wide, tall, ...extreme])
      for (const count of counts)
        for (const layout of ofKind)
          expectFilled(place(photos(count), collage(canvas, layout, 0.01, 5)), inside(canvas, 5), 0.01, Math.max(canvas.width, canvas.height) * 4e-7);
    for (const canvas of [square, wide, tall])
      for (const count of counts.filter((count) => count <= 1000))
        expectFilled(place(photos(count), collage(canvas, auto, 6, 40)), inside(canvas, 40), 6, 0.01);
  });

  it("returns nothing for no photos", () => {
    for (const layout of ofKind) expect(placePhotos([], collage(square, layout, 5, 5))).toHaveLength(0);
  });

  it("fills the canvas whatever the photo sizes are", () => {
    for (const broken of [...brokenPhotos.map((photo) => [photo]), ...brokenPhotos.map((photo) => [photo, ...photos(9)]), brokenPhotos])
      for (const canvas of [square, ...extreme])
        for (const layout of ofKind)
          expectFilled(place(broken, collage(canvas, layout, 0.5, 5)), inside(canvas, 5), 0.5, 0.01);
  });

  it("shrinks oversized gaps and margins, so no photo gets thinner than the gap", () => {
    for (const canvas of [square, wide, ...extreme])
      // More photos in a few rows of an extreme canvas are thinner than 32-bit floats can place exactly.
      for (const count of counts.filter((count) => count <= 200))
        for (const layout of ofKind)
          for (const size of [30, 500, 1e6, Infinity]) {
            const margin = Math.min(size, Math.min(canvas.width, canvas.height) * 0.45);
            const rects = place(photos(count), collage(canvas, layout, size, size));
            const tolerance = Math.max(canvas.width, canvas.height) * 4e-7;
            // The gap that was used: the distance from a photo's edge to the closest one to its right or below.
            const area = inside(canvas, margin);
            const gap = count === 1 ? 0 : usedGap(rects, tolerance);
            expect(gap).toBeLessThanOrEqual(size + tolerance);
            const thinnestSide = rects.reduce((least, rect) => Math.min(least, rect.width, rect.height), Infinity);
            expect(gap).toBeLessThanOrEqual(thinnestSide + tolerance);
            expectFilled(rects, area, gap, tolerance);
          }
  });

  it("stays finite and non-negative for unusable lengths", () => {
    for (const bad of [0, -10, NaN, Infinity, 1e39])
      for (const layout of ofKind)
        for (const settings of [
          collage({ width: bad, height: 500 }, layout, 5, 5), collage({ width: 500, height: bad }, layout, 5, 5),
          collage({ width: bad, height: bad }, layout, 5, 5), collage(square, layout, bad, bad),
        ]) expect(placePhotos(photos(30), settings).every((value) => value >= 0 && Number.isFinite(value))).toBe(true);
  });

  it("crops little and never makes slivers of ordinary photos", () => {
    for (const canvas of [square, wide, tall])
      for (const [count, median, worst] of [[23, 0.25, 0.6], [200, 0.15, 0.6], [1000, 0.15, 0.6]] as const)
        for (let seed = 1; seed <= 10; seed++) {
          const input = photos(count, seed);
          const layout = auto.kind === "mosaic" ? { ...auto, seed } : auto;
          const rects = place(input, collage(canvas, layout));
          const sorted = crops(input, rects);
          expect(sorted[count >> 1], `median, ${count} photos`).toBeLessThan(median);
          expect(sorted.at(-1), `worst, ${count} photos`).toBeLessThan(worst);
          expect(thinnest(rects)).toBeLessThan(4);
        }
  });

  it("still crops little inside a wide margin", () => {
    const input = photos(60);
    for (const margin of [300, 450]) {
      const sorted = crops(input, place(input, collage(wide, auto, 0, margin)));
      expect(sorted[30], `margin ${margin}`).toBeLessThan(0.2);
    }
  });

  it("leaves each photo at least half its width and height, however large the gap", () => {
    for (const canvas of [square, wide, tall])
      for (const count of [2, 9, 60, 200]) {
        const input = photos(count);
        const without = place(input, collage(canvas, auto));
        place(input, collage(canvas, auto, Infinity)).forEach((rect, i) => {
          expect(rect.width / without[i]!.width).toBeGreaterThan(0.499);
          expect(rect.height / without[i]!.height).toBeGreaterThan(0.499);
        });
      }
  });

  it("keeps the arrangement while the gap changes and the margin moves a little", () => {
    const input = photos(60);
    const centers = (gap: number, margin: number) =>
      place(input, collage(wide, auto, gap, margin)).map((rect) => [
        (rect.x + rect.width / 2 - margin) / (wide.width - margin * 2),
        (rect.y + rect.height / 2 - margin) / (wide.height - margin * 2),
      ] as const);
    const before = centers(0, 0);
    for (const [gap, margin] of [[1, 0], [8, 0], [20, 0], [8, 10], [8, 25]] as const) {
      const moves = centers(gap, margin).map(([x, y], i) => Math.max(Math.abs(x - before[i]![0]), Math.abs(y - before[i]![1])));
      expect(Math.max(...moves)).toBeLessThan(0.03);
    }
  });

  // The others go around the large photo, so no order runs from top to bottom.
  it.skipIf(kind === "feature")("follows the photo order roughly from top to bottom", () => {
    const rects = place(photos(1000), collage(square, auto));
    const furthest = rects.reduce((most, rect, i) => Math.max(most, Math.abs((rect.y + rect.height / 2) / 2000 - i / 1000)), 0);
    expect(furthest).toBeLessThan(0.15);
  });

  it("places 1,000 photos far inside one frame", () => {
    const input = photos(1000);
    const part = partOfAllowedTime(10, 10, (run) => placePhotos(input, collage({ width: 4000, height: 3000 }, auto, 4, 20 + run)));
    expect(part).toBeLessThan(1);
  });
});

function usedGap(rects: readonly Rect[], tolerance: number): number {
  const first = rects[0]!;
  let gap = Infinity;
  for (const rect of rects) {
    const overlapsDown = rect.y < first.y + first.height && rect.y + rect.height > first.y;
    const overlapsAcross = rect.x < first.x + first.width && rect.x + rect.width > first.x;
    const right = rect.x - first.x - first.width;
    const below = rect.y - first.y - first.height;
    if (overlapsDown && right > -tolerance) gap = Math.min(gap, right);
    if (overlapsAcross && below > -tolerance) gap = Math.min(gap, below);
  }
  return Math.max(0, gap);
}

it("justified uses the requested rows, in reading order, and rounds or ignores unusable counts", () => {
  const input = photos(40);
  const tops = (rows: number | "auto") => place(input, collage(square, { kind: "justified", rows })).map((rect) => rect.y);
  for (let rows = 1; rows <= 40; rows++) {
    const y = tops(rows);
    expect(new Set(y).size).toBe(rows);
    expect(y).toEqual([...y].sort((a, b) => a - b));
  }
  expect(tops(6.9)).toEqual(tops(6));
  expect(tops(Infinity)).toEqual(tops(40));
  for (const rows of [0, -3, 0.5, NaN, -Infinity]) expect(tops(rows)).toEqual(tops("auto"));
});

it("justified keeps auto rows about equally tall", () => {
  for (const canvas of [square, wide, tall]) {
    const spreads = Array.from({ length: 20 }, (_, i) => {
      const heights = place(photos(200, i + 1), collage(canvas, { kind: "justified", rows: "auto" })).map((rect) => rect.height);
      return Math.max(...heights) / Math.min(...heights);
    }).sort((a, b) => a - b);
    expect(spreads[10], "median").toBeLessThan(1.5);
    expect(spreads.at(-1), "worst").toBeLessThan(2.5);
  }
});

it("justified keeps rows about equally tall with 2 to 60 photos, and still crops little", () => {
  for (const canvas of [square, wide, tall, { width: 3000, height: 2000 }, { width: 3000, height: 1000 }]) {
    // Few photos leave few row counts to choose from: on a 3:1 canvas, 5 to 9 photos lose a third either way.
    for (const [fewest, most, worst, median] of [[2, 4, 1.7, 0.4], [5, 9, 1.5, 0.35], [10, 60, 1.4, 0.15]] as const) {
      const allCrops: number[] = [];
      for (let count = fewest; count <= most; count++)
        for (let seed = 1; seed <= 10; seed++) {
          const input = photos(count, seed * 1000);
          const rects = place(input, collage(canvas, { kind: "justified", rows: "auto" }));
          const heights = rects.map((rect) => rect.height);
          expect(Math.max(...heights) / Math.min(...heights), `${count} photos, seed ${seed}`).toBeLessThan(worst);
          allCrops.push(...crops(input, rects));
        }
      allCrops.sort((a, b) => a - b);
      expect(allCrops[allCrops.length >> 1], `median crop, ${fewest} to ${most} photos`).toBeLessThan(median);
      if (fewest === 10) expect(allCrops.at(-1), "worst crop, 10 to 60 photos").toBeLessThan(0.35);
    }
  }
});

it("justified makes up half of each row's difference by cropping, the other half by height", () => {
  for (const rows of ["auto", 3] as const)
    for (let seed = 1; seed <= 20; seed++) {
      const input = photos(17, seed * 1000);
      // How far a row's photos are stretched sideways, divided by the row's height, is the same in every row.
      const shares = place(input, collage(wide, { kind: "justified", rows })).map(
        (rect, i) => rect.width / rect.height / (input[i]!.width / input[i]!.height) / rect.height);
      expect(Math.max(...shares) / Math.min(...shares), `${rows} rows, seed ${seed}`).toBeCloseTo(1, 3);
    }
});

it("justified weighs cropping against even rows when it picks the row count", () => {
  const rowCount = (canvas: CanvasSize, ...ratios: number[]) => {
    const input = ratios.map((ratio, i) => ({ id: String(i), width: ratio * 3000, height: 3000 }));
    return new Set(place(input, collage(canvas, { kind: "justified", rows: "auto" })).map((rect) => rect.y)).size;
  };
  // Another row would crop less here, but make some rows 1.5 to 2.4 times as tall as others.
  expect(rowCount(square, 2 / 3, 3 / 2)).toBe(1);
  expect(rowCount({ width: 3000, height: 2000 }, 5, 1, 5, 3 / 4)).toBe(2);
  // Here two rows crop enough less to make up for differing 1.4 times.
  expect(rowCount(square, 3 / 4, 3 / 2)).toBe(2);
});

it("justified keeps requested rows about equally tall too", () => {
  for (let seed = 1; seed <= 20; seed++)
    for (const rows of [2, 3, 5]) {
      const heights = place(photos(30, seed * 1000), collage(wide, { kind: "justified", rows })).map((rect) => rect.height);
      expect(new Set(heights).size).toBeLessThanOrEqual(rows);
      expect(Math.max(...heights) / Math.min(...heights), `${rows} rows, seed ${seed}`).toBeLessThan(1.2);
    }
});

it("masonry uses the requested columns, equally wide, and rounds or ignores unusable counts", () => {
  const input = photos(40);
  const at = (columns: number | "auto") => place(input, collage(square, { kind: "masonry", columns }, 3));
  for (let columns = 1; columns <= 40; columns++) {
    const rects = at(columns);
    expect(new Set(rects.map((rect) => rect.x)).size).toBe(columns);
    rects.forEach((rect) => expect(rect.width).toBeCloseTo((2000 - 3 * (columns - 1)) / columns, 2));
  }
  expect(at(6.9)).toEqual(at(6));
  expect(at(Infinity)).toEqual(at(40));
  for (const columns of [0, -3, 0.5, NaN, -Infinity]) expect(at(columns)).toEqual(at("auto"));
});

it("mosaic arranges three to five photos differently for seeds next to each other, and crops hardly more for it", () => {
  for (const canvas of [square, wide, { width: 1080, height: 1920 }])
    for (const [count, fewest] of [[3, 2], [4, 3], [5, 4]] as const) {
      let ways = 0;
      let most = 0;
      for (let set = 1; set <= 20; set++) {
        const input = photos(count, set * 1000);
        /** Of the photos' height, on average. */
        const lost = (rects: Rect[]) => rects.reduce((sum, { width, height }, i) => sum + 1 - Math.min(1, input[i]!.width / input[i]!.height / (width / height)), 0) / count;
        const arranged = Array.from({ length: 6 }, (_, seed) => place(input, collage(canvas, { kind: "mosaic", seed })));
        ways += new Set(arranged.map((rects) => JSON.stringify(rects.map(({ x, y }) => [Math.round((x * 20) / canvas.width), Math.round((y * 20) / canvas.height)])))).size / 20;
        most = Math.max(most, ...arranged.map(lost));
      }
      expect(ways, `${count} photos, ${canvas.width}x${canvas.height}`).toBeGreaterThan(fewest);
      expect(most, `${count} photos, ${canvas.width}x${canvas.height}`).toBeLessThan(0.45);
    }
});

describe("mosaic of two to five photos", () => {
  let state = 11;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const usual = [4 / 3, 3 / 4, 3 / 2, 4 / 3, 2 / 3, 1, 3 / 4, 9 / 16, 16 / 9, 4 / 3];
  const photosWith = (shapes: readonly number[]): Photo[] => shapes.map((shape, i) => ({ id: String(i), width: shape * 3000, height: 3000 }));
  /** The least area of an even share, and the most that is cut off one photo. */
  const extremes = (input: readonly Photo[], canvas: CanvasSize, seed: number) => {
    const cells = place(input, collage(canvas, { kind: "mosaic", seed }));
    return {
      smallest: (Math.min(...cells.map(({ width, height }) => width * height)) / (canvas.width * canvas.height)) * input.length,
      mostLost: Math.max(...cells.map(({ width, height }, i) => {
        const stretch = width / height / (input[i]!.width / input[i]!.height);
        return 1 - Math.min(stretch, 1 / stretch);
      })),
    };
  };
  const canvases = [square, { width: 2400, height: 1600 }, { width: 1080, height: 1350 }, { width: 1080, height: 1920 }, { width: 1920, height: 1080 }, { width: 3000, height: 1500 }];

  it("cuts off at most half of any photo where that is possible", () => {
    // A 16:9 photo stood upright here and lost two thirds.
    expect(extremes(photosWith([1.5, 1.33, 1, 1.78]), square, 3).mostLost).toBeLessThanOrEqual(0.5);
    for (const count of [3, 4, 5]) {
      let over = 0;
      for (let i = 0; i < 300; i++) if (extremes(photosWith(Array.from({ length: count }, () => usual[Math.floor(random() * 10)]!)), canvases[i % 6]!, i).mostLost > 0.5) over++;
      // Three can all be upright on a wide canvas.
      expect(over, `${count} photos`).toBeLessThanOrEqual(count === 3 ? 3 : 0);
    }
  });

  it("makes no photo tiny, unless a photo would lose half", () => {
    for (let i = 0; i < 600; i++) {
      const input = photosWith(Array.from({ length: 2 + (i % 4) }, () => Math.exp(random() * 2.8 - 1.4)));
      const canvas = canvases[Math.floor(random() * 6)]!;
      // The first and the last one have traded places.
      const [first, last] = [input[0]!, input.at(-1)!];
      const swapped = [{ ...last, placeShape: first.width / 3000 }, ...input.slice(1, -1), { ...first, placeShape: last.width / 3000 }];
      for (const as of [input, swapped]) {
        const { smallest, mostLost } = extremes(as, canvas, i);
        // Evening out stops at the first step below the limit, so the photo that loses most can be up to one step from it.
        if (smallest < 0.3999 && mostLost < 0.3) expect.fail(`${as.map(({ width }) => width / 3000)} on ${canvas.width}x${canvas.height}, seed ${i}: ${smallest} of an even share, ${mostLost} lost`);
      }
    }
    let tiny = 0;
    for (let i = 0; i < 600; i++) if (extremes(photosWith(Array.from({ length: 2 + (i % 4) }, () => usual[Math.floor(random() * 10)]!)), canvases[i % 6]!, i).smallest < 0.3999) tiny++;
    expect(tiny).toBeLessThan(12); // Without evening out, more than one in four.
  });

  it("cuts off more than half of swapped photos only seldom", () => {
    let state = 5;
    const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
    let over = 0;
    for (let i = 0; i < 300; i++) {
      const input = photosWith(Array.from({ length: 2 + (i % 4) }, () => usual[Math.floor(random() * 10)]!));
      const [first, last] = [input[0]!, input.at(-1)!];
      const swapped = [{ ...last, placeShape: first.width / 3000 }, ...input.slice(1, -1), { ...first, placeShape: last.width / 3000 }];
      if (extremes(swapped, canvases[Math.floor(random() * 6)]!, i).mostLost > 0.5) over++;
    }
    // It is 6. Without the closer fit it is 18, and with only that one 10.
    expect(over).toBeLessThan(8);
  });

  it("copes with broken photo sizes and extreme canvases", () => {
    for (let start = 0; start + 5 <= brokenPhotos.length; start++)
      for (const canvas of [square, ...extreme]) expect(extremes(brokenPhotos.slice(start, start + 5), canvas, start).smallest).toBeGreaterThan(0);
  });
});

it("mosaic repeats for the same seed, differs for another, and mixes large and small cells", () => {
  const input = photos(23);
  const at = (seed: number) => place(input, collage(square, { kind: "mosaic", seed }));
  expect(at(5)).toEqual(at(5));
  expect(new Set(Array.from({ length: 20 }, (_, seed) => JSON.stringify(at(seed)))).size).toBeGreaterThan(15);
  for (let seed = 0; seed < 20; seed++) {
    const areas = at(seed).map((rect) => rect.width * rect.height).sort((a, b) => a - b);
    expect(areas.at(-1)! / areas[0]!).toBeGreaterThan(3);
    expect(areas[0]).toBeGreaterThan(((2000 * 2000) / 23) * 0.15);
  }
});
