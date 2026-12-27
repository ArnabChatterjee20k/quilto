import { describe, expect, it } from "vitest";
import { areaOf, belowEachOther, clearlyLargest, evenlyBetween, isApart, nearestFree, placeForSticker, placeForText } from "../src/text-place.ts";

const canvas = { width: 1000, height: 1000 };
const nothing = { texts: [], faces: [], largePhoto: undefined, captions: [] };
const place = (taken: Partial<Parameters<typeof placeForText>[3]>) => placeForText(900, 100, canvas, { ...nothing, ...taken }, 15) * 1000;
const across = (top: number, bottom: number) => ({ left: 100, right: 900, top, bottom });

describe("where a new text goes", () => {
  it("is the lower third when nothing is in the way", () => {
    expect(place({})).toBeCloseTo(833, 0);
  });

  it("is off the large photo and off faces", () => {
    expect(place({ largePhoto: across(200, 860) })).toBeGreaterThanOrEqual(910);
    expect(place({ largePhoto: across(200, 1000) })).toBeLessThanOrEqual(150);
    const y = place({ faces: [across(780, 850), across(900, 950)] });
    expect(y).toBeLessThanOrEqual(730);
    expect(y).toBeGreaterThan(700);
  });

  it("covers the fewest faces when it must cover some, and rather a face than another text", () => {
    const everywhere = Array.from({ length: 20 }, (_, i) => across(i * 50, i * 50 + 50));
    expect(place({ faces: [...everywhere.filter((_, i) => i < 3 || i > 5), across(700, 990)] }) / 50).toBeCloseTo(4.7, 0);
    expect(place({ texts: [across(0, 800)], faces: [across(800, 1000)] })).toBeGreaterThanOrEqual(850);
  });

  it("goes no farther than it has to when it has to make room", () => {
    const from = (y: number) => placeForText(900, 100, canvas, { ...nothing, texts: [across(400, 500)] }, 15, y / 1000) * 1000;
    expect(from(700)).toBeCloseTo(700, 0);
    expect(from(520)).toBeGreaterThanOrEqual(550);
    expect(from(520)).toBeLessThan(570);
    expect(from(390)).toBeLessThanOrEqual(350);
    expect(from(390)).toBeGreaterThan(330);
  });

  it("is the middle on a canvas that is flatter than the text", () => {
    expect(placeForText(900, 100, { width: 1000, height: 90 }, nothing, 15)).toBe(0.5);
  });
});

it("a photo counts as large only when it is twice as large as the next", () => {
  expect(clearlyLargest([0, 0, 10, 10, 0, 0, 20, 10, 0, 0, 5, 5])).toBe(1);
  expect(clearlyLargest([0, 0, 10, 10, 0, 0, 19, 10])).toBeUndefined();
  expect(clearlyLargest([0, 0, 10, 10])).toBeUndefined();
  expect(clearlyLargest([])).toBeUndefined();
});

it("a turned box takes more room", () => {
  const { left, right, top, bottom } = areaOf(100, 100, 40, 20, 90);
  expect([left, right, top, bottom].map(Math.round)).toEqual([90, 110, 80, 120]);
});

