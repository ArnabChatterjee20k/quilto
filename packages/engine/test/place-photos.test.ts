import { describe, expect, it } from "vitest";
import { placePhotos } from "../src/index.ts";
import type { CanvasSize, Collage, Layout, Photo } from "../src/index.ts";
import { middle, processorMs } from "./timing.ts";

interface Rect { x: number; y: number; width: number; height: number }

const photos = (count: number): Photo[] =>
  Array.from({ length: count }, (_, i) => ({ id: String(i), width: 4000, height: 3000 }));

const collage = (canvas: CanvasSize, columns: number | "auto", gap = 0, margin = 0): Collage => ({
  canvas, layout: { kind: "grid", columns }, gap, margin, cornerRadius: 0, background: [1, 1, 1, 1],
});

/** The placed photos, grouped into rows by their top edge. */
function placedRows(count: number, input: Collage): Rect[][] {
  const placements = placePhotos(photos(count), input);
  expect(placements).toHaveLength(count * 4);
  const rows: Rect[][] = [];
  for (let i = 0; i < placements.length; i += 4) {
    const [x, y, width, height] = placements.slice(i, i + 4) as unknown as [number, number, number, number];
    const rect = { x, y, width, height };
    const row = rows.at(-1);
    if (row && row[0]!.y === y) row.push(rect);
    else rows.push([rect]);
  }
  return rows;
}

const rowCounts = (count: number, input: Collage) => placedRows(count, input).map((row) => row.length);

/** Reading order, one gap everywhere, no overlap, and filled to every margin. */
function expectFilledGrid(rows: Rect[][], canvas: CanvasSize, gap: number, margin: number): void {
  const tolerance = Math.max(canvas.width, canvas.height) * 1e-6;
  // Plain checks: an expect() per rectangle makes this suite take seconds.
  const near = (actual: number, expected: number) => {
    if (!(Math.abs(actual - expected) <= tolerance)) expect.fail(`${actual} should be ${expected}`);
  };
  let bottom = margin - gap;
  for (const row of rows) {
    let right = margin - gap;
    for (const rect of row) {
      if (!(rect.width > 0 && rect.height > 0)) expect.fail(`empty rectangle ${JSON.stringify(rect)}`);
      near(rect.x, right + gap);
      near(rect.y, bottom + gap);
      near(rect.width, row[0]!.width);
      near(rect.height, rows[0]![0]!.height);
      right = rect.x + rect.width;
    }
    near(right, canvas.width - margin);
    bottom = row[0]!.y + row[0]!.height;
  }
  near(bottom, canvas.height - margin);
}

/** Photos whose shapes repeat in this order. */
const repeated = (count: number, shapes: readonly number[]): Photo[] =>
  Array.from({ length: count }, (_, i) => ({ id: String(i), width: 3000 * shapes[i % shapes.length]!, height: 3000 }));

const upright = [3 / 4, 3 / 4, 2 / 3, 9 / 16];
const ordinaryCanvases = [{ width: 2000, height: 2000 }, { width: 3000, height: 2000 }, { width: 1920, height: 1080 }, { width: 1080, height: 1920 }];

function rowLengths(photos: readonly Photo[], input: Collage): number[] {
  const placements = placePhotos(photos, input);
  const lengths = new Map<number, number>();
  photos.forEach((_, i) => lengths.set(placements[i * 4 + 1]!, (lengths.get(placements[i * 4 + 1]!) ?? 0) + 1));
  return [...lengths.values()];
}

/** The part of each photo's height that is cut off. */
function heightLost(photos: readonly Photo[], input: Collage): number[] {
  const placements = placePhotos(photos, input);
  return photos.map(({ width, height }, i) => Math.max(0, 1 - width / height / (placements[i * 4 + 2]! / placements[i * 4 + 3]!)));
}

const counts = [1, 2, 3, 5, 7, 13, 97, 100, 1000, 5000];
const canvases = [
  { width: 1080, height: 1080 }, { width: 3840, height: 2160 }, { width: 1080, height: 1920 },
  { width: 20000, height: 100 }, { width: 100, height: 20000 },
];

