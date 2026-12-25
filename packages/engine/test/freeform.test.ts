import { describe, expect, it } from "vitest";
import {
  arrangementFrom, matchPhotos, minTileShare, moveTile, placePhotos, placeTiles, resizeTile, restackTile, setTileLocked, setTileShape,
  startTileDrag, tileAt, turnTile,
} from "../src/index.ts";
import type { Arrangement, CanvasSize, Collage, Layout, Photo, Point, Tile, TileDrag, TileHandle } from "../src/index.ts";
import { partOfAllowedTime } from "./timing.ts";

const canvas = { width: 1500, height: 1000 };
const layouts: Layout[] = [
  { kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" },
  { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 3 },
];
const handles: TileHandle[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

const collageOn = (canvas: CanvasSize, margin = 0, layout: Layout = { kind: "grid", columns: 3 }): Collage => ({
  canvas, layout, margin, gap: 8, cornerRadius: 0, background: [1, 1, 1, 1],
});

function repeatable(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

const photos = (count: number): Photo[] =>
  Array.from({ length: count }, (_, i) => ({ id: `p${i}`, width: [4000, 3000, 3000][i % 3]!, height: [3000, 4000, 3000][i % 3]! }));

const tile = (photoId: string, x: number, y: number, width: number, height: number, angle = 0): Tile =>
  ({ photoId, x, y, width, height, angle, locked: false });

const arranged = (...tiles: Tile[]): Arrangement => ({ ...canvas, tiles });

function pickUp(arrangement: Arrangement, photoId: string, collage = collageOn(canvas)): TileDrag {
  const drag = startTileDrag(arrangement, photoId, collage);
  if (!drag) return expect.fail(`${photoId} cannot be dragged`);
  return drag;
}

/** Tiles all over the canvas, turned and overlapping. */
function scattered(count: number, seed = 1): Arrangement {
  const random = repeatable(seed);
  return arranged(...Array.from({ length: count }, (_, i) => tile(
    `p${i}`, (random() - 0.5) * canvas.width, (random() - 0.5) * canvas.height,
    40 + random() * 300, 40 + random() * 300, i % 3 === 0 ? 0 : random() * 360 - 180)));
}

/** A point of a drawn tile in canvas pixels. (-1, -1) is its top left corner before turning, (0, 0) its center. */
function drawnPoint(arrangement: Arrangement, size: CanvasSize, index: number, right: number, down: number): Point {
  const { placements, angles } = placeTiles(arrangement, size);
  const [x, y, width, height] = placements.subarray(index * 4) as unknown as [number, number, number, number];
  const radians = (angles[index]! * Math.PI) / 180;
  const [fromX, fromY] = [(right * width) / 2, (down * height) / 2];
  return {
    x: x + width / 2 + fromX * Math.cos(radians) - fromY * Math.sin(radians),
    y: y + height / 2 + fromX * Math.sin(radians) + fromY * Math.cos(radians),
  };
}

function expectSamePoint(actual: Point, expected: Point, tolerance = 0.01): void {
  if (!(Math.hypot(actual.x - expected.x, actual.y - expected.y) <= tolerance))
    expect.fail(`${JSON.stringify(actual)} should be ${JSON.stringify(expected)}`);
}

const direction = (handle: TileHandle): readonly [number, number] =>
  [handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0, handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0];

describe("starting from a layout", () => {
  it("draws every photo exactly where the layout put it", () => {
    for (const layout of layouts) for (const size of [canvas, { width: 1080.5, height: 1920 }, { width: 9000, height: 700 }]) {
      const input = photos(137);
      const placements = placePhotos(input, collageOn(size, 21.3, layout));
      const drawn = placeTiles(arrangementFrom(input, placements, size), size);
      expect(drawn.placements).toEqual(placements);
      expect(drawn.photoIds).toEqual(input.map((photo) => photo.id));
      expect(drawn.angles.every((angle) => angle === 0)).toBe(true);
    }
  });

  it("is plain data that survives being saved", () => {
    const arrangement = scattered(20);
    expect(JSON.parse(JSON.stringify(arrangement))).toEqual(arrangement);
  });
});

describe("changing the canvas size", () => {
  it("scales everything evenly and centers it", () => {
    const arrangement = scattered(30);
    for (const size of [{ width: 1000, height: 1000 }, { width: 6000, height: 4000 }, { width: 300, height: 5000 }]) {
      const scale = Math.min(size.width / canvas.width, size.height / canvas.height);
      const before = placeTiles(arrangement, canvas);
      const after = placeTiles(arrangement, size);
      expect(after.angles).toEqual(before.angles);
      arrangement.tiles.forEach((_, i) => {
        const was = drawnPoint(arrangement, canvas, i, 0, 0);
        expectSamePoint(drawnPoint(arrangement, size, i, 0, 0), {
          x: size.width / 2 + (was.x - canvas.width / 2) * scale, y: size.height / 2 + (was.y - canvas.height / 2) * scale,
        });
        expect(after.placements[i * 4 + 2]! / before.placements[i * 4 + 2]!).toBeCloseTo(scale, 4);
        expect(after.placements[i * 4 + 3]! / before.placements[i * 4 + 3]!).toBeCloseTo(scale, 4);
      });
    }
  });

  // A landscape grid on a portrait canvas: a third of the height is used, with empty bands above and below.
  const portrait = { width: 1000, height: 1500 };
  const grid = arrangementFrom(photos(9), placePhotos(photos(9), collageOn(canvas)), canvas);

  it("draws the first canvas as before when a tile went into an empty band and back, or is removed there", () => {
    const up = moveTile(pickUp(grid, "p0", collageOn(portrait)), grid, 0, -300, 0).arrangement;
    expect(drawnPoint(up, portrait, 0, 0, 0).y).toBeCloseTo(drawnPoint(grid, portrait, 0, 0, 0).y - 300, 3);
    const back = moveTile(pickUp(up, "p0", collageOn(portrait)), up, 0, 300, 0).arrangement;
    expect(placeTiles(back, canvas)).toEqual(placeTiles(grid, canvas));
    expect(placeTiles(matchPhotos(up, photos(9).slice(1)), canvas).placements).toEqual(placeTiles(grid, canvas).placements.slice(4));
  });

  it("never changes another tile or the scale, however often the canvas changes and tiles are edited", () => {
    const random = repeatable(7);
    const count = 12;
    // p0 and p1 are never edited.
    const start = setTileLocked(scattered(count), "p1", true);
    const startPlaced = placeTiles(start, canvas).placements;
    const shapes = [canvas, portrait, { width: 400, height: 3000 }, { width: 3000, height: 400 }];
    let arrangement = start;
    for (let edit = 0; edit < 600; edit++) {
      const size = edit % 3 ? shapes[edit % 4]! : { width: 200 + random() * 3000, height: 200 + random() * 3000 };
      const index = 2 + (edit % (count - 2));
      const id = `p${index}`;
      const [dx, dy] = [(random() - 0.5) * 3000, (random() - 0.5) * 3000];
      const drag = pickUp(arrangement, id, collageOn(size, 20));
      const edited = [
        () => moveTile(drag, arrangement, dx, dy, 8).arrangement,
        () => resizeTile(drag, arrangement, handles[edit % 8]!, dx / 4, dy / 4, 8).arrangement,
        () => turnTile(drag, arrangement, dx, 3),
        () => setTileShape(arrangement, size, id, { width: 50 + random() * 400, height: 50 + random() * 400 }),
      ][Math.floor(random() * 4)]!();

      const [before, after] = [placeTiles(arrangement, size), placeTiles(edited, size)];
      for (const placed of [before, after]) {
        placed.placements.fill(0, index * 4, index * 4 + 4);
        placed.angles[index] = 0;
      }
      expect(after).toEqual(before);
      arrangement = edited;

      for (const next of [size, ...shapes]) for (let i = 0; i < count; i++) {
        const { x, y } = drawnPoint(arrangement, next, i, 0, 0);
        if (!(x >= -0.01 && y >= -0.01 && x <= next.width + 0.01 && y <= next.height + 0.01)) expect.fail(`p${i} is out of sight`);
      }
      expect(placeTiles(arrangement, canvas).placements.slice(0, 8)).toEqual(startPlaced.slice(0, 8));
    }
  });

  // Placed in the lower band of the portrait canvas, below what the first canvas shows.
  const inBand = moveTile(pickUp(grid, "p4", collageOn(portrait)), grid, 200, 600, 0).arrangement;

  it("shows a tile from the band at the nearest edge, and in the band again on the way back", () => {
    const inPortrait = drawnPoint(inBand, portrait, 4, 0, 0);
    expect(inPortrait.y).toBeCloseTo(1350, 3);
    expectSamePoint(drawnPoint(inBand, canvas, 4, 0, 0), { x: (inPortrait.x - 500) * 1.5 + 750, y: 1000 });
    expect(tileAt(matchPhotos(inBand, photos(9).slice(4, 5)), canvas, { scale: 1, offsetX: 0, offsetY: 0 }, { x: 1050, y: 995 })).toBe("p4");
    // Changes that do not move it keep its place in the band.
    for (const changed of [
      turnTile(pickUp(inBand, "p4"), inBand, 20, 0), setTileShape(inBand, canvas, "p4", { width: 80 }),
      setTileLocked(inBand, "p4", true), moveTile(pickUp(inBand, "p4"), inBand, 0, 0, 8).arrangement,
      resizeTile(pickUp(inBand, "p4"), inBand, "n", 0, 0, 8).arrangement,
    ]) expectSamePoint(drawnPoint(changed, portrait, 4, 0, 0), inPortrait);
  });

  it("keeps its place in the band while a move or another size only goes along the edge or further out", () => {
    const { x, y } = inBand.tiles[4]!;
    const nudged = moveTile(pickUp(inBand, "p4"), inBand, 1, 0, 0).arrangement.tiles[4]!;
    expect(nudged.x).toBeCloseTo(x + 1, 9);
    expect(nudged.y).toBe(y);
    for (const snapDistance of [0, 8]) {
      expect(moveTile(pickUp(inBand, "p4"), inBand, 0, 50, snapDistance).arrangement, "nothing moves, so nothing to undo").toEqual(inBand);
      expect(moveTile(pickUp(inBand, "p4"), inBand, 60, 50, snapDistance).arrangement.tiles[4]!.y).toBe(y);
      expect(resizeTile(pickUp(inBand, "p4"), inBand, "s", 0, 50, snapDistance).arrangement).toEqual(inBand);
    }
    const wider = resizeTile(pickUp(inBand, "p4"), inBand, "e", 40, 0, 0).arrangement.tiles[4]!;
    expect(wider.width).toBeGreaterThan(inBand.tiles[4]!.width);
    expect(wider.y).toBe(y);
    const quarter = setTileShape(inBand, canvas, "p4", { angle: 90 });
    expect(resizeTile(pickUp(quarter, "p4"), quarter, "n", 40, 0, 0).arrangement.tiles[4]!.y, "turned by a quarter").toBe(y);
    // Away from the edge it is where it is shown, on both axes that moved.
    expect(moveTile(pickUp(inBand, "p4"), inBand, 0, -1, 0).arrangement.tiles[4]!.y).toBeCloseTo(499, 9);
  });

  it("drags, snaps to and stacks such a tile from where it is shown", () => {
    const shown = drawnPoint(inBand, canvas, 4, 0, 0);
    const moved = moveTile(pickUp(inBand, "p4"), inBand, 30, -40, 0).arrangement;
    expectSamePoint(drawnPoint(moved, canvas, 4, 0, 0), { x: shown.x + 30, y: shown.y - 40 });
    const resized = resizeTile(pickUp(inBand, "p4"), inBand, "n", 0, -40, 0).arrangement;
    expectSamePoint(drawnPoint(resized, canvas, 4, 0, 1), drawnPoint(inBand, canvas, 4, 0, 1));

    const low = arranged(tile("a", 0, 900, 100, 100), tile("b", 300, 400, 100, 70), tile("c", 20, 490, 100, 100));
    // The center of b meets the top edge of a, which is shown with its center on the canvas edge.
    expect(moveTile(pickUp(low, "b"), low, -180, 52, 4).arrangement.tiles[1]!.y).toBe(450);
    const order = restackTile(low, canvas, "a", "forward").tiles.map((tile) => tile.photoId);
    expect(order).toEqual(["b", "c", "a"]);
    expect(restackTile(low, { width: 1500, height: 3000 }, "a", "forward")).toBe(low);
    // The other way around: c is in sight, and passes a, which is shown at the edge.
    expect(restackTile(low, canvas, "c", "backward").tiles.map((tile) => tile.photoId)).toEqual(["c", "a", "b"]);
    expect(restackTile(low, { width: 1500, height: 3000 }, "c", "backward")).toBe(low);
  });
});

describe("photos that change during a drag", () => {
  const arrangement = scattered(9);
  const steps: [string, (drag: TileDrag, current: Arrangement, x: number) => Arrangement][] = [
    ["move", (drag, current, x) => moveTile(drag, current, x, x / 2, 8).arrangement],
    ["resize", (drag, current, x) => resizeTile(drag, current, "se", x, x / 2, 8).arrangement],
    ["turn", (drag, current, x) => turnTile(drag, current, x, 3)],
  ];

  it.each(steps)("%s keeps photos that arrive or go and tiles that are locked, and follows the pointer", (_, step) => {
    const drag = pickUp(arrangement, "p4");
    let current = step(drag, arrangement, -900);
    // p0 goes, so every tile is at another index. Three arrive.
    current = setTileLocked(matchPhotos(current, photos(12).slice(1)), "p7", true);
    const others = current.tiles.filter((tile) => tile.photoId !== "p4");
    expect(others).toHaveLength(10);
    const next = step(drag, current, 60);
    expect(next.tiles.filter((tile) => tile.photoId !== "p4")).toEqual(others);
    const direct = step(drag, arrangement, 60).tiles[4]!;
    expect(next.tiles.find((tile) => tile.photoId === "p4")).toEqual(direct);
    expect(step(drag, current, 0).tiles.find((tile) => tile.photoId === "p4")).toEqual(arrangement.tiles[4]);
  });

  it.each(steps)("%s changes nothing once the tile is gone or locked", (_, step) => {
    const drag = pickUp(arrangement, "p4");
    for (const x of [0, 60]) {
      const gone = matchPhotos(arrangement, photos(9).filter((photo) => photo.id !== "p4"));
      expect(step(drag, gone, x)).toBe(gone);
      const locked = setTileLocked(arrangement, "p4", true);
      expect(step(drag, locked, x)).toBe(locked);
    }
  });

  it("lets one drag move and turn the tile together", () => {
    const drag = pickUp(arrangement, "p4");
    const moved = moveTile(drag, arrangement, 20, 10, 0).arrangement;
    const { x, y } = moved.tiles[4]!;
    const both = turnTile(drag, moved, 10, 0);
    expect(both.tiles[4]).toEqual({ ...turnTile(drag, arrangement, 10, 0).tiles[4], x, y });
    expect(moveTile(drag, both, 20, 10, 0).arrangement).toEqual(both);
  });
});

describe("moveTile", () => {
  it("moves one tile by canvas pixels and shares all the others", () => {
    const arrangement = scattered(50);
    const size = { width: 3000, height: 2000 };
    const drag = pickUp(arrangement, "p7", collageOn(size));
    const { arrangement: moved } = moveTile(drag, arrangement, 31, -12, 0);
    const from = drawnPoint(arrangement, size, 7, 0, 0);
    expectSamePoint(drawnPoint(moved, size, 7, 0, 0), { x: from.x + 31, y: from.y - 12 });
    moved.tiles.forEach((other, i) => expect(other === arrangement.tiles[i]).toBe(i !== 7));
    expect({ ...moved.tiles[7], x: 0, y: 0 }).toEqual({ ...arrangement.tiles[7], x: 0, y: 0 });
  });

  it("depends only on where the pointer is, and gives the start back when it returns", () => {
    const arrangement = scattered(50);
    const drag = pickUp(arrangement, "p7");
    const direct = moveTile(drag, arrangement, 80, 40, 8);
    const far = moveTile(drag, arrangement, 5000, -4000, 8).arrangement;
    expect(moveTile(drag, far, 80, 40, 8)).toEqual(direct);
    expect(moveTile(drag, far, 0, 0, 8)).toEqual({ arrangement, guides: [] });
  });

  it("keeps the center on the canvas", () => {
    const arrangement = arranged(tile("a", 0, 0, 200, 100, 30));
    for (const snap of [0, 50]) for (const dx of [-Infinity, -1e9, 1e9, Infinity]) for (const dy of [-1e9, 0, 1e9]) {
      const center = drawnPoint(moveTile(pickUp(arrangement, "a"), arrangement, dx, dy, snap).arrangement, canvas, 0, 0, 0);
      expect(center.x).toBeCloseTo(dx < 0 ? 0 : 1500, 2);
      expect(center.y).toBeCloseTo(dy < 0 ? 0 : dy > 0 ? 1000 : 500, 2);
    }
  });
});

describe("snapping a move", () => {
  // Left edge -75 to right edge 75, top edge -50 to bottom edge 50.
  const alone = arranged(tile("a", 0, 0, 150, 100));

  it("aligns with canvas edges, margin and center", () => {
    const drag = pickUp(alone, "a", collageOn(canvas, 40));
    for (const [dx, x] of [[-671, -675], [-639, -635], [4, 0], [638, 635], [670, 675], [747, 750]] as const) {
      const step = moveTile(drag, alone, dx, 200, 6);
      expect(step.arrangement.tiles[0]!.x).toBeCloseTo(x, 9);
      expect(step.arrangement.tiles[0]!.y).toBe(200);
      expect(step.guides).toHaveLength(1);
      expect(step.guides[0]).toMatchObject({ axis: "x", from: 0, to: 1000 });
    }
    expect(moveTile(drag, alone, -671, 200, 6).guides[0]!.at).toBeCloseTo(0, 9);
    expect(moveTile(drag, alone, 638, 200, 6).guides[0]!.at).toBeCloseTo(1460, 9);
    expect(moveTile(drag, alone, 200, -407, 6)).toMatchObject({
      arrangement: { tiles: [{ x: 200, y: -410 }] }, guides: [{ axis: "y", at: 40, from: 0, to: 1500 }],
    });
  });

  it("aligns with edges and centers of nearby tiles, turned ones by their outer edges", () => {
    const near = arranged(tile("a", 0, 0, 150, 100), tile("b", 300, 130, 80, 60), tile("c", -300, 130, 100, 100, 45));
    const drag = pickUp(near, "a");
    // Left on left, center on center, right on right.
    for (const [dx, x] of [[337, 335], [302, 300], [263, 265]] as const) {
      const step = moveTile(drag, near, dx, 3, 5);
      expect(step.arrangement.tiles[0]!.x).toBeCloseTo(x, 9);
      expect(step.guides.find((guide) => guide.axis === "x")).toMatchObject({ from: 450, to: 660 });
    }
    expect(moveTile(drag, near, -300 + 50 * Math.SQRT2 + 77, 20, 5).arrangement.tiles[0]!.x).toBeCloseTo(-225 + 50 * Math.SQRT2, 9);
  });

  it("ignores tiles far away along the line", () => {
    const far = arranged(tile("a", 0, -400, 150, 100), tile("b", 300, 400, 80, 60));
    expect(moveTile(pickUp(far, "a"), far, 302, 0, 5)).toMatchObject({ arrangement: { tiles: [{ x: 302 }, {}] }, guides: [] });
  });

  it("counts tiles up to its own length away as near", () => {
    // Between the bottom of a and the top of b there is a little less, then a little more, than the height of a.
    for (const [gap, x] of [[95, 300], [105, 302]] as const) {
      const pair = arranged(tile("a", 0, -400, 150, 100), tile("b", 300, -350 + gap + 30, 80, 60));
      expect(moveTile(pickUp(pair, "a"), pair, 302, 0, 5).arrangement.tiles[0]!.x).toBe(x);
    }
  });

  it("never moves a tile further than the snap distance, and guides lie on an edge or center", () => {
    const random = repeatable(5);
    const arrangement = scattered(300);
    let snapped = 0;
    for (let i = 0; i < 400; i++) {
      const size = [canvas, { width: 700, height: 900 }, { width: 3000, height: 2200 }][i % 3]!;
      const index = i % 300;
      const drag = pickUp(arrangement, `p${index}`, collageOn(size, 20));
      const [dx, dy] = [(random() - 0.5) * 300, (random() - 0.5) * 300];
      const free = moveTile(drag, arrangement, dx, dy, 0).arrangement.tiles[index]!;
      const step = moveTile(drag, arrangement, dx, dy, 6);
      const moved = step.arrangement.tiles[index]!;
      expect(Math.abs(moved.x - free.x) * drag.area.scale).toBeLessThanOrEqual(6 + 1e-9);
      expect(Math.abs(moved.y - free.y) * drag.area.scale).toBeLessThanOrEqual(6 + 1e-9);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => drawnPoint(step.arrangement, size, index, x!, y!));
      for (const guide of step.guides) {
        const along = corners.map((corner) => corner[guide.axis]);
        const [low, high] = [Math.min(...along), Math.max(...along)];
        const distance = Math.min(...[low, (low + high) / 2, high].map((edge) => Math.abs(edge - guide.at)));
        expect(distance).toBeLessThan(0.01);
        snapped++;
      }
    }
    expect(snapped).toBeGreaterThan(100);
  });

  it("measures the margin, the snap distance and guides in canvas pixels", () => {
    // Everything is twice as large here, and the canvas is 200 taller than the arrangement.
    const size = { width: 3000, height: 2200 };
    const pair = arranged(tile("a", 0, 0, 150, 100), tile("b", 300, 60, 80, 60));
    const drag = pickUp(pair, "a", collageOn(size, 40));
    const atMargin = moveTile(drag, pair, -1305, 0, 6);
    expect(atMargin.arrangement.tiles[0]!.x).toBeCloseTo(-655, 9);
    expect(atMargin.guides.find((guide) => guide.axis === "x")).toEqual({ axis: "x", at: 40, from: 0, to: 2200 });
    expect(moveTile(drag, pair, -1305, 0, 3).arrangement.tiles[0]!.x).toBeCloseTo(-652.5, 9);
    // From the top of a, moved up by 10, to the bottom of b.
    expect(moveTile(drag, pair, 604, -10, 6).guides.find((guide) => guide.axis === "x")).toEqual({ axis: "x", at: 2100, from: 990, to: 1280 });
  });

  it("does not follow a line that would take the center off the canvas", () => {
    // Right edge on right edge would need a center at 753.
    const atEdge = arranged(tile("a", 700, 0, 94, 100), tile("b", 750, 20, 100, 100));
    expect(moveTile(pickUp(atEdge, "a"), atEdge, 500, 0, 6).arrangement.tiles[0]!.x).toBe(750);
  });

  it("is off at a distance that is 0 or not a number", () => {
    for (const off of [0, -5, NaN])
      expect(moveTile(pickUp(alone, "a"), alone, 1, 1, off)).toMatchObject({ arrangement: { tiles: [{ x: 1, y: 1 }] }, guides: [] });
  });
});

describe("resizeTile", () => {
  it("keeps the opposite corner or side in place, whatever the angle, canvas, pointer and snapping", () => {
    const random = repeatable(11);
    for (let i = 0; i < 3000; i++) {
      const size = i % 2 ? canvas : { width: 700, height: 900 };
      const turnedTile = tile("a", (random() - 0.5) * 1400, (random() - 0.5) * 900, 30 + random() * 400, 30 + random() * 400,
        i % 4 === 0 ? 90 * (i % 3) - 90 : random() * 360 - 180);
      const picked = arranged(turnedTile, tile("b", 100, 100, 300, 200));
      const drag = pickUp(picked, "a", collageOn(size, 30));
      const handle = handles[i % 8]!;
      const [right, down] = direction(handle);
      const reach = i % 5 === 0 ? 1e5 : 500;
      const { arrangement } = resizeTile(drag, picked, handle, (random() - 0.5) * reach, (random() - 0.5) * reach, i % 3 ? 8 : 0);
      expectSamePoint(drawnPoint(arrangement, size, 0, -right, -down), drawnPoint(picked, size, 0, -right, -down));

      const resized = arrangement.tiles[0]!;
      if (right && down) expect(resized.width / resized.height).toBeCloseTo(turnedTile.width / turnedTile.height, 6);
      if (!right) expect(resized.width).toBe(turnedTile.width);
      if (!down) expect(resized.height).toBe(turnedTile.height);

      const center = drawnPoint(arrangement, size, 0, 0, 0);
      expect(center.x).toBeGreaterThan(-0.01);
      expect(center.y).toBeGreaterThan(-0.01);
      expect(center.x).toBeLessThan(size.width + 0.01);
      expect(center.y).toBeLessThan(size.height + 0.01);
      const minSide = (Math.min(size.width, size.height) * minTileShare) / drag.area.scale;
      expect(resized.width).toBeGreaterThanOrEqual(Math.min(minSide, turnedTile.width) - 1e-9);
      expect(resized.height).toBeGreaterThanOrEqual(Math.min(minSide, turnedTile.height) - 1e-9);
      expect(resized.angle).toBe(turnedTile.angle);
    }
  });

  it("puts the dragged side or corner under the pointer", () => {
    for (const angle of [0, 33, 90, -140]) for (const handle of handles) {
      const picked = arranged(tile("a", 0, 0, 200, 100, angle));
      const drag = pickUp(picked, "a");
      const [right, down] = direction(handle);
      const from = drawnPoint(picked, canvas, 0, right, down);
      // Along the line the handle runs on: straight out for a side, along the diagonal for a corner.
      const [dx, dy] = [(from.x - 750) * 0.4, (from.y - 500) * 0.4];
      const { arrangement } = resizeTile(drag, picked, handle, dx, dy, 0);
      expectSamePoint(drawnPoint(arrangement, canvas, 0, right, down), { x: from.x + dx, y: from.y + dy });
    }
  });

  it("stops at the smallest size, also when dragged past the other side", () => {
    const arrangement = arranged(tile("a", 0, 0, 200, 100), tile("tiny", 0, 0, 10, 5));
    expect(resizeTile(pickUp(arrangement, "a"), arrangement, "e", -900, 0, 8).arrangement.tiles[0]).toMatchObject({ width: 20, height: 100 });
    expect(resizeTile(pickUp(arrangement, "a"), arrangement, "nw", 900, 900, 0).arrangement.tiles[0]).toMatchObject({ width: 40, height: 20 });
    expect(resizeTile(pickUp(arrangement, "tiny"), arrangement, "se", -900, -900, 0).arrangement.tiles[1]).toMatchObject({ width: 10, height: 5 });
  });

  it("snaps the dragged side or corner to canvas and tiles", () => {
    const arrangement = arranged(tile("a", 0, 0, 200, 100), tile("b", 300, 60, 100, 100));
    const drag = pickUp(arrangement, "a");
    expect(resizeTile(drag, arrangement, "e", 147, 0, 6)).toMatchObject({
      arrangement: { tiles: [{ x: 75, width: 350, height: 100 }, {}] }, guides: [{ axis: "x", at: 1000, from: 450, to: 610 }],
    });
    // The corner's bottom edge meets the center of b, and the shape is kept.
    const corner = resizeTile(drag, arrangement, "se", 21, 10, 6);
    expect(corner.arrangement.tiles[0]!.width).toBeCloseTo(220, 9);
    expect(corner.arrangement.tiles[0]!.height).toBeCloseTo(110, 9);
    expect(corner.guides).toMatchObject([{ axis: "y", at: 560 }]);
    expect(resizeTile(drag, arrangement, "e", 147, 0, 0)).toMatchObject({ arrangement: { tiles: [{ width: 347 }, {}] }, guides: [] });
  });

  it("snaps a corner to the nearest of an upright and a level line", () => {
    // The corner starts at (100, 100). It passes x = 150 and then y = 153, or the other way round.
    for (const [linesAt, at] of [[[150, 153], "x"], [[153, 150], "y"]] as const) {
      const pair = arranged(tile("a", 0, 0, 200, 200), tile("b", linesAt[0] + 40, linesAt[1] + 40, 80, 80));
      const step = resizeTile(pickUp(pair, "a"), pair, "se", 50.5, 50.5, 6);
      expect(step.guides).toMatchObject([{ axis: at }]);
      expect(step.arrangement.tiles[0]!.width).toBeCloseTo(250, 9);
    }
  });

  it("snaps the sides of a tile turned by 90 degrees", () => {
    for (const angle of [90, -90, -180]) {
      const picked = arranged(tile("a", 0, 0, 200, 100, angle));
      const down = angle === -180 ? "n" : angle === 90 ? "e" : "w";
      const step = resizeTile(pickUp(picked, "a"), picked, down, 0, angle === -180 ? 447 : 397, 6);
      expect(step.guides).toMatchObject([{ axis: "y", at: 1000 }]);
      expect(drawnPoint(step.arrangement, canvas, 0, ...direction(down)).y).toBeCloseTo(1000, 3);
    }
  });

  it("does not snap a slanted side", () => {
    const picked = arranged(tile("a", 0, 0, 200, 100, 30));
    const drag = pickUp(picked, "a");
    // On its way out, the middle of the right side passes the canvas edge.
    const pointer = [600 * Math.cos(Math.PI / 6), 600 * Math.sin(Math.PI / 6)] as const;
    for (let i = 0; i < 40; i++) expect(resizeTile(drag, picked, "e", pointer[0] + i * 5, pointer[1] + i * 3, 20).guides).toEqual([]);
  });

  it("never moves the dragged end further than the snap distance", () => {
    const random = repeatable(3);
    const arrangement = scattered(300);
    let snapped = 0;
    for (let i = 0; i < 800; i++) {
      const index = i % 300;
      const size = [canvas, { width: 700, height: 900 }, { width: 3000, height: 2200 }][(i >> 3) % 3]!;
      const drag = pickUp(arrangement, `p${index}`, collageOn(size, 20));
      const handle = handles[i % 8]!;
      const [right, down] = direction(handle);
      const [dx, dy] = [(random() - 0.5) * 200, (random() - 0.5) * 200];
      const step = resizeTile(drag, arrangement, handle, dx, dy, 6);
      const end = drawnPoint(step.arrangement, size, index, right, down);
      expectSamePoint(end, drawnPoint(resizeTile(drag, arrangement, handle, dx, dy, 0).arrangement, size, index, right, down), 6.01);
      for (const guide of step.guides) {
        expect(Math.abs(end[guide.axis] - guide.at)).toBeLessThan(0.01);
        snapped++;
      }
    }
    expect(snapped).toBeGreaterThan(50);
  });
});

describe("turnTile", () => {
  it("turns around the center, stays from -180 up to 180, and is attracted by multiples of 45", () => {
    const arrangement = arranged(tile("a", 10, 20, 200, 100, 170));
    const drag = pickUp(arrangement, "a");
    expect(turnTile(drag, arrangement, 30, 0).tiles[0]).toEqual({ ...drag.tile, angle: -160 });
    expect(turnTile(drag, arrangement, 10, 0).tiles[0]!.angle).toBe(-180);
    expect(turnTile(drag, arrangement, -725, 0).tiles[0]!.angle).toBe(165);
    expect(turnTile(drag, arrangement, -168, 3).tiles[0]!.angle).toBe(0);
    expect(turnTile(drag, arrangement, -36, 3).tiles[0]!.angle).toBe(135);
    expect(turnTile(drag, arrangement, -166, 3).tiles[0]!.angle).toBe(4);
    for (const nothing of [0, NaN, Infinity]) expect(turnTile(drag, arrangement, nothing, 3)).toEqual(arrangement);
  });
});

describe("setTileShape", () => {
  it("gives exactly the asked size in canvas pixels and angle, around the center", () => {
    // Near the right edge, where a dragged side would stop early.
    const arrangement = arranged(tile("a", 740, 0, 200, 100, 30), tile("b", 0, 0, 50, 50));
    for (const size of [canvas, { width: 3000, height: 2200 }, { width: 700, height: 900 }]) {
      const center = drawnPoint(arrangement, size, 0, 0, 0);
      const wide = setTileShape(arrangement, size, "a", { width: 500 });
      expect(placeTiles(wide, size).placements[2]).toBeCloseTo(500, 3);
      expect(wide.tiles[0]).toEqual({ ...arrangement.tiles[0], width: wide.tiles[0]!.width });
      const all = setTileShape(arrangement, size, "a", { width: 321, height: 123, angle: 370 });
      expect([...placeTiles(all, size).placements.slice(2, 4)]).toEqual([expect.closeTo(321, 3), expect.closeTo(123, 3)]);
      expect(all.tiles[0]!.angle).toBe(10);
      expectSamePoint(drawnPoint(all, size, 0, 0, 0), center);
      expect(all.tiles[1]).toBe(arrangement.tiles[1]);
    }
  });

  it("keeps the smallest and largest size, and what is not a number", () => {
    const arrangement = arranged(tile("a", 0, 0, 200, 100, 30), tile("tiny", 0, 0, 10, 5));
    const shape = (id: string, asked: { width?: number; height?: number; angle?: number }) =>
      setTileShape(arrangement, canvas, id, asked).tiles.find((tile) => tile.photoId === id);
    for (const small of [-5, 0, 3, -Infinity]) expect(shape("a", { width: small })).toMatchObject({ width: 20, height: 100 });
    expect(shape("tiny", { width: 3 })).toMatchObject({ width: 10, height: 5 });
    expect(shape("tiny", { width: 14 })).toMatchObject({ width: 14, height: 5 });
    expect(shape("a", { height: Infinity })).toMatchObject({ width: 200, height: 15000 });
    expect(shape("a", { width: NaN, height: NaN, angle: NaN })).toEqual(arrangement.tiles[0]);
    expect(shape("a", { angle: Infinity })).toEqual(arrangement.tiles[0]);
    expect(shape("a", { angle: 180 })).toMatchObject({ angle: -180 });
  });

  it("keeps the shape when asked to, also at the smallest and largest size", () => {
    const arrangement = arranged(tile("a", 740, 0, 200, 100, 30), tile("tall", 0, 0, 50, 400), tile("tiny", 0, 0, 10, 5), tile("flat", 0, 0, 30, 0));
    const shape = (id: string, asked: { width?: number; height?: number; angle?: number }) =>
      setTileShape(arrangement, canvas, id, { ...asked, keepsShape: true }).tiles.find((tile) => tile.photoId === id);
    expect(shape("a", { width: 300 })).toEqual({ ...arrangement.tiles[0], width: 300, height: 150 });
    expect(shape("tall", { height: 200 })).toMatchObject({ width: 25, height: 200 });
    for (const small of [-5, 0, 3, -Infinity]) {
      expect(shape("a", { width: small })).toMatchObject({ width: 40, height: 20 });
      expect(shape("tall", { width: small })).toMatchObject({ width: 20, height: 160 });
    }
    expect(shape("tall", { width: Infinity })).toMatchObject({ width: 1875, height: 15000 });
    expect(shape("tiny", { height: 3 })).toMatchObject({ width: 10, height: 5 });
    expect(shape("tiny", { height: 10 })).toMatchObject({ width: 20, height: 10 });
    expect(shape("flat", { width: 60 })).toMatchObject({ width: 60, height: 0 });
    expect(shape("a", { angle: 45 })).toEqual({ ...arrangement.tiles[0], angle: 45 });
    expect(shape("a", { width: NaN })).toEqual(arrangement.tiles[0]);
  });

  it("leaves locked and missing tiles alone", () => {
    const locked = setTileLocked(arranged(tile("a", 0, 0, 200, 100)), "a", true);
    for (const id of ["a", "gone"]) expect(setTileShape(locked, canvas, id, { width: 300, angle: 5 })).toBe(locked);
  });
});

describe("stacking", () => {
  const ids = (arrangement: Arrangement) => arrangement.tiles.map((tile) => tile.photoId).join("");
  // a, c and e overlap; b and d are off to the side.
  const stack = arranged(
    tile("a", 0, 0, 100, 100), tile("b", 500, 0, 100, 100), tile("c", 20, 0, 100, 100), tile("d", 500, 300, 100, 100), tile("e", 40, 0, 100, 100));

  it("moves to either end, or past the next tile that overlaps", () => {
    expect(ids(restackTile(stack, canvas, "a", "front"))).toBe("bcdea");
    expect(ids(restackTile(stack, canvas, "e", "back"))).toBe("eabcd");
    expect(ids(restackTile(stack, canvas, "a", "forward"))).toBe("bcade");
    expect(ids(restackTile(stack, canvas, "e", "backward"))).toBe("abecd");
    expect(placeTiles(restackTile(stack, canvas, "a", "front"), canvas).photoIds).toEqual(["b", "c", "d", "e", "a"]);
  });

  it("does nothing when nothing would change", () => {
    for (const [id, to] of [["b", "forward"], ["b", "backward"], ["e", "front"], ["e", "forward"], ["a", "back"], ["a", "backward"], ["?", "front"]] as const)
      expect(restackTile(stack, canvas, id, to)).toBe(stack);
  });

  it("goes by the turned shape, and tiles that only touch do not overlap", () => {
    // Two long tiles side by side at 45 degrees: their outer edges overlap, they do not.
    const slanted = arranged(tile("a", 0, 0, 300, 20, 45), tile("b", 40, -40, 300, 20, 45), tile("c", 0, 0, 20, 300, 45));
    expect(ids(restackTile(slanted, canvas, "a", "forward"))).toBe("bca");
    const input = photos(40);
    const collage = { ...collageOn(canvas), gap: 0 };
    const grid = arrangementFrom(input, placePhotos(input, collage), canvas);
    for (const photo of input) expect(restackTile(grid, canvas, photo.id, "forward")).toBe(grid);
  });
});

describe("locked tiles", () => {
  it("stay as they are until unlocked, and can still be found", () => {
    const arrangement = scattered(5);
    const locked = setTileLocked(arrangement, "p2", true);
    expect(startTileDrag(locked, "p2", collageOn(canvas))).toBeNull();
    expect(restackTile(locked, canvas, "p2", "front")).toBe(locked);
    expect(setTileLocked(locked, "p2", true)).toBe(locked);
    expect(setTileLocked(locked, "gone", true)).toBe(locked);
    expect(setTileLocked(locked, "p2", false)).toEqual(arrangement);
    const only = setTileLocked(arranged(tile("a", 0, 0, 100, 100)), "a", true);
    expect(tileAt(only, canvas, { scale: 1, offsetX: 0, offsetY: 0 }, { x: 750, y: 500 })).toBe("a");
  });
});

describe("tileAt", () => {
  it("finds the topmost tile, turned or not, at any canvas size and view", () => {
    const arrangement = scattered(60);
    const random = repeatable(9);
    let found = 0;
    for (const size of [canvas, { width: 640, height: 900 }]) {
      const view = { scale: 0.37, offsetX: 55, offsetY: -12 };
      // Checked against the drawn corners: inside when the point is on the same side of all four edges.
      const outlines = arrangement.tiles.map((_, i) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => drawnPoint(arrangement, size, i, x!, y!)));
      for (let i = 0; i < 500; i++) {
        const point = { x: (random() * 1.2 - 0.1) * size.width, y: (random() * 1.2 - 0.1) * size.height };
        const onCanvas = point.x >= 0 && point.y >= 0 && point.x < size.width && point.y < size.height;
        const expected = onCanvas ? outlines.findLastIndex((corners) => corners.every((corner, side) => {
          const next = corners[(side + 1) % 4]!;
          return (next.x - corner.x) * (point.y - corner.y) - (next.y - corner.y) * (point.x - corner.x) >= 0;
        })) : -1;
        const screenPoint = { x: point.x * view.scale + view.offsetX, y: point.y * view.scale + view.offsetY };
        expect(tileAt(arrangement, size, view, screenPoint)).toBe(expected < 0 ? null : `p${expected}`);
        if (expected >= 0) found++;
      }
    }
    expect(found).toBeGreaterThan(300);
    expect(tileAt(arrangement, canvas, { scale: 1, offsetX: 0, offsetY: 0 }, { x: NaN, y: 5 })).toBeNull();
  });
});

describe("matchPhotos", () => {
  it("leaves the other tiles alone and puts new ones on top, in sight and apart", () => {
    const arrangement = scattered(20);
    const next = photos(60).filter((_, i) => i !== 3 && i !== 11);
    const matched = matchPhotos(arrangement, next);
    expect(matched.tiles.slice(0, 18)).toEqual(arrangement.tiles.filter((_, i) => i !== 3 && i !== 11));
    expect(new Set(matched.tiles.map((tile) => tile.photoId))).toEqual(new Set(next.map((photo) => photo.id)));
    expect(matched.tiles).toHaveLength(58);
    // Drawn in the same place and size too, not only stored the same.
    for (const size of [canvas, { width: 800, height: 900 }]) {
      const before = placeTiles(matchPhotos(arrangement, photos(20).filter((_, i) => i !== 3 && i !== 11)), size);
      expect(before.placements[2]).toBeCloseTo(placeTiles(arrangement, size).placements[2]!, 9);
      expect(placeTiles(matched, size).placements.slice(0, 18 * 4)).toEqual(before.placements);
    }
    for (const added of matched.tiles.slice(18)) {
      const photo = next.find((photo) => photo.id === added.photoId)!;
      expect(added.width / added.height).toBeCloseTo(photo.width / photo.height, 9);
      expect(Math.abs(added.x) + added.width / 2).toBeLessThanOrEqual(canvas.width / 2 + 1e-9);
      expect(Math.abs(added.y) + added.height / 2).toBeLessThanOrEqual(canvas.height / 2 + 1e-9);
    }
    expect(matchPhotos(matched, next)).toBe(matched);
    expect(matchPhotos(matched, []).tiles).toEqual([]);
  });

  it("does not hide one new photo behind the next when they are added one by one", () => {
    let arrangement: Arrangement = arranged();
    for (let count = 1; count <= 60; count++) arrangement = matchPhotos(arrangement, photos(count));
    const spots = arrangement.tiles.map((tile) => [tile.x, tile.y]);
    spots.forEach(([x, y], i) => spots.slice(0, i).forEach(([otherX, otherY]) =>
      expect(Math.hypot(x! - otherX!, y! - otherY!)).toBeGreaterThan(20)));
  });
});

describe("hostile input", () => {
  const finite = (arrangement: Arrangement, size: CanvasSize) => {
    const { placements, angles } = placeTiles(arrangement, size);
    return [...placements, ...angles, arrangement.width, arrangement.height].every(Number.isFinite)
      && arrangement.tiles.every((tile) => [tile.x, tile.y, tile.width, tile.height, tile.angle].every(Number.isFinite));
  };

  it("stays finite with broken sizes, pointers and distances", () => {
    const bad = [NaN, Infinity, -Infinity, 1e39, -5, 0, 1e-30];
    const broken: Photo[] = [{ id: "a", width: NaN, height: 0 }, { id: "b", width: 1e9, height: 1 }, { id: "c", width: -1, height: Infinity }];
    for (const width of [...bad, 1000]) for (const height of [NaN, 0, 700]) {
      const size = { width, height };
      const from = arrangementFrom(broken, placePhotos(broken, collageOn(size)), size);
      const arrangement = matchPhotos(from, [...broken, { id: "d", width: 0, height: 0 }]);
      for (const shown of [size, canvas]) {
        expect(finite(arrangement, shown)).toBe(true);
        for (const id of ["a", "d"]) for (const value of bad) {
          const drag = pickUp(arrangement, id, collageOn(shown, value));
          expect(finite(moveTile(drag, arrangement, value, 3, value).arrangement, shown)).toBe(true);
          expect(finite(turnTile(drag, arrangement, value, value), shown)).toBe(true);
          expect(finite(setTileShape(arrangement, shown, id, { width: value, height: value, angle: value }), shown)).toBe(true);
          for (const handle of handles) expect(finite(resizeTile(drag, arrangement, handle, value, 3, value).arrangement, shown)).toBe(true);
        }
      }
    }
  });
});

it("moves, resizes and places 1,000 tiles well inside one frame", () => {
  const collage = collageOn(canvas, 20);
  const input = photos(1000);
  for (const arrangement of [scattered(1000), arrangementFrom(input, placePhotos(input, collage), canvas)]) {
    expect(partOfAllowedTime(5, 10, () => pickUp(arrangement, "p500", collage)), "pick up").toBeLessThan(1);
    const drag = pickUp(arrangement, "p500", collage);
    const step = (i: number) => {
      const { arrangement: moved } = i % 2 ? moveTile(drag, arrangement, i, -i, 8) : resizeTile(drag, arrangement, "se", i, i, 8);
      placeTiles(moved, canvas);
    };
    expect(partOfAllowedTime(2, 30, (run) => { step(run * 2); step(run * 2 + 1); }), "move and resize").toBeLessThan(1);
  }
});

describe("an exact angle", () => {
  const one = arranged(tile("a", 0, 0, 100, 100));
  const angleFor = (angle: number) => setTileShape(one, canvas, "a", { angle }).tiles[0]!.angle;

  it("is stored as it was typed", () => {
    for (let tenths = -1800; tenths < 1800; tenths++) expect(angleFor(tenths / 10)).toBe(tenths === 0 ? 0 : tenths / 10);
    expect(angleFor(-0), "no minus").toBe(0);
  });

  it("from further around is the usual one, without a long number", () => {
    for (const [typed, stored] of [[180, -180], [326.7, -33.3], [393.3, 33.3], [-200.1, 159.9], [359.9, -0.1], [-326.7, 33.3], [753.3, 33.3], [360, 0], [-540, -180]] as const)
      expect(angleFor(typed), `${typed}`).toBe(stored);
    expect(angleFor(180 - 1e-14)).toBeLessThan(180);
    expect(angleFor(540 - 1e-12)).toBe(-180);
  });
});
