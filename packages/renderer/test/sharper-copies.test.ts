import { fitView, placePhotos, type Collage, type PhotoCrop, type View } from "@quilto/engine";
import { describe, expect, test } from "vitest";
import {
  copyToMake, isSharpEnough, photosNeedingMore, placeInTexture, shareTexture, SMALLEST_SQUARE, type PhotoSize, type Square,
} from "../src/sharper-copies.ts";
import { coverCrop } from "../src/thumbnail-atlas.ts";
import { turnOf } from "../src/turn.ts";

const TEXTURE = 4096;
const PHOTO = { width: 4032, height: 3024 };
const PANORAMA = { width: 12000, height: 2000 };
const collage: Collage = {
  canvas: { width: 4000, height: 3000 }, layout: { kind: "grid", columns: "auto" },
  margin: 20, gap: 10, cornerRadius: 0, background: [1, 1, 1, 1],
};

function shownIn(count: number, sizeOf: (i: number) => PhotoSize, pixelRatio = 1, window = { width: 1100, height: 850 }, view?: View) {
  const photos = Array.from({ length: count }, (_, i) => ({ id: String(i), ...sizeOf(i) }));
  const element = { width: window.width * pixelRatio, height: window.height * pixelRatio };
  return photosNeedingMore(
    collage, photos.map(({ id }) => id), placePhotos(photos, collage), view ?? fitView(collage.canvas, window, 24),
    pixelRatio, element, (id) => sizeOf(Number(id)));
}

const areaOf = (sides: ReadonlyMap<string, number>) => [...sides.values()].reduce((sum, side) => sum + side * side, 0);

test("asks for nothing at 1,000 ordinary photos, also on a dense screen", () => {
  for (const pixelRatio of [1, 2]) expect(shownIn(1000, () => PHOTO, pixelRatio).size).toBe(0);
});

test("a panorama needs more by the size of the part shown, not by its longest side", () => {
  const shown = shownIn(40, (i) => i % 2 ? PANORAMA : PHOTO);
  const sides = shareTexture(shown, TEXTURE);
  expect(sides.get("1")).toBe(sides.get("0") ?? 256);
  const copy = copyToMake(1, "1", shown.get("1")!, sides.get("1")!);
  expect(copy.width).toBeLessThan(PANORAMA.width / 3);
  expect(copy.x * 2 + copy.width).toBe(PANORAMA.width);
});

test("photos already as small as a thumbnail, and thumbnails without a known size, never need more", () => {
  expect(shownIn(1, () => ({ width: 128, height: 100 })).size).toBe(0);
  expect(photosNeedingMore(collage, ["a"], Float32Array.of(0, 0, 4000, 3000), { scale: 1, offsetX: 0, offsetY: 0 }, 1, PHOTO, () => undefined).size).toBe(0);
});

test("a turned photo counts as on screen where it really is", () => {
  // 1000 x 100, on a 500 x 500 screen.
  const isOnScreen = (x: number, y: number, angle: number) => photosNeedingMore(
    { ...collage, canvas: { width: 2000, height: 2000 } }, ["a"], Float32Array.of(x, y, 1000, 100), { scale: 1, offsetX: 0, offsetY: 0 },
    1, { width: 500, height: 500 }, () => PHOTO, Float32Array.of(angle)).get("a")!.visibleArea > 0;
  expect(isOnScreen(-100, 700, 0)).toBe(false);
  expect(isOnScreen(-100, 700, 90)).toBe(true);
  expect(isOnScreen(-100, 700, 135)).toBe(true);
  expect(isOnScreen(450, 200, 0)).toBe(true);
  expect(isOnScreen(450, 200, 90)).toBe(false);
  expect(isOnScreen(450, 200, NaN)).toBe(true);
});

test("quarter turns are exact, and unusable angles do not turn", () => {
  const straight = [-720, -270, -180, -90, 0, 90, 180, 270, 450].map((angle) => turnOf(angle).map((value) => value + 0));
  expect(straight).toEqual([[1, 0], [0, 1], [-1, 0], [0, -1], [1, 0], [0, 1], [-1, 0], [0, -1], [0, 1]]);
  for (const angle of [undefined, NaN, Infinity]) expect(turnOf(angle)).toEqual([1, 0]);
  expect(turnOf(30)[0]).toBeCloseTo(Math.sqrt(3) / 2, 12);
  expect(turnOf(30)[1]).toBeCloseTo(0.5, 12);
});