describe("placePhotos", () => {
  it("returns nothing for no photos", () => {
    expect(placePhotos([], collage({ width: 100, height: 100 }, "auto"))).toHaveLength(0);
  });

  it("fills the canvas inside the margin with exact gaps, in reading order", () => {
    for (const canvas of canvases)
      for (const count of counts)
        for (const columns of ["auto", 1, 2, 3, 7, 32, 9999] as const) {
          const input = collage(canvas, columns, 0.01, 5);
          expectFilledGrid(placedRows(count, input), canvas, 0.01, 5);
        }
    const canvas = { width: 4000, height: 3000 };
    for (const count of counts.filter((count) => count <= 1000))
      expectFilledGrid(placedRows(count, collage(canvas, "auto", 12, 40)), canvas, 12, 40);
  });

  it("keeps full rows at the requested columns and never stretches a cell past about twice its width", () => {
    for (let count = 1; count <= 150; count++)
      for (let columns = 1; columns <= 20; columns++) {
        const rows = rowCounts(count, collage({ width: 1000, height: 1000 }, columns));
        const full = Math.min(columns, count);
        expect(rows.reduce((sum, row) => sum + row, 0)).toBe(count);
        expect(rows).toHaveLength(Math.ceil(count / columns));
        rows.slice(0, -3).forEach((row) => expect(row).toBe(full));
        rows.forEach((row) => expect(row * 2).toBeGreaterThanOrEqual(full));
      }
  });

  it("puts the chosen number in the first row, up to two thirds of the photos", () => {
    // The web app's columns control stops there.
    for (const canvas of canvases.slice(0, 3))
      for (let count = 4; count <= 100; count++)
        for (let columns = 1; columns <= Math.floor((count * 2) / 3); columns++)
          if (rowCounts(count, collage(canvas, columns, 12))[0] !== columns) expect.fail(`${columns} columns of ${count} photos`);
  });

  it("shares a short last row with the rows above, so its cells hardly stretch", () => {
    const canvas = { width: 1000, height: 1000 };
    expect(rowCounts(11, collage(canvas, 4))).toEqual([4, 4, 3]);
    expect(rowCounts(21, collage(canvas, 10))).toEqual([10, 6, 5]);
    expect(rowCounts(7, collage(canvas, 3))).toEqual([3, 2, 2]);
    expect(rowCounts(18, collage(canvas, 5))).toEqual([5, 5, 4, 4]);
    expect(rowCounts(17, collage(canvas, 5))).toEqual([5, 4, 4, 4]);
    expect(rowCounts(41, collage(canvas, 8))).toEqual([8, 8, 8, 6, 6, 5]);
  });

  it("picks natural-looking auto grids", () => {
    const square = { width: 1000, height: 1000 };
    expect(rowCounts(3, collage(square, "auto"))).toEqual([2, 1]);
    expect(rowCounts(4, collage(square, "auto"))).toEqual([2, 2]);
    expect(rowCounts(5, collage(square, "auto"))).toEqual([3, 2]);
    expect(rowCounts(9, collage(square, "auto"))).toEqual([3, 3, 3]);
    expect(rowLengths(repeated(3, [3 / 2, 4 / 3]), collage({ width: 1800, height: 1200 }, "auto"))).toEqual([2, 1]);
    expect(rowCounts(8, collage({ width: 2000, height: 1000 }, "auto"))).toEqual([4, 4]);
    expect(rowCounts(5, collage({ width: 5000, height: 100 }, "auto"))).toEqual([5]);
    expect(rowCounts(5, collage({ width: 100, height: 5000 }, "auto"))).toEqual([1, 1, 1, 1, 1]);
  });

  it("keeps auto cells close to square when there are enough photos", () => {
    for (const canvas of canvases.slice(0, 3))
      for (let count = 20; count <= 1000; count++) {
        const first = placedRows(count, collage(canvas, "auto", 2, 10))[0]![0]!;
        const ratio = first.width / first.height;
        expect(Math.max(ratio, 1 / ratio), `${count} photos`).toBeLessThan(1.5);
      }
  });

  it("fits auto cells to mostly upright photos, so they keep their height", () => {
    expect(rowLengths(repeated(12, upright), collage({ width: 3000, height: 2000 }, "auto", 12, 30))).toEqual([6, 6]);
    expect(rowLengths(repeated(10, upright), collage({ width: 1080, height: 1920 }, "auto", 10, 20))).toEqual([4, 3, 3]);
    for (const canvas of ordinaryCanvases) {
      const lost: number[] = [];
      for (let count = 8; count <= 60; count++) lost.push(...heightLost(repeated(count, upright), collage(canvas, "auto", 10, 20)));
      lost.sort((a, b) => a - b);
      expect(lost[Math.floor(lost.length * 0.5)], "median").toBeLessThan(0.12);
      expect(lost[Math.floor(lost.length * 0.9)], "worst tenth").toBeLessThan(0.36);
    }
  });

  it("fits auto cells to the photos with wide gaps too", () => {
    for (const canvas of ordinaryCanvases) {
      const shapes = Array.from({ length: 31 }, (_, i) => {
        const placements = placePhotos(repeated(30 + i, upright), collage(canvas, "auto", canvas.width * 0.03, 20));
        return placements[2]! / placements[3]!;
      }).sort((a, b) => a - b);
      expect(shapes[15], "median cell shape").toBeGreaterThan(0.5);
      expect(shapes[15], "median cell shape").toBeLessThan(0.8);
    }
  });

  it("prefers full rows when they crop about as little", () => {
    expect(rowLengths(repeated(8, [4 / 3, 3 / 2]), collage({ width: 3000, height: 2000 }, "auto", 10, 20))).toEqual([4, 4]);
  });

  it("makes a full grid of 9 and 16 photos where that cuts off no more than 40% of any of them", () => {
    const wide = { width: 2400, height: 1600 }, square = { width: 2160, height: 2160 }, tall = { width: 1080, height: 1350 };
    for (const [canvas, shapes] of [
      [wide, [4 / 3]], [wide, [4 / 3, 3 / 2, 16 / 9]], [{ width: 1920, height: 1080 }, [4 / 3, 3 / 2]],
      [square, [4 / 3, 3 / 4, 3 / 2, 2 / 3, 1]], [square, [2 / 3]], [tall, [4 / 3, 3 / 4, 1]], [{ width: 2480, height: 3508 }, [2 / 3, 1]],
    ] as const)
      for (const spacing of [0, 0.03])
        for (const side of [3, 4]) {
          const settings = collage(canvas, "auto", canvas.width * spacing * 0.3, canvas.width * spacing);
          expect(rowLengths(repeated(side * side, shapes), settings), `${JSON.stringify(canvas)} ${shapes} ${spacing}`).toEqual(Array(side).fill(side));
        }
  });

  /** The part that is cut off the photo that loses most. */
  const worstLoss = (photos: readonly Photo[], input: Collage) => {
    const placements = placePhotos(photos, input);
    return Math.max(...photos.map(({ width, height }, i) => {
      const stretch = placements[i * 4 + 2]! / placements[i * 4 + 3]! / (width / height);
      return 1 - Math.min(stretch, 1 / stretch);
    }));
  };

  it("weighs each photo of a grid against the one that loses as much in uneven rows, and heights more than widths", () => {
    const wide = { width: 2400, height: 1600 }, square = { width: 2160, height: 2160 };
    const some = (count: number, shape: number) => Array<number>(count).fill(shape);
    for (const [canvas, shapes, rows] of [
      // The panoramas lose most in any rows, so they may.
      [wide, [...some(5, 1), ...some(4, 2.75)], [3, 3, 3]], [square, [...some(14, 2 / 3), ...some(2, 2.75)], [4, 4, 4, 4]],
      // But that is no excuse for others.
      [square, [...some(7, 9 / 16), ...some(2, 2.75)], [5, 4]], [square, [...some(12, 9 / 16), ...some(4, 2.75)], [6, 5, 5]],
      // Here it is widths in uneven rows, but heads in full ones.
      [wide, [...some(2, 3 / 4), ...some(7, 16 / 9)], [5, 4]],
    ] as const)
      expect(rowLengths(repeated(shapes.length, shapes), collage(canvas, "auto", canvas.width * 0.014, canvas.width * 0.056)), `${shapes}`).toEqual(rows);
  });

  it("doesn't cut the heads off upright photos for full rows, also when a panorama or landscapes lose as much in uneven rows", () => {
    const canvas = { width: 2400, height: 1600 }, por = 900 / 1100, close = 3 / 4, high = 9 / 16, wide = 3 / 2, pano = 2.75;
    for (const [shapes, uneven] of [
      [[close, wide, por, por, pano, wide, close, wide, por], [5, 4]],
      [[close, wide, por, por, pano, wide, close, wide, por, close, por, wide, high, por, wide, close], [6, 5, 5]],
      [[close, wide, 5 / 3, por, pano, 5 / 8, close, wide, por], [5, 4]],
      [[pano, close, close, close, close, close, close, close, close], [5, 4]],
      [[4 / 3, close], [5, 4]], [[wide, 2 / 3], [5, 4]], [[4 / 3, close, wide, 4 / 3, 2 / 3, 1, close, 16 / 9, 4 / 3], [5, 4]],
    ] as const) {
      const count = Math.max(9, shapes.length);
      const photos = repeated(count, shapes);
      const settings = collage(canvas, "auto", 34, 134);
      expect(rowLengths(photos, settings), `${shapes}`).toEqual(uneven);
      expect(Math.max(...heightLost(photos, settings)), `${shapes}`).toBeLessThan(0.45);
      expect(Math.max(...heightLost(photos, collage(canvas, Math.sqrt(count), 34, 134)))).toBeGreaterThan(0.45);
      // In any order.
      for (let i = 1; i < count; i++) expect(rowLengths([...photos.slice(i), ...photos.slice(0, i)], settings)).toEqual(uneven);
    }
  });

  it("keeps uneven rows on 3:2 where they are gentler", () => {
    const canvas = { width: 2400, height: 1600 };
    for (const [count, shapes, uneven, full] of [[16, [4 / 3, 3 / 4], [6, 5, 5], 4], [16, [3 / 2, 2 / 3], [6, 5, 5], 4], [9, [3 / 4], [5, 4], 3], [9, [2 / 3, 1], [5, 4], 3]] as const) {
      const photos = repeated(count, shapes);
      expect(rowLengths(photos, collage(canvas, "auto", 19)), `${count} of ${shapes}`).toEqual(uneven);
      expect(worstLoss(photos, collage(canvas, full, 19))).toBeGreaterThan(worstLoss(photos, collage(canvas, uneven[0], 19)));
    }
  });

  it("gives up full rows only where they would cut off more than 40% of a photo", () => {
    let state = 7;
    const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
    let refused = 0;
    for (let i = 0; i < 1500; i++) {
      const photos = repeated(4 + Math.floor(random() * 13), Array.from({ length: 1 + (i % 5) }, () => Math.exp(random() * 1.6 - 0.8)));
      const canvas = { width: 2000 * Math.exp(random() * 2 - 1), height: 2000 };
      const rows = rowLengths(photos, collage(canvas, "auto"));
      if (new Set(rows).size === 1) continue;
      for (let columns = 2; columns < photos.length; columns++) {
        if (photos.length % columns > 0) continue;
        refused++;
        const lost = worstLoss(photos, collage(canvas, columns));
        if (lost < 0.399) expect.fail(`${photos.length} photos in ${rows}, not ${columns} columns, which cut off ${lost}`);
      }
    }
    expect(refused).toBeGreaterThan(100);
  });

  it("does not stretch the last row of landscape photos until it cuts off their tops", () => {
    const landscape = [4 / 3, 3 / 2];
    const canvas = { width: 1800, height: 1200 };
    expect(rowLengths(repeated(18, landscape), collage(canvas, "auto", 14, 30))).toEqual([5, 5, 4, 4]);
    expect(rowLengths(repeated(17, landscape), collage(canvas, "auto", 14, 30))).toEqual([5, 4, 4, 4]);
    for (let count = 11; count <= 60; count++) {
      const worst = Math.max(...heightLost(repeated(count, landscape), collage(canvas, "auto", 14, 30)));
      expect(worst, `${count} photos`).toBeLessThan(0.2);
    }
  });

  it("fits auto cells to landscape photos, so they keep their sides", () => {
    for (const canvas of ordinaryCanvases) {
      const lost: number[] = [];
      for (let count = 10; count <= 60; count++) {
        const placements = placePhotos(repeated(count, [3 / 2, 4 / 3, 16 / 9]), collage(canvas, "auto", 10, 20));
        repeated(count, [3 / 2, 4 / 3, 16 / 9]).forEach(({ width, height }, i) => lost.push(1 - (placements[i * 4 + 2]! / placements[i * 4 + 3]!) / (width / height)));
      }
      lost.sort((a, b) => a - b);
      expect(lost[Math.floor(lost.length * 0.5)], "median").toBeLessThan(0.2);
      expect(lost[Math.floor(lost.length * 0.9)], "worst tenth").toBeLessThan(0.38);
    }
  });

  it("keeps auto columns when two photos trade places", () => {
    const shapes = [3 / 4, 3 / 2, 2 / 3, 16 / 9, 4 / 3, 16 / 9, 16 / 9, 4 / 3, 1];
    for (const canvas of ordinaryCanvases)
      for (let count = 4; count <= 30; count++) {
        const photos = repeated(count, shapes);
        const columns = rowLengths(photos, collage(canvas, "auto", 10, 20))[0];
        for (let other = 1; other < count; other++) {
          const swapped = [...photos];
          [swapped[0], swapped[other]] = [photos[other]!, photos[0]!];
          expect(rowLengths(swapped, collage(canvas, "auto", 10, 20))[0], `${count} photos, 1 and ${other + 1}`).toBe(columns);
        }
      }
  });

  it("keeps auto cells close to square for photos of mixed shapes", () => {
    const mixed = [4 / 3, 3 / 4, 3 / 2, 4 / 3, 1, 3 / 4, 16 / 9];
    for (const canvas of ordinaryCanvases)
      for (let count = 20; count <= 200; count++) {
        const placements = placePhotos(repeated(count, mixed), collage(canvas, "auto", 2, 10));
        const shape = placements[2]! / placements[3]!;
        if (!(shape > 0.6 && shape < 1.4)) expect.fail(`${count} photos in cells of ${shape}`);
      }
  });

  it("does not switch auto columns back and forth while the margin moves, and seldom while photos are added", () => {
    let backAtOnce = 0;
    for (const shapes of [upright, [4 / 3, 3 / 2, 16 / 9], [4 / 3, 3 / 4]])
      for (const canvas of ordinaryCanvases) {
        const columnsAt = (count: number, margin: number) => rowLengths(repeated(count, shapes), collage(canvas, "auto", 8, margin))[0]!;
        for (let count = 1; count <= 60; count++) {
          const seen: number[] = [];
          for (let margin = 0; margin <= 150; margin += 5) {
            const columns = columnsAt(count, margin);
            if (columns !== seen.at(-1)) seen.push(columns);
          }
          if (new Set(seen).size !== seen.length) expect.fail(`${count} photos: ${seen.join(", ")} columns`);
          const columns = columnsAt(count, 20);
          if (count > 1 && columns !== columnsAt(count - 1, 20) && columnsAt(count + 1, 20) === columnsAt(count - 1, 20)) backAtOnce++;
        }
      }
    // 708 photos added. Square cells for every photo did it 75 times.
    expect(backAtOnce).toBeLessThan(40);
  });

  it("counts photos without a usable size as square when it picks auto columns", () => {
    const at = (width: number, height: number) =>
      placePhotos(Array.from({ length: 17 }, (_, i) => ({ id: String(i), width, height })), collage({ width: 1600, height: 900 }, "auto", 4, 8));
    for (const [width, height] of [[0, 0], [NaN, 3], [3, NaN], [-4, 3], [Infinity, Infinity]] as const)
      expect(at(width, height)).toEqual(at(100, 100));
  });

  it("rounds fractional columns down and treats unusable ones as auto", () => {
    const place = (columns: number | "auto") => placePhotos(photos(50), collage({ width: 1600, height: 900 }, columns, 4, 8));
    expect(place(6.9)).toEqual(place(6));
    for (const columns of [0, -3, 0.5, NaN, -Infinity]) expect(place(columns)).toEqual(place("auto"));
    expect(place(Infinity)).toEqual(place(50));
  });

  it("shrinks gaps and margins that do not fit", () => {
    for (const canvas of canvases)
      for (const count of counts)
        for (const columns of ["auto", 1, 9999] as const)
          for (const size of [30, 500, 1e6, Infinity]) {
            const rows = placedRows(count, collage(canvas, columns, size, size));
            const margin = Math.min(size, Math.min(canvas.width, canvas.height) * 0.45);
            const cell = rows[0]![0]!;
            const second = rows[0]![1] ?? rows[1]?.[0];
            const gap = !second ? 0 : rows[0]!.length > 1 ? second.x - cell.x - cell.width : second.y - cell.y - cell.height;
            const tolerance = Math.max(canvas.width, canvas.height) * 1e-6;
            expect(gap).toBeLessThanOrEqual(Math.min(size, cell.width, cell.height) + tolerance);
            expectFilledGrid(rows, canvas, gap, margin);
          }
  });

  it("stays finite and non-negative for unusable lengths", () => {
    for (const bad of [0, -10, NaN])
      for (const input of [
        collage({ width: 500, height: 500 }, "auto", bad, bad),
        collage({ width: bad, height: 500 }, "auto", 5, 5),
        collage({ width: bad, height: bad }, 3, 5, 5),
      ]) expect(placePhotos(photos(10), input).every((value) => value >= 0 && Number.isFinite(value))).toBe(true);
  });

  it("treats a canvas side that is not finite as a 32-bit float as 0", () => {
    for (const bad of [Infinity, 1e39])
      for (const columns of ["auto", 3] as const) {
        expect(placePhotos(photos(10), collage({ width: bad, height: 500 }, columns, 5, 5)))
          .toEqual(placePhotos(photos(10), collage({ width: 0, height: 500 }, columns, 5, 5)));
        const placements = placePhotos(photos(10), collage({ width: bad, height: bad }, columns, 5, 5));
        expect(placements.every((value) => value >= 0 && Number.isFinite(value))).toBe(true);
      }
  });

  it("places 1,000 photos far inside one frame", () => {
    const input = repeated(1000, [4 / 3, 3 / 4, 3 / 2, 1, 16 / 9]);
    const times = Array.from({ length: 200 }, (_, i) => {
      const settings = collage({ width: 4000, height: 3000 }, "auto", i / 20, 20);
      return processorMs(() => placePhotos(input, settings));
    });
    console.log(`1,000 photos: first ${times[0]!.toFixed(3)} ms, middle ${middle(times).toFixed(3)} ms`);
    expect(middle(times)).toBeLessThan(5);
  });

  it("places 5,000 photos within a layout change, also on extreme canvases", () => {
    const input = repeated(5000, [4 / 3, 3 / 4, 3 / 2, 1, 16 / 9]);
    for (const canvas of canvases) {
      const times = Array.from({ length: 5 }, () => processorMs(() => placePhotos(input, collage(canvas, "auto"))));
      expect(middle(times)).toBeLessThan(50);
    }
  });
});

