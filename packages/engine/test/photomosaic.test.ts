import { describe, expect, it } from "vitest";
import { averageColor, cellColors, cellTint, matchPhotomosaic, photomosaicGrid } from "../src/index.ts";
import type { PhotomosaicGrid, PhotomosaicMatch, Thumbnail } from "../src/index.ts";
import { seededRandom } from "../src/mosaic.ts";
import { partOfAllowedTime } from "./timing.ts";

const VALUES = 27;

/** Photos of two shades of a color with a slanted edge between them. */
function photosOf(count: number, seed = 5): Float32Array {
  const random = seededRandom(seed);
  const photos = new Float32Array(count * VALUES);
  for (let photo = 0; photo < count; photo++) {
    const color = [random(), random(), random()];
    const colors = [color, color.map((channel) => Math.min(1, Math.max(0, channel + (random() - 0.5) * 0.6)))];
    const [across, down, edge] = [random() - 0.5, random() - 0.5, (random() - 0.5) / 2];
    for (let part = 0; part < 9; part++) {
      const side = ((part % 3) - 1) * across + (Math.floor(part / 3) - 1) * down > edge ? 1 : 0;
      photos.set(colors[side]!, (photo * 9 + part) * 3);
    }
  }
  return photos;
}

/** A light disk on a dark ground that gets redder to the right. */
function disk(width: number, height: number): Thumbnail {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const [x, y] = [(i % width) / width - 0.5, Math.floor(i / width) / height - 0.5];
    pixels.set(Math.hypot(x, y) < 0.3 ? [240, 220, 160, 255] : [40 + 120 * (x + 0.5), 50, 90, 255], i * 4);
  }
  return { width, height, pixels };
}

function matchOf(grid: PhotomosaicGrid, photoCount: number, more: Partial<PhotomosaicMatch> = {}): PhotomosaicMatch {
  return { ...grid, cells: cellColors(disk(240, 160), [0, 0, 240, 160], grid), photos: photosOf(photoCount), seed: 1, ...more };
}

/** The fewest cells from a photo to a copy of it, straight or slanted. */
function nearestCopy(chosen: Int32Array, columns: number): number {
  let nearest = Infinity;
  chosen.forEach((photo, one) => {
    for (let other = one + 1; other < chosen.length; other++) {
      if (chosen[other] === photo) nearest = Math.min(nearest, Math.max(Math.abs((one % columns) - (other % columns)), Math.floor(other / columns) - Math.floor(one / columns)));
    }
  });
  return nearest;
}

/** How far the average colors of the photos are from their cells, from afar. */
function likeness({ cells, photos }: PhotomosaicMatch, chosen: ArrayLike<number>): number {
  let sum = 0;
  for (let cell = 0; cell < chosen.length; cell++) {
    const [one, other] = [averageColor(cells, cell), averageColor(photos, chosen[cell]!)];
    sum += Math.hypot(...one.map((channel, i) => channel - other[i]!));
  }
  return sum / chosen.length;
}

describe("photomosaicGrid", () => {
  it("has nearly square cells, and more than photos", () => {
    for (const [width, height] of [[1500, 1000], [1080, 1920], [1000, 1000], [6000, 1000]] as const) {
      for (const count of [1, 300, 1000, 5000]) {
        const { columns, rows } = photomosaicGrid(count, { width, height });
        expect(columns * rows).toBeGreaterThanOrEqual(Math.max(2400, count * 1.5));
        expect(columns * rows).toBeLessThan(Math.max(2400, count * 1.5) * 1.06);
        expect(Math.abs(Math.log(width / columns / (height / rows)))).toBeLessThan(0.08);
      }
    }
  });

  it("gives whole cells for any canvas", () => {
    for (const width of [0, NaN, Infinity, 1e-30, 1, 1e30]) {
      for (const height of [0, NaN, Infinity, 1e-30, 1, 1e30]) {
        const { columns, rows } = photomosaicGrid(10, { width, height });
        expect(Number.isInteger(columns) && Number.isInteger(rows) && columns > 0 && rows > 0).toBe(true);
        expect(columns * rows).toBeLessThan(5000);
      }
    }
  });
});

