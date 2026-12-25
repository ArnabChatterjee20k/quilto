import { expect, test } from "vitest";
import { cellAt, indexAt, isOnLook, isOnTick, listAsCollage, placeList, scrollToSame, shortNameOf, shownBetween } from "../src/photo-list.ts";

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
    expect(times, `${width} px`).toBeLessThan(4.5);
    const { cellWidth, photoHeight } = placeList(1000, width, 8, 80, 1, true);
    expect(Math.min(cellWidth, photoHeight), `${width} px`).toBeGreaterThanOrEqual(72);
  }
  expect(placeList(1000, 390, 8, 80, 1, true).columns).toBe(5);
  expect(inSight(1120, 595, true)).toBeGreaterThan(50);
  expect(placeList(1000, 1120, 8, 80, 2, true)).toEqual(placeList(1000, 1120, 8, 80, 1, true)); // No name and no date below them.
});

test("a photo stays at its height when the size of all changes, and back", () => {
  for (const [width, height] of [[390, 720], [1120, 595]] as const) {
    const [large, small] = [false, true].map((isSmall) => placeList(1000, width, 8, 80, 1, isSmall)) as [ReturnType<typeof placeList>, ReturnType<typeof placeList>];
    const middleOf = (list: typeof large, index: number, scroll: number) => cellAt(list, index).y + list.photoHeight / 2 - scroll;
    const scroll = cellAt(large, 500).y - 200;
    const smaller = scrollToSame(large, small, 500, scroll, height);
    expect(middleOf(small, 500, smaller)).toBeCloseTo(middleOf(large, 500, scroll), 3);
    expect(scrollToSame(small, large, 500, smaller, height)).toBeCloseTo(scroll, 3);
    expect(scrollToSame(large, small, 1, 0, height)).toBe(0);
    expect(scrollToSame(large, small, 999, large.height - height, height)).toBeLessThanOrEqual(small.height - height);
  }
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
  expect([isOnTick(small, 118, 68), isOnLook(small, 118, 68)]).toEqual([true, false]);
  expect(isOnLook(small, 142, 92)).toBe(true);
});
