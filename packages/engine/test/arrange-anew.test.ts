import { expect, it } from "vitest";
import { arrangedAnew, arrangementFrom, placeLayout, placeTiles, setTileLocked } from "../src/index.ts";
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
        expect(turned.angle, label).toBe(12);
        expect(Math.abs(turned.y - tileOf(after, "1").y), label).toBeLessThan(turned.height / 10); // It moves in when a turned corner would be over the edge.
        if (partsOver(tileOf(byHand, "1"), square).every((part) => part === 0) && Math.max(...partsOver({ ...turned, x: turned.x + 1 }, canvas)) === 0) expect(turned.x, label).toBeGreaterThan(tileOf(after, "1").x);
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

/** How much of each photo is seen, by many more points than the engine looks at. */
function partsSeen(arrangement: Arrangement, canvas: CanvasSize): Map<string, number> {
  const POINTS = 61;
  const { photoIds, placements, angles } = placeTiles(arrangement, canvas);
  const boxes = photoIds.map((id, i) => {
    const [x, y, width, height] = placements.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
    const radians = (angles[i]! * Math.PI) / 180;
    return { id, x: x + width / 2, y: y + height / 2, width, height, cos: Math.cos(radians), sin: Math.sin(radians) };
  });
  return new Map(boxes.map(({ id, x, y, width, height, cos, sin }, i) => {
    let seen = 0;
    for (let point = 0; point < POINTS * POINTS; point++) {
      const [right, down] = [(((point % POINTS) + 0.5) / POINTS - 0.5) * width, ((Math.floor(point / POINTS) + 0.5) / POINTS - 0.5) * height];
      const [atX, atY] = [x + right * cos - down * sin, y + right * sin + down * cos];
      if (atX < 0 || atY < 0 || atX > canvas.width || atY > canvas.height) continue;
      const isUnder = boxes.slice(i + 1).some((other) => {
        const [dx, dy] = [atX - other.x, atY - other.y];
        return Math.abs(dx * other.cos + dy * other.sin) < other.width / 2 && Math.abs(dy * other.cos - dx * other.sin) < other.height / 2;
      });
      if (!isUnder) seen++;
    }
    return [id, seen / POINTS ** 2];
  }));
}

it("leaves every photo at least half of what was in sight of it, or gives nothing", () => {
  let [seed, filled] = [1, 0];
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 40; i++) {
    const layout: Layout = i % 2 ? { kind: "scatter" } : { kind: "justified", rows: "auto" };
    const canvas = i % 4 < 2 ? story : banner;
    const [before, after] = [laidOut(12, square, layout), laidOut(12, canvas, layout)];
    let byHand = before;
    // Also far over the edge, where a photo is shown with its middle on it.
    for (const id of ["3", "7", "10", "11"]) byHand = changed(byHand, id, ({ width, height }) => {
      const larger = 0.8 + random();
      return { x: (random() - 0.5) * 1400, y: (random() - 0.5) * 1400, width: width * larger, height: height * larger, angle: random() * 40 - 20 };
    });
    const anew = arrangedAnew(byHand, before, after);
    if (!anew) continue;
    filled++;
    const [seenBefore, seen] = [partsSeen(byHand, square), partsSeen(anew, canvas)];
    for (const [id, part] of seen) expect(part, `photo ${id} of collage ${i}, from ${seenBefore.get(id)}`).toBeGreaterThanOrEqual(seenBefore.get(id)! * 0.5 - 0.01);
  }
  expect(filled).toBeGreaterThan(20);
});

/** The box around a photo as it is turned. */
function boxOf({ width, height, angle }: Tile): [number, number] {
  const [cos, sin] = [Math.abs(Math.cos((angle * Math.PI) / 180)), Math.abs(Math.sin((angle * Math.PI) / 180))];
  return [width * cos + height * sin, width * sin + height * cos];
}
const fits = (tile: Tile, canvas: CanvasSize) => boxOf(tile)[0] <= canvas.width && boxOf(tile)[1] <= canvas.height;
/** How far a photo is over the left, right, top and bottom edge, as a part of the box around it. */
function partsOver(tile: Tile, canvas: CanvasSize): number[] {
  const [across, down] = boxOf(tile);
  return [[-tile.x, across, canvas.width], [tile.x, across, canvas.width], [-tile.y, down, canvas.height], [tile.y, down, canvas.height]].map(([at, size, room]) => Math.max(0, (at! + size! / 2 - room! / 2) / size!));
}

