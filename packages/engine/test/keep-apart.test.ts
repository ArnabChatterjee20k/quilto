import { expect, test } from "vitest";
import { collagePresets, photosKeptApart, placeLayout, shuffledPhotos } from "../src/index.ts";
import type { Layout, TilePlacements } from "../src/index.ts";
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

/** Pairs that look alike and have a side in common, by where their edges are. `photosKeptApart` has its own measure, and this checks it. */
function alikeSideBySide({ photoIds, placements }: TilePlacements, alikeTo: (id: string) => ReadonlySet<string> | undefined, gap: number): number {
  const tiles = photoIds.map((id, i) => {
    const [left, top, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    return { id, left, top, right: left + width, bottom: top + height, short: Math.min(width, height) };
  });
  let count = 0;
  tiles.forEach((one, i) => {
    for (const other of tiles.slice(0, i)) {
      if (!alikeTo(one.id)?.has(other.id)) continue;
      const across = Math.max(one.left, other.left) - Math.min(one.right, other.right);
      const down = Math.max(one.top, other.top) - Math.min(one.bottom, other.bottom);
      if (Math.max(across, down) <= gap * 1.5 && Math.min(across, down) < -0.2 * Math.min(one.short, other.short)) count++;
    }
  });
  return count;
}

// Like Shuffle, it tries several orders of few photos and takes the one that counts as best.
test.each([[9, 3, 16, 0.2], [17, 3, 1, 0.03], [60, 5, 1, 0]])("%i photos of mixed shapes, in series of %i, are rarely side by side with one like them in any preset", (photoCount, length, tries, most) => {
  const { ids, place, alikeTo } = photosInSeries(photoCount, length);
  const failed = collagePresets.flatMap(({ id, layout }) => Array.from({ length: 12 }, (_, shuffle) => {
    const tried = Array.from({ length: tries }, (_, i) => photosKeptApart(shuffledPhotos(ids, [], randomFrom(shuffle * tries + i + 1)), place(layout), alikeTo, new Set()));
    const best = tried.reduce((one, other) => (other.pairsBeside < one.pairsBeside ? other : one));
    return alikeSideBySide(place(layout)(best.photoIds), alikeTo, 10) > 0 ? [id] : [];
  }).flat());
  expect(failed.length / (collagePresets.length * 12), failed.join()).toBeLessThanOrEqual(most);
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

/** Photos of 100 x 20, one below the other, `step` from middle to middle. */
const oneBelowTheOther = (photoIds: readonly string[], step: number, angle: number): TilePlacements => ({
  photoIds, placements: Float32Array.from(photoIds.flatMap((_, i) => [0, i * step, 100, 20])), angles: new Float32Array(photoIds.length).fill(angle),
});
const alikeByLetter = (ids: readonly string[]) => (id: string) => new Set(ids.filter((other) => other !== id && other[0] === id[0]));

test("a turned photo reaches as far as it does on the canvas", () => {
  const ids = ["a1", "a2", "b", "c"];
  const pairsAt = (angle: number) => photosKeptApart(ids, (order) => oneBelowTheOther(order, 110, angle), alikeByLetter(ids), new Set(ids)).pairsBeside;
  expect(pairsAt(0)).toBe(0); // 90 lie between them.
  expect(pairsAt(90)).toBe(1); // Upright, only 10 do.
  expect(pairsAt(-90)).toBe(1);
});

test("the best order counts, not the last one", () => {
  const ids = ["a1", "a2", "b1", "c", "b2"];
  // With any other order, this layout moves all photos onto one place, where each is beside each.
  const place = (order: readonly string[]) => oneBelowTheOther(order, order.join() === ids.join() ? 30 : 0, 0);
  expect(photosKeptApart(ids, place, alikeByLetter(ids), new Set())).toEqual({ photoIds: ids, pairsBeside: 1 });
});

test("it stops when there is no time left", () => {
  const { ids, place, alikeTo } = photosInSeries(120, 5);
  expect(photosKeptApart(ids, place(grid), alikeTo, new Set(), () => false).photoIds).toBe(ids);
});

/** 60 photos of which the first 16 look alike. */
function withLongSeries() {
  const { ids, place } = photosInSeries(60, 60);
  const series = ids.slice(0, 16);
  return { ids, series, place, alikeTo: (id: string) => (+id < 16 ? new Set(series.filter((other) => other !== id)) : undefined) };
}
test("without time, few photos still get one round, and it nearly gets a quarter of the photos apart", () => {
  const { ids, place, alikeTo } = withLongSeries();
  for (const [layout, most] of [[{ kind: "honeycomb" }, 2.5], [{ kind: "circles" }, 0], [{ kind: "grid", columns: "auto" }, 0]] as const) {
    const pairs = Array.from({ length: 10 }, (_, seed) => photosKeptApart(shuffledPhotos(ids, [], randomFrom(seed + 1)), place(layout), alikeTo, new Set(), () => false).pairsBeside);
    expect(pairs.reduce((sum, count) => sum + count, 0) / pairs.length, layout.kind).toBeLessThanOrEqual(most);
  }
});

test("a long series gets other places, and other photos in them, with each Shuffle", () => {
  const { ids, series, place, alikeTo } = withLongSeries();
  const orders = Array.from({ length: 10 }, (_, seed) => photosKeptApart(shuffledPhotos(ids, [], randomFrom(seed + 1)), place({ kind: "honeycomb" }), alikeTo, new Set()).photoIds);
  for (const order of orders) expect([...order].sort()).toEqual([...ids].sort());
  const placesOfSeries = orders.map((order) => order.flatMap((id, i) => (series.includes(id) ? [i] : [])).join());
  expect(new Set(placesOfSeries).size).toBeGreaterThan(5);
  for (const [i, order] of orders.entries()) {
    for (const other of orders.slice(0, i)) expect(order.filter((id, at) => other[at] === id).length).toBeLessThan(12);
  }
});

test("photos of a long series that must stay do, and the others keep away from them", () => {
  const { ids, place, alikeTo } = withLongSeries();
  const staying = new Set(["0", "9", "59"]);
  const { photoIds, pairsBeside } = photosKeptApart(ids, place({ kind: "grid", columns: "auto" }), alikeTo, staying);
  for (const id of staying) expect(photoIds.indexOf(id)).toBe(+id);
  expect(pairsBeside).toBe(0);
});

test("1,000 photos take less time than one Shuffle may take", { timeout: 60_000 }, () => {
  const { ids, place, alikeTo } = photosInSeries(1000, 5);
  const orders = Array.from({ length: 12 }, (_, i) => shuffledPhotos(ids, [], randomFrom(i + 1)));
  const inGrid = place({ kind: "grid", columns: "auto" });
  expect(partOfAllowedTime(25, orders.length, (run) => photosKeptApart(orders[run]!, inGrid, alikeTo, new Set()))).toBeLessThan(1);
});