test("copies fit their square and the photo, are never enlarged, and are sharp enough once made", () => {
  let checked = 0;
  for (const count of [1, 2, 3, 7, 12, 24, 40, 90, 300]) {
    for (const pixelRatio of [1, 1.25, 2, 3]) {
      for (const zoom of [1, 2.7, 9]) {
        const window = { width: 1100, height: 850 };
        const fitted = fitView(collage.canvas, window, 24);
        const view = { scale: fitted.scale * zoom, offsetX: fitted.offsetX * zoom - 300 * (zoom - 1), offsetY: fitted.offsetY * zoom - 200 * (zoom - 1) };
        const sizes = [PHOTO, PANORAMA, { width: 200, height: 9000 }, { width: 301, height: 199 }, { width: 1, height: 4000 }];
        const shown = shownIn(count, (i) => sizes[i % sizes.length]!, pixelRatio, window, view);
        const sides = shareTexture(shown, TEXTURE);
        expect(areaOf(sides)).toBeLessThanOrEqual(TEXTURE * TEXTURE);
        for (const [photoId, side] of sides) {
          const photo = shown.get(photoId)!;
          const copy = copyToMake(1, photoId, photo, side);
          const problem = JSON.stringify({ count, pixelRatio, zoom, side, photo, copy });
          expect(copy.copyWidth % 16 + copy.copyHeight % 16, problem).toBe(0);
          expect(Math.min(copy.copyWidth, copy.copyHeight), problem).toBeGreaterThan(0);
          expect(Math.max(copy.copyWidth, copy.copyHeight), problem).toBeLessThanOrEqual(side);
          expect(Math.min(copy.x, copy.y), problem).toBeGreaterThanOrEqual(0);
          expect(copy.x + copy.width, problem).toBeLessThanOrEqual(photo.photo.width);
          expect(copy.y + copy.height, problem).toBeLessThanOrEqual(photo.photo.height);
          // It holds what the photo shows, or else a blurry edge would remain.
          const [x, y, width, height] = coverCrop(photo.photo.width, photo.photo.height, photo.shownWidth, photo.shownHeight, undefined, "rectangle");
          expect(Math.max(copy.x - x, copy.y - y), problem).toBeLessThan(0.01);
          expect(Math.min(copy.x + copy.width - x - width, copy.y + copy.height - y - height), problem).toBeGreaterThan(-0.01);
          // Rounding a side up to a multiple of 16 is the only enlarging.
          expect(copy.copyWidth, problem).toBeLessThan(copy.width + 16);
          expect(copy.copyHeight, problem).toBeLessThan(copy.height + 16);
          // Otherwise the renderer would ask for the same copy forever.
          expect(isSharpEnough(copy, photo, side), problem).toBe(true);
          checked++;
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(300);
});

test("a zoomed photo gets a copy of the part it shows, which stays good enough for small moves only", () => {
  const cell = Float32Array.of(0, 0, 400, 300);
  const shownAt = (...crops: PhotoCrop[]) => photosNeedingMore(
    { ...collage, canvas: { width: 400, height: 300 } }, crops.map(() => "a"), Float32Array.from(crops.flatMap(() => [...cell])),
    { scale: 1, offsetX: 0, offsetY: 0 }, 1, { width: 400, height: 300 }, () => PHOTO, undefined, crops).get("a")!;
  for (const zoom of [1.5, 3, 8, 1e9])
    for (const x of [undefined, 0, 0.3, 1, NaN]) for (const y of [undefined, 0, 0.7, 1]) {
      const shown = shownAt({ zoom, x, y } as PhotoCrop);
      const side = shareTexture(new Map([["a", shown]]), TEXTURE).get("a")!;
      const copy = copyToMake(1, "a", shown, side);
      const problem = JSON.stringify({ zoom, x, y, shown, copy });
      expect(isSharpEnough(copy, shown, side), problem).toBe(true);
      expect(Math.min(copy.x, copy.y), problem).toBeGreaterThanOrEqual(0);
      expect(copy.x + copy.width, problem).toBeLessThanOrEqual(PHOTO.width);
      expect(copy.y + copy.height, problem).toBeLessThanOrEqual(PHOTO.height);
      expect(copy.width, problem).toBeLessThan(shown.shownWidth * 1.2 + 3);
      // One copy pixel for each screen pixel, or everything the original has.
      expect(copy.copyWidth / copy.width, problem).toBeGreaterThan(Math.min(1, 400 / shown.shownWidth) * 0.95);
    }
  const shown = shownAt({ zoom: 4, x: 0.5, y: 0.5 });
  const copy = copyToMake(1, "a", shown, 512);
  expect(isSharpEnough(copy, shownAt({ zoom: 4, x: 0.505, y: 0.495 }), 512)).toBe(true);
  expect(isSharpEnough(copy, shownAt({ zoom: 4, x: 0.6, y: 0.5 }), 512)).toBe(false);
  // Twice in the collage, showing two parts: one copy holds both.
  for (const [first, second] of [[0.2, 0.8], [0.8, 0.2]] as const) {
    const both = shownAt({ zoom: 4, x: first, y: first }, { zoom: 4, x: second, y: second });
    for (const point of [0.2, 0.8]) expect(isSharpEnough(copyToMake(1, "a", both, 1024), shownAt({ zoom: 4, x: point, y: point }), 256)).toBe(true);
  }
});

test("few photos on a dense screen all get at least one pixel per screen pixel", () => {
  for (const count of [1, 2, 12, 40]) {
    const shown = shownIn(count, (i) => i % 3 ? PHOTO : PANORAMA, 2);
    const sides = shareTexture(shown, TEXTURE);
    expect(sides.size).toBe(count);
    for (const [photoId, side] of sides) {
      const { scale, shownWidth, shownHeight } = shown.get(photoId)!;
      expect(side).toBeGreaterThanOrEqual(Math.max(shownWidth, shownHeight) * Math.min(1, scale));
    }
  }
});

describe("when the texture is too small for all copies", () => {
  const window = { width: 1440, height: 900 };
  /** The view zoomed in on the middle of the window. */
  const zoomed = (zoom: number): View => {
    const { scale, offsetX, offsetY } = fitView(collage.canvas, window, 24);
    return { scale: scale * zoom, offsetX: 720 + (offsetX - 720) * zoom, offsetY: 450 + (offsetY - 450) * zoom };
  };
  const pixelsPerNeeded = (side: number | undefined, { scale, shownWidth, shownHeight }: ReturnType<typeof shownIn> extends Map<string, infer S> ? S : never) =>
    (side ?? 0) / (Math.max(shownWidth, shownHeight) * Math.min(1, scale));

  test("the photo filling the screen stays sharp", () => {
    for (const [count, zoom] of [[9, 2.8], [40, 6], [12, 4]] as const) {
      const shown = shownIn(count, () => PHOTO, 2, window, zoomed(zoom));
      const sides = shareTexture(shown, TEXTURE);
      expect(areaOf(sides)).toBeLessThanOrEqual(TEXTURE * TEXTURE);
      const [largestId, largest] = [...shown].reduce((a, b) => b[1].visibleArea > a[1].visibleArea ? b : a);
      expect(pixelsPerNeeded(sides.get(largestId), largest), `${count} photos`).toBeGreaterThan(0.9);
    }
  });

  test("no photo gets a smaller square than an equally large one that shows less", () => {
    let halved = 0;
    for (const count of [5, 9, 24, 40, 200]) {
      for (const zoom of [1, 1.6, 2.8, 4.1, 7]) {
        for (const pixelRatio of [2, 3]) {
          const shown = shownIn(count, (i) => i % 4 ? PHOTO : PANORAMA, pixelRatio, window, zoomed(zoom));
          const sides = shareTexture(shown, TEXTURE);
          const photos = [...shown].filter(([, { visibleArea }]) => visibleArea > 0).map(([id, photo]) => ({
            side: sides.get(id) ?? 0, visibleArea: photo.visibleArea, photo: photo.photo,
            needed: Math.max(photo.shownWidth, photo.shownHeight) * Math.min(1, photo.scale),
          }));
          for (const a of photos) {
            if (a.side < a.needed) halved++;
            for (const b of photos) {
              if (a.photo === b.photo && a.needed >= b.needed && a.visibleArea > b.visibleArea * 1.02) expect(a.side).toBeGreaterThanOrEqual(b.side);
            }
          }
        }
      }
    }
    expect(halved).toBeGreaterThan(100);
  });

  test("equal photos get equal squares", () => {
    for (const [count, pixelRatio, width, height] of [[6, 2, 2560, 1440], [12, 3, 2560, 1440], [20, 3, 1440, 900]] as const) {
      const shown = shownIn(count, () => PHOTO, pixelRatio, { width, height });
      const sides = shareTexture(shown, TEXTURE);
      const needed = [...shown.values()].map(({ scale, shownWidth, shownHeight }) => Math.max(shownWidth, shownHeight) * Math.min(1, scale));
      expect(Math.max(...needed) / Math.min(...needed)).toBeLessThan(1.001);
      expect(needed.reduce((area, side) => area + (2 ** Math.ceil(Math.log2(side))) ** 2, 0)).toBeGreaterThan(TEXTURE * TEXTURE);
      expect(sides.size).toBe(count);
      expect(new Set(sides.values()).size).toBe(1);
    }
  });
});

describe("placeInTexture", () => {
  test("finds room for whatever fits by area, clearing only smaller squares", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 300; round++) {
      const squares = new Set<Square>();
      for (let i = 0; i < 40; i++) {
        const side = SMALLEST_SQUARE * 2 ** Math.floor(random() * 7);
        const area = [...squares].reduce((sum, square) => sum + square.side ** 2, 0);
        if (area + side * side > TEXTURE * TEXTURE) continue;
        const place = placeInTexture(side, TEXTURE, squares, (other) => other.side < side ? other.side ** 2 : Infinity)!;
        expect(place).toBeDefined();
        for (const other of place.inTheWay) {
          expect(other.side).toBeLessThan(side);
          squares.delete(other);
        }
        for (const other of squares) {
          const isApart = place.x + side <= other.x || other.x + other.side <= place.x || place.y + side <= other.y || other.y + other.side <= place.y;
          expect(isApart).toBe(true);
        }
        expect(Math.max(place.x, place.y) + side).toBeLessThanOrEqual(TEXTURE);
        squares.add({ x: place.x, y: place.y, side });
      }
    }
  });

  test("gives up when squares that must stay fill the texture", () => {
    expect(placeInTexture(TEXTURE, TEXTURE, [{ x: 0, y: 0, side: TEXTURE }], () => Infinity)).toBeUndefined();
  });
});