it("keeps a photo whole on the canvas that was whole on it, and nearly always one over an edge as far over it, also on the way back", () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let [whole, over, moreOrLess] = [0, 0, 0];
  for (const layout of [undefined, { kind: "grid", columns: "auto" }, { kind: "scatter" }] as const)
    for (const [from, to] of [[square, story], [square, banner], [story, banner], [banner, story]] as const)
      for (let i = 0; i < 60; i++) {
        const [before, after] = [laidOut(12, from, layout), laidOut(12, to, layout)];
        const id = `${i % 12}`;
        const byHand = changed(before, id, ({ x, y, width, height }) => {
          const larger = i % 3 ? 1 : 0.8 + random() * 0.6;
          return { x: x + (random() - 0.5) * width * 1.6, y: y + (random() - 0.5) * height * 1.6, width: width * larger, height: height * larger, ...(i % 4 === 3 && { angle: random() * 60 - 30 }) };
        });
        const label = `photo ${id}, ${layout?.kind ?? "rows"}, ${from.width}x${from.height} to ${to.width}x${to.height}, ${i}`;
        const check = (one: Tile, canvas: CanvasSize, other: Tile, otherCanvas: CanvasSize) => {
          if (Math.abs(one.x) > canvas.width / 2 || Math.abs(one.y) > canvas.height / 2) return; // Shown with its middle on the canvas.
          if (!fits(other, otherCanvas)) return;
          const [first, second] = [partsOver(one, canvas), partsOver(other, otherCanvas)];
          first.some((part) => part > 0) ? over++ : whole++;
          first.forEach((part, side) => {
            if (part >= 0.15 && first[side ^ 1] === 0) {
              if (Math.abs(second[side]! - part) > 1e-5) moreOrLess++; // Others would be hidden there.
            }
            else expect(second[side], `side ${side} of ${label}`).toBeLessThanOrEqual(part + 1e-5);
          });
        };
        const there = arrangedAnew(byHand, before, after);
        if (!there) continue;
        check(tileOf(byHand, id), from, tileOf(there, id), to);
        const larger = changed(there, id, ({ width, height }) => ({ width: width * 1.3, height: height * 1.3 }));
        const back = arrangedAnew(larger, there, byHand, true)!;
        const isWhole = partsOver(tileOf(larger, id), to).every((part) => part === 0) && partsOver(tileOf(byHand, id), from).every((part) => part === 0);
        const [hand, other] = [tileOf(byHand, id), tileOf(there, id)];
        const times = Math.max(hand.width / other.width, hand.height / other.height) * 1.3;
        const canBeWhole = fits({ ...hand, width: other.width * times, height: other.height * times }, from); // At its largest.
        if (isWhole && canBeWhole) for (const part of partsOver(tileOf(back, id), from)) expect(part, `back: ${label}`).toBeCloseTo(0, 5);
      }
  expect(whole).toBeGreaterThan(200);
  expect(over).toBeGreaterThan(100);
  expect(moreOrLess).toBeLessThan(over * 0.15); // Otherwise there would be nothing.
});

it("hardly ever gives nothing when one photo was moved and another one put over an edge, and the moved one stays whole", () => {
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const within = (at: number, most: number) => Math.min(Math.max(at, -most), most);
  let [nothing, asFarOver, total] = [0, 0, 0];
  for (const layout of [undefined, { kind: "grid", columns: "auto" }, { kind: "scatter" }] as const)
    for (const [from, to] of [[{ width: 1620, height: 1080 }, story], [square, story]] as const)
      for (let i = 0; i < 100; i++) {
        const [before, after] = [laidOut(20, from, layout), laidOut(20, to, layout)];
        const [id, other] = [`${i % 20}`, `${(i + 1 + Math.floor(random() * 19)) % 20}`];
        const moved = changed(before, id, (tile) => {
          const [across, down] = boxOf(tile);
          return { x: within(tile.x + (random() - 0.5) * tile.width * 1.6, (from.width - across) / 2), y: within(tile.y + (random() - 0.5) * tile.height * 1.6, (from.height - down) / 2) };
        });
        const byHand = changed(moved, other, ({ width, height, ...tile }) => {
          const larger = { ...tile, width: width * 1.4, height: height * 1.4 };
          return { ...larger, y: from.height / 2 + (random() * 0.3 - 0.35) * boxOf(larger)[1] };
        });
        const there = arrangedAnew(byHand, before, after);
        total++;
        if (!there) {
          nothing++;
          continue;
        }
        if (fits(tileOf(there, id), to)) for (const part of partsOver(tileOf(there, id), to)) expect(part, `photo ${id}, ${i}`).toBeCloseTo(0, 5);
        if (Math.abs(partsOver(tileOf(there, other), to)[3]! - partsOver(tileOf(byHand, other), from)[3]!) < 1e-5) asFarOver++;
      }
  expect(nothing / total).toBeLessThan(0.02);
  expect(asFarOver / total).toBeGreaterThan(0.95);
});

