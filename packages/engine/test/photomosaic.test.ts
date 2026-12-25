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

/** 600 photos that are in no order, and a picture of 30 x 20 cells that is made of them. */
function puzzle(): [match: PhotomosaicMatch, places: number[]] {
  const photos = photosOf(600);
  const random = seededRandom(9);
  const places = Array.from({ length: 600 }, (_, photo) => [random(), photo] as const).sort(([one], [other]) => one - other).map(([, photo]) => photo);
  return [{ columns: 30, rows: 20, cells: Float32Array.from(places.flatMap((photo) => [...photos.subarray(photo * VALUES, (photo + 1) * VALUES)])), photos, seed: 1 }, places];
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

/** How far the photos are from their cells, part by part. */
function difference({ cells, photos }: PhotomosaicMatch, chosen: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < cells.length; i++) sum += (cells[i]! - photos[chosen[Math.floor(i / VALUES)]! * VALUES + (i % VALUES)]!) ** 2;
  return sum;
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
        expect(columns * rows).toBeLessThan(Math.max(2400, count * 1.5 * 1.1) * 1.06);
        expect(Math.abs(Math.log(width / columns / (height / rows)))).toBeLessThan(0.08);
      }
    }
  });

  it("mostly stays the same when a photo is added", () => {
    const grids = Array.from({ length: 5000 }, (_, count) => JSON.stringify(photomosaicGrid(count, { width: 1500, height: 1000 })));
    expect(new Set(grids).size).toBeLessThan(15);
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

  it("only reads the area", () => {
    const whole = disk(60, 40);
    const [left, top, width, height] = [15, 6, 36, 24];
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) pixels.set(whole.pixels.subarray(((y + top) * 60 + left) * 4, ((y + top) * 60 + left + width) * 4), y * width * 4);
    const grid = { columns: 3, rows: 2 };
    expect(cellColors(whole, [left, top, width, height], grid)).toEqual(cellColors({ width, height, pixels }, [0, 0, width, height], grid));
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

  it("finds most of the places of photos that fit a picture exactly", () => {
    const [match, places] = puzzle();
    // 500 of 600. With a tenth of the tries it finds 126, and 354 if it forgets what a swap costs the other cell.
    expect(matchPhotomosaic(match).filter((photo, cell) => photo === places[cell]).length).toBeGreaterThan(450);
  });

  it("counts missing colors as grey, so that they cost the other photos nothing", () => {
    const match = matchOf({ columns: 30, rows: 20 }, 100);
    for (const [from, to] of [[0, 1], [0, VALUES], [0, 40 * VALUES]] as const) {
      const [missing, grey] = [match.photos.slice().fill(NaN, from, to), match.photos.slice().fill(0.5, from, to)];
      expect(matchPhotomosaic({ ...match, photos: missing })).toEqual(matchPhotomosaic({ ...match, photos: grey }));
    }
  });

  describe("with photos that look alike", () => {
    const grid = { columns: 60, rows: 40 };
    /** Series of so many photos of nearly the same colors. */
    const seriesOf = (length: number): PhotomosaicMatch => {
      const match = matchOf(grid, 300);
      for (let photo = 0; photo < 300; photo++) match.photos.copyWithin(photo * VALUES, Math.floor(photo / length) * length * VALUES, (Math.floor(photo / length) * length + 1) * VALUES);
      const alike = Array.from({ length: 300 }, (_, photo) => new Set(Array.from({ length }, (_, i) => Math.floor(photo / length) * length + i).filter((other) => other !== photo)));
      return { ...match, alike };
    };
    const touching = (chosen: Int32Array, { alike }: PhotomosaicMatch) => [...chosen].filter((photo, cell) => [1, 59, 60, 61].some((step) => {
      const [other, columns] = [cell + step, ((cell + step) % 60) - (cell % 60)];
      return other < 2400 && Math.abs(columns) <= 1 && alike![photo]!.has(chosen[other]!);
    })).length;

    it("keeps them from touching, and copies as far apart as ever", () => {
      const match = seriesOf(10);
      expect(touching(matchPhotomosaic({ ...match, alike: [] }), match)).toBeGreaterThan(300);
      const chosen = matchPhotomosaic(match);
      expect(touching(chosen, match)).toBe(0);
      expect(new Set(chosen).size).toBe(300);
      expect(nearestCopy(chosen, 60)).toBeGreaterThanOrEqual(4);
    });

    it("moves no locked photo, wherever those like it are", () => {
      for (const length of [5, 60]) {
        for (const seed of [1, 2]) {
          const lockedCells = new Map(Array.from({ length: 100 }, (_, photo) => [photo, 300 + photo * 2] as const));
          const chosen = matchPhotomosaic({ ...seriesOf(length), lockedCells, seed });
          expect([...lockedCells].filter(([photo, cell]) => chosen[cell] !== photo)).toEqual([]);
        }
      }
    });

    it("lets them touch with few photos rather than spoil the picture, above all where it has to be clear", () => {
      const few = (photoCount: number): PhotomosaicMatch => {
        const { photos, alike } = seriesOf(6);
        return { ...matchOf(grid, photoCount), photos: photos.slice(0, photoCount * VALUES), alike: alike!.slice(0, photoCount) };
      };
      const match = few(60);
      const [free, chosen] = [matchPhotomosaic({ ...match, alike: [] }), matchPhotomosaic(match)];
      expect(difference(match, chosen)).toBeLessThan(difference(match, free) * 1.1);
      expect(touching(chosen, match)).toBeLessThan(touching(free, match) * 0.9);

      const more = few(120);
      const middle = Array.from({ length: 2400 }, (_, cell) => cell).filter((cell) => cell % 60 >= 20 && cell % 60 < 40 && cell >= 600 && cell < 1800);
      const differenceIn = (chosen: Int32Array) => difference({ ...more, cells: Float32Array.from(middle.flatMap((cell) => [...more.cells.subarray(cell * VALUES, (cell + 1) * VALUES)])) }, middle.map((cell) => chosen[cell]!));
expect(differenceIn(matchPhotomosaic({ ...more, clearCells: new Set(middle) }))).toBeLessThan(differenceIn(matchPhotomosaic(more)) * 0.75);
    });

    it("comes as close to the picture as without that when all are of one series", () => {
      const match = { ...matchOf(grid, 300), alike: Array.from({ length: 300 }, (_, photo) => new Set(Array.from({ length: 300 }, (_, other) => other).filter((other) => other !== photo))) };
      const chosen = matchPhotomosaic(match);
      expect(new Set(chosen).size).toBe(300);
      expect(nearestCopy(chosen, 60)).toBeGreaterThanOrEqual(4);
      expect(difference(match, chosen)).toBeLessThan(difference(match, matchPhotomosaic({ ...match, alike: [] })) * 1.1);
    });

    it("moves nothing in a mosaic from before, and puts a new photo beside one like it only if it must", () => {
      const match = seriesOf(10);
      const before = matchPhotomosaic({ ...match, alike: [] });
      expect(matchPhotomosaic({ ...match, before })).toEqual(before);
      const apart = matchPhotomosaic(match);
      const without = matchPhotomosaic({ ...match, before: apart.map((photo) => (photo === 7 ? -1 : photo)) });
      expect(touching(without, match)).toBe(0);
      expect([...without.keys()].filter((cell) => without[cell] !== apart[cell]).every((cell) => apart[cell] === 7 || without[cell] === 7)).toBe(true);
    });
  });

  describe("with a mosaic from before", () => {
    it("has no photo far too often after many photos came in groups", () => {
      const { columns, rows, cells, photos, seed } = matchOf({ columns: 60, rows: 40 }, 1000);
      let before: Int32Array | undefined;
      for (let count = 200; count <= 1000; count = Math.min(1000, Math.floor(count * 1.2)) + (count === 1000 ? 1 : 0)) {
        before = matchPhotomosaic({ columns, rows, cells, photos: photos.slice(0, count * VALUES), seed, ...(before && { before }) });
        const uses = new Int32Array(count);
        for (const photo of before) uses[photo]!++;
        expect(Math.max(...uses)).toBeLessThanOrEqual(4 * Math.ceil(2400 / count));
      }
    });

    const grid = { columns: 60, rows: 40 };
    const all = matchOf(grid, 300);
    const madeOf = (from: number, to: number) => ({ ...all, photos: all.photos.slice(from * VALUES, to * VALUES) });

    it("only fills the cells of photos that are gone", () => {
      const whole = matchPhotomosaic(all);
      for (const gone of [1, 30]) {
        const match = madeOf(gone, 300);
        const chosen = matchPhotomosaic({ ...match, before: whole.map((photo) => Math.max(-1, photo - gone)) });
        whole.forEach((photo, cell) => photo >= gone && expect(chosen[cell]).toBe(photo - gone));
        expect(nearestCopy(chosen, 60)).toBeGreaterThanOrEqual(4);
        expect(difference(match, chosen)).toBeLessThan(difference(match, matchPhotomosaic(match)) * 1.1);
      }
    });

    it("uses new photos about as often as those from before, only where they come closer to the picture", () => {
      for (const [from, to] of [[300, 330], [400, 500], [900, 1000]] as const) {
        const match = matchOf(grid, to);
        const before = matchPhotomosaic({ ...match, photos: match.photos.slice(0, from * VALUES) });
        const chosen = matchPhotomosaic({ ...match, before });
        const cellsOfNew = chosen.filter((photo) => photo >= from).length;
        const atOnce = matchPhotomosaic(match).filter((photo) => photo >= from).length;
        expect(cellsOfNew).toBeGreaterThan(atOnce * 0.7);
        expect(cellsOfNew).toBeLessThan(atOnce * 1.3);
        chosen.forEach((photo, cell) => photo < from && expect(photo).toBe(before[cell]));
        expect(new Set(chosen).size).toBe(to);
        expect(nearestCopy(chosen, 60)).toBeGreaterThanOrEqual(4);
        expect(difference(match, chosen)).toBeLessThan(difference(match, matchPhotomosaic(match)) * 1.02);
      }
    });

    it("matches all anew when mending would take longer, because very many new photos suit the picture better", () => {
      const poster = { columns: 100, rows: 75 };
      const match = matchOf(poster, 1500);
      const photos = match.photos.map((value, i) => (i >= 1000 * VALUES ? value : i % 3 === 0 ? 1 : 0)); // The first 1,000 are red.
      const before = matchPhotomosaic({ ...match, photos: photos.slice(0, 1000 * VALUES) });
      const anew = matchPhotomosaic({ ...match, photos });
      expect(matchPhotomosaic({ ...match, photos, before })).toEqual(anew);
      // Fewer are still quicker to add, and the others stay.
      const some = matchPhotomosaic({ ...match, photos: photos.slice(0, 1050 * VALUES), before });
      expect(some.filter((photo, cell) => photo === before[cell]).length).toBeGreaterThan(some.length / 2);
    });

    it("gives a new photo a cell, not that of a locked one, and leaves the others", () => {
      const before = matchPhotomosaic(madeOf(0, 299));
      const chosen = matchPhotomosaic({ ...all, before });
      const changed = [...chosen.keys()].filter((cell) => chosen[cell] !== before[cell]);
      expect(new Set(changed.map((cell) => chosen[cell]))).toEqual(new Set([299]));
      expect(new Set(chosen).size).toBe(300);
      const locked = matchPhotomosaic({ ...all, before, lockedCells: new Map([[before[changed[0]!]!, changed[0]!]]) });
      expect(locked[changed[0]!]).toBe(before[changed[0]!]);
      expect(new Set(locked).size).toBe(300);
    });

    it("stays the same when nothing is new, and is made anew if it can't be used", () => {
      const before = matchPhotomosaic({ ...all, seed: 5 });
      expect(matchPhotomosaic({ ...all, before })).toEqual(before);
      expect(matchPhotomosaic({ ...all, before: before.slice(1) })).toEqual(matchPhotomosaic(all));
      // Copies are side by side, and photos are missing.
      const sideBySide = Int32Array.from(before, (_, cell) => Math.floor(cell / 9));
      expect(matchPhotomosaic({ ...all, before: sideBySide })).toEqual(matchPhotomosaic(all));
      for (const photoCount of [0, 1, 3, 5]) {
        const few = madeOf(0, photoCount);
        expect(new Set(matchPhotomosaic({ ...few, before: new Int32Array(2400).fill(-1) })).size).toBe(photoCount);
      }
    });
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
