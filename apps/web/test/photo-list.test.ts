import { expect, test } from "vitest";
import { cellAt, headingHeight, heightInWindow, indexAt, indexBeside, isOnLook, isOnTick, listAsCollage, nearestTo, placeList, scrollToShow, shortNameOf, shownBetween } from "../src/photo-list.ts";

test("every place finds its photo again, and there is none between them", () => {
  for (const width of [320, 390, 600, 1120, 2400]) {
    const list = placeList(1000, width, 8, 80, 2);
    for (const index of [0, 1, list.columns, 999]) {
      const { x, y } = cellAt(list, index);
      expect(x + list.cellWidth).toBeLessThanOrEqual(width);
      expect(indexAt(list, x + 1, y + 1)).toBe(index);
      expect(indexAt(list, x + list.cellWidth - 1, y + list.photoHeight + 30)).toBe(index);
      expect(indexAt(list, x + 1, y - 1)).toBeUndefined();
      expect(indexAt(list, x - 1, y + 1)).toBeUndefined();
    }
    const last = cellAt(list, 999);
    expect(last.y + list.rowHeight - list.gap + 80).toBeLessThanOrEqual(list.height);
    expect(indexAt(list, 100, list.height + 500)).toBeUndefined();
  }
  expect(placeList(9, 390, 8, 80, 1).columns).toBe(3);
});

test("about three times as many small photos are in sight, and a finger still hits each", () => {
  const inSight = (width: number, height: number, isSmall: boolean) => {
    const { columns, rowHeight } = placeList(1000, width, 8, 80, 1, isSmall);
    return (columns * height) / rowHeight;
  };
  for (const [width, height] of [[320, 508], [360, 580], [390, 720], [430, 870], [768, 960], [1120, 595], [1600, 900]] as const) {
    const times = inSight(width, height, true) / inSight(width, height, false);
    expect(times, `${width} px`).toBeGreaterThan(2.1);
    expect(times, `${width} px`).toBeLessThan(5);
    const { cellWidth, photoHeight } = placeList(1000, width, 8, 80, 1, true);
    expect(Math.min(cellWidth, photoHeight), `${width} px`).toBeGreaterThanOrEqual(72);
  }
  expect(placeList(1000, 390, 8, 80, 1, true).columns).toBe(5);
  expect(inSight(1120, 595, true)).toBeGreaterThan(50);
  expect(placeList(1000, 1120, 8, 80, 2, true)).toEqual(placeList(1000, 1120, 8, 80, 1, true)); // No name and no date below them.
});

test("between photos, the nearest one counts, also beside the list and below its end", () => {
  const list = placeList(7, 390, 8, 80, 1); // Three beside each other.
  const { x, y } = cellAt(list, 4);
  expect(nearestTo(list, x + 5, y + 5)).toBe(4);
  expect(nearestTo(list, x - 2, y + 5)).toBe(3);
  expect(nearestTo(list, x + 5, y - 2)).toBe(1);
  expect([nearestTo(list, 0, 0), nearestTo(list, 389, 10), nearestTo(list, 389, 5000)]).toEqual([0, 2, 6]);
});

test("a photo keeps its height in the window in another list, as far as the list goes", () => {
  for (const [width, height] of [[390, 720], [1120, 595]] as const) {
    const [large, small] = [false, true].map((isSmall) => placeList(1000, width, 8, 80, 1, isSmall)) as [ReturnType<typeof placeList>, ReturnType<typeof placeList>];
    for (const list of [large, small]) {
      expect(heightInWindow(list, 500, scrollToShow(list, 500, 200, height))).toBeCloseTo(200, 3);
      expect(scrollToShow(list, 1, 300, height)).toBe(0);
      expect(scrollToShow(list, 999, 10, height)).toBe(list.height - height);
    }
  }
});

test("the middle of every photo picks it, and the tick's own middle ticks it", () => {
  for (const isSmall of [false, true]) for (const width of [320, 360, 390, 844, 1120]) {
    const list = placeList(8, width, 8, 80, 1, isSmall);
    const shapes = [[2, 3], [3, 2], [1, 1], [1, 6], [6, 1], [1, 20], [20, 1], [4, 5]].map(([width, height], i) => ({ id: `${i}`, width: width! * 100, height: height! * 100 }));
    const { placements } = listAsCollage(list, shapes, width, [0, 0, 0, 1]);
    shapes.forEach((shape, i) => {
      const placement = placements.subarray(i * 4, i * 4 + 4);
      const [x, y, photoWidth, photoHeight] = placement as unknown as [number, number, number, number];
      const about = `${shape.width}:${shape.height} at ${width}${isSmall ? ", small" : ""}`;
      expect(isOnTick(placement, x + photoWidth / 2, y + photoHeight / 2, isSmall), about).toBe(false);
      expect(isOnTick(placement, x + 18, y + 18, isSmall), about).toBe(true);
      expect(isOnTick(placement, x + 7, y + 7, isSmall), about).toBe(true);
      for (let turn = 0; turn < 12; turn++) expect(isOnTick(placement, x + 18 + 11.9 * Math.sin(turn), y + 18 + 11.9 * Math.cos(turn), isSmall), about).toBe(true); // All of its circle.
      expect(isOnTick(placement, x + 32, y + 18, isSmall), about).toBe(photoWidth > 68 || !isSmall);
    });
  }
  // As before with large ones.
  expect([39, 41].map((x) => isOnTick([0, 0, 65, 98], x, 10, false))).toEqual([true, false]);
});

