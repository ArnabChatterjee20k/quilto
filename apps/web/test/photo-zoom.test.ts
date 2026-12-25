import { expect, test } from "vitest";
import { isBeyondDetail, isEnough, largestFactor, neededPart, placeInArea, WHOLE, zoomed } from "../src/photo-zoom.ts";

const area = { width: 1200, height: 600 };
const photo = { width: 4000, height: 3000 };

test("a photo fits the area, and zooms up to its own pixels, but at least three times", () => {
  expect(placeInArea(photo, area, WHOLE)).toEqual({ x: 200, y: 0, width: 800, height: 600 });
  expect(largestFactor(photo, area)).toBe(5);
  expect(placeInArea(photo, area, { factor: 99, x: 0.5, y: 0.5 }).width).toBe(4000);
  const tiny = { width: 300, height: 200 };
  expect(largestFactor(tiny, area)).toBe(3);
  expect(placeInArea(tiny, area, { factor: 99, x: 0, y: 0 })).toEqual({ x: 0, y: 0, width: 2700, height: 1800 });
  const beyond = (photo: { width: number; height: number }, factor: number) => isBeyondDetail(photo, area, { factor, x: 0.5, y: 0.5 });
  expect([beyond(tiny, 1), beyond(photo, 99)]).toEqual([true, false]);
  const messenger = { width: 1600, height: 1200 }; // Its own pixels at a factor of 2.
  expect([beyond(messenger, 2), beyond(messenger, 2.1)]).toEqual([false, true]);
});

test("the point under the pointer stays under it, and the edges leave no room", () => {
  const at = { x: 700, y: 250 };
  const under = (zoom: typeof WHOLE) => {
    const { x, y, width, height } = placeInArea(photo, area, zoom);
    return [(at.x - x) / width, (at.y - y) / height];
  };
  const closer = zoomed(photo, area, WHOLE, 3, at);
  under(closer).forEach((part, i) => expect(part).toBeCloseTo(under(WHOLE)[i]!, 2));
  const moved = zoomed(photo, area, closer, 3, at, { x: at.x + 5000, y: at.y - 5000 });
  const { x, y, height } = placeInArea(photo, area, moved);
  expect([x, Math.round(y + height)]).toEqual([0, 600]);
  // Moving back answers at once, also after going far beyond the edge.
  expect(placeInArea(photo, area, zoomed(photo, area, moved, 3, at, { x: at.x - 10, y: at.y })).x).toBe(-10);
  expect(zoomed(photo, area, moved, 0.1, at)).toEqual(WHOLE);
});

test("only what shows is read, with some room to move, and never more pixels than there are", () => {
  expect(neededPart(photo, area, WHOLE)).toEqual({ x: 0, y: 0, width: 4000, height: 3000, scale: 0.2 });
  const zoom = { factor: 5, x: 0.5, y: 0.5 };
  const read = neededPart(photo, area, zoom);
  expect(read).toEqual({ x: 1250, y: 1125, width: 1500, height: 750, scale: 1 });
  expect(isEnough(read, neededPart(photo, area, zoom, 0))).toBe(true);
  const move = (dx: number) => neededPart(photo, area, zoomed(photo, area, zoom, 5, { x: 0, y: 0 }, { x: dx, y: 0 }), 0);
  expect([isEnough(read, move(-140)), isEnough(read, move(-160))]).toEqual([true, false]);
  expect(isEnough(neededPart(photo, area, WHOLE), neededPart(photo, area, { ...zoom, factor: 2 }, 0))).toBe(false); // Not sharp enough.
  expect(neededPart({ width: 300, height: 200 }, area, WHOLE).scale).toBe(1);
});

test("what was read for any zoom is enough for it", () => {
  for (let i = 0; i < 3000; i++) {
    const random = (from: number, to: number) => Math.round(from + ((i * 7919 + from * 31 + to * 17) % 1000) / 1000 * (to - from));
    const [size, room] = [{ width: random(1, 9000), height: random(1, 8000) }, { width: random(200, 3000), height: random(100, 2000) }];
    const zoom = { factor: 1 + (i % 37) / 4, x: (i % 11) / 10, y: (i % 13) / 12 };
    const read = neededPart(size, room, zoom);
    expect(isEnough(read, neededPart(size, room, zoom, 0))).toBe(true);
    expect(read.width * read.scale).toBeLessThanOrEqual(room.width * 1.25 + 4);
    expect(read.height * read.scale).toBeLessThanOrEqual(room.height * 1.25 + 4);
  }
});