it("hardly ever gives nothing with two large photos over an edge, because they go further onto the canvas or off it where they hide others", () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const from = { width: 1620, height: 1080 };
  let [nothing, total] = [0, 0];
  for (const layout of [undefined, { kind: "grid", columns: "auto" }, { kind: "scatter" }] as const) {
    const [before, after] = [laidOut(20, from, layout), laidOut(20, story, layout)];
    for (let i = 0; i < 60; i++) {
      const ids = new Set<string>();
      while (ids.size < 5) ids.add(`${Math.floor(random() * 20)}`);
      const [large, larger, ...moved] = ids;
      let byHand = before;
      for (const [id, side] of [[large!, 1], [larger!, -1]] as const)
        byHand = changed(byHand, id, ({ width, height }) => ({ width: width * 1.6, height: height * 1.6, angle: 0, y: side * (from.height / 2 - height * 0.24) }));
      for (const id of moved) byHand = changed(byHand, id, ({ x, y, width, height }) => ({ x: x + (random() - 0.5) * width, y: y + (random() - 0.5) * height }));
      total++;
      if (!arrangedAnew(byHand, before, after)) nothing++;
    }
  }
  expect(nothing / total).toBeLessThan(0.06);
});

it("puts a moved photo where it covers no face, if there is such a place near its own, and hides no photo for that", () => {
  /** Everybody has a face in the middle of the photo and one at each side. */
  const missingIn = ({ tiles }: Arrangement) => tiles.filter((tile, i) => [-0.25, 0, 0.25].some((across) => {
    const turn = (tile.angle * Math.PI) / 180;
    const [x, y] = [tile.x + across * tile.width * Math.cos(turn), tile.y + across * tile.width * Math.sin(turn)];
    return tiles.slice(i + 1).some((other) => {
      const [dx, dy, back] = [x - other.x, y - other.y, (-other.angle * Math.PI) / 180];
      return Math.abs(dx * Math.cos(back) - dy * Math.sin(back)) < other.width / 2 && Math.abs(dx * Math.sin(back) + dy * Math.cos(back)) < other.height / 2;
    });
  })).map(({ photoId }) => photoId);
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let [hadMissing, stillMissing] = [0, 0];
  for (let i = 0; i < 140; i++) {
    const canvas = [story, banner, { width: 1080, height: 1350 }][i % 3]!;
    const wide = { width: 1500, height: 1000 };
    const [before, after] = [laidOut(12, wide), laidOut(12, canvas)];
    let byHand = before;
    for (const id of ["0", "6", "7"]) byHand = changed(byHand, id, ({ x, y, width, height }) => ({ x: x + (random() - 0.5) * width * 1.2, y: y + (random() - 0.5) * height, width: width * 0.7, height: height * 0.7 }));
    const [usual, anew] = [arrangedAnew(byHand, before, after), arrangedAnew(byHand, before, after, false, missingIn)];
    expect(anew === null, `${i}`).toBe(usual === null);
    if (!usual || !anew) continue;
    const known = missingIn(byHand);
    const [without, withFaces] = [usual, anew].map((one) => missingIn(one).filter((id) => !known.includes(id)).length) as [number, number];
    if (without === 0) expect(anew).toEqual(usual);
    expect(withFaces, `${i}`).toBeLessThanOrEqual(without);
    [hadMissing, stillMissing] = [hadMissing + (without > 0 ? 1 : 0), stillMissing + (withFaces > 0 ? 1 : 0)];
    const [seenBefore, seen] = [partsSeen(byHand, wide), partsSeen(anew, canvas)];
    for (const [id, part] of seen) expect(part, `photo ${id} of ${i}`).toBeGreaterThanOrEqual(seenBefore.get(id)! * 0.5 - 0.01);
    for (const tile of after.tiles) if (!["0", "6", "7"].includes(tile.photoId)) expect(tileOf(anew, tile.photoId)).toEqual(tile);
  }
  expect(hadMissing).toBeGreaterThan(8);
  expect(stillMissing).toBeLessThan(hadMissing / 5);
});

it("shows a hidden face only where no other photo loses much for it, and gives up after a while", () => {
  const [before, after] = [laidOut(12, square), laidOut(12, story)];
  const byHand = changed(before, "5", ({ x }) => ({ x: x + 20 }));
  const usual = arrangedAnew(byHand, before, after)!;
  let calls = 0;
  /** Everybody is only in sight while the photo that was moved covers the middle of another one. */
  const missingIn = (arrangement: Arrangement) => {
    calls++;
    const moved = tileOf(arrangement, "5");
    const isOnAnother = arrangement.tiles.some((tile) => tile !== moved && Math.hypot(tile.x - moved.x, tile.y - moved.y) < tile.width / 8);
    return arrangement === byHand || isOnAnother ? [] : ["5"];
  };
  expect(arrangedAnew(byHand, before, after, false, missingIn)).toEqual(usual);
  expect(calls).toBeGreaterThan(10);

  const [many, manyAfter] = [laidOut(60, square), laidOut(60, story)];
  let manyByHand = many;
  for (let i = 0; i < 20; i++) manyByHand = changed(manyByHand, `${i * 3}`, ({ x }) => ({ x: x + 4 }));
  calls = 0;
  arrangedAnew(manyByHand, many, manyAfter, false, (arrangement) => (calls++, arrangement === manyByHand || arrangement === manyAfter ? [] : ["0", "30"]));
  expect(calls).toBeGreaterThan(5);
  expect(calls).toBeLessThan(100);
});