describe("cellColors", () => {
  it("gives the average of each part, with white behind what is transparent", () => {
    const pixels = new Uint8ClampedArray(6 * 3 * 4);
    for (let i = 0; i < 18; i++) pixels.set([(i % 6) * 51, Math.floor(i / 6) * 127.5, 0, i === 17 ? 0 : 255], i * 4);
    const colors = cellColors({ width: 6, height: 3, pixels }, [0, 0, 6, 3], { columns: 2, rows: 1 });
    expect(colors.length).toBe(2 * VALUES);
    expect(colors[0]).toBe(0);
    expect(colors[2 * 3]).toBeCloseTo(0.4);
    expect(colors[VALUES]).toBeCloseTo(0.6);
    expect(colors[3 * 3 + 1]).toBeCloseTo(0.5, 1);
    expect([...colors.slice(-3)]).toEqual([1, 1, 1]);
  });

  it("reads parts smaller than a pixel, and stays inside the thumbnail", () => {
    const colors = cellColors(disk(4, 4), [-1, -1, 8, 8], { columns: 9, rows: 9 });
    expect(colors.every((value) => value >= 0 && value <= 1)).toBe(true);
  });
});

describe("matchPhotomosaic", () => {
  it.each([[4, 12, 8], [5, 7, 5], [9, 3, 3], [30, 12, 8], [50, 12, 8], [96, 12, 8], [300, 60, 40], [1000, 60, 40], [2400, 60, 40], [7, 40, 1], [200, 300, 1], [150, 1, 150]])(
    "uses each of %i photos in %i x %i cells, and keeps copies apart", (photoCount, columns, rows) => {
      const chosen = matchPhotomosaic(matchOf({ columns, rows }, photoCount));
      expect(chosen.length).toBe(columns * rows);
      expect(new Set(chosen).size).toBe(photoCount);
      expect(nearestCopy(chosen, columns)).toBeGreaterThanOrEqual(photoCount < 50 ? 2 : photoCount < 150 ? 3 : 4);
      const uses = new Map<number, number>();
      for (const photo of chosen) uses.set(photo, (uses.get(photo) ?? 0) + 1);
      expect(Math.max(...uses.values())).toBeLessThanOrEqual(Math.ceil((columns * rows * 2) / photoCount));
    });

  it("fills every cell also with so few photos that they have to touch themselves", () => {
    for (const photoCount of [1, 2, 3]) expect(new Set(matchPhotomosaic(matchOf({ columns: 12, rows: 8 }, photoCount))).size).toBe(photoCount);
    expect(matchPhotomosaic(matchOf({ columns: 12, rows: 8 }, 0)).length).toBe(0);
  });

  it("is far more like the picture than photos in random places", () => {
    for (const photoCount of [300, 1000]) {
      const match = matchOf({ columns: 60, rows: 40 }, photoCount);
      const random = seededRandom(3);
      const anywhere = likeness(match, Array.from({ length: 2400 }, () => Math.floor(random() * photoCount)));
      expect(likeness(match, matchPhotomosaic(match))).toBeLessThan(anywhere * 0.6);
    }
  });

  it("looks at the parts of a cell: a photo goes where its bright half is on the bright side", () => {
    const sides = new Float32Array(8 * VALUES);
    // All eight have the same average. They are bright on one of the four sides.
    for (let photo = 0; photo < 8; photo++) {
      for (let part = 0; part < 9; part++) {
        const [x, y] = [(part % 3) - 1, Math.floor(part / 3) - 1];
        sides.fill(0.5 + 0.4 * [x, -x, y, -y][photo % 4]!, (photo * 9 + part) * 3, (photo * 9 + part + 1) * 3);
      }
    }
    const [columns, rows] = [8, 6];
    const cells = new Float32Array(columns * rows * VALUES);
    const side = (cell: number) => (cell % 2) + (Math.floor(cell / columns) % 2) * 2;
    for (let cell = 0; cell < columns * rows; cell++) cells.set(sides.subarray(side(cell) * VALUES, (side(cell) + 1) * VALUES), cell * VALUES);
    const chosen = matchPhotomosaic({ columns, rows, cells, photos: sides, seed: 1 });
    expect([...chosen].map((photo) => photo % 4)).toEqual([...chosen].map((_, cell) => side(cell)));
  });

  it("gives the same each time, and another mosaic for another seed", () => {
    const match = matchOf({ columns: 30, rows: 20 }, 100);
    expect(matchPhotomosaic(match)).toEqual(matchPhotomosaic(match));
    expect(matchPhotomosaic({ ...match, seed: 2 })).not.toEqual(matchPhotomosaic(match));
  });

  it("keeps locked photos in their cells, wherever these are", () => {
    for (const photoCount of [9, 40, 600]) {
      const random = seededRandom(photoCount);
      const free = Array.from({ length: 600 }, (_, cell) => cell);
      const lockedCells = new Map(Array.from({ length: photoCount }, (_, photo) => [photo, free.splice(Math.floor(random() * free.length), 1)[0]!] as const));
      const chosen = matchPhotomosaic(matchOf({ columns: 30, rows: 20 }, photoCount, { lockedCells }));
      for (const [photo, cell] of lockedCells) expect(chosen[cell]).toBe(photo);
      expect(new Set(chosen).size).toBe(photoCount);
      expect(nearestCopy(chosen, 30)).toBeGreaterThanOrEqual(photoCount < 50 ? 2 : 4);
    }
  });

  it("ignores locks on cells and photos that are not there", () => {
    const match = matchOf({ columns: 12, rows: 8 }, 20);
    expect(matchPhotomosaic({ ...match, lockedCells: new Map([[99, 3], [3, 999], [-1, 0], [2, NaN], [4, 1.5]]) })).toEqual(matchPhotomosaic(match));
  });

  it("still uses every photo when colors are missing", () => {
    const match = matchOf({ columns: 30, rows: 20 }, 100);
    match.photos.fill(NaN, 0, 40 * VALUES);
    const chosen = matchPhotomosaic(match);
    expect(new Set(chosen).size).toBe(100);
    expect(nearestCopy(chosen, 30)).toBeGreaterThanOrEqual(3);
  });

  it("matches 1,000 photos with 2,400 cells in well under a second", { timeout: 60_000 }, () => {
    const match = matchOf({ columns: 60, rows: 40 }, 1000);
    expect(partOfAllowedTime(700, 3, (seed) => matchPhotomosaic({ ...match, seed }))).toBeLessThan(1);
  });
});

