import { expect, it } from "vitest";
import { arrangedAnew, arrangementFrom, placeLayout, setTileLocked } from "../src/index.ts";
import type { Arrangement, CanvasSize, Layout, Photo, Tile } from "../src/index.ts";

const [square, story, banner] = [{ width: 1080, height: 1080 }, { width: 1080, height: 1920 }, { width: 4000, height: 1000 }] as const;
const photos = (count: number): Photo[] => Array.from({ length: count }, (_, i) => ({ id: `${i}`, width: [1500, 1000, 1333][i % 3]!, height: [1000, 1500, 1000][i % 3]! }));

/** As the layout alone has them. */
function laidOut(count: number, canvas: CanvasSize, layout: Layout = { kind: "justified", rows: "auto" }): Arrangement {
  const { placements, angles } = placeLayout(photos(count), { canvas, layout, gap: 10, margin: 30, cornerRadius: 0, background: [1, 1, 1, 1] });
  return arrangementFrom(photos(count), placements, canvas, angles);
}
const changed = (arrangement: Arrangement, id: string, change: (tile: Tile) => Partial<Tile>): Arrangement =>
  ({ ...arrangement, tiles: arrangement.tiles.map((tile) => (tile.photoId === id ? { ...tile, ...change(tile) } : tile)) });
const tileOf = ({ tiles }: Arrangement, id: string) => tiles.find(({ photoId }) => photoId === id)!;

it("fills the other canvas like the layout, with what was moved, turned and resized by hand still so", () => {
  for (const count of [5, 20, 100])
    for (const canvas of [story, banner])
      for (const layout of [undefined, { kind: "scatter" }] as const) {
        const [before, after] = [laidOut(count, square, layout), laidOut(count, canvas, layout)];
        const byHand = changed(changed(before, "1", ({ x }) => ({ x: x + 20, angle: 12 })), "3", ({ width, height }) => ({ width: width * 1.2, height: height * 1.2 }));
        const anew = arrangedAnew(byHand, before, after)!;
        const label = `${count} photos, ${canvas.width}x${canvas.height}`;
        for (const tile of after.tiles) if (!["1", "3"].includes(tile.photoId)) expect(tileOf(anew, tile.photoId), label).toEqual(tile);
        const [turned, larger] = [tileOf(anew, "1"), tileOf(anew, "3")];
        expect(turned, label).toMatchObject({ angle: 12, y: tileOf(after, "1").y });
        expect(turned.x, label).toBeGreaterThan(tileOf(after, "1").x);
        const shape = ({ width, height }: Tile) => width / height;
        expect(shape(larger) / shape(tileOf(byHand, "3")), label).toBeCloseTo(1, 6);
        expect((larger.width * larger.height) / (tileOf(after, "3").width * tileOf(after, "3").height), label).toBeCloseTo(1.44, 1);
        expect(anew, label).toMatchObject(canvas);
      }
});

it("puts a photo beside the one that it was put beside, and lets two that traded places do so there", () => {
  const [before, after] = [laidOut(12, square), laidOut(12, banner)];
  const target = tileOf(before, "8");
  const near = tileOf(arrangedAnew(changed(before, "0", () => ({ x: target.x + 30, y: target.y })), before, after)!, "0");
  expect(Math.hypot(near.x - tileOf(after, "8").x, near.y - tileOf(after, "8").y)).toBeLessThan(80);

  const swapped = { ...before, tiles: before.tiles.map((tile) => ({ ...tile, photoId: { 2: "7", 7: "2" }[tile.photoId] ?? tile.photoId })) };
  const anew = arrangedAnew(swapped, before, after)!;
  expect(tileOf(anew, "2")).toEqual({ ...tileOf(after, "7"), photoId: "2" });
  expect(tileOf(anew, "7")).toEqual({ ...tileOf(after, "2"), photoId: "7" });
});

it("keeps the locks and what covers what", () => {
  const [before, after] = [laidOut(9, square), laidOut(9, story)];
  const [first, ...others] = setTileLocked(before, "4", true).tiles;
  const anew = arrangedAnew({ ...before, tiles: [...others, first!] }, before, after)!;
  expect(anew.tiles.map(({ photoId }) => photoId)).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "0"]);
  expect(anew.tiles.filter(({ locked }) => locked).map(({ photoId }) => photoId)).toEqual(["4"]);
});

it("leaves no photo hidden that could be seen before", () => {
  const [before, after] = [laidOut(6, square), laidOut(6, banner)];
  // Large, over the empty place where it was and only a part of another one.
  const target = tileOf(before, "4");
  const byHand = changed(before, "5", ({ width, height }) => ({ x: target.x + target.width * 0.4, y: target.y + target.height * 0.4, width: width * 1.6, height: height * 1.6 }));
  const anew = arrangedAnew(byHand, before, after)!;
  const [small, large] = [tileOf(anew, "4"), tileOf(anew, "5")];
  const left = (tile: Tile) => tile.x - tile.width / 2, top = (tile: Tile) => tile.y - tile.height / 2;
  const isInFront = anew.tiles.indexOf(small) > anew.tiles.indexOf(large);
  const isMostlyFree = left(large) > left(small) + small.width * 0.1 || top(large) > top(small) + small.height * 0.1;
  expect(isInFront || isMostlyFree).toBe(true);
});

it("gives nothing when most photos were moved, or the layout has others", () => {
  const [before, after] = [laidOut(6, square), laidOut(6, story)];
  const moved = (ids: readonly string[]) => ids.reduce((arrangement, id) => changed(arrangement, id, ({ x }) => ({ x: x + 40 })), before);
  expect(arrangedAnew(moved(["0", "1", "2"]), before, after)).not.toBeNull();
  expect(arrangedAnew(moved(["0", "1", "2", "3"]), before, after)).toBeNull();
  expect(arrangedAnew(before, before, laidOut(7, story))).toBeNull();
});