it("leaves a photo at its height on the way back when it was only moved sideways meanwhile, and all others where they were", () => {
  for (const layout of [undefined, { kind: "scatter" }, { kind: "mosaic", seed: 3 }] as const)
    for (const count of [4, 8, 20])
      for (let i = 0; i < count; i++) {
        const id = `${i}`;
        const [upright, wide] = [laidOut(count, story, layout), laidOut(count, banner, layout)];
        const low = changed(upright, id, () => ({ x: 40, y: story.height / 2 - 20 }));
        const there = arrangedAnew(low, upright, wide);
        if (!there) continue;
        const back = arrangedAnew(changed(there, id, ({ x }) => ({ x: x + 25 })), there, low, true)!;
        const label = `photo ${id} of ${count}, ${layout?.kind ?? "rows"}`;
        expect(tileOf(back, id).y, label).toBe(tileOf(low, id).y);
        expect(back.tiles.filter(({ photoId }) => photoId !== id), label).toEqual(low.tiles.filter(({ photoId }) => photoId !== id));
      }
});

it("never moves another photo on the way back, or changes what covers what among them, whatever was done to one", () => {
  const toFront = (arrangement: Arrangement, id: string) => ({ ...arrangement, tiles: [...arrangement.tiles.filter(({ photoId }) => photoId !== id), tileOf(arrangement, id)] });
  const larger = (times: number) => ({ width, height }: Tile) => ({ width: width * times, height: height * times });
  const changes: Record<string, (arrangement: Arrangement, id: string) => Arrangement> = {
    "three times as large": (arrangement, id) => changed(arrangement, id, larger(3)),
    "three times as large, in front": (arrangement, id) => toFront(changed(arrangement, id, larger(3)), id),
    "twice as large, in front": (arrangement, id) => toFront(changed(arrangement, id, larger(2)), id),
    "over the edge": (arrangement, id) => changed(arrangement, id, () => ({ x: arrangement.width / 2 })),
    "in a corner, in front": (arrangement, id) => toFront(changed(arrangement, id, () => ({ x: -arrangement.width / 2, y: arrangement.height / 2 })), id),
  };
  for (const [name, change] of Object.entries(changes))
    for (const layout of [undefined, { kind: "scatter" }] as const)
      for (const [one, other] of [[story, banner], [banner, story]] as const)
        for (const id of ["0", "4", "8"]) {
          const byHand = changed(laidOut(9, one, layout), "2", ({ x, y }) => ({ x: x + 15, y: y + 10, angle: 5 }));
          const there = arrangedAnew(byHand, laidOut(9, one, layout), laidOut(9, other, layout))!;
          const label = `photo ${id} ${name}, ${layout?.kind ?? "rows"}, back to ${one.width}x${one.height}`;
          const back = arrangedAnew(change(there, id), there, byHand, true);
          expect(back, label).not.toBeNull();
          const others = ({ tiles }: Arrangement) => tiles.filter(({ photoId }) => photoId !== id);
          expect(others(back!), label).toEqual(others(byHand));
          const [seenAtFirst, seenThere, seen] = [partsSeen(byHand, one), partsSeen(change(there, id), other), partsSeen(back!, one)];
          for (const [photo, part] of seen) expect(part, `photo ${photo}: ${label}`).toBeGreaterThanOrEqual(Math.min(seenAtFirst.get(photo)!, seenThere.get(photo)!) * 0.5 - 0.01);
          if (name.startsWith("three")) expect(tileOf(back!, id).width, label).toBeGreaterThan(tileOf(byHand, id).width * 1.1);
        }
});

it("gives nothing when most photos were moved, or the layout has others", () => {
  const [before, after] = [laidOut(6, square), laidOut(6, story)];
  const moved = (ids: readonly string[]) => ids.reduce((arrangement, id) => changed(arrangement, id, ({ x }) => ({ x: x + 40 })), before);
  expect(arrangedAnew(moved(["0", "1", "2"]), before, after)).not.toBeNull();
  expect(arrangedAnew(moved(["0", "1", "2", "3"]), before, after)).toBeNull();
  expect(arrangedAnew(before, before, laidOut(7, story))).toBeNull();
});
