import { expect, test } from "vitest";
import { collagePresets, photosKeptApart, placeLayout, shuffledPhotos } from "../src/index.ts";
import type { Layout } from "../src/index.ts";
import { randomFrom } from "./random.ts";
import { partOfAllowedTime } from "./timing.ts";

const shapes = [[4, 3], [4, 3], [3, 4], [16, 9]] as const;

/** Photos of which every second series of `length` looks alike, and the rest like nothing else. */
function photosInSeries(count: number, length: number) {
  const photos = new Map(Array.from({ length: count }, (_, i) => [`${i}`, { id: `${i}`, width: shapes[i % 4]![0], height: shapes[i % 4]![1] }]));
  const alike = new Map<string, ReadonlySet<string>>();
  for (const id of photos.keys()) {
    const series = Math.floor(+id / length);
    if (series % 2 === 0) alike.set(id, new Set([...photos.keys()].filter((other) => other !== id && Math.floor(+other / length) === series)));
  }
  const place = (layout: Layout) => (ids: readonly string[]) =>
    placeLayout(ids.map((id) => photos.get(id)!), { canvas: { width: 1000, height: 1250 }, layout, gap: count > 300 ? 2 : 10, margin: 10, cornerRadius: 0, background: [1, 1, 1, 1] });
  return { ids: [...photos.keys()], place, alikeTo: (id: string) => alike.get(id) };
}

const grid: Layout = { kind: "grid", columns: 3 };
const inColumns = (ids: readonly string[]) => ids.map((id, i) => [id, i % 3, Math.floor(i / 3)] as const);

test("no two that look alike share a side in a grid, and all photos are still there", () => {
  const { ids, place } = photosInSeries(9, 9);
  const alikeTo = (id: string) => (+id < 4 ? new Set(["0", "1", "2", "3"].filter((other) => other !== id)) : undefined);
  const { photoIds, pairsBeside } = photosKeptApart(ids, place(grid), alikeTo, new Set());
  expect(pairsBeside).toBe(0);
  expect([...photoIds].sort()).toEqual(ids);
  const alike = inColumns(photoIds).filter(([id]) => +id < 4);
  for (const [id, x, y] of alike) for (const [other, otherX, otherY] of alike) if (id !== other) expect(Math.abs(x - otherX) + Math.abs(y - otherY)).toBeGreaterThan(1);
});

test("every layout of the presets keeps series apart", () => {
  const { ids, place, alikeTo } = photosInSeries(60, 5);
  for (const { id, layout } of collagePresets) {
    for (let seed = 1; seed <= 3; seed++) {
      const { pairsBeside } = photosKeptApart(shuffledPhotos(ids, [], randomFrom(seed)), place(layout), alikeTo, new Set());
      expect(pairsBeside, `${id} ${seed}`).toBe(0);
    }
  }
});

test("photos that must stay do", () => {
  const { ids, place, alikeTo } = photosInSeries(24, 4);
  const staying = new Set(["0", "1", "10", "23"]); // The first two are beside each other, and that can't be helped.
  const { photoIds, pairsBeside } = photosKeptApart(ids, place(grid), alikeTo, staying);
  for (const id of staying) expect(photoIds.indexOf(id)).toBe(+id);
  expect(pairsBeside).toBe(1);
});

test("the same list comes back when nothing looks alike or everything does", () => {
  const { ids, place } = photosInSeries(9, 9);
  expect(photosKeptApart(ids, place(grid), () => undefined, new Set())).toEqual({ photoIds: ids, pairsBeside: 0 });
  const all = photosKeptApart(ids, place(grid), (id) => new Set(ids.filter((other) => other !== id)), new Set());
  expect(all).toEqual({ photoIds: ids, pairsBeside: 12 });
});

test("it stops when there is no time left", () => {
  const { ids, place, alikeTo } = photosInSeries(60, 5);
  expect(photosKeptApart(ids, place(grid), alikeTo, new Set(), () => false).photoIds).toBe(ids);
});

test("1,000 photos take less time than one Shuffle may take", { timeout: 60_000 }, () => {
  const { ids, place, alikeTo } = photosInSeries(1000, 5);
  const orders = Array.from({ length: 12 }, (_, i) => shuffledPhotos(ids, [], randomFrom(i + 1)));
  const inGrid = place({ kind: "grid", columns: "auto" });
  expect(partOfAllowedTime(25, orders.length, (run) => photosKeptApart(orders[run]!, inGrid, alikeTo, new Set()))).toBeLessThan(1);
});