describe("a layout with a fit", () => {
  const four: Photo[] = Array.from({ length: 4 }, (_, i) => ({ id: `${i}`, width: 900, height: 1200 }));
  const placed = (changed: object, count = 4, margin = 60) =>
    [...placePhotos(four.slice(0, count), { canvas: { width: 1200, height: 800 }, layout: { kind: "grid", columns: "auto", ...changed } as Layout, gap: 10, margin, cornerRadius: 0, background: [1, 1, 1, 1] })];
  const fit = { photos: 4, shape: 1080 / 680, width: 0.8, height: 1 };

  it("leaves the room that it says at both sides, for as many photos and a space of about that shape", () => {
    const plain = placed({});
    expect(plain[0]).toBe(60);
    expect(placed({ fit })[0]).toBeCloseTo(60 + 1080 * 0.1, 3);
    expect(placed({ fit })[1]).toBe(60);
    expect(placed({ fit: { ...fit, width: 1, height: 0.8 } })[1]).toBeCloseTo(60 + 680 * 0.1, 3);
    expect(placed({ fit }, 4, 70)[0]).toBeGreaterThan(150); // While the margin is moved a little.
    expect(placed({ fit }, 3)).toEqual(placed({}, 3));
    expect(placed({ fit }, 4, 1)[0]).toBeGreaterThan(100);
    expect(placed({ fit }, 4, 0)).toEqual(placed({}, 4, 0));
    expect(placed({ fit: { ...fit, shape: 1 } })).toEqual(plain);
  });

  it("means nothing when it is broken", () => {
    for (const broken of [null, {}, { ...fit, width: 0 }, { ...fit, width: NaN }, { ...fit, height: 1.5 }, { ...fit, height: -1 }, { ...fit, shape: NaN }, { ...fit, shape: -1 }, { ...fit, photos: "4" }]) expect(placed({ fit: broken })).toEqual(placed({}));
  });
});
