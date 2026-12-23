import { describe, expect, it } from "vitest";
import {
  arrangementFrom, matchPhotos, minTileShare, moveTile, placePhotos, placeTiles, resizeTile, restackTile, setTileLocked,
  startTileDrag, tileAt, turnTile,
} from "../src/index.ts";
import type { Arrangement, CanvasSize, Collage, Layout, Photo, Point, Tile, TileDrag, TileHandle } from "../src/index.ts";

const canvas = { width: 1500, height: 1000 };
const layouts: Layout[] = [
  { kind: "grid", columns: "auto" }, { kind: "justified", rows: "auto" },
  { kind: "masonry", columns: "auto" }, { kind: "mosaic", seed: 3 },
];
const handles: TileHandle[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

const collageOn = (canvas: CanvasSize, margin = 0, layout = layouts[0]!): Collage => ({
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

  it("keeps edits made on canvases of other shapes in place and in sight", () => {
    const random = repeatable(7);
    let arrangement = scattered(12);
    for (let edit = 0; edit < 300; edit++) {
      const size = { width: 200 + random() * 3000, height: 200 + random() * 3000 };
      const index = edit % 12;
      const drag = pickUp(arrangement, `p${index}`, collageOn(size));
      const moved = moveTile(drag, (random() - 0.5) * 2000, (random() - 0.5) * 2000, 0).arrangement;
      // The other tiles do not move on this canvas, even when the arrangement's area grows.
      const other = (index + 1) % 12;
      expectSamePoint(drawnPoint(moved, size, other, 1, 1), drawnPoint(arrangement, size, other, 1, 1));
      arrangement = moved;
      for (const next of [canvas, { width: 400, height: 3000 }, { width: 3000, height: 400 }]) for (let i = 0; i < 12; i++) {
        const { x, y } = drawnPoint(arrangement, next, i, 0, 0);
        if (!(x >= -0.01 && y >= -0.01 && x <= next.width + 0.01 && y <= next.height + 0.01)) expect.fail(`p${i} is out of sight`);
      }
    }
  });

  it("does not shrink the arrangement when a tile is edited on another canvas and the size goes back", () => {
    const arrangement = arranged(tile("a", 0, 0, 300, 200), tile("b", 500, 300, 300, 200));
    const edited = moveTile(pickUp(arrangement, "a", collageOn({ width: 1000, height: 1000 })), 50, 20, 0).arrangement;
    expect(placeTiles(edited, canvas).placements.slice(4)).toEqual(placeTiles(arrangement, canvas).placements.slice(4));
  });
});

describe("moveTile", () => {
  it("moves one tile by canvas pixels and shares all the others", () => {
    const arrangement = scattered(50);
    const size = { width: 3000, height: 2000 };
    const drag = pickUp(arrangement, "p7", collageOn(size));
    const { arrangement: moved } = moveTile(drag, 31, -12, 0);
    const from = drawnPoint(arrangement, size, 7, 0, 0);
    expectSamePoint(drawnPoint(moved, size, 7, 0, 0), { x: from.x + 31, y: from.y - 12 });
    moved.tiles.forEach((other, i) => expect(other === arrangement.tiles[i]).toBe(i !== 7));
    expect({ ...moved.tiles[7], x: 0, y: 0 }).toEqual({ ...arrangement.tiles[7], x: 0, y: 0 });
  });

  it("depends only on where the pointer is, and gives the start back when it returns", () => {
    const drag = pickUp(scattered(50), "p7");
    const direct = moveTile(drag, 80, 40, 8);
    moveTile(drag, 5000, -4000, 8);
    expect(moveTile(drag, 80, 40, 8)).toEqual(direct);
    expect(moveTile(drag, 0, 0, 8)).toEqual({ arrangement: drag.arrangement, guides: [] });
    expect(moveTile(drag, 0, 0, 8).arrangement).toBe(drag.arrangement);
  });

  it("keeps the center on the canvas", () => {
    const arrangement = arranged(tile("a", 0, 0, 200, 100, 30));
    for (const snap of [0, 50]) for (const dx of [-Infinity, -1e9, 1e9, Infinity]) for (const dy of [-1e9, 0, 1e9]) {
      const center = drawnPoint(moveTile(pickUp(arrangement, "a"), dx, dy, snap).arrangement, canvas, 0, 0, 0);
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
      const step = moveTile(drag, dx, 200, 6);
      expect(step.arrangement.tiles[0]!.x).toBeCloseTo(x, 9);
      expect(step.arrangement.tiles[0]!.y).toBe(200);
      expect(step.guides).toHaveLength(1);
      expect(step.guides[0]).toMatchObject({ axis: "x", from: 0, to: 1000 });
    }
    expect(moveTile(drag, -671, 200, 6).guides[0]!.at).toBeCloseTo(0, 9);
    expect(moveTile(drag, 638, 200, 6).guides[0]!.at).toBeCloseTo(1460, 9);
    expect(moveTile(drag, 200, -407, 6)).toMatchObject({
      arrangement: { tiles: [{ x: 200, y: -410 }] }, guides: [{ axis: "y", at: 40, from: 0, to: 1500 }],
    });
  });

  it("aligns with edges and centers of nearby tiles, turned ones by their outer edges", () => {
    const near = arranged(tile("a", 0, 0, 150, 100), tile("b", 300, 130, 80, 60), tile("c", -300, 130, 100, 100, 45));
    const drag = pickUp(near, "a");
    // Left on left, center on center, right on right.
    for (const [dx, x] of [[337, 335], [302, 300], [263, 265]] as const) {
      const step = moveTile(drag, dx, 3, 5);
      expect(step.arrangement.tiles[0]!.x).toBeCloseTo(x, 9);
      expect(step.guides.find((guide) => guide.axis === "x")).toMatchObject({ from: 450, to: 660 });
    }
    expect(moveTile(drag, -300 + 50 * Math.SQRT2 + 77, 20, 5).arrangement.tiles[0]!.x).toBeCloseTo(-225 + 50 * Math.SQRT2, 9);
  });

  it("ignores tiles far away along the line", () => {
    const far = arranged(tile("a", 0, -400, 150, 100), tile("b", 300, 400, 80, 60));
    expect(moveTile(pickUp(far, "a"), 302, 0, 5)).toMatchObject({ arrangement: { tiles: [{ x: 302 }, {}] }, guides: [] });
  });

  it("never moves a tile further than the snap distance, and guides lie on an edge or center", () => {
    const random = repeatable(5);
    const arrangement = scattered(300);
    let snapped = 0;
    for (let i = 0; i < 400; i++) {
      const size = i % 2 ? canvas : { width: 700, height: 900 };
      const drag = pickUp(arrangement, `p${i % 300}`, collageOn(size, 20));
      const [dx, dy] = [(random() - 0.5) * 300, (random() - 0.5) * 300];
      const free = moveTile(drag, dx, dy, 0).arrangement.tiles[drag.index]!;
      const step = moveTile(drag, dx, dy, 6);
      const moved = step.arrangement.tiles[drag.index]!;
      expect(Math.abs(moved.x - free.x) * drag.scale).toBeLessThanOrEqual(6 + 1e-9);
      expect(Math.abs(moved.y - free.y) * drag.scale).toBeLessThanOrEqual(6 + 1e-9);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => drawnPoint(step.arrangement, size, drag.index, x!, y!));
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

  it("does not follow a line that would take the center off the canvas", () => {
    // Right edge on right edge would need a center at 753.
    const atEdge = arranged(tile("a", 700, 0, 94, 100), tile("b", 750, 20, 100, 100));
    expect(moveTile(pickUp(atEdge, "a"), 500, 0, 6).arrangement.tiles[0]!.x).toBe(750);
  });

  it("is off at a distance that is 0 or not a number", () => {
    for (const off of [0, -5, NaN])
      expect(moveTile(pickUp(alone, "a"), 1, 1, off)).toMatchObject({ arrangement: { tiles: [{ x: 1, y: 1 }] }, guides: [] });
  });
});

describe("resizeTile", () => {
  it("keeps the opposite corner or side in place, whatever the angle, canvas, pointer and snapping", () => {
    const random = repeatable(11);
    for (let i = 0; i < 3000; i++) {
      const size = i % 2 ? canvas : { width: 700, height: 900 };
      const turnedTile = tile("a", (random() - 0.5) * 1400, (random() - 0.5) * 900, 30 + random() * 400, 30 + random() * 400,
        i % 4 === 0 ? 90 * (i % 3) - 90 : random() * 360 - 180);
      const drag = pickUp(arranged(turnedTile, tile("b", 100, 100, 300, 200)), "a", collageOn(size, 30));
      const handle = handles[i % 8]!;
      const [right, down] = direction(handle);
      const reach = i % 5 === 0 ? 1e5 : 500;
      const { arrangement } = resizeTile(drag, handle, (random() - 0.5) * reach, (random() - 0.5) * reach, i % 3 ? 8 : 0);
      expectSamePoint(drawnPoint(arrangement, size, 0, -right, -down), drawnPoint(drag.arrangement, size, 0, -right, -down));

      const resized = arrangement.tiles[0]!;
      if (right && down) expect(resized.width / resized.height).toBeCloseTo(turnedTile.width / turnedTile.height, 6);
      if (!right) expect(resized.width).toBe(turnedTile.width);
      if (!down) expect(resized.height).toBe(turnedTile.height);

      const center = drawnPoint(arrangement, size, 0, 0, 0);
      expect(center.x).toBeGreaterThan(-0.01);
      expect(center.y).toBeGreaterThan(-0.01);
      expect(center.x).toBeLessThan(size.width + 0.01);
      expect(center.y).toBeLessThan(size.height + 0.01);
      const minSide = (Math.min(size.width, size.height) * minTileShare) / drag.scale;
      expect(resized.width).toBeGreaterThanOrEqual(Math.min(minSide, turnedTile.width) - 1e-9);
      expect(resized.height).toBeGreaterThanOrEqual(Math.min(minSide, turnedTile.height) - 1e-9);
      expect(resized.angle).toBe(turnedTile.angle);
    }
  });

  it("puts the dragged side or corner under the pointer", () => {
    for (const angle of [0, 33, 90, -140]) for (const handle of handles) {
      const drag = pickUp(arranged(tile("a", 0, 0, 200, 100, angle)), "a");
      const [right, down] = direction(handle);
      const from = drawnPoint(drag.arrangement, canvas, 0, right, down);
      // Along the line the handle runs on: straight out for a side, along the diagonal for a corner.
      const [dx, dy] = [(from.x - 750) * 0.4, (from.y - 500) * 0.4];
      const { arrangement } = resizeTile(drag, handle, dx, dy, 0);
      expectSamePoint(drawnPoint(arrangement, canvas, 0, right, down), { x: from.x + dx, y: from.y + dy });
    }
  });

  it("stops at the smallest size, also when dragged past the other side", () => {
    const arrangement = arranged(tile("a", 0, 0, 200, 100), tile("tiny", 0, 0, 10, 5));
    expect(resizeTile(pickUp(arrangement, "a"), "e", -900, 0, 8).arrangement.tiles[0]).toMatchObject({ width: 20, height: 100 });
    expect(resizeTile(pickUp(arrangement, "a"), "nw", 900, 900, 0).arrangement.tiles[0]).toMatchObject({ width: 40, height: 20 });
    expect(resizeTile(pickUp(arrangement, "tiny"), "se", -900, -900, 0).arrangement.tiles[1]).toMatchObject({ width: 10, height: 5 });
  });

  it("snaps the dragged side or corner to canvas and tiles", () => {
    const arrangement = arranged(tile("a", 0, 0, 200, 100), tile("b", 300, 60, 100, 100));
    const drag = pickUp(arrangement, "a");
    expect(resizeTile(drag, "e", 147, 0, 6)).toMatchObject({
      arrangement: { tiles: [{ x: 75, width: 350, height: 100 }, {}] }, guides: [{ axis: "x", at: 1000, from: 450, to: 610 }],
    });
    // The corner's bottom edge meets the center of b, and the shape is kept.
    const corner = resizeTile(drag, "se", 21, 10, 6);
    expect(corner.arrangement.tiles[0]!.width).toBeCloseTo(220, 9);
    expect(corner.arrangement.tiles[0]!.height).toBeCloseTo(110, 9);
    expect(corner.guides).toMatchObject([{ axis: "y", at: 560 }]);
    expect(resizeTile(drag, "e", 147, 0, 0)).toMatchObject({ arrangement: { tiles: [{ width: 347 }, {}] }, guides: [] });
  });

  it("does not snap a slanted side", () => {
    const drag = pickUp(arranged(tile("a", 0, 0, 200, 100, 30)), "a");
    // On its way out, the middle of the right side passes the canvas edge.
    const pointer = [600 * Math.cos(Math.PI / 6), 600 * Math.sin(Math.PI / 6)] as const;
    for (let i = 0; i < 40; i++) expect(resizeTile(drag, "e", pointer[0] + i * 5, pointer[1] + i * 3, 20).guides).toEqual([]);
  });

  it("never moves the dragged end further than the snap distance", () => {
    const random = repeatable(3);
    const arrangement = scattered(300);
    let snapped = 0;
    for (let i = 0; i < 800; i++) {
      const drag = pickUp(arrangement, `p${i % 300}`);
      const handle = handles[i % 8]!;
      const [right, down] = direction(handle);
      const [dx, dy] = [(random() - 0.5) * 200, (random() - 0.5) * 200];
      const step = resizeTile(drag, handle, dx, dy, 6);
      const end = drawnPoint(step.arrangement, canvas, drag.index, right, down);
      expectSamePoint(end, drawnPoint(resizeTile(drag, handle, dx, dy, 0).arrangement, canvas, drag.index, right, down), 6.01);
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
    const drag = pickUp(arranged(tile("a", 10, 20, 200, 100, 170)), "a");
    expect(turnTile(drag, 30, 0).tiles[0]).toEqual({ ...drag.tile, angle: -160 });
    expect(turnTile(drag, 10, 0).tiles[0]!.angle).toBe(-180);
    expect(turnTile(drag, -725, 0).tiles[0]!.angle).toBe(165);
    expect(turnTile(drag, -168, 3).tiles[0]!.angle).toBe(0);
    expect(turnTile(drag, -36, 3).tiles[0]!.angle).toBe(135);
    expect(turnTile(drag, -166, 3).tiles[0]!.angle).toBe(4);
    for (const nothing of [0, NaN, Infinity]) expect(turnTile(drag, nothing, 3)).toBe(drag.arrangement);
  });
});

describe("stacking", () => {
  const ids = (arrangement: Arrangement) => arrangement.tiles.map((tile) => tile.photoId).join("");
  // a, c and e overlap; b and d are off to the side.
  const stack = arranged(
    tile("a", 0, 0, 100, 100), tile("b", 500, 0, 100, 100), tile("c", 20, 0, 100, 100), tile("d", 500, 300, 100, 100), tile("e", 40, 0, 100, 100));

  it("moves to either end, or past the next tile that overlaps", () => {
    expect(ids(restackTile(stack, "a", "front"))).toBe("bcdea");
    expect(ids(restackTile(stack, "e", "back"))).toBe("eabcd");
    expect(ids(restackTile(stack, "a", "forward"))).toBe("bcade");
    expect(ids(restackTile(stack, "e", "backward"))).toBe("abecd");
    expect(placeTiles(restackTile(stack, "a", "front"), canvas).photoIds).toEqual(["b", "c", "d", "e", "a"]);
  });

  it("does nothing when nothing would change", () => {
    for (const [id, to] of [["b", "forward"], ["b", "backward"], ["e", "front"], ["e", "forward"], ["a", "back"], ["a", "backward"], ["?", "front"]] as const)
      expect(restackTile(stack, id, to)).toBe(stack);
  });

  it("goes by the turned shape, and tiles that only touch do not overlap", () => {
    // Two long tiles side by side at 45 degrees: their outer edges overlap, they do not.
    const slanted = arranged(tile("a", 0, 0, 300, 20, 45), tile("b", 40, -40, 300, 20, 45), tile("c", 0, 0, 20, 300, 45));
    expect(ids(restackTile(slanted, "a", "forward"))).toBe("bca");
    const input = photos(40);
    const collage = { ...collageOn(canvas), gap: 0 };
    const grid = arrangementFrom(input, placePhotos(input, collage), canvas);
    for (const photo of input) expect(restackTile(grid, photo.id, "forward")).toBe(grid);
  });
});

describe("locked tiles", () => {
  it("stay as they are until unlocked, and can still be found", () => {
    const arrangement = scattered(5);
    const locked = setTileLocked(arrangement, "p2", true);
    expect(startTileDrag(locked, "p2", collageOn(canvas))).toBeNull();
    expect(restackTile(locked, "p2", "front")).toBe(locked);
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
          expect(finite(moveTile(drag, value, 3, value).arrangement, shown)).toBe(true);
          expect(finite(turnTile(drag, value, value), shown)).toBe(true);
          for (const handle of handles) expect(finite(resizeTile(drag, handle, value, 3, value).arrangement, shown)).toBe(true);
        }
      }
    }
  });
});

it("moves, resizes and places 1,000 tiles well inside one frame", () => {
  const collage = collageOn(canvas, 20);
  const input = photos(1000);
  for (const arrangement of [scattered(1000), arrangementFrom(input, placePhotos(input, collage), canvas)]) {
    const median = (times: number[]) => times.sort((a, b) => a - b)[times.length >> 1]!;
    const pickUpMs = median(Array.from({ length: 20 }, () => {
      const startedAt = performance.now();
      pickUp(arrangement, "p500", collage);
      return performance.now() - startedAt;
    }));
    const drag = pickUp(arrangement, "p500", collage);
    const stepMs = median(Array.from({ length: 300 }, (_, i) => {
      const startedAt = performance.now();
      const step = i % 2 ? moveTile(drag, i, -i, 8) : resizeTile(drag, "se", i, i, 8);
      placeTiles(step.arrangement, canvas);
      return performance.now() - startedAt;
    }));
    console.log(`1,000 tiles, medians: pick up ${pickUpMs.toFixed(2)} ms, drag step with placements ${stepMs.toFixed(3)} ms`);
    expect(pickUpMs).toBeLessThan(16);
    expect(stepMs).toBeLessThan(4);
  }
});
