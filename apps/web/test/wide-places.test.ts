import { expect, it } from "vitest";
import { placeLayout } from "@quilto/engine";
import type { FaceBox, Photo } from "@quilto/engine";
import { collageFrom, startingChoices, withSwaps } from "../src/collage-choices.ts";
import type { CollageChoices } from "../src/collage-choices.ts";
import { MOST_WIDE, withWidePlaces } from "../src/wide-places.ts";

const face = (x: number): FaceBox => ({ x: x - 0.07, y: 0.26, width: 0.14, height: 0.28 });
const GROUP = [face(0.18), face(0.5), face(0.82)];

/** The photos at `groups` are wide and show three people side by side. */
function chosen(count: number, groups: readonly number[], changed: Partial<CollageChoices> = {}) {
  const photos: Photo[] = Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: groups.includes(i) ? 1600 : 900, height: groups.includes(i) ? 1000 : 1200 }));
  const choices: CollageChoices = { ...startingChoices, layout: { kind: "grid", columns: "auto" }, size: "Post 4:5", photoIds: photos.map(({ id }) => id), ...changed };
  const placed = (tried: CollageChoices) => {
    const collage = collageFrom(tried, count), { placements, angles } = placeLayout(photos, collage);
    return { collage, ids: tried.photoIds, photos, placements, angles, crops: photos.map((_, i) => (groups.includes(i) ? { zoom: 1, faces: GROUP } : undefined)) };
  };
  return { choices, placed, layout: withWidePlaces(choices, photos, placed as never).layout };
}

it("gives up to two groups that would be cut a place across two columns, and all photos stay inside without lying over each other", () => {
  for (const count of [5, 8, 12, 13, 24, 40]) {
    const { choices, placed, layout } = chosen(count, [1, 3, 4]);
    expect(layout, `${count} photos`).toMatchObject({ kind: "grid" });
    const wide = (layout as { wide?: readonly number[] }).wide ?? [];
    expect(wide.length, `${count} photos`).toBeGreaterThan(0);
    expect(wide.length).toBeLessThanOrEqual(MOST_WIDE);
    expect([1, 3, 4]).toEqual(expect.arrayContaining([...wide]));
    const { placements, collage } = placed({ ...choices, layout });
    const tiles = Array.from({ length: count }, (_, i) => placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number]);
    tiles.forEach(([x, y, width, height], i) => {
      expect(Math.min(x, y, width, height)).toBeGreaterThanOrEqual(0);
      expect(Math.max(x + width - collage.canvas.width, y + height - collage.canvas.height)).toBeLessThan(0.01);
      for (const [ox, oy, ow, oh] of tiles.slice(i + 1)) expect(x + width <= ox + 0.01 || ox + ow <= x + 0.01 || y + height <= oy + 0.01 || oy + oh <= y + 0.01, `${count} photos, ${i}`).toBe(true);
    });
  }
});

it("fills the whole canvas with any number of columns, also with one", () => {
  for (const canvas of [{ width: 1080, height: 1350 }, { width: 1080, height: 1920 }, { width: 400, height: 4000 }]) for (const count of [2, 4, 5, 8, 12, 13]) for (let i = 0; i < count; i++) for (let j = i; j < count; j++) for (const columns of ["auto", 1, 2, 3, 4, 5, 7, 20] as const) {
    const photos: Photo[] = Array.from({ length: count }, (_, photo) => ({ id: `${photo}`, width: photo === i || photo === j ? 1600 : 900, height: 1200 }));
    const { placements } = placeLayout(photos, { ...collageFrom(startingChoices, count), canvas, margin: 0, gap: 0, layout: { kind: "grid", columns, wide: i === j ? [i, count] : [i, j] } }); // Nobody is at `count`.
    let area = 0;
    for (let photo = 0; photo < count; photo++) area += placements[photo * 4 + 2]! * placements[photo * 4 + 3]!;
    expect(area / canvas.width / canvas.height, `${count} photos in ${columns} columns, ${i} and ${j} wide`).toBeCloseTo(1, 4);
  }
});

it("leaves everything as it is without groups, in Freeform, in strips and in other layouts", () => {
  for (const { choices, layout } of [
    chosen(12, []), chosen(12, [1], { isFreeform: true }), chosen(12, [1], { layout: { kind: "grid", columns: "auto", strips: "columns" } }), chosen(12, [1], { layout: { kind: "circles" } }), chosen(200, [1]),
  ]) expect(layout).toBe(choices.layout);
});

it("keeps the wide places where they are when photos are swapped", () => {
  const { choices, layout } = chosen(12, [1]);
  const swapped = withSwaps({ ...choices, layout }, [["1", "5"]] as never, undefined);
  expect(swapped.layout ?? layout).toEqual(layout);
});