describe("a new sticker", () => {
  const seen = areaOf(500, 500, 1000, 1000, 0);
  it("goes in the middle, off faces and off what lies there", () => {
    expect(placeForSticker(200, 200, seen, { ...nothing }, 10)).toEqual({ x: 500, y: 500 });
    const middle = areaOf(500, 500, 200, 200, 0);
    for (const taken of [{ ...nothing, texts: [middle] }, { ...nothing, faces: [middle] }, { ...nothing, captions: [middle] }]) {
      const { x, y } = placeForSticker(200, 200, seen, taken, 10);
      expect(Math.max(Math.abs(x - 500), Math.abs(y - 500))).toBeGreaterThanOrEqual(200);
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(110);
      expect(Math.max(x, y)).toBeLessThanOrEqual(890);
    }
  });
  it("covers rather a caption than a face", () => {
    const [left, right] = [{ ...seen, right: 500 }, { ...seen, left: 500 }];
    expect(placeForSticker(200, 200, seen, { ...nothing, faces: [left], captions: [right] }, 10).x).toBeGreaterThanOrEqual(610);
    expect(placeForSticker(200, 200, seen, { ...nothing, faces: [right], captions: [left] }, 10).x).toBeLessThanOrEqual(390);
  });
  it("touches the edges of faces rather than hiding one, where there is no other place", () => {
    const faces = [150, 500, 850].flatMap((x) => [150, 500, 850].map((y) => areaOf(x, y, 180, 180, 0)));
    const { x, y } = placeForSticker(200, 200, seen, { ...nothing, faces }, 10, { x: 500, y: 500 });
    const hidden = faces.map((face) => Math.max(0, Math.min(x + 100, face.right) - Math.max(x - 100, face.left)) * Math.max(0, Math.min(y + 100, face.bottom) - Math.max(y - 100, face.top)) / 180 ** 2);
    expect(Math.max(...hidden)).toBeLessThan(0.2);
  });
  it("rather has a corner on a few faces than hides one", () => {
    // Everywhere else is one whole face.
    const others = [areaOf(500, 850, 1000, 100, 0), areaOf(500, 720, 1000, 100, 0), areaOf(500, 590, 1000, 100, 0)];
    const corners = [390, 610].flatMap((x) => [140, 360].map((y) => areaOf(x, y, 60, 60, 0)));
    const walls = [150, 850].map((x) => areaOf(x, 260, 250, 520, 0));
    expect(placeForSticker(200, 200, seen, { ...nothing, faces: [...others, ...corners, ...walls] }, 10, { x: 500, y: 250 })).toEqual({ x: 500, y: 250 });
  });
  it("doesn't go away for a place that is hardly better", () => {
    const bands = Array.from({ length: 25 }, (_, i) => areaOf(i * 40 + 20, 500, 40, 1000, 0));
    expect(placeForSticker(210, 210, seen, { ...nothing, faces: bands }, 0, { x: 507, y: 500 })).toEqual({ x: 507, y: 500 });
  });
  it("stays near where it was", () => {
    expect(placeForSticker(200, 200, seen, nothing, 10, { x: 333, y: 721 })).toEqual({ x: 333, y: 721 });
    const { x, y } = placeForSticker(200, 200, seen, { ...nothing, faces: [areaOf(300, 700, 60, 60, 0)] }, 10, { x: 300, y: 700 });
    expect(Math.hypot(x - 300, y - 700)).toBeLessThan(200);
  });
  it("has a place when there is no room", () => {
    expect(placeForSticker(2000, 200, seen, { texts: [seen], faces: [seen], captions: [seen] }, 10)).toEqual({ x: 500, y: 500 });
  });
});

it("areas that only touch are apart", () => {
  expect(isApart(across(0, 100), [across(100, 200), { left: 900, right: 950, top: 0, bottom: 100 }])).toBe(true);
  expect(isApart(across(0, 100), [across(200, 300), across(99, 200)])).toBe(false);
  expect(isApart(across(0, 100), [])).toBe(true);
});

describe("texts that lie on each other in another size", () => {
  const canvas = { width: 1000, height: 1000 };
  const area = (x: number, y: number, width = 200, height = 100) => areaOf(x, y, width, height, 0);

  it("moves one only as far as it has to, to any side, and never off the canvas", () => {
    expect(nearestFree(area(500, 500), [area(500, 420)], canvas, 10)).toEqual({ x: 500, y: 530 });
    expect(nearestFree(area(500, 500), [area(320, 480, 200, 600)], canvas, 10)).toEqual({ x: 530, y: 500 });
    expect(nearestFree(area(500, 930), [area(500, 900, 1000)], canvas, 10)).toEqual({ x: 500, y: 790 });
    expect(nearestFree(area(500, 500), [area(500, 500, 1000, 900)], canvas, 10)).toBeUndefined();
  });

  it("puts all below each other in their order, if they fit", () => {
    expect(belowEachOther([area(500, 900), area(500, 880), area(500, 200)], 0, 1000, 10)).toEqual([940, 830, 200]);
    expect(belowEachOther([area(500, 500, 200, 300), area(500, 500, 200, 300), area(500, 500, 200, 300)], 0, 1000, 10)).toEqual([220, 530, 840]);
    expect(belowEachOther([area(500, 500, 200, 300), area(500, 500, 200, 300)], 300, 900, 10)).toBeUndefined();
  });

  it("spreads them evenly in their order when they don't fit", () => {
    expect(evenlyBetween([area(500, 700, 200, 400), area(500, 200, 200, 400), area(500, 500, 200, 400)], 0, 1000)).toEqual([800, 200, 500]);
    expect(evenlyBetween([area(500, 200, 200, 900), area(500, 300, 200, 900)], 100, 700)).toEqual([400, 400]); // Higher than all there is.
    expect(evenlyBetween([area(500, 200, 200, 900)], 100, 700)).toEqual([400]);
  });
});