test("only the rows in sight count as shown", () => {
  const list = placeList(1000, 1120, 8, 80, 1);
  const [first, end] = shownBetween(list, 20_000, 20_600);
  expect(first % list.columns).toBe(0);
  expect(cellAt(list, first).y + list.rowHeight).toBeGreaterThan(20_000);
  expect(cellAt(list, end - 1).y).toBeLessThanOrEqual(20_600);
  expect(end - first).toBeLessThan(30);
  expect(shownBetween(list, 0, 1e9)).toEqual([0, 1000]);
});

test("photos are whole and in the middle of their places", () => {
  const list = placeList(2, 390, 8, 80, 1);
  const { placements } = listAsCollage(list, [{ id: "a", width: 3000, height: 1000 }, { id: "b", width: 1000, height: 4000 }], 390, [0, 0, 0, 1]);
  const [x, y, width, height] = placements;
  expect(width! / height!).toBeCloseTo(3, 4);
  expect([x, width]).toEqual([list.left, expect.closeTo(list.cellWidth, 3)]);
  expect(y! + height! / 2).toBeCloseTo(8 + list.photoHeight / 2, 3);
  expect(placements[7]).toBeCloseTo(list.photoHeight, 3);
});

test("a name that is too long loses its ending first, and then its middle", () => {
  const widthOf = (text: string) => [...text].length;
  expect(shortNameOf("IMG_1.jpg", 9, widthOf)).toBe("IMG_1.jpg");
  expect(shortNameOf("IMG_1.jpg", 5, widthOf)).toBe("IMG_1");
  expect(shortNameOf("IMG_20240512_173045.jpeg", 12, widthOf)).toBe("IMG_2…173045");
  expect(shortNameOf("👨‍🎨 am See.png", 3, widthOf)).toMatch(/…/);
  expect(shortNameOf(".jpg", 2, widthOf)).toMatch(/…/);
});

test("the button that shows a photo large has room for a finger, and leaves the tick alone", () => {
  const usual = [100, 50, 115, 98];
  expect(isOnLook(usual, 100 + 115 - 19, 50 + 98 - 19)).toBe(true);
  expect(isOnLook(usual, 100 + 115 - 39, 50 + 98 - 39)).toBe(true);
  expect(isOnLook(usual, 157, 90)).toBe(false);
  // On a very small photo they would lie over each other.
  const small = [100, 50, 40, 40];
  expect([isOnTick(small, 118, 68, false), isOnLook(small, 118, 68)]).toEqual([true, false]);
  expect(isOnLook(small, 142, 92)).toBe(true);
});

test("larger letters below the photos move the rows apart, and nothing where there are none", () => {
  const [usual, larger] = [placeList(1000, 390, 8, 80, 2), placeList(1000, 390, 8, 80, 2, false, 27)];
  expect(larger.rowHeight - usual.rowHeight).toBe(2 * (27 - 18));
  expect(larger.photoHeight).toBe(usual.photoHeight);
  const { x, y } = cellAt(larger, 7);
  expect(indexAt(larger, x + 1, y + larger.photoHeight + 6 + 2 * 27 - 1)).toBe(7);
  expect(placeList(1000, 390, 8, 80, 2, true, 27).height).toBe(placeList(1000, 390, 8, 80, 2, true).height);
});

test("groups begin in rows of their own, below a heading", () => {
  const list = placeList(9, 390, 40, 80, 1, false, undefined, [4, 2, 3]); // Three beside each other.
  const at = (index: number) => cellAt(list, index), heading = headingHeight(390);
  expect(headingHeight(800)).toBeLessThan(heading); // There the reason stands beside the name.
  expect([0, 4, 6].map((index) => at(index).x)).toEqual([12, 12, 12]);
  expect(at(0).y).toBe(40 + heading);
  expect(at(4).y).toBe(at(3).y + list.rowHeight + heading);
  expect(at(6).y).toBe(at(4).y + list.rowHeight + heading);
  for (let index = 0; index < 9; index++) {
    expect(indexAt(list, at(index).x + 5, at(index).y + 5)).toBe(index);
    expect(nearestTo(list, at(index).x + 5, at(index).y + 5)).toBe(index);
  }
  expect(indexAt(list, at(3).x + list.cellWidth + list.gap + 5, at(3).y + 5)).toBeUndefined(); // Beside the last one of the first group.
  expect(indexAt(list, 20, at(4).y - 10)).toBeUndefined(); // On a heading.
  expect(shownBetween(list, at(3).y + 1, at(4).y - 1)).toEqual([3, 4]);
  expect(shownBetween(list, at(4).y - 1, at(6).y + 1)).toEqual([4, 9]);
});

test("the arrow keys go up and down through groups", () => {
  const list = placeList(9, 390, 8, 80, 1, false, undefined, [4, 2, 3]);
  const go = (index: number, step: -1 | 1) => indexBeside(list, index, step);
  expect([0, 1, 2, 3, 4, 5].map((index) => go(index, 1))).toEqual([3, 3, 3, 4, 6, 7]);
  expect([8, 7, 6, 5, 4, 3].map((index) => go(index, -1))).toEqual([5, 5, 4, 3, 3, 0]);
  expect([go(7, 1), go(1, -1)]).toEqual([9, -1]);
  const single = placeList(9, 390, 8, 80, 1);
  expect([go(0, 1), indexBeside(single, 7, 1), indexBeside(single, 1, -1)]).toEqual([3, 10, -2]);
});