describe("cellTint", () => {
  const tinted = (color: readonly number[], { multiply, screen }: ReturnType<typeof cellTint>) => color.map((value, i) => 1 - (1 - value * multiply[i]!) * (1 - screen[i]!));

  it("moves the average from the photo's to the cell's", () => {
    const [photo, cell] = [[0.2, 0.5, 0.9], [0.6, 0.4, 0]] as const;
    tinted(photo, cellTint(photo, cell, 0)).forEach((value, i) => expect(value).toBeCloseTo(photo[i]!));
    tinted(photo, cellTint(photo, cell, 1)).forEach((value, i) => expect(value).toBeCloseTo(cell[i]!));
    const distances = [0, 0.1, 0.3, 0.6, 0.9, 1].map((likeness) => Math.hypot(...tinted(photo, cellTint(photo, cell, likeness)).map((value, i) => value - cell[i]!)));
    expect(distances).toEqual([...distances].sort((one, other) => other - one));
  });

  it("moves a photo that is far off by a larger part than one that is close", () => {
    const partMoved = (away: number) => (tinted([0.2, 0.2, 0.2], cellTint([0.2, 0.2, 0.2], [0.2 + away, 0.2, 0.2], 0.3))[0]! - 0.2) / away;
    expect(partMoved(0.6)).toBeGreaterThan(partMoved(0.05) * 5);
  });

  it("stays between black and white", () => {
    for (const photo of [0, 0.001, 0.5, 1]) for (const cell of [0, 0.5, 1]) for (const likeness of [-1, 0, 0.5, 1, 2, NaN]) {
      const tint = cellTint([photo, photo, photo], [cell, cell, cell], likeness);
      for (const value of [...tint.multiply, ...tint.screen]) expect(value >= 0 && value <= 1).toBe(true);
    }
  });
});
